"""Birla Telegram bot: links a Birla user to a Telegram chat and pushes shop alerts.

The token comes from BIRLA_TELEGRAM_TOKEN or data/telegram.token. It is never logged
and never sent to the browser. Updates arrive by long polling, so no public URL is needed.
A user links a chat with a one-time code from Settings (t.me/<bot>?start=<code>).
Event alerts are computed after each Uzum sync (orders, statuses, stock, paid storage,
dimensions, logistics, FBS) and never break a sync. Scheduled reports and market alerts
live in telegram_reports. Every kind in KINDS can be switched off per user, in Settings
or with /settings in the bot; "quiet" makes night messages silent and drops night hourly reports.
"""
from .features import notification_enabled
from . import notification_locale as nl, telegram_icons
import html
import json
import logging
import os
import secrets
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException

from .analytics import TZ, stamp, today
from .db import DATA, db
from .security import current

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/birla/telegram")

API = "https://api.telegram.org"
CODE_TTL = 600            # a link code is valid for 10 minutes
STOCK_DAYS = 7            # warn when stock covers this many days of sales or fewer
LIST_LIMIT = 10           # rows per alert message
# Every message kind the bot sends: (key, group, label). Each one can be switched off per user.
KINDS = (
    ("hourly", "reports", "Почасовой отчёт"),
    ("morning", "reports", "Утренний отчёт · 08:00"),
    ("daily", "reports", "Итоги вчерашнего дня · 08:05"),
    ("plan", "reports", "План на день · 09:00"),
    ("evening", "reports", "Итоги дня · 21:00"),
    ("weekly", "reports", "Итоги недели · вс 19:00"),
    ("orders", "orders", "Новые заказы"),
    ("statuses", "orders", "Выкупы, отмены и возвраты"),
    ("fbs", "orders", "FBS/DBS-заказы к приёмке"),
    ("logistics", "orders", "Логистика дороже, чем при заказе"),
    ("review_replies", "orders", "Отзывы и ответы магазина"),
    ("stock", "warehouse", "Заканчивающиеся товары"),
    ("out_of_stock", "warehouse", "Товар закончился"),
    ("back_in_stock", "warehouse", "Товар снова в продаже"),
    ("paid_storage", "warehouse", "Платное хранение"),
    ("dims", "warehouse", "Изменились ВГХ"),
    ("blocked", "warehouse", "Блокировка товара"),
    ("lost", "warehouse", "Потерянные и бракованные"),
    ("hits", "market", "Хиты в ваших категориях"),
    ("rivals", "market", "У конкурентов заканчивается товар"),
    ("sync", "system", "Сбои синхронизации"),
)
GROUPS = (("reports", "Отчёты"), ("orders", "Заказы"), ("warehouse", "Склад"), ("market", "Рынок"), ("system", "Система"))
PREFS = tuple(k for k, _, _ in KINDS)
LEGACY = ("orders", "statuses", "stock", "sync")  # these four also keep their own columns
QUIET_LABEL = "Ночью без звука · 23:00–08:00"
DELIVERY_DEFAULTS = {"enabled": True, "quiet": True, "quiet_start": "23:00", "quiet_end": "08:00", "urgent": False, "language": "ru"}
REPORT_LABELS = {
    "morning": "Продажи за ночь · 00:00–08:00", "daily": "Продажи за вчера", "plan": "Задачи магазина",
    "evening": "Продажи за сегодня", "weekly": "Продажи за последние 7 дней",
}
REPORT_DEFAULTS = {
    "morning": {"days": list(range(7)), "time": "08:00"},
    "daily": {"days": list(range(7)), "time": "08:05"},
    "plan": {"days": list(range(7)), "time": "09:00"},
    "evening": {"days": list(range(7)), "time": "21:00"},
    "weekly": {"days": [6], "time": "19:00"},
    "rivals": {"days": list(range(7)), "time": "11:30"},
    "hits": {"days": list(range(7)), "time": "11:30"},
}
URGENT_KINDS = {"fbs", "out_of_stock", "blocked", "sync"}
STATUS = {"PROCESSING": "В обработке", "TO_WITHDRAW": "Выкуплен", "CANCELED": "Отменён"}
DIM_FIELDS = {"dim_group": "Заявленная группа", "dim_actual": "Фактическая группа", "dim_paid": "Группа для тарифа"}
BUTTON_TODAY = "📊 Сегодня"
BUTTON_STOCK = "📦 Остатки"
BUTTON_PLAN = "🗒 План"
BUTTON_SETTINGS = "⚙️ Уведомления"
KEYBOARD = {"keyboard": [[{"text": BUTTON_TODAY}, {"text": BUTTON_STOCK}], [{"text": BUTTON_PLAN}, {"text": BUTTON_SETTINGS}]],
            "resize_keyboard": True}
HELP = ("<b>Birla</b> — уведомления о ваших магазинах на Uzum.\n\n"
        "/today — заказы за сегодня\n/stock — заканчивающиеся товары\n/plan — план на день\n/week — итоги недели\n"
        "/settings — какие уведомления присылать\n/stop — отключить уведомления\n\n"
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


def call(method, wait=15, files=None, _localized=False, **params):
    """POST a Bot API method. Returns (ok, result_or_description). Errors never include the URL (it holds the token)."""
    if not _localized and method in ("sendMessage", "sendPhoto", "editMessageText", "editMessageCaption", "answerCallbackQuery", "editMessageReplyMarkup"):
        lang = (chat_prefs(params.get("chat_id")) or {}).get("language", nl.language.get()) if params.get("chat_id") else nl.language.get()
        for field in ("text", "caption"):
            if field in params:
                if method == "answerCallbackQuery":
                    params[field] = nl.presentation(params[field], lang)
                else:
                    params[field] = nl.telegram(params[field], lang, is_html=params.get("parse_mode") == "HTML")
                    params["parse_mode"] = "HTML"
        if "reply_markup" in params:
            params["reply_markup"] = nl.markup(params["reply_markup"], lang)
    secret = token()
    if not secret:
        return False, "no token"
    body = _post(method, secret, wait, files, params)
    if not body.get("ok") and body.get("error_code") in (400, 403):
        reason = str(body.get("description", "")).lower()
        if any(word in reason for word in ("emoji", "premium", "parse entities", "document_invalid")):
            fallback = telegram_icons.without_icons(params)
            if fallback != params:
                # Reuse the same photo and buttons. A timeout or ambiguous
                # response must never trigger a second delivery.
                body = _post(method, secret, wait, files, fallback)
    if not body.get("ok"):
        description = str(body.get("description", ""))[:200]
        log.warning("Telegram %s refused: %s", method, description)
        return False, description
    return True, body.get("result")


def _post(method, secret, wait, files, params):
    try:
        # Connection failures happen before Telegram receives the request, so retrying
        # them is safe. Do not retry read/write failures: a message may already be sent.
        for attempt in range(4):
            try:
                request = {"json": params} if files is None else {
                    "data": {k: json.dumps(v) if isinstance(v, (bool, dict, list)) else str(v) for k, v in params.items()},
                    "files": files,
                }
                return httpx.post(f"{API}/bot{secret}/{method}", **request,
                                  timeout=httpx.Timeout(wait, connect=5)).json()
            except (httpx.ConnectError, httpx.ConnectTimeout):
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
    except (httpx.HTTPError, ValueError) as e:
        return {"ok": False, "description": type(e).__name__}


def bot_username():
    if not _bot["username"] and token():
        ok, me = call("getMe")
        if ok:
            _bot["username"] = me.get("username")
    return _bot["username"]


def send(chat_id, text, keyboard=False, silent=False, markup=None, localize=True):
    lang = (chat_prefs(chat_id) or {}).get("language", "ru")
    params = {"chat_id": chat_id, "text": nl.telegram(text, lang) if localize else text, "parse_mode": "HTML", "disable_web_page_preview": True}
    if keyboard:
        params["reply_markup"] = nl.markup(KEYBOARD, lang)
    if markup:
        params["reply_markup"] = nl.markup(markup, lang)
    if silent:
        params["disable_notification"] = True
    ok, result = call("sendMessage", _localized=True, **params)
    if not ok and any(s in str(result).lower() for s in ("blocked", "chat not found", "deactivated")):
        with db() as c:  # the user left the bot: stop sending there
            c.execute("DELETE FROM telegram_links WHERE chat_id=?", (chat_id,))
    return ok


def send_photo(chat_id, image, silent=False, caption=""):
    """Upload an in-memory report; no public URL or local temporary image is exposed."""
    from .telegram_reports import photo_caption
    lang = (chat_prefs(chat_id) or {}).get("language", "ru")
    ok, result = call("sendPhoto", wait=30, chat_id=chat_id, _localized=True,
                      caption=nl.telegram(caption, lang, limit=photo_caption), parse_mode="HTML",
                      disable_notification=bool(silent),
                      files={"photo": ("birla-report.png", image, "image/png")})
    if not ok and any(s in str(result).lower() for s in ("blocked", "chat not found", "deactivated")):
        with db() as c:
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


# ------------------------------------------------------------------ notification switches
def prefs_of(link):
    """All switches of one link: defaults on, the four legacy columns, then the JSON settings."""
    out = {k: True for k in PREFS}
    out.update(DELIVERY_DEFAULTS)
    keys = link.keys()
    for k in LEGACY:
        if k in keys:
            out[k] = bool(link[k])
    try:
        extra = json.loads(link["settings"] or "{}") if "settings" in keys else {}
    except ValueError:
        extra = {}
    for k, v in extra.items():
        if k in out and k not in LEGACY:
            out[k] = v if k in ("quiet_start", "quiet_end", "language") else bool(v)
    if out["language"] not in ("ru", "en", "uz"):
        out["language"] = "ru"
    out["schedules"] = {**REPORT_DEFAULTS, **extra.get("schedules", {})}
    return out


def save_prefs(c, tenant, user, chat_id, values):
    """Switches belong to one Telegram chat of one login: every person sharing an account keeps their own."""
    link = c.execute("SELECT * FROM telegram_links WHERE tenant_id=? AND user_id=? AND chat_id=?", (tenant, user, chat_id)).fetchone()
    prefs = {**prefs_of(link), **{k: v for k, v in values.items() if k in PREFS or k in DELIVERY_DEFAULTS}}
    prefs["schedules"] = {**prefs["schedules"], **values.get("schedules", {})}
    extra = {k: v for k, v in prefs.items() if k not in LEGACY}
    c.execute("UPDATE telegram_links SET orders=?,statuses=?,stock=?,sync=?,settings=? WHERE tenant_id=? AND user_id=? AND chat_id=?",
              (*(int(prefs[k]) for k in LEGACY), json.dumps(extra), tenant, user, chat_id))
    return prefs


def night(hour=None):
    hour = datetime.now(TZ).hour if hour is None else hour
    return hour >= 23 or hour < 8


def quiet_at(prefs, at=None):
    at = at or datetime.now(TZ)
    if prefs["quiet_start"] == "23:00" and prefs["quiet_end"] == "08:00":
        return night(at.hour)
    minute = at.hour * 60 + at.minute
    start, end = [int(t[:2]) * 60 + int(t[3:]) for t in (prefs["quiet_start"], prefs["quiet_end"])]
    return start <= minute < end if start < end else minute >= start or minute < end


def recipients(tenant, kind, delivery=False):
    """[(chat_id, quiet)] of the tenant's links that want this kind."""
    if not notification_enabled(kind): return []
    assert kind in PREFS
    with db() as c:
        from .subscriptions import linked_access
        links = [r for r in c.execute("SELECT * FROM telegram_links WHERE tenant_id=?", (tenant,))
                 if linked_access(c, tenant, r["user_id"])]
    out, seen = [], set()
    for link in links:
        prefs = prefs_of(link)
        if prefs["enabled"] and prefs[kind] and link["chat_id"] not in seen:  # a chat linked through two logins gets one copy
            seen.add(link["chat_id"])
            out.append((link["chat_id"], prefs if delivery else prefs["quiet"]))
    return out


def broadcast(tenant, kind, text, night_report=False, report_at=None):
    """Quiet hours mute alerts and skip hourly reports for quiet periods."""
    for chat, prefs in recipients(tenant, kind, delivery=True):
        quiet = prefs["quiet"] and quiet_at(prefs)
        report_quiet = quiet_at(prefs, report_at) if report_at else (
            night_report if (prefs["quiet_start"], prefs["quiet_end"]) == ("23:00", "08:00") else quiet_at(prefs, datetime.now(TZ) - timedelta(hours=1)))
        if kind == "hourly" and prefs["quiet"] and (quiet or report_quiet):
            continue
        urgent = prefs["urgent"] and kind in URGENT_KINDS
        send(chat, text, silent=quiet and not urgent)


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
    """id -> (status, returned, logistics, ordered) of the tenant's stored orders, taken before a sync overwrites them."""
    return {r[0]: (r[1], r[2] or 0, r[3] or 0, r[4] or 0) for r in c.execute(
        "SELECT id,json_extract(payload,'$.status'),json_extract(payload,'$.returned'),json_extract(payload,'$.logistics'),"
        "json_extract(payload,'$.ordered') FROM records WHERE tenant_id=? AND kind='order'", (tenant,))}


def num(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def product_state(p):
    return {"stock": num(p.get("stock")) + num(p.get("fbo")), "blocked": bool(p.get("blocked")),
            "paid": bool(p.get("paid_storage")) or num(p.get("paid_amount")) > 0,
            "lost": num(p.get("missing")) + num(p.get("defected"))}


def snapshot(c, tenant):
    """Everything the post-sync alerts compare against, taken before the sync overwrites the records."""
    products = {}
    for (payload,) in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='product'", (tenant,)):
        p = json.loads(payload)
        products[p.get("sku")] = product_state(p)
    dim = c.execute("SELECT COALESCE(MAX(id),0) FROM birla_dim_history WHERE tenant_id=?", (tenant,)).fetchone()[0]
    return {"orders": order_snapshot(c, tenant), "products": products, "dim_id": dim}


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


def listing(title, rows, line):
    out = [title] + [line(r) for r in rows[:LIST_LIMIT]]
    if len(rows) > LIST_LIMIT:
        out.append(f"и ещё {len(rows) - LIST_LIMIT}")
    return "\n".join(out)


def logistics_rises(before, orders):
    """Order lines whose logistics fee per unit grew since the last sync (Uzum recharges it at delivery)."""
    out = []
    for o in orders:
        old = before.get(o["id"])
        if not old or len(old) < 4 or not old[2] or not o.get("logistics"):
            continue
        was = old[2] / max(old[3], 1)
        now = num(o.get("logistics")) / max(num(o.get("ordered")), 1)
        if now > was + 0.5:
            out.append({**o, "was": was, "now": now})
    return out


def logistics_text(rows, names):
    def line(o):
        diff = o["now"] - o["was"]
        return (f"• {esc(short(o.get('title')))} <i>{esc(names.get(o['store_id'], ''))}</i>\n"
                f"  Заказ {esc(o.get('order_id'))}: {money(o['was'])} → <b>{money(o['now'])} сум/шт.</b> "
                f"(+{money(diff)}, +{diff / o['was'] * 100:.1f}%)")
    return listing("📈 <b>Логистика дороже, чем при заказе</b>", rows, line)


def product_alerts(tenant, old, names):
    """Out of stock, back in stock, paid storage, blocked and lost items, against the snapshot before the sync."""
    with db() as c:
        products = [json.loads(r[0]) for r in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='product'", (tenant,))]
    day, month = today().isoformat(), today().strftime("%Y-%m")
    found = defaultdict(list)
    for p in products:
        was = old.get(p.get("sku"))
        if not was:
            continue  # a product seen for the first time is not a change
        now = product_state(p)
        sku = p.get("sku")
        if was["stock"] > 0 and now["stock"] == 0:
            found["out_of_stock"].append((f"oos:{sku}:{day}", p, now))
        if was["stock"] == 0 and now["stock"] > 0:
            found["back_in_stock"].append((f"back:{sku}:{day}", p, now))
        if not was["paid"] and now["paid"]:
            found["paid_storage"].append((f"paid:{sku}:{month}", p, now))
        if not was["blocked"] and now["blocked"]:
            found["blocked"].append((f"blocked:{sku}:{day}", p, now))
        if now["lost"] > was["lost"]:
            found["lost"].append((f"lost:{sku}:{now['lost']}", p, {**now, "added": now["lost"] - was["lost"]}))
    head = {
        "out_of_stock": ("🚫 <b>Товар закончился</b>", lambda p, s: "остаток 0 шт."),
        "back_in_stock": ("🎉 <b>Товар снова в продаже</b>", lambda p, s: f"остаток {money(s['stock'])} шт."),
        "paid_storage": ("⚠️ <b>Товар на платном хранении</b>", lambda p, s: (
            f"{money(p.get('paid_amount'))} сум в день · {money(p.get('paid_price'))} сум за шт. · {money(p.get('fbo'))} шт. на складе"
            if p.get("paid_amount") else f"{money(p.get('fbo'))} шт. на складе Uzum")),
        "blocked": ("⛔️ <b>Товар заблокирован</b>", lambda p, s: nl.data(esc(p["block_reason"])) if p.get("block_reason") else "причина не указана"),
        "lost": ("📦 <b>Потерянные и бракованные</b>", lambda p, s: f"+{money(s['added'])} шт., всего {money(s['lost'])} шт."),
    }
    for kind, rows in found.items():
        if not recipients(tenant, kind):
            continue
        due = set(fresh(tenant, [k for k, _, _ in rows]))
        rows = [(p, s) for k, p, s in rows if k in due]
        if rows:
            title, detail = head[kind]
            broadcast(tenant, kind, listing(title, rows, lambda r: (
                f"• {esc(short(r[0].get('title')))} <i>{esc(names.get(r[0].get('store_id'), ''))}</i>\n"
                f"  SKU {nl.data(esc(r[0].get('article') or r[0].get('sku')))} · {detail(*r)}")))


def dims_alert(tenant, since_id):
    with db() as c:
        rows = [dict(r) for r in c.execute("SELECT id,sku,title,field,before,after FROM birla_dim_history WHERE tenant_id=? AND id>? ORDER BY id",
                                            (tenant, since_id))]
    if rows and recipients(tenant, "dims"):
        broadcast(tenant, "dims", listing(
            "📐 <b>Изменились ВГХ</b>\nОт габаритов зависят логистика и хранение.", rows,
            lambda r: f"• {esc(short(r['title']))}\n  {DIM_FIELDS.get(r['field'], esc(r['field']))}: {esc(r['before'])} → <b>{esc(r['after'])}</b>"))


def fbs_alert(tenant):
    if not recipients(tenant, "fbs"):
        return
    from .birla_ops import fbs_data
    new = [o for o in fbs_data(tenant)["orders"] if o["group"] == "Новые"]
    due = set(fresh(tenant, [f"fbs:{o['id']}" for o in new]))
    new = [o for o in new if f"fbs:{o['id']}" in due]
    if new:
        def line(o):
            until = str(o.get("accept_until") or "")
            return (f"• Заказ {esc(o.get('order_id') or o['id'])} · {esc(o.get('scheme') or 'FBS')} · {money(o['units'])} шт. · "
                    f"{money(o.get('price'))} сум" + (f"\n  Принять до {esc(until[8:10])}.{esc(until[5:7])} {esc(until[11:16])}" if len(until) >= 16 else ""))
        broadcast(tenant, "fbs", listing(f"🚚 <b>Новые FBS/DBS-заказы: {len(new)}</b>", new, line))


def sync_alerts(tenant, before, orders):
    """Called after a successful sync was saved. `before` is snapshot() or, from older callers, order_snapshot()."""
    with db() as c:
        if not c.execute("SELECT 1 FROM telegram_links WHERE tenant_id=?", (tenant,)).fetchone():
            return
        names = store_names(c, tenant)
    snap = before if isinstance(before, dict) and isinstance(before.get("orders"), dict) else {"orders": before}
    before = snap["orders"]
    new, moved = changes(before, orders)
    if new:
        broadcast(tenant, "orders", new_orders_text(new, names))
    if moved:
        broadcast(tenant, "statuses", moved_text(moved, names))
    rises = logistics_rises(before, orders)
    if rises:
        due = set(fresh(tenant, [f"logistics:{o['id']}:{int(o['now'])}" for o in rises]))
        rises = [o for o in rises if f"logistics:{o['id']}:{int(o['now'])}" in due]
        if rises:
            broadcast(tenant, "logistics", logistics_text(rises, names))
    items = low_stock(tenant)
    due = set(fresh(tenant, [f"stock:{x['sku']}:{today().isoformat()}" for x in items]))
    items = [x for x in items if f"stock:{x['sku']}:{today().isoformat()}" in due]
    if items:
        broadcast(tenant, "stock", stock_text(items))
    if snap.get("products"):
        product_alerts(tenant, snap["products"], names)
    if snap.get("dim_id") is not None:
        dims_alert(tenant, snap["dim_id"])
    fbs_alert(tenant)


SYNC_ALERT_AFTER = int(os.getenv("BIRLA_SYNC_ALERT_MINUTES", "120")) * 60


def sync_state(tenant, failed, message="", connection=""):
    """Alert once per outage, only after sync has kept failing for SYNC_ALERT_AFTER.

    Brief network drops and server restarts recover on their own, and recovery is
    always silent: users only need to hear about problems that last."""
    mark = f"sync-failing:{connection}"
    with db() as c:
        if not failed:
            c.execute("DELETE FROM telegram_sent WHERE tenant_id=? AND (key=? OR key LIKE ?)", (tenant, mark, mark + ":%"))
            return
        c.execute("INSERT OR IGNORE INTO telegram_sent VALUES(?,?,?)", (tenant, mark, time.time()))
        since = c.execute("SELECT at FROM telegram_sent WHERE tenant_id=? AND key=?", (tenant, mark)).fetchone()[0]
    if time.time() - since < SYNC_ALERT_AFTER or not fresh(tenant, [f"{mark}:alerted:{int(since)}"]):
        return
    broadcast(tenant, "sync", f"⚠️ <b>Синхронизация Uzum не удалась</b>\n{esc(message)}\nBirla повторит попытку автоматически.")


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
        from .subscriptions import linked_access
        return [dict(tenant_id=r["tenant_id"], name=r["name"]) for r in c.execute(
            "SELECT l.tenant_id,l.user_id,t.name FROM telegram_links l JOIN tenants t ON t.id=l.tenant_id WHERE l.chat_id=?", (chat_id,))
            if linked_access(c, r["tenant_id"], r["user_id"])]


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
                         ON CONFLICT(tenant_id,user_id,chat_id) DO UPDATE SET chat_name=excluded.chat_name,linked_at=excluded.linked_at""",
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


def settings_markup(prefs):
    rows = []
    lang = prefs.get("language", "ru")
    weekdays = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"]
    for k, _, label in KINDS:
        if not notification_enabled(k): continue
        if k in REPORT_DEFAULTS:
            schedule = prefs["schedules"][k]
            days = nl.message("ежедневно", lang) if len(schedule["days"]) == 7 else ", ".join(nl.message(weekdays[d], lang) for d in sorted(schedule["days"]))
            label = f"{nl.message(REPORT_LABELS.get(k, label.split(' · ')[0]), lang)} · {days} {schedule['time']}"
        else:
            label = nl.message(label, lang)
        state = nl.message("Включено" if prefs[k] else "Выключено", lang)
        rows.append([{"text": f"{state} · {label}", "callback_data": f"pref:{k}"}])
    master = [{"text": "🔔 Уведомления включены" if prefs["enabled"] else "⏸ Уведомления выключены", "callback_data": "pref:enabled"}]
    rows = [master] + rows if prefs["enabled"] else [master]
    if prefs["enabled"]:
        state = nl.message("Включено" if prefs["quiet"] else "Выключено", lang)
        rows.append([{"text": f"{state} · {nl.message('Без звука', lang)} · {prefs['quiet_start']}–{prefs['quiet_end']}", "callback_data": "pref:quiet"}])
    return nl.markup({"inline_keyboard": rows}, prefs.get("language", "ru"))


def chat_prefs(chat_id):
    with db() as c:
        link = c.execute("SELECT * FROM telegram_links WHERE chat_id=? ORDER BY linked_at LIMIT 1", (chat_id,)).fetchone()
    return prefs_of(link) if link else None


def show_settings(chat_id):
    prefs = chat_prefs(chat_id)
    if prefs is None:
        return send(chat_id, HELP)
    return send(chat_id, "⚙️ <b>Уведомления</b>\nНажмите, чтобы включить или выключить.", markup=settings_markup(prefs))


def toggle_pref(query):
    """A tap on a /settings button flips that switch for every workspace linked to this chat."""
    key = (query.get("data") or "")[5:]
    message = query.get("message") or {}
    chat_id = (message.get("chat") or {}).get("id")
    prefs = chat_prefs(chat_id) if chat_id else None
    if prefs is None or key not in (*PREFS, "quiet", "enabled", "urgent"):
        return call("answerCallbackQuery", callback_query_id=query.get("id"))
    with db() as c:
        for link in c.execute("SELECT tenant_id,user_id FROM telegram_links WHERE chat_id=?", (chat_id,)).fetchall():
            new = save_prefs(c, link["tenant_id"], link["user_id"], chat_id, {key: not prefs[key]})
    call("editMessageReplyMarkup", chat_id=chat_id, message_id=message.get("message_id"), reply_markup=settings_markup(new))
    call("answerCallbackQuery", callback_query_id=query.get("id"), text=nl.message("Включено" if new[key] else "Выключено", prefs.get("language", "ru")))


def handle(update):
    message = update.get("message") or (update.get("callback_query") or {}).get("message") or {}
    chat_id = (message.get("chat") or {}).get("id")
    lang = (chat_prefs(chat_id) or {}).get("language", "ru") if chat_id else "ru"
    context = nl.language.set(lang)
    try:
        return _handle(update)
    finally:
        nl.language.reset(context)


def _handle(update):
    from . import telegram_auth
    from . import review_telegram
    if update.get("callback_query"):
        if (update['callback_query'].get('data') or '').startswith('rv:'):
            return review_telegram.callback(update['callback_query'])
        if (update["callback_query"].get("data") or "").startswith("pref:"):
            return toggle_pref(update["callback_query"])
        return telegram_auth.bot_callback(update["callback_query"])
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    text = (message.get("text") or "").strip()
    if not chat.get("id") or chat.get("type") not in (None, "private"):
        return
    if review_telegram.handle_text(message):
        return
    if message.get("contact"):
        return telegram_auth.bot_contact(chat, message.get("from") or {}, message["contact"])
    if not text:
        return
    if telegram_auth.bot_text(chat, message.get("from") or {}, text):
        return
    for button in (BUTTON_TODAY, BUTTON_STOCK, BUTTON_PLAN, BUTTON_SETTINGS):
        if text in {variant for lang in ('ru', 'en', 'uz') for variant in (nl.message(button, lang), nl.presentation(button, lang))}:
            text = button
            break
    command, _, arg = text.partition(" ")
    command = command.split("@")[0].lower()
    if command in ("/admin", "/referral"):
        from .subscriptions import bot_command
        return bot_command(message, command)
    if command == "/start" and arg.strip().startswith(telegram_auth.LOGIN_PREFIX):
        return telegram_auth.bot_start(chat, message.get("from") or {}, arg.strip()[len(telegram_auth.LOGIN_PREFIX):][:64])
    if command == "/start" and arg.strip():
        return link_chat(chat, message.get("from") or {}, arg.strip()[:64])
    links = chat_links(chat["id"])
    if command in ("/today", BUTTON_TODAY.lower()) or text == BUTTON_TODAY:
        if not links:
            return send(chat["id"], HELP)
        return send(chat["id"], "\n\n".join((f"<b>{nl.data(esc(l['name']))}</b>\n" if len(links) > 1 else "") + today_text(l["tenant_id"]) for l in links))
    if command in ("/stock",) or text == BUTTON_STOCK:
        if not links:
            return send(chat["id"], HELP)
        return send(chat["id"], "\n\n".join(stock_text(low_stock(l["tenant_id"])) for l in links))
    if command in ("/settings",) or text == BUTTON_SETTINGS:
        return show_settings(chat["id"])
    if command in ("/plan", "/week") or text == BUTTON_PLAN:
        if not links:
            return send(chat["id"], HELP)
        from . import telegram_reports as reports
        build = reports.weekly_text if command == "/week" else (lambda t: reports.plan_text(t))
        return send(chat["id"], "\n\n".join((f"<b>{nl.data(esc(l['name']))}</b>\n" if len(links) > 1 else "") + build(l["tenant_id"]) for l in links))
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
                {"command": "plan", "description": "План на день"},
                {"command": "week", "description": "Итоги недели"},
                {"command": "referral", "description": "Моя реферальная ссылка"},
                {"command": "settings", "description": "Какие уведомления присылать"},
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
# One Birla login can be shared by several people: each connects their own Telegram and keeps their own switches.
def links_of(u):
    with db() as c:
        return c.execute("SELECT * FROM telegram_links WHERE tenant_id=? AND user_id=? ORDER BY linked_at",
                         (u["tenant_id"], u["user_id"])).fetchall()


def link_of(u, chat=None):
    """The chosen chat of this login, or its first one when none is named."""
    links = links_of(u)
    if chat is not None:
        links = [l for l in links if str(l["chat_id"]) == str(chat)]
    return links[0] if links else None


@router.get("")
def status(u=Depends(current)):
    links = links_of(u)
    chats = []
    for l in links:
        prefs = prefs_of(l)
        chats.append({"id": str(l["chat_id"]), "name": l["chat_name"], "linked_at": l["linked_at"],
                      "prefs": {k: prefs[k] for k in PREFS}, "schedules": prefs["schedules"], **{k: prefs[k] for k in DELIVERY_DEFAULTS}})
    first = chats[0] if chats else {"name": None, "linked_at": None, "prefs": {k: True for k in PREFS}, "quiet": True}
    return {"configured": bool(token()), "bot": bot_username(), "linked": bool(chats), "chats": chats,
            "chat": first["name"], "linked_at": first["linked_at"], "prefs": first["prefs"], "quiet": first["quiet"],
            "kinds": [{"key": k, "group": g, "label": REPORT_LABELS.get(k, label.split(" · ")[0]) if k in REPORT_DEFAULTS else label} for k, g, label in KINDS if notification_enabled(k)],
            "groups": [{"key": k, "label": label} for k, label in GROUPS], "quiet_label": QUIET_LABEL}


@router.post("/link")
def make_link(u=Depends(current)):
    if not token():
        raise HTTPException(503, "Бот не настроен.")
    name = bot_username()
    if not name:
        raise HTTPException(502, "Telegram недоступен.")
    code = secrets.token_urlsafe(18)
    with db() as c:  # several people on one login may connect at once: older codes stay valid until they expire
        c.execute("DELETE FROM telegram_codes WHERE expires<?", (time.time(),))
        c.execute("INSERT INTO telegram_codes VALUES(?,?,?,?)", (code, u["tenant_id"], u["user_id"], time.time() + CODE_TTL))
    return {"url": f"https://t.me/{name}?start={code}", "bot": name, "expires_in": CODE_TTL}


@router.patch("/prefs")
def set_prefs(body: dict, chat: str | None = None, u=Depends(current)):
    link = link_of(u, chat)
    if not link:
        raise HTTPException(409, "Telegram не подключён.")
    unknown = [k for k in body if k not in PREFS and k not in DELIVERY_DEFAULTS and k != "schedules"]
    if unknown:
        raise HTTPException(422, "Неизвестный тип уведомления.")
    import re
    schedules = body.get("schedules", {})
    if not isinstance(schedules, dict) or any(k not in REPORT_DEFAULTS for k in schedules):
        raise HTTPException(422, "Неизвестное расписание отчёта.")
    for schedule in schedules.values():
        if not isinstance(schedule, dict) or set(schedule) != {"days", "time"}:
            raise HTTPException(422, "Укажите дни и время отчёта.")
        days = schedule["days"]
        if not isinstance(days, list) or not 1 <= len(days) <= 7 or any(type(d) is not int or not 0 <= d <= 6 for d in days) or len(set(days)) != len(days):
            raise HTTPException(422, "Выберите хотя бы один день недели без повторений.")
        if not isinstance(schedule["time"], str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", schedule["time"]):
            raise HTTPException(422, "Укажите время в формате ЧЧ:ММ.")
    for key, value in body.items():
        if key == "schedules":
            continue
        if key == "language":
            if value not in ("ru", "en", "uz"):
                raise HTTPException(422, "Выберите русский, английский или узбекский язык.")
        elif key in ("quiet_start", "quiet_end"):
            if not isinstance(value, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
                raise HTTPException(422, "Укажите время в формате ЧЧ:ММ.")
        elif type(value) is not bool:
            raise HTTPException(422, "Переключатель должен быть включён или выключен.")
    next_prefs = {**prefs_of(link), **body}
    if next_prefs["quiet_start"] == next_prefs["quiet_end"]:
        raise HTTPException(422, "Начало и конец тихих часов должны отличаться.")
    if body:
        with db() as c:
            save_prefs(c, u["tenant_id"], u["user_id"], link["chat_id"], body)
    return status(u)


@router.post("/test")
def test_message(chat: str | None = None, u=Depends(current)):
    link = link_of(u, chat)
    if not link:
        raise HTTPException(409, "Telegram не подключён.")
    if not send(link["chat_id"], "🔔 Тестовое уведомление Birla. Всё работает.\n\n" + today_text(u["tenant_id"])):
        raise HTTPException(502, "Не удалось отправить сообщение.")
    return {"ok": True}


@router.delete("")
def unlink(chat: str | None = None, u=Depends(current)):
    """Disconnect one Telegram chat (or, with no chat named, every chat of this login)."""
    links = [l for l in links_of(u) if chat is None or str(l["chat_id"]) == str(chat)]
    with db() as c:
        for link in links:
            c.execute("DELETE FROM telegram_links WHERE tenant_id=? AND user_id=? AND chat_id=?", (u["tenant_id"], u["user_id"], link["chat_id"]))
            c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)", (u["tenant_id"], u["email"], "Telegram отключён", stamp()))
    for link in links:
        send(link["chat_id"], "Уведомления Birla отключены.")
    return status(u)
