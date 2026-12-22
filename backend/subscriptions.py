"""User-level subscriptions, workspace access and referrals."""
import hashlib
import json
import logging
import os
import re
import secrets
import time
from urllib.parse import quote, urlsplit

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import admin_api, notification_locale as nl, telegram_bot as bot
from .analytics import stamp
from .db import db
from .security import authenticated, current
from .telegram_auth import phone_of

TRIAL_DAYS = 7
TRIAL_SECONDS = TRIAL_DAYS * 86400

router = APIRouter()
log = logging.getLogger("uvicorn.error")


def public_base():
    value = os.getenv("BIRLA_PUBLIC_URL", "").strip().rstrip("/")
    parsed = urlsplit(value)
    if parsed.scheme in ("http", "https") and parsed.hostname and not (
            parsed.username or parsed.password or parsed.query or parsed.fragment):
        return value
    return ""


def referral_code(c, user_id):
    c.execute("INSERT INTO referral_codes VALUES(?,?,?) ON CONFLICT(user_id) DO NOTHING",
              (user_id, secrets.token_urlsafe(16), stamp()))
    return c.execute("SELECT code FROM referral_codes WHERE user_id=?", (user_id,)).fetchone()[0]


def telegram_user(c, chat):
    return c.execute("""SELECT u.id,u.email,u.name,a.chat_id FROM users u
        JOIN telegram_accounts a ON u.phone=a.phone WHERE a.tg_user_id=? AND a.chat_id=?""",
                     (chat, chat)).fetchone()


def bot_command(message, command):
    chat = message["chat"]["id"]
    if chat <= 0 or chat != (message.get("from") or {}).get("id"):
        return
    with db() as c:
        user = telegram_user(c, chat)
        if not user:
            return bot.send(chat, "Сначала войдите в Birla через Telegram.")
        base = public_base()
        if command == "/admin":
            if not admin_api.is_platform_admin(user):
                return bot.send(chat, "Доступ к админке разрешён только владельцу платформы.")
            title = "Администрирование"
            url = base + "/admin/subscriptions"
        elif enforcement_enabled() and not any(
                linked_access(c, row[0], user["id"]) for row in c.execute(
                    "SELECT tenant_id FROM members WHERE user_id=?", (user["id"],))):
            title = "Требуется активная подписка."
            url = base + "/subscriptions"
        else:
            title = "Ваша реферальная ссылка"
            url = base + "/?ref=" + referral_code(c, user["id"])
    if not base:
        return bot.send(chat, "Откройте настройки Birla в браузере.")
    return bot.send(chat, f"<b>{nl.message(title)}</b>\n{bot.esc(url)}", localize=False)


@router.post("/api/birla/referrals")
def create_link(user=Depends(current)):
    with db() as c:
        return {"code": referral_code(c, user["user_id"]), "base": public_base()}


def assignment_end(start, plan, months):
    if months is not None and (plan == "trial" or months not in (1, 3, 6, 12)):
        raise HTTPException(422, "Проверьте параметры подписки.")
    return start + TRIAL_SECONDS if plan == "trial" else month_after(start, months or 1)


class ManualUser(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    workspace: str = Field(default="", max_length=100)
    phone: str = Field(min_length=1, max_length=32)
    plan: str
    months: int | None = Field(default=None, strict=True)
    model_config = ConfigDict(extra="forbid")


@router.post("/api/admin/users", status_code=201)
def create_user(body: ManualUser, admin=Depends(admin_api.require_admin)):
    """Provision an independent seller. Only Telegram can verify the login number."""
    name = " ".join(body.name.split())
    workspace = " ".join(body.workspace.split()) or name
    if not name:
        raise HTTPException(422, "Введите имя пользователя.")
    if body.plan not in PLANS and body.plan != "trial":
        raise HTTPException(422, "Выберите тариф.")
    raw = re.sub(r"[ ()-]", "", body.phone.strip())
    phone = phone_of(raw)
    if (not re.fullmatch(r"[0-9]{9}|[+]?[1-9][0-9]{9,14}", raw) or not phone
            or (phone.startswith("+998") and len(phone) != 13)):
        raise HTTPException(422, "Введите номер Telegram с кодом страны, например +998901234567.")
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if (admin_api.is_platform_admin({"email": phone}) or
                c.execute("SELECT 1 FROM users WHERE phone=? OR email=?", (phone, phone)).fetchone()):
            raise HTTPException(409, "Этот номер уже занят. Проверьте список пользователей.")
        uid, tenant = secrets.token_hex(16), secrets.token_hex(16)
        now = time.time()
        until = assignment_end(now, body.plan, body.months)
        # Telegram accounts use the canonical phone in the legacy email column.
        c.execute("INSERT INTO users(id,email,password,name,phone) VALUES(?,?,'',?,?)",
                  (uid, phone, name, phone))
        c.execute("INSERT INTO tenants VALUES(?,?,?)", (tenant, workspace, stamp()))
        c.execute("INSERT INTO members VALUES(?,?,'owner')", (tenant, uid))
        if body.plan == "trial":
            c.execute("INSERT INTO subscription_trials VALUES(?,?,?)", (uid, now, until))
        else:
            c.execute("INSERT INTO subscription_grants VALUES(?,?,?,?,?)",
                      (uid, admin["user_id"], body.plan, now, until))
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (tenant, admin["email"], "admin.user.created." + body.plan, stamp()))
    return {"id": uid, "phone": phone, "name": name, "plan": body.plan, "valid_until": until}


def coverage(c, uid, now):
    """Apply edits to terms, without changing the orders that funded them.

    Terms are contiguous and start times never move. A cancellation masks each
    remaining term, so a subsequent purchase starts fresh and cannot revive it.
    """
    terms = {row["valid_from"]: dict(row) for row in c.execute(
        "SELECT plan,valid_from,valid_until FROM subscription_periods WHERE user_id=?", (uid,))}
    revision = 0
    for edit in c.execute("SELECT * FROM subscription_changes WHERE user_id=? ORDER BY id", (uid,)):
        revision = edit["id"]
        start = edit["valid_from"]
        if edit["action"] == "cancel":
            terms.pop(start, None)
        else:
            terms[start] = dict(plan=edit["plan"], valid_from=start, valid_until=edit["valid_until"])
    periods = [terms[start] for start in sorted(terms) if terms[start]["valid_until"] > now]
    current = next((p for p in periods if p["valid_from"] <= now), None)
    # Also invalidate an open dialog when a renewal is confirmed or a period rolls over.
    version = hashlib.sha256(json.dumps([uid, revision, current, periods]).encode()).hexdigest()
    return dict(plan=current["plan"] if current else None, periods=periods,
                valid_until=periods[-1]["valid_until"] if periods else None, version=version)


def enforcement_enabled():
    # Deployment policy is server-side. A client cannot opt out via the host or a query parameter.
    return os.getenv("BIRLA_ENV") == "production"


# Preserve pre-rollout stores without modifying seller records. A first term,
# even an admin assignment later cancelled, permanently ends this exception.
LEGACY_CUTOFF = "2026-12-21T07:45:35+00:00"


COWORKERS = {"standard": 2, "business": 5}
TEAM_FULL = "Лимит сотрудников исчерпан. Освободите место или измените тариф."


def billing_owner(c, tenant):
    # Role changes can create co-owners. Only the first remaining owner is
    # excluded from seat usage, so promoting a coworker cannot create a seat.
    return c.execute("""SELECT u.id,u.email FROM users u JOIN members m ON u.id=m.user_id
        WHERE m.tenant_id=? AND m.role='owner' ORDER BY m.rowid LIMIT 1""", (tenant,)).fetchone()


def workspace_terms(c, tenant, now):
    """Return the current access tier and end, or (None, None) for an inactive shop."""
    owner = billing_owner(c, tenant)
    if not owner:
        return None, None
    uid = owner["id"]
    state = coverage(c, uid, now)
    if state["plan"]:
        return state["plan"], state["valid_until"]
    legacy = c.execute("""SELECT 1 FROM tenants WHERE id=? AND julianday(created_at)<julianday(?)
        AND NOT EXISTS (SELECT 1 FROM subscription_periods WHERE user_id=?)
        AND NOT EXISTS (SELECT 1 FROM subscription_changes WHERE user_id=?)""",
        (tenant, LEGACY_CUTOFF, uid, uid)).fetchone()
    if legacy or admin_api.is_platform_admin(owner):
        return "legacy", None
    return None, None


def access_for(c, user):
    now = time.time()
    if not enforcement_enabled() or admin_api.is_platform_admin(user):
        return dict(allowed=True, valid_until=None, now=now)
    plan, until = workspace_terms(c, user["tenant_id"], now)
    return dict(allowed=bool(plan), valid_until=until, now=now)


def team_seat(c, user):
    if not enforcement_enabled():
        return False
    owner = billing_owner(c, user["tenant_id"])
    return not owner or owner["id"] != user["user_id"]


def team_capacity(c, tenant):
    if not enforcement_enabled():
        return None
    now = time.time()
    plan, _ = workspace_terms(c, tenant, now)
    if not plan:
        raise HTTPException(403, "Требуется активная подписка.")
    limit = COWORKERS.get(plan, COWORKERS["standard"])
    members = c.execute("SELECT COUNT(*) FROM members WHERE tenant_id=?", (tenant,)).fetchone()[0] - 1
    pending = c.execute("SELECT COUNT(*) FROM invites WHERE tenant_id=? AND used=0 AND expires>?",
                        (tenant, now)).fetchone()[0]
    return dict(limit=limit, members=members, pending=pending)


def require_seat(c, tenant, *, accepting=False):
    """Under the caller's write lock, reserve a new seat or redeem a reservation."""
    seats = team_capacity(c, tenant)
    if not seats:
        return
    used = seats["members"] + (0 if accepting else seats["pending"])
    if used >= seats["limit"]:
        raise HTTPException(409, TEAM_FULL)


def linked_access(c, tenant, uid):
    """Telegram chat links are not sessions and may outlive team membership."""
    if not enforcement_enabled():
        return True
    member = c.execute("""SELECT m.user_id,m.tenant_id,m.role,u.email FROM members m
                         JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? AND m.user_id=?""",
                       (tenant, uid)).fetchone()
    return bool(member and access_for(c, member)["allowed"])


@router.get("/api/birla/access")
def check_access(user=Depends(authenticated)):
    with db() as c:
        state = access_for(c, user)
        owner = billing_owner(c, user["tenant_id"])
        trial = None
        if owner and (not state["allowed"] or state["valid_until"]):
            terms = coverage(c, owner["id"], state["now"] if state["allowed"] else 0)["periods"]
            if terms and terms[-1]["plan"] == "trial":
                trial = terms[-1]["valid_until"]
        return {**state, "enforced": enforcement_enabled(), "trial_until": trial, "trial_days": TRIAL_DAYS,
                "can_manage": not team_seat(c, user)}


class SubscriptionEdit(BaseModel):
    action: str
    version: str = Field(min_length=1, max_length=64)
    plan: str | None = None
    days: int | None = Field(default=None, strict=True, ge=1, le=3650)
    months: int | None = Field(default=None, strict=True, ge=1, le=120)
    confirmed: bool = Field(default=False, strict=True)
    model_config = ConfigDict(extra="forbid")


@router.post("/api/admin/users/{uid}/subscription")
def edit_subscription(uid: str, body: SubscriptionEdit, admin=Depends(admin_api.require_admin)):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        member = c.execute("SELECT tenant_id FROM members WHERE user_id=? ORDER BY rowid LIMIT 1", (uid,)).fetchone()
        if not member:
            raise HTTPException(404, "Пользователь не найден.")
        now = time.time()
        state = coverage(c, uid, now)
        if state["version"] != body.version:
            raise HTTPException(409, "Подписка изменилась. Обновите список пользователей.")
        periods = state["periods"]
        action = body.action
        if action == "change":
            if body.plan not in (*PLANS, "trial") or body.plan == state["plan"] or body.days:
                raise HTTPException(422, "Выберите другой тариф.")
            if state["plan"]:
                if body.months is not None:
                    raise HTTPException(422, "Проверьте параметры подписки.")
                period = periods[0]
                updates = [(period["valid_from"], body.plan, period["valid_until"])]
            elif not periods:
                action = "assign"
                updates = [(now, body.plan, assignment_end(now, body.plan, body.months))]
            else:
                raise HTTPException(409, "Подписка изменилась. Обновите список пользователей.")
        elif action == "extend" and periods and not body.plan and bool(body.days) != bool(body.months):
            last = periods[-1]
            end = (last["valid_until"] + body.days*86400 if body.days
                   else month_after(last["valid_until"], body.months))
            updates = [(last["valid_from"], last["plan"], end)]
        elif action == "cancel" and periods and body.confirmed and not (body.plan or body.days or body.months):
            updates = [(period["valid_from"], None, None) for period in periods]
        else:
            raise HTTPException(422, "Проверьте параметры подписки.")
        c.executemany("""INSERT INTO subscription_changes
            (user_id,actor_id,action,changed_at,valid_from,plan,valid_until) VALUES(?,?,?,?,?,?,?)""",
            [(uid, admin["user_id"], action, now, *update) for update in updates])
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (member["tenant_id"], admin["email"], "admin.subscription." + action, stamp()))
        return coverage(c, uid, now)


@router.get("/api/admin/users")
def users(q: str = "", page: int = 1, admin=Depends(admin_api.require_admin)):
    # Explicit projection. Session IDs, secrets and stored credentials never leave the server.
    where = """ FROM users u LEFT JOIN telegram_accounts a ON a.phone=u.phone
        LEFT JOIN referrals r ON r.user_id=u.id LEFT JOIN users f ON f.id=r.referrer_id
        LEFT JOIN referral_codes rc ON rc.user_id=u.id
        WHERE instr(casefold(u.name||' '||u.email||' '||coalesce(u.phone,'')||' '||
        coalesce(a.name,'')||' '||coalesce(rc.code,'')||' '||u.id),?) > 0"""
    query = q.strip()[:150].casefold()
    with db() as c:
        c.create_function('casefold', 1, str.casefold)
        total = c.execute("SELECT COUNT(*)" + where, (query,)).fetchone()[0]
        page = min(max(page, 1), max(1, (total+19)//20))
        now = time.time()
        rows = [dict(row) for row in c.execute("""SELECT u.id,u.name,u.email,u.phone,a.name telegram,
            a.verified_at,a.tg_user_id,rc.code,r.registered_at,f.name referrer,f.email referrer_login,
            (SELECT COUNT(*) FROM referrals WHERE referrer_id=u.id) invited,
            (SELECT COUNT(DISTINCT user_id) FROM subscription_orders WHERE referrer_id=u.id AND state='paid') converted,
            (SELECT COUNT(*) FROM sessions WHERE user_id=u.id AND expires>?) sessions,
            (SELECT MAX(created) FROM sessions WHERE user_id=u.id) last_login,
            (SELECT COUNT(*) FROM subscription_orders WHERE user_id=u.id AND state='paid') payments
            """ + where + " ORDER BY u.rowid DESC LIMIT 20 OFFSET ?", (now, query, (page-1)*20))]
        for row in rows:
            row.update(coverage(c, row["id"], now))
            row["workspaces"] = [dict(w) for w in c.execute("""SELECT t.id,t.name,m.role,t.created_at
                FROM members m JOIN tenants t ON t.id=m.tenant_id WHERE user_id=? ORDER BY t.name""", (row["id"],))]
    return {"items": rows, "total": total, "page": page}


def admin_chats(c):
    return [row["chat_id"] for row in c.execute("""SELECT u.email,a.chat_id FROM users u
        JOIN telegram_accounts a ON a.phone=u.phone WHERE a.chat_id=a.tg_user_id AND a.chat_id>0""")
            if admin_api.is_platform_admin(row)]


def queue_notice(c, order_id):
    for chat in admin_chats(c):
        c.execute("INSERT OR IGNORE INTO subscription_notices(order_id,chat_id) VALUES(?,?)", (order_id, chat))


def deliver_notices():
    """Claim pending receipts before network I/O, independently of report schedules."""
    if not bot.token():
        return
    now = time.time()
    with db() as c:
        pending = c.execute("""SELECT n.*,o.amount,o.currency,w.buyer_id IS NOT NULL earned,u.name buyer,f.name referrer
            FROM subscription_notices n JOIN subscription_orders o ON o.id=n.order_id
            JOIN users u ON u.id=o.user_id JOIN users f ON f.id=o.referrer_id
            LEFT JOIN referral_rewards w ON w.earned_order=o.id
            WHERE n.sent=0 AND n.next_try<=? AND o.state='paid' ORDER BY o.paid_at LIMIT 20""", (now,)).fetchall()
    for receipt in pending:
        chat, oid = receipt["chat_id"], receipt["order_id"]
        with db() as c:
            if chat not in admin_chats(c):
                c.execute("DELETE FROM subscription_notices WHERE order_id=? AND chat_id=?", (oid, chat))
                continue
            if not c.execute("""UPDATE subscription_notices SET attempts=attempts+1,next_try=?
                WHERE order_id=? AND chat_id=? AND sent=0 AND next_try<=?""", (now+180, oid, chat, now)).rowcount:
                continue
        prefs = bot.chat_prefs(chat) or {}
        lang = prefs.get("language", "ru")
        def label(key):
            return nl.message(key, lang)
        text = "\n".join([
            f"<b>{label('Оплата по реферальной ссылке')}</b>",
            f"{label('Покупатель')} · {bot.esc(receipt['buyer'])}",
            f"{label('Пригласил')} · {bot.esc(receipt['referrer'])}",
            f"{label('Оплачено')} · <b>{bot.money(receipt['amount'])} {receipt['currency']}</b>",
            label("За эту оплату пригласившему начислена скидка 10%." if receipt['earned'] else "Повторная оплата"),
            f"{label('Номер заказа')} · {oid}",
        ])
        ok = bot.send(chat, text, silent=bool(prefs.get('quiet') and bot.quiet_at(prefs)), localize=False)
        with db() as c:
            c.execute("""UPDATE subscription_notices SET sent=?,next_try=? WHERE order_id=? AND chat_id=?""",
                      (int(ok), time.time()+min(3600, 60*2**min(6,receipt['attempts'])), oid, chat))


def send_trial_expiry(chat, *, test=False):
    """Send to a verified private chat. A preview never changes billing or delivery state."""
    prefs = bot.chat_prefs(chat) or {}
    lang = prefs.get("language", "ru")
    def label(key):
        return nl.message(key, lang)

    title = label("Бесплатный пробный период закончился")
    body = label("Чтобы продолжить работу в Birla, выберите и оплатите подписку.")
    text = f"<b>{title}</b>\n\n{body}"
    if test:
        text = f"<i>{label('Тестовое уведомление')}</i>\n\n{text}"
    base = public_base()
    options = {}
    if base:
        button = {"text": label("Купить подписку"), "url": base + "/subscriptions"}
        options["reply_markup"] = {"inline_keyboard": [[button]]}
    return bot.call("sendMessage", chat_id=chat, text=text, parse_mode="HTML", _localized=True,
                    disable_notification=bool(prefs.get("quiet") and bot.quiet_at(prefs)), **options)


def deliver_trial_expiries():
    """Catch up after downtime. Look at the latest term including edits, even cancellations."""
    if not enforcement_enabled() or not bot.token():
        return
    now = time.time()
    with db() as c:
        # Edits supersede the original term at the same start. Any later
        # term (including a cancelled renewal) supersedes the old trial.
        rows = c.execute("""
            WITH history AS (
                SELECT user_id,valid_from,plan,valid_until,0 AS revision FROM subscription_periods
                UNION ALL
                SELECT user_id,valid_from,plan,valid_until,id FROM subscription_changes
            ), latest AS (
                SELECT *,row_number() OVER (
                    PARTITION BY user_id ORDER BY valid_from DESC,revision DESC
                ) AS priority FROM history
            )
            SELECT u.id,u.email,a.chat_id,t.valid_from,coalesce(n.attempts,0) AS attempts
            FROM latest t JOIN users u ON t.user_id=u.id
            JOIN telegram_accounts a ON a.phone=u.phone
            LEFT JOIN trial_expiry_notices n ON n.user_id=u.id AND n.valid_from=t.valid_from
            WHERE t.priority=1 AND t.plan='trial' AND t.valid_until<=?
              AND a.chat_id=a.tg_user_id AND a.chat_id>0
              AND (n.sent IS NULL OR (n.sent=0 AND n.next_try<=?))
              AND EXISTS (SELECT 1 FROM members m WHERE m.user_id=u.id AND m.role='owner'
                  AND m.rowid=(SELECT min(rowid) FROM members
                               WHERE tenant_id=m.tenant_id AND role='owner'))
            ORDER BY t.valid_until""", (now, now)).fetchall()
    for row in rows:
        if admin_api.is_platform_admin(row):
            continue
        uid, start = row["id"], row["valid_from"]
        with db() as c:
            c.execute("BEGIN IMMEDIATE")
            # Recheck before each claim. The seller could have paid or
            # re-linked Telegram while earlier messages were in flight.
            if coverage(c, uid, time.time())["periods"] or not c.execute("""
                SELECT 1 FROM telegram_accounts a JOIN users u ON u.phone=a.phone
                WHERE u.id=? AND a.chat_id=? AND a.tg_user_id=a.chat_id""",
                (uid, row["chat_id"])).fetchone():
                continue
            claimed = c.execute("""INSERT INTO trial_expiry_notices(user_id,valid_from,attempts,next_try)
                VALUES(?,?,1,?) ON CONFLICT(user_id,valid_from) DO UPDATE SET
                attempts=attempts+1,next_try=excluded.next_try WHERE sent=0 AND next_try<=?""",
                (uid, start, time.time()+180, now)).rowcount
        if not claimed:
            continue
        ok, _ = send_trial_expiry(row["chat_id"])
        delay = min(3600, 60 * 2**min(6, row["attempts"]))
        with db() as c:
            c.execute("""UPDATE trial_expiry_notices SET sent=?,next_try=?
                WHERE user_id=? AND valid_from=?""", (int(ok), time.time()+delay, uid, start))


def notice_worker(stop):
    while not stop.wait(45):
        for deliver in (deliver_notices, deliver_trial_expiries):
            try:
                deliver()
            except Exception:
                log.exception("Subscription notification worker failed")


# UZS, one calendar month. Quoted prices belong to the server, never the browser.
PLANS = {"standard": {"price": 250000, "stores": 3}, "business": {"price": 450000, "stores": 5}}
EXTRA = 50000
PERCENT = 10


def month_after(start, months=1):
    from calendar import monthrange
    from datetime import datetime
    from .analytics import TZ
    d = datetime.fromtimestamp(start, TZ)
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    m += 1
    return d.replace(year=y, month=m, day=min(d.day, monthrange(y, m)[1])).timestamp()


def rewards(c, uid):
    return c.execute("""SELECT COUNT(*) FROM referral_rewards
        WHERE owner_id=? AND redeemed_order IS NULL""", (uid,)).fetchone()[0]


def price(plan, extra, discounted):
    full = PLANS[plan]["price"] + extra * EXTRA
    discount = full * PERCENT // 100 if discounted else 0
    return full, discount, full - discount


def sales_contact():
    username = os.getenv("BIRLA_SALES_TELEGRAM", "").strip().lstrip("@")
    return username if re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{3,31}", username) else None


def telegram_drafts(order):
    """Only quote the persisted total and order number, never personal or session data."""
    contact = sales_contact()
    if not contact:
        return {}
    result = {}
    for lang in ("ru", "en", "uz"):
        plan = nl.message("Бизнес" if order["plan"] == "business" else "Стандарт", lang)
        stores = PLANS[order["plan"]]["stores"] + order["extra"]
        total = f"{order['amount']:,}" if lang == "en" else f"{order['amount']:,}".replace(",", " ")
        text = nl.message(
            "Здравствуйте! Хочу купить подписку Birla «{0}» на месяц. Магазинов — {1}. Итого — {2} UZS. Заявка №{3}.",
            lang,
        ).format(plan, stores, total, order["id"])
        result[lang] = f"https://t.me/{contact}?text={quote(text, safe='')}"
    return result


@router.get("/api/birla/plans")
def catalog():
    return {"plans": PLANS, "extra": EXTRA, "percent": PERCENT, "coworkers": COWORKERS}


@router.get("/api/birla/subscriptions")
def summary(user=Depends(authenticated)):
    uid = user["user_id"]
    with db() as c:
        code = c.execute("SELECT code FROM referral_codes WHERE user_id=?", (uid,)).fetchone()
        active = coverage(c, uid, time.time())["periods"]
        stats = c.execute("""SELECT COUNT(*) invited,COUNT(w.buyer_id) converted FROM referrals r
            LEFT JOIN referral_rewards w ON w.buyer_id=r.user_id WHERE r.referrer_id=?""", (uid,)).fetchone()
        orders = [dict(row) for row in c.execute("""SELECT id,plan,extra,list_price,amount,discount,state,
            created_at,paid_at,valid_from,valid_until FROM subscription_orders
            WHERE user_id=? AND state!='cancelled' ORDER BY created_at DESC,rowid DESC""", (uid,))]
        for order in orders:
            if order["state"] == "pending":
                order["drafts"] = telegram_drafts(order)
        paid_starts = {o["valid_from"] for o in orders if o["state"] == "paid"}
        for period in active:
            period["paid"] = period["valid_from"] in paid_starts
        grant = next((p for p in active if not p["paid"] and p["plan"] != "trial"), None)
        trial = next((p["valid_until"] for p in active if p["plan"] == "trial"), None)
        if not access_for(c, user)["allowed"]:
            code, stats = None, dict(invited=0, converted=0)
        return {**catalog(), "code": code[0] if code else None, "base": public_base(),
                "sales": sales_contact(), "available": rewards(c,uid), "orders": orders, **dict(stats),
                "periods": active, "grant": grant,
                "team_seat": team_seat(c, user),
                "trial_until": trial, "admin": admin_api.is_platform_admin(user)}


class Purchase(BaseModel):
    previous_order: str | None = Field(default=None, max_length=64)
    plan: str
    extra: int = Field(default=0, strict=True, ge=0, le=100)
    expected_amount: int = Field(strict=True, gt=0)

    model_config = ConfigDict(extra="forbid")


@router.post("/api/birla/subscriptions")
def request_order(body: Purchase, user=Depends(authenticated)):
    if body.plan not in PLANS:
        raise HTTPException(422, "Выберите тариф.")
    uid = user["user_id"]
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if team_seat(c, user):
            raise HTTPException(403, "Продлить подписку может владелец магазина.")
        pending = c.execute("SELECT id FROM subscription_orders WHERE user_id=? AND state='pending'", (uid,)).fetchone()
        if pending:
            raise HTTPException(409, "Заявка уже создана.")
        if "previous_order" in body.model_fields_set:
            last = c.execute("""SELECT id FROM subscription_orders WHERE user_id=? AND state!='cancelled'
                ORDER BY created_at DESC,rowid DESC LIMIT 1""", (uid,)).fetchone()
            if body.previous_order != (last[0] if last else None):
                raise HTTPException(409, "Сумма изменилась. Обновите страницу.")
        full, discount, amount = price(body.plan, body.extra, rewards(c, uid)>0)
        if body.expected_amount != amount:
            raise HTTPException(409, "Сумма изменилась. Обновите страницу.")
        ref = c.execute("SELECT referrer_id FROM referrals WHERE user_id=?", (uid,)).fetchone()
        oid = secrets.token_hex(8)
        c.execute("""INSERT INTO subscription_orders(id,user_id,tenant_id,referrer_id,plan,extra,list_price,
            discount,amount,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                  (oid,uid,user["tenant_id"],ref[0] if ref else None,body.plan,body.extra,full,discount,amount,time.time()))
        order = dict(c.execute("SELECT id,amount,plan,extra FROM subscription_orders WHERE id=?", (oid,)).fetchone())
    return {**order, "drafts": telegram_drafts(order)}


@router.delete("/api/birla/subscriptions/{oid}")
def withdraw(oid: str, user=Depends(authenticated)):
    with db() as c:
        if not c.execute("""UPDATE subscription_orders SET state='cancelled'
                WHERE id=? AND user_id=? AND state='pending'""",(oid,user["user_id"])).rowcount:
            raise HTTPException(409, "Заявка уже обработана.")
    return {"ok": True}


@router.get("/api/admin/subscriptions")
def admin_orders(page: int = 1, state: str = "", admin=Depends(admin_api.require_admin)):
    with db() as c:
        totals = c.execute("""SELECT COUNT(*) total,COUNT(*) FILTER(WHERE state='pending') pending,
            COUNT(*) FILTER(WHERE state='paid') paid,
            COUNT(*) FILTER(WHERE state='paid' AND referrer_id IS NOT NULL) referred,
            COALESCE(SUM(amount) FILTER(WHERE state='paid'),0) revenue FROM subscription_orders""").fetchone()
        where = " WHERE o.state=?" if state in ("pending","paid","cancelled") else ""
        args = (state,) if where else ()
        count = c.execute("SELECT COUNT(*) FROM subscription_orders o"+where,args).fetchone()[0]
        page = min(max(page,1),max(1,(count+19)//20))
        orders = [dict(row) for row in c.execute("""SELECT o.*,u.name,u.email,t.name workspace,
            f.name referrer,f.email referrer_login,w.buyer_id IS NOT NULL earned,
            (SELECT MAX(n.sent) FROM subscription_notices n WHERE n.order_id=o.id) notified
            FROM subscription_orders o JOIN users u ON u.id=o.user_id JOIN tenants t ON t.id=o.tenant_id
            LEFT JOIN users f ON f.id=o.referrer_id LEFT JOIN referral_rewards w ON w.earned_order=o.id"""
            +where+" ORDER BY (o.state='pending') DESC, o.created_at DESC LIMIT 20 OFFSET ?", (*args,(page-1)*20))]
        return {"items":orders, "page":page, "total":count, "counts":dict(totals), "admin_id":admin["user_id"]}


class Decision(BaseModel):
    paid: bool = Field(strict=True)
    payment_ref: str = Field(default="",max_length=100)
    amount: int | None = Field(default=None,strict=True)


@router.post("/api/admin/subscriptions/{oid}")
def decide(oid: str, body: Decision, background: BackgroundTasks, admin=Depends(admin_api.require_admin)):
    import sqlite3
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        order = c.execute("SELECT * FROM subscription_orders WHERE id=?", (oid,)).fetchone()
        if not order or order["state"] != "pending":
            raise HTTPException(409,"Заявка уже обработана.")
        uid = order["user_id"]
        if not body.paid:
            c.execute("UPDATE subscription_orders SET state='cancelled',reviewed_by=? WHERE id=?", (admin["user_id"],oid))
        else:
            ref = body.payment_ref.strip().casefold()
            if uid == admin["user_id"]:
                raise HTTPException(403, "Нельзя подтвердить собственный платёж.")
            if body.amount != order["amount"] or len(ref)<4 or not ref.isprintable():
                raise HTTPException(422, "Проверьте сумму и номер платежа.")
            now = time.time()
            last = coverage(c, uid, now)["valid_until"]
            start = max(now, last or 0)
            try:
                c.execute("""UPDATE subscription_orders SET state='paid',paid_at=?,valid_from=?,valid_until=?,
                    payment_ref=?,reviewed_by=? WHERE id=?""", (now,start,month_after(start),ref,admin["user_id"],oid))
            except sqlite3.IntegrityError:
                raise HTTPException(409,"Этот платёж уже учтён.")
            if order["discount"]:
                used = c.execute("""UPDATE referral_rewards SET redeemed_order=? WHERE buyer_id=(
                    SELECT buyer_id FROM referral_rewards WHERE owner_id=? AND redeemed_order IS NULL ORDER BY rowid LIMIT 1)""",
                    (oid,uid))
                if not used.rowcount:
                    raise HTTPException(409,"Сумма изменилась. Обновите страницу.")
            if order["referrer_id"]:
                c.execute("""INSERT INTO referral_rewards(buyer_id,owner_id,earned_order) VALUES(?,?,?)
                    ON CONFLICT(buyer_id) DO NOTHING""",(uid,order["referrer_id"],oid))
                queue_notice(c,oid)
                background.add_task(deliver_notices)
        action = "subscription.paid" if body.paid else "subscription.cancelled"
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (order["tenant_id"],admin["email"],action,stamp()))
    return {"ok":True}
