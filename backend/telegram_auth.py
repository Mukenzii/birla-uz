"""Sign-in with the Birla Telegram bot. The browser can show a QR or open Telegram.

1. The browser requests a login link: the server makes a request, sets a private cookie that only
   this browser holds, and returns a t.me link (?start=login_<nonce>) that opens the bot.
2. In the bot:
   - a Telegram user without a confirmed phone taps «Поделиться номером» (Telegram only lets a user share
     their own contact, and we also check contact.user_id == sender), which confirms the account;
   - a new phone is asked for the business name and gets an account;
   - a known account sees the device and taps «✅ Войти» (or «Отмена»).
3. The browser polls with its cookie; once the request is approved it gets a session.

Knowing the t.me link is not enough to get a session: the poll needs the browser's cookie.
Every new session is announced in Telegram with an «Это не я» button that ends it.
"""
import secrets
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from . import telegram_bot as bot
from .analytics import stamp
from .db import db
from .security import SESSION_COOKIE, digest, rate_limit

router = APIRouter(prefix="/api/auth/telegram")

REQUEST_TTL = 300        # the button's request lives 5 minutes
SESSION_DAYS = 7
LOGIN_PREFIX = "login_"
COOKIE = "birla_login"
SHARE_BUTTON = "📱 Поделиться номером"
SHARE_KEYBOARD = {"keyboard": [[{"text": SHARE_BUTTON, "request_contact": True}]],
                  "resize_keyboard": True, "one_time_keyboard": True}


def phone_of(value):
    """+998 90 123-45-67, 998901234567 or 901234567 -> +998901234567. None if it is not a phone number."""
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    if len(digits) == 9:          # local Uzbek number without the country code
        digits = "998" + digits
    return "+" + digits if 10 <= len(digits) <= 15 else None


def agent_of(request):
    ua = request.headers.get("user-agent", "")
    browser = next((b for k, b in (("Edg/", "Edge"), ("OPR/", "Opera"), ("YaBrowser", "Яндекс"), ("Chrome/", "Chrome"),
                                   ("Firefox/", "Firefox"), ("Safari/", "Safari")) if k in ua), "Браузер")
    system = next((s for k, s in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Mac OS", "macOS"),
                                  ("Windows", "Windows"), ("Linux", "Linux")) if k in ua), "")
    return f"{browser} · {system}" if system else browser


def sender_name(sender):
    return (" ".join(x for x in (sender.get("first_name"), sender.get("last_name")) if x)
            or sender.get("username") or "Владелец")[:100]


def open_session(response, request, user_id, tenant_id, chat_id=None):
    token, sid = secrets.token_urlsafe(32), secrets.token_hex(8)
    agent = agent_of(request)
    with db() as c:
        c.execute("INSERT INTO sessions(token,user_id,tenant_id,expires,sid,created,agent) VALUES(?,?,?,?,?,?,?)",
                  (digest(token), user_id, tenant_id, time.time() + 86400 * SESSION_DAYS, sid, time.time(), agent))
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) SELECT ?,email,'Вход через Telegram',? FROM users WHERE id=?",
                  (tenant_id, stamp(), user_id))
    response.set_cookie(SESSION_COOKIE, token, httponly=True, samesite="lax", max_age=86400 * SESSION_DAYS, path="/",
                        secure=request.url.scheme == "https")
    if chat_id:
        bot.run_safely(announce, chat_id, sid, agent)
    return sid


def announce(chat_id, sid, agent):
    bot.call("sendMessage", chat_id=chat_id, parse_mode="HTML",
             text=f"✅ Вы вошли в Birla\n{bot.esc(agent)} · {time.strftime('%d.%m %H:%M')}",
             reply_markup={"inline_keyboard": [[{"text": "Это не я — завершить сеанс", "callback_data": f"end:{sid}"}]]})


def chat_for_user(c, user_id):
    row = c.execute("SELECT a.chat_id FROM users u JOIN telegram_accounts a ON a.phone=u.phone WHERE u.id=?", (user_id,)).fetchone()
    if row:
        return row[0]
    row = c.execute("SELECT chat_id FROM telegram_links WHERE user_id=? ORDER BY linked_at DESC LIMIT 1", (user_id,)).fetchone()
    return row[0] if row else None


# ------------------------------------------------------------------ browser API
class Start(BaseModel):
    referral: str | None = Field(default=None, max_length=64)
    invite: str | None = Field(default=None, max_length=200)


class Poll(BaseModel):
    nonce: str = Field(min_length=8, max_length=64)


@router.post("/start")
def start(a: Start, request: Request, response: Response):
    # Reloading the page must not rotate the browser cookie or consume a fresh
    # attempt. Only an unscanned link with the same invite/referral can be reused.
    previous = request.cookies.get(COOKIE)
    pending = None
    if previous:
        with db() as c:
            pending = c.execute("""
                SELECT r.nonce, r.expires FROM login_requests r
                LEFT JOIN referral_codes f ON f.user_id=r.referrer_id
                WHERE r.browser=? AND r.state='new' AND r.expires>?
                  AND r.invite_token IS ? AND f.code IS ?
                  AND (r.invite_token IS NULL OR EXISTS (
                    SELECT 1 FROM invites WHERE token=r.invite_token AND used=0 AND expires>?
                  ))
            """, (digest(previous), time.time(), digest(a.invite) if a.invite else None,
                  None if a.invite else a.referral or None, time.time())).fetchone()
    if not pending:
        rate_limit(request.client.host)
    if not bot.token():
        raise HTTPException(503, "Telegram-бот не настроен.")
    name = bot.bot_username()
    if not name:
        raise HTTPException(503, "Telegram недоступен. Попробуйте позже.")
    if pending:
        nonce = pending["nonce"]
        return {"nonce": nonce, "bot_url": f"https://t.me/{name}?start={LOGIN_PREFIX}{nonce}",
                "expires_in": max(0, int(pending["expires"] - time.time()))}
    nonce, secret = secrets.token_urlsafe(12), secrets.token_urlsafe(24)
    with db() as c:
        invite_hash = digest(a.invite) if a.invite else None
        if invite_hash and not c.execute("SELECT 1 FROM invites WHERE token=? AND telegram_phone IS NOT NULL AND used=0 AND expires>?",
                                         (invite_hash, time.time())).fetchone():
            raise HTTPException(403, "Приглашение недействительно или срок действия истёк. Попросите новую ссылку.")
        referrer = None
        if a.referral and not invite_hash:
            referrer = c.execute("SELECT user_id FROM referral_codes WHERE code=?", (a.referral,)).fetchone()
            if not referrer:
                raise HTTPException(400, "Реферальная ссылка недействительна.")
        c.execute("DELETE FROM login_requests WHERE expires<?", (time.time(),))
        c.execute("INSERT INTO login_requests(nonce,browser,agent,expires,ip,invite_token,referrer_id) VALUES(?,?,?,?,?,?,?)",
                  (nonce, digest(secret), agent_of(request), time.time() + REQUEST_TTL, request.client.host, invite_hash, referrer[0] if referrer else None))
    response.set_cookie(COOKIE, secret, httponly=True, samesite="lax", max_age=REQUEST_TTL, path="/api/auth/telegram",
                        secure=request.url.scheme == "https")
    return {"nonce": nonce, "bot_url": f"https://t.me/{name}?start={LOGIN_PREFIX}{nonce}", "expires_in": REQUEST_TTL}


@router.post("/poll")
def poll(a: Poll, request: Request, response: Response):
    with db() as c:
        row = c.execute("SELECT * FROM login_requests WHERE nonce=?", (a.nonce,)).fetchone()
        if not row or row["browser"] != digest(request.cookies.get(COOKIE, "")):
            raise HTTPException(404, "Вход не найден. Нажмите «Войти через Telegram» ещё раз.")
        if row["state"] == "cancelled":
            c.execute("DELETE FROM login_requests WHERE nonce=?", (a.nonce,))
            return {"status": "cancelled"}
        if row["expires"] < time.time():
            c.execute("DELETE FROM login_requests WHERE nonce=?", (a.nonce,))
            return {"status": "expired"}
        if row["state"] != "approved":
            return {"status": "waiting"}
        # Only one poll can take the approval, even if two arrive at once.
        if not c.execute("DELETE FROM login_requests WHERE nonce=? AND state='approved'", (a.nonce,)).rowcount:
            return {"status": "waiting"}
        user_id = row["user_id"]
        if row["invite_token"]:
            invitation = c.execute("""SELECT i.* FROM invites i JOIN telegram_accounts a ON a.phone=i.telegram_phone
                                      WHERE i.token=? AND i.used=0 AND i.expires>? AND a.tg_user_id=?""",
                                   (row["invite_token"], time.time(), row["tg_user_id"])).fetchone()
            if not invitation or not c.execute("UPDATE invites SET used=1 WHERE token=? AND used=0 AND expires>?",
                                                (row["invite_token"], time.time())).rowcount:
                raise HTTPException(403, "Приглашение недействительно или предназначено для другого номера Telegram.")
            # The claimed approval and invitation roll back if the plan changed during login.
            from .subscriptions import require_seat
            require_seat(c, invitation["tenant_id"], accepting=True)
            user = c.execute("SELECT id FROM users WHERE phone=?", (invitation["telegram_phone"],)).fetchone()
            if user:
                user_id = user[0]
            else:
                user_id = secrets.token_hex(16)
                profile = c.execute("SELECT name FROM telegram_accounts WHERE tg_user_id=?", (row["tg_user_id"],)).fetchone()
                c.execute("INSERT INTO users(id,email,password,name,phone) VALUES(?,?,?,?,?)",
                          (user_id, invitation["telegram_phone"], "", profile[0] or "Участник", invitation["telegram_phone"]))
            c.execute("INSERT OR IGNORE INTO members VALUES(?,?,?)", (invitation["tenant_id"], user_id, invitation["role"]))
            tenant = (invitation["tenant_id"],)
        else:
            tenant = c.execute("SELECT tenant_id FROM members WHERE user_id=? ORDER BY rowid LIMIT 1", (row["user_id"],)).fetchone()
    if not tenant:
        raise HTTPException(403, "У аккаунта нет рабочего пространства.")
    response.delete_cookie(COOKIE, path="/api/auth/telegram")
    open_session(response, request, user_id, tenant[0], row["chat_id"])
    return {"status": "ok", "invited": bool(row["invite_token"])}


# ------------------------------------------------------------------ bot side
def pending(c, chat_id, states):
    marks = ",".join("?" * len(states))
    return c.execute(f"SELECT * FROM login_requests WHERE chat_id=? AND state IN ({marks}) AND expires>? ORDER BY expires DESC LIMIT 1",
                     (chat_id, *states, time.time())).fetchone()


def next_step(c, req, tg_user_id):
    """After the phone is known: confirm for an existing account, or ask the business name for a new one."""
    acc = c.execute("SELECT phone FROM telegram_accounts WHERE tg_user_id=?", (tg_user_id,)).fetchone()
    if not acc:
        c.execute("UPDATE login_requests SET state='contact' WHERE nonce=?", (req["nonce"],))
        return "contact"
    invitation = None
    if req["invite_token"]:
        invitation = c.execute("SELECT * FROM invites WHERE token=? AND used=0 AND expires>? AND telegram_phone=?",
                               (req["invite_token"], time.time(), acc[0])).fetchone()
        if not invitation:
            c.execute("UPDATE login_requests SET state='cancelled' WHERE nonce=?", (req["nonce"],))
            return "invalid_invite"
    user = c.execute("SELECT id FROM users WHERE phone=?", (acc[0],)).fetchone()
    if not user and not invitation:
        c.execute("UPDATE login_requests SET state='company' WHERE nonce=?", (req["nonce"],))
        return "company"
    c.execute("UPDATE login_requests SET state='confirm',user_id=? WHERE nonce=?", (user[0] if user else None, req["nonce"]))
    return "confirm"


def say_step(chat_id, step, req, keyboard=None):
    if step == "invalid_invite":
        return bot.send(chat_id, "Приглашение истекло, отозвано или создано для другого номера Telegram. Попросите отправителя проверить номер и создать новую ссылку.")
    if step == "contact":
        return bot.call("sendMessage", chat_id=chat_id, reply_markup=SHARE_KEYBOARD,
                        text="Вход в Birla. Подтвердите номер телефона — нажмите кнопку ниже.")
    if step == "company":
        return bot.call("sendMessage", chat_id=chat_id, reply_markup=keyboard or {"remove_keyboard": True},
                        text="Номер подтверждён. Создаём аккаунт Birla.\n\nНапишите название вашего бизнеса или магазина.")
    return bot.call("sendMessage", chat_id=chat_id, parse_mode="HTML",
                    text=f"🔐 <b>Вход в Birla</b>\n{bot.esc(req['agent'] or 'Браузер')} · {time.strftime('%H:%M')}\n\n"
                         "Нажимайте «Войти», только если вы сами начали вход на сайте.",
                    reply_markup={"inline_keyboard": [[{"text": "✅ Войти", "callback_data": f"ok:{req['nonce']}"},
                                                       {"text": "Отмена", "callback_data": f"no:{req['nonce']}"}]]})


def bot_start(chat, sender, nonce):
    with db() as c:
        req = c.execute("SELECT * FROM login_requests WHERE nonce=? AND state='new' AND expires>?", (nonce, time.time())).fetchone()
        if req:
            c.execute("UPDATE login_requests SET chat_id=?,tg_user_id=? WHERE nonce=?", (chat["id"], sender.get("id"), nonce))
            step = next_step(c, req, sender.get("id"))
    if not req:
        return bot.send(chat["id"], "Ссылка для входа устарела. Нажмите «Войти через Telegram» на сайте ещё раз.")
    say_step(chat["id"], step, req)


def bot_contact(chat, sender, contact):
    if not sender.get("id") or contact.get("user_id") != sender.get("id"):
        return bot.call("sendMessage", chat_id=chat["id"], reply_markup=SHARE_KEYBOARD,
                        text="Отправьте свой номер кнопкой ниже, а не чужой контакт.")
    phone = phone_of(contact.get("phone_number"))
    if not phone:
        return bot.send(chat["id"], "Не удалось прочитать номер телефона.")
    with db() as c:
        c.execute("DELETE FROM telegram_accounts WHERE tg_user_id=? AND phone!=?", (sender["id"], phone))
        c.execute("""INSERT INTO telegram_accounts(phone,tg_user_id,chat_id,name,verified_at) VALUES(?,?,?,?,?)
                     ON CONFLICT(phone) DO UPDATE SET tg_user_id=excluded.tg_user_id,chat_id=excluded.chat_id,
                     name=excluded.name,verified_at=excluded.verified_at""", (phone, sender["id"], chat["id"], sender_name(sender), stamp()))
        # An account made before Telegram sign-in, whose notifications already go to this chat, takes this number.
        if not c.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            c.execute("""UPDATE users SET phone=? WHERE id=(SELECT u.id FROM users u JOIN telegram_links l ON l.user_id=u.id
                         WHERE l.chat_id=? AND u.phone IS NULL ORDER BY l.linked_at DESC LIMIT 1)""", (phone, chat["id"]))
        linked = bool(c.execute("SELECT 1 FROM telegram_links WHERE chat_id=?", (chat["id"],)).fetchone())
        req = pending(c, chat["id"], ("contact",))
        step = next_step(c, req, sender["id"]) if req else None
    keyboard = bot.KEYBOARD if linked else {"remove_keyboard": True}
    if not req:
        return bot.call("sendMessage", chat_id=chat["id"], reply_markup=keyboard,
                        text="✅ Номер подтверждён. Чтобы войти, нажмите «Войти через Telegram» на сайте Birla.")
    if step == "confirm":  # drop the share button before showing the inline one
        bot.call("sendMessage", chat_id=chat["id"], reply_markup=keyboard, text="✅ Номер подтверждён.")
    say_step(chat["id"], step, req, keyboard)


def bot_text(chat, sender, text):
    """A business name for a new account. Returns False if this chat is not creating an account."""
    if text.startswith("/"):
        return False
    with db() as c:
        req = pending(c, chat["id"], ("company",))
        acc = c.execute("SELECT phone,name FROM telegram_accounts WHERE tg_user_id=?", (sender.get("id"),)).fetchone()
        company = " ".join(text.split())[:100]
        if not req or not acc or not company:
            return False
        user = c.execute("SELECT id FROM users WHERE phone=?", (acc["phone"],)).fetchone()
        if user:
            user = user[0]
        else:
            user, tenant = secrets.token_hex(16), secrets.token_hex(16)
            # email keeps its NOT NULL/UNIQUE column for older code paths; for Telegram accounts it holds the phone.
            c.execute("INSERT INTO users(id,email,password,name,phone) VALUES(?,?,?,?,?)",
                      (user, acc["phone"], "", acc["name"] or sender_name(sender), acc["phone"]))
            c.execute("INSERT INTO tenants VALUES(?,?,?)", (tenant, company, stamp()))
            c.execute("INSERT INTO members VALUES(?,?,'owner')", (tenant, user))
            c.execute("INSERT OR IGNORE INTO telegram_links(tenant_id,user_id,chat_id,chat_name,linked_at) VALUES(?,?,?,?,?)",
                      (tenant, user, chat["id"], acc["name"], stamp()))
            from .subscriptions import TRIAL_SECONDS
            now = time.time()
            c.execute("INSERT INTO subscription_trials VALUES(?,?,?)", (user, now, now + TRIAL_SECONDS))
            if req["referrer_id"] and req["tg_user_id"] == sender.get("id"):
                c.execute("INSERT INTO referrals(user_id,referrer_id,registered_at) VALUES(?,?,?)",
                          (user, req["referrer_id"], stamp()))
        c.execute("UPDATE login_requests SET state='approved',user_id=? WHERE nonce=?", (user, req["nonce"]))
    bot.send(chat["id"], f"✅ Аккаунт <b>{bot.esc(company)}</b> создан. Вернитесь в браузер — вход выполнится сам.", keyboard=True)
    return True


def bot_callback(query):
    data = query.get("data") or ""
    message = query.get("message") or {}
    chat_id = (message.get("chat") or {}).get("id")
    kind, _, key = data.partition(":")
    answer, note = "Устарело.", None
    if chat_id and kind == "end":
        with db() as c:
            row = c.execute("SELECT user_id,tenant_id FROM sessions WHERE sid=?", (key[:40],)).fetchone()
            if row and chat_for_user(c, row["user_id"]) == chat_id:
                c.execute("DELETE FROM sessions WHERE sid=?", (key[:40],))
                c.execute("INSERT INTO audit(tenant_id,actor,action,at) SELECT ?,email,'Сеанс завершён из Telegram',? FROM users WHERE id=?",
                          (row["tenant_id"], stamp(), row["user_id"]))
                answer, note = "Сеанс завершён.", "❌ Сеанс завершён."
            else:
                answer = "Сеанс уже завершён."
    elif chat_id and kind in ("ok", "no"):
        with db() as c:
            row = c.execute("SELECT nonce FROM login_requests WHERE nonce=? AND chat_id=? AND state='confirm' AND expires>?",
                            (key[:64], chat_id, time.time())).fetchone()
            if row:
                c.execute("UPDATE login_requests SET state=? WHERE nonce=?", ("approved" if kind == "ok" else "cancelled", row[0]))
                answer, note = (("Вход подтверждён.", "✅ Вход подтверждён. Вернитесь в браузер.") if kind == "ok"
                                else ("Вход отменён.", "Вход отменён."))
    if chat_id and message.get("message_id"):
        if note:
            bot.call("editMessageText", chat_id=chat_id, message_id=message["message_id"], text=note)
        else:
            bot.call("editMessageReplyMarkup", chat_id=chat_id, message_id=message["message_id"], reply_markup={"inline_keyboard": []})
    bot.call("answerCallbackQuery", callback_query_id=query.get("id"), text=answer)
