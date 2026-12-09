"""Birla Telegram bot: links a Birla user to a Telegram chat and pushes shop alerts.

The token comes from BIRLA_TELEGRAM_TOKEN or data/telegram.token. It is never logged
and never sent to the browser. Updates arrive by long polling, so no public URL is needed.
A user links a chat with a one-time code from Settings (t.me/<bot>?start=<code>).
Alerts are computed after each Uzum sync: new orders, status changes, stock running
out and sync failures. They never break a sync.
"""
import html
import json
import logging
import os
import secrets
import threading
import time
from collections import defaultdict
from datetime import timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .analytics import stamp, today
from .db import DATA, db
from .security import current

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/birla/telegram")

API = "https://api.telegram.org"
CODE_TTL = 600            # a link code is valid for 10 minutes
STOCK_DAYS = 7            # warn when stock covers this many days of sales or fewer
LIST_LIMIT = 10           # rows per alert message
PREFS = ("orders", "statuses", "stock", "sync")
STATUS = {"PROCESSING": "В обработке", "TO_WITHDRAW": "Выкуплен", "CANCELED": "Отменён"}
BUTTON_TODAY = "📊 Сегодня"
BUTTON_STOCK = "📦 Остатки"
KEYBOARD = {"keyboard": [[{"text": BUTTON_TODAY}, {"text": BUTTON_STOCK}]], "resize_keyboard": True}
HELP = ("<b>Birla</b> — уведомления о ваших магазинах на Uzum.\n\n"
        "/today — заказы за сегодня\n/stock — заканчивающиеся товары\n/stop — отключить уведомления\n\n"
        "Чтобы подключить бота, откройте Birla → Настройки → Telegram и нажмите «Подключить Telegram».")
_bot = {"username": None}


# ------------------------------------------------------------------ Telegram API
def token():
    value = os.getenv("BIRLA_TELEGRAM_TOKEN", "").strip()
    if value:
        return value
    try:
        return (DATA / "telegram.token").read_text().strip()
    except OSError:
        return ""


def call(method, wait=15, **params):
    """POST a Bot API method. Returns (ok, result_or_description). Errors never include the URL (it holds the token)."""
    secret = token()
    if not secret:
        return False, "no token"
    try:
        body = httpx.post(f"{API}/bot{secret}/{method}", json=params, timeout=wait).json()
    except (httpx.HTTPError, ValueError) as e:
        log.warning("Telegram %s failed: %s", method, type(e).__name__)
        return False, type(e).__name__
    if not body.get("ok"):
        description = str(body.get("description", ""))[:200]
        log.warning("Telegram %s refused: %s", method, description)
        return False, description
    return True, body.get("result")


def bot_username():
    if not _bot["username"] and token():
        ok, me = call("getMe")
        if ok:
            _bot["username"] = me.get("username")
    return _bot["username"]


def send(chat_id, text, keyboard=False):
    params = {"chat_id": chat_id, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True}
    if keyboard:
        params["reply_markup"] = KEYBOARD
    ok, result = call("sendMessage", **params)
    if not ok and any(s in str(result).lower() for s in ("blocked", "chat not found", "deactivated")):
        with db() as c:  # the user left the bot: stop sending there
            c.execute("DELETE FROM telegram_links WHERE chat_id=?", (chat_id,))
    return ok


# ------------------------------------------------------------------ formatting
def esc(value):
    return html.escape(str(value or ""))


def money(value):
    return f"{int(round(value or 0)):,}".replace(",", " ")


def short(value, n=60):
    value = str(value or "")
    return value if len(value) <= n else value[: n - 1] + "…"


def store_names(c, tenant):
    return {r[0]: r[1] for r in c.execute("SELECT id,name FROM stores WHERE tenant_id=?", (tenant,))}


def recipients(tenant, pref):
    assert pref in PREFS
    with db() as c:
        return [r[0] for r in c.execute(f"SELECT chat_id FROM telegram_links WHERE tenant_id=? AND {pref}=1", (tenant,))]


def broadcast(tenant, pref, text):
    for chat in recipients(tenant, pref):
        send(chat, text)


# ------------------------------------------------------------------ reports
def today_text(tenant):
    day = today().isoformat()
    with db() as c:
        names = store_names(c, tenant)
        rows = [json.loads(r[0]) for r in c.execute(
            "SELECT payload FROM records WHERE tenant_id=? AND kind='order' AND day=?", (tenant, day))]
        synced = c.execute("SELECT MAX(last_success) FROM connections WHERE tenant_id=?", (tenant,)).fetchone()[0]
    units = sum(r.get("ordered") or 0 for r in rows)
    cancelled = sum(r.get("cancelled") or 0 for r in rows)
    amount = sum((r.get("price") or 0) * max(0, (r.get("ordered") or 0) - (r.get("cancelled") or 0)) for r in rows)
    by_store = defaultdict(lambda: [0, 0])
    for r in rows:
        by_store[r["store_id"]][0] += max(0, (r.get("ordered") or 0) - (r.get("cancelled") or 0))
        by_store[r["store_id"]][1] += (r.get("price") or 0) * max(0, (r.get("ordered") or 0) - (r.get("cancelled") or 0))
    lines = [f"📊 <b>Сегодня, {today().strftime('%d.%m')}</b>",
             f"Заказано: <b>{money(units)} шт.</b> на <b>{money(amount)} сум</b>",
             f"Отменено: {money(cancelled)} шт."]
    for sid, (n, s) in sorted(by_store.items(), key=lambda x: -x[1][1]):
        lines.append(f"• {esc(names.get(sid, sid))}: {money(n)} шт. · {money(s)} сум")
    if synced:
        lines.append(f"\n<i>Данные Uzum на {synced[11:16]}</i>")
    return "\n".join(lines)


def low_stock(tenant):
    """Products that sold in the last 30 days and whose stock covers STOCK_DAYS days or fewer."""
    since = (today() - timedelta(days=29)).isoformat()
    from .birla_ops import resolver
    sold = defaultdict(int)
    with db() as c:
        products = [json.loads(r[0]) for r in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='product'", (tenant,))]
        resolve = resolver(products)
        for (payload,) in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='order' AND day>=?", (tenant, since)):
            o = json.loads(payload)
            sold[resolve(o)] += max(0, (o.get("ordered") or 0) - (o.get("cancelled") or 0))
        names = store_names(c, tenant)
    out = []
    for p in products:
        per_day = sold.get(p.get("sku"), 0) / 30
        if per_day <= 0:
            continue
        left = (p.get("stock") or 0) + (p.get("fbo") or 0)
        days = left / per_day
        if days <= STOCK_DAYS:
            out.append({"sku": p["sku"], "title": p.get("title"), "store": names.get(p.get("store_id"), ""),
                        "left": left, "days": days})
    return sorted(out, key=lambda x: x["days"])


def stock_text(items, title="📦 <b>Заканчиваются товары</b>"):
    if not items:
        return "📦 Запасов хватает: нет товаров, которые закончатся в ближайшие 7 дней."
    lines = [title]
    for x in items[:LIST_LIMIT]:
        lines.append(f"• {esc(short(x['title']))} ({esc(x['store'])}) — {money(x['left'])} шт., хватит на ~{max(0, int(x['days']))} дн.")
    if len(items) > LIST_LIMIT:
        lines.append(f"и ещё {len(items) - LIST_LIMIT}")
    return "\n".join(lines)


# ------------------------------------------------------------------ alerts after a sync
def order_snapshot(c, tenant):
    """id -> (status, returned) of the tenant's stored orders, taken before a sync overwrites them."""
    return {r[0]: (r[1], r[2] or 0) for r in c.execute(
        "SELECT id,json_extract(payload,'$.status'),json_extract(payload,'$.returned') FROM records WHERE tenant_id=? AND kind='order'",
        (tenant,))}


def changes(before, orders):
    """New order lines and status changes. A first import has nothing to compare with, so it reports nothing."""
    if not before:
        return [], []
    new = [o for o in orders if o["id"] not in before]
    moved = []
    for o in orders:
        old = before.get(o["id"])
        if not old:
            continue
        if (o.get("returned") or 0) > old[1]:
            moved.append(("↩️ Возврат", o))
        elif o.get("status") != old[0] and o.get("status") in ("TO_WITHDRAW", "CANCELED"):
            moved.append(("✅ Выкуплен" if o["status"] == "TO_WITHDRAW" else "❌ Отменён", o))
    return new, moved


def new_orders_text(new, names):
    total = sum((o.get("price") or 0) * (o.get("ordered") or 0) for o in new)
    lines = [f"🛒 <b>Новые заказы: {money(len(new))}</b> · {money(total)} сум"]
    for o in sorted(new, key=lambda o: -(o.get("price") or 0) * (o.get("ordered") or 0))[:LIST_LIMIT]:
        lines.append(f"• {esc(short(o.get('title')))} × {o.get('ordered') or 0} · {money((o.get('price') or 0) * (o.get('ordered') or 0))} сум"
                     f" <i>{esc(names.get(o['store_id'], ''))}</i>")
    if len(new) > LIST_LIMIT:
        lines.append(f"и ещё {len(new) - LIST_LIMIT}")
    return "\n".join(lines)


def moved_text(moved, names):
    lines = ["📦 <b>Изменения по заказам</b>"]
    for label, o in moved[:LIST_LIMIT]:
        lines.append(f"{label}: {esc(short(o.get('title')))} <i>{esc(names.get(o['store_id'], ''))}</i>")
    if len(moved) > LIST_LIMIT:
        lines.append(f"и ещё {len(moved) - LIST_LIMIT}")
    return "\n".join(lines)


def fresh(tenant, keys):
    """Keys not sent yet; marks them sent."""
    with db() as c:
        c.execute("DELETE FROM telegram_sent WHERE at<?", (time.time() - 30 * 86400,))
        out = [k for k in keys if not c.execute("SELECT 1 FROM telegram_sent WHERE tenant_id=? AND key=?", (tenant, k)).fetchone()]
        c.executemany("INSERT OR IGNORE INTO telegram_sent VALUES(?,?,?)", [(tenant, k, time.time()) for k in out])
    return out


def sync_alerts(tenant, before, orders):
    """Called after a successful sync was saved."""
    with db() as c:
        if not c.execute("SELECT 1 FROM telegram_links WHERE tenant_id=?", (tenant,)).fetchone():
            return
        names = store_names(c, tenant)
    new, moved = changes(before, orders)
    if new:
        broadcast(tenant, "orders", new_orders_text(new, names))
    if moved:
        broadcast(tenant, "statuses", moved_text(moved, names))
    items = low_stock(tenant)
    due = set(fresh(tenant, [f"stock:{x['sku']}:{today().isoformat()}" for x in items]))
    items = [x for x in items if f"stock:{x['sku']}:{today().isoformat()}" in due]
    if items:
        broadcast(tenant, "stock", stock_text(items))


def sync_state(tenant, failed, message="", was_failing=False):
    """Sync failed after working, or works again after failing."""
    if failed and not was_failing:
        broadcast(tenant, "sync", f"⚠️ <b>Синхронизация Uzum не удалась</b>\n{esc(message)}\nBirla повторит попытку автоматически.")
    elif not failed and was_failing:
        broadcast(tenant, "sync", "✅ Синхронизация Uzum снова работает.")


def run_safely(fn, *args, **kwargs):
    """Alerts run beside the sync, in their own thread, and can never break it."""
    def go():
        try:
            fn(*args, **kwargs)
        except Exception:
            log.exception("Telegram alert failed")
    threading.Thread(target=go, daemon=True).start()


# ------------------------------------------------------------------ bot commands
def chat_links(chat_id):
    with db() as c:
        return [dict(r) for r in c.execute(
            "SELECT l.tenant_id,t.name FROM telegram_links l JOIN tenants t ON t.id=l.tenant_id WHERE l.chat_id=?", (chat_id,))]


def link_chat(chat, sender, code):
    name = " ".join(x for x in (sender.get("first_name"), sender.get("last_name")) if x) or sender.get("username") or str(chat["id"])
    if sender.get("username"):
        name += f" (@{sender['username']})"
    with db() as c:
        row = c.execute("SELECT tenant_id,user_id,expires FROM telegram_codes WHERE code=?", (code,)).fetchone()
        c.execute("DELETE FROM telegram_codes WHERE code=? OR expires<?", (code, time.time()))
        if not row or row["expires"] < time.time():
            ok = False
        else:
            ok = True
            c.execute("""INSERT INTO telegram_links(tenant_id,user_id,chat_id,chat_name,linked_at) VALUES(?,?,?,?,?)
                         ON CONFLICT(tenant_id,user_id) DO UPDATE SET chat_id=excluded.chat_id,chat_name=excluded.chat_name,linked_at=excluded.linked_at""",
                      (row["tenant_id"], row["user_id"], chat["id"], name[:120], stamp()))
            workspace = c.execute("SELECT name FROM tenants WHERE id=?", (row["tenant_id"],)).fetchone()[0]
            c.execute("INSERT INTO audit(tenant_id,actor,action,at) SELECT ?,email,'Telegram подключён',? FROM users WHERE id=?",
                      (row["tenant_id"], stamp(), row["user_id"]))
    if not ok:
        send(chat["id"], "Ссылка устарела. Откройте Birla → Настройки → Telegram и нажмите «Подключить Telegram» ещё раз.")
        return
    send(chat["id"], f"✅ Telegram подключён к Birla: <b>{esc(workspace)}</b>.\n\n"
                     "Сюда будут приходить новые заказы, изменения статусов, заканчивающиеся товары и сбои синхронизации.",
         keyboard=True)


def handle(update):
    from . import telegram_auth
    if update.get("callback_query"):
        return telegram_auth.bot_callback(update["callback_query"])
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    text = (message.get("text") or "").strip()
    if not chat.get("id") or chat.get("type") not in (None, "private"):
        return
    if message.get("contact"):
        return telegram_auth.bot_contact(chat, message.get("from") or {}, message["contact"])
    if not text:
        return
    if telegram_auth.bot_text(chat, message.get("from") or {}, text):
        return
    command, _, arg = text.partition(" ")
    command = command.split("@")[0].lower()
    if command == "/start" and arg.strip().startswith(telegram_auth.LOGIN_PREFIX):
        return telegram_auth.bot_start(chat, message.get("from") or {}, arg.strip()[len(telegram_auth.LOGIN_PREFIX):][:64])
    if command == "/start" and arg.strip():
        return link_chat(chat, message.get("from") or {}, arg.strip()[:64])
    links = chat_links(chat["id"])
    if command in ("/today", BUTTON_TODAY.lower()) or text == BUTTON_TODAY:
        if not links:
            return send(chat["id"], HELP)
        return send(chat["id"], "\n\n".join((f"<b>{esc(l['name'])}</b>\n" if len(links) > 1 else "") + today_text(l["tenant_id"]) for l in links))
    if command in ("/stock",) or text == BUTTON_STOCK:
        if not links:
            return send(chat["id"], HELP)
        return send(chat["id"], "\n\n".join(stock_text(low_stock(l["tenant_id"])) for l in links))
    if command == "/stop":
        with db() as c:
            c.execute("DELETE FROM telegram_links WHERE chat_id=?", (chat["id"],))
        return send(chat["id"], "Уведомления отключены. Подключить снова можно в Birla → Настройки → Telegram.")
    return send(chat["id"], HELP, keyboard=bool(links))


def poller(stop):
    """Long-polls getUpdates while the server runs."""
    offset, announced = None, False
    while not stop.is_set():
        if not token():
            stop.wait(60)
            continue
        if not announced:
            bot_username()
            call("setMyCommands", commands=[
                {"command": "today", "description": "Заказы за сегодня"},
                {"command": "stock", "description": "Заканчивающиеся товары"},
                {"command": "stop", "description": "Отключить уведомления"},
                {"command": "help", "description": "Помощь"}])
            announced = True
        params = {"timeout": 25, "allowed_updates": ["message", "callback_query"]}
        if offset is not None:
            params["offset"] = offset
        ok, updates = call("getUpdates", wait=35, **params)
        if not ok:
            stop.wait(5)
            continue
        for update in updates:
            offset = update["update_id"] + 1
            try:
                handle(update)
            except Exception:
                log.exception("Telegram update failed")


# ------------------------------------------------------------------ settings API
class Prefs(BaseModel):
    orders: bool | None = None
    statuses: bool | None = None
    stock: bool | None = None
    sync: bool | None = None


def link_of(u):
    with db() as c:
        return c.execute("SELECT * FROM telegram_links WHERE tenant_id=? AND user_id=?", (u["tenant_id"], u["user_id"])).fetchone()


@router.get("")
def status(u=Depends(current)):
    link = link_of(u)
    return {"configured": bool(token()), "bot": bot_username(), "linked": bool(link),
            "chat": link["chat_name"] if link else None, "linked_at": link["linked_at"] if link else None,
            "prefs": {k: bool(link[k]) for k in PREFS} if link else {k: True for k in PREFS}}


@router.post("/link")
def make_link(u=Depends(current)):
    if not token():
        raise HTTPException(503, "Бот не настроен.")
    name = bot_username()
    if not name:
        raise HTTPException(502, "Telegram недоступен.")
    code = secrets.token_urlsafe(18)
    with db() as c:
        c.execute("DELETE FROM telegram_codes WHERE expires<? OR (tenant_id=? AND user_id=?)", (time.time(), u["tenant_id"], u["user_id"]))
        c.execute("INSERT INTO telegram_codes VALUES(?,?,?,?)", (code, u["tenant_id"], u["user_id"], time.time() + CODE_TTL))
    return {"url": f"https://t.me/{name}?start={code}", "bot": name, "expires_in": CODE_TTL}


@router.patch("/prefs")
def set_prefs(body: Prefs, u=Depends(current)):
    if not link_of(u):
        raise HTTPException(409, "Telegram не подключён.")
    values = {k: int(v) for k, v in body.model_dump().items() if v is not None}
    if values:
        with db() as c:
            c.execute(f"UPDATE telegram_links SET {','.join(f'{k}=?' for k in values)} WHERE tenant_id=? AND user_id=?",
                      (*values.values(), u["tenant_id"], u["user_id"]))
    return status(u)


@router.post("/test")
def test_message(u=Depends(current)):
    link = link_of(u)
    if not link:
        raise HTTPException(409, "Telegram не подключён.")
    if not send(link["chat_id"], "🔔 Тестовое уведомление Birla. Всё работает.\n\n" + today_text(u["tenant_id"])):
        raise HTTPException(502, "Не удалось отправить сообщение.")
    return {"ok": True}


@router.delete("")
def unlink(u=Depends(current)):
    link = link_of(u)
    if link:
        with db() as c:
            c.execute("DELETE FROM telegram_links WHERE tenant_id=? AND user_id=?", (u["tenant_id"], u["user_id"]))
            c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)", (u["tenant_id"], u["email"], "Telegram отключён", stamp()))
        send(link["chat_id"], "Уведомления Birla отключены.")
    return status(u)
