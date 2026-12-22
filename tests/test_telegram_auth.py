"""«Войти через Telegram»: one button on the site, every step in the bot. Telegram is never reached."""
import pytest
from fastapi.testclient import TestClient

from backend import telegram_auth as auth
from backend import telegram_bot as bot
from backend.db import db
from backend.main import app
from conftest import register

ME = {"id": 501, "first_name": "Nodira"}
CHAT = {"id": 9001, "type": "private"}


@pytest.fixture
def tg(monkeypatch):
    sent = []

    def call(method, wait=15, **params):
        sent.append((method, params))
        return True, {}
    monkeypatch.setattr(bot, "call", call)
    monkeypatch.setattr(bot, "token", lambda: "test")
    monkeypatch.setattr(bot, "bot_username", lambda: "birla_test_bot")
    return sent


def press_button(client):
    r = client.post("/api/auth/telegram/start", json={})
    assert r.status_code == 200
    nonce = r.json()["nonce"]
    assert r.json()["bot_url"] == f"https://t.me/birla_test_bot?start=login_{nonce}"
    return nonce


def poll(client, nonce):
    return client.post("/api/auth/telegram/poll", json={"nonce": nonce}).json()["status"]


def msg(chat=CHAT, sender=ME, **kw):
    bot.handle({"message": {"chat": chat, "from": sender, **kw}})


def share(phone, sender=ME, chat=CHAT, owner=None):
    msg(chat, sender, contact={"phone_number": phone, "user_id": owner or sender["id"]})


def tap(data, chat=CHAT, qid="q"):
    bot.handle({"callback_query": {"id": qid, "data": data, "message": {"message_id": 7, "chat": chat}}})


def buttons(sent):
    for method, params in reversed(sent):
        rows = (params.get("reply_markup") or {}).get("inline_keyboard")
        if method == "sendMessage" and rows:
            return [b["callback_data"] for b in rows[0]]
    return []


def test_phone_numbers():
    assert auth.phone_of("+998 90 123-45-67") == auth.phone_of("901234567") == "+998901234567"
    assert auth.phone_of("12345") is None and auth.phone_of("") is None


def test_new_user_does_everything_in_the_bot(client, tg):
    nonce = press_button(client)
    assert poll(client, nonce) == "waiting"
    msg(text=f"/start login_{nonce}")
    assert tg[-1][1]["reply_markup"]["keyboard"][0][0]["request_contact"] is True      # 1. share phone
    share("998901234567", owner=777)
    assert "чужой" in tg[-1][1]["text"]                                                  # someone else's contact
    share("+998 90 123 45 67")
    assert "название" in tg[-1][1]["text"]                                               # 2. business name
    assert poll(client, nonce) == "waiting"
    msg(text="Falaq   Nashr")
    assert "создан" in tg[-1][1]["text"]
    assert poll(client, nonce) == "ok"                                                   # 3. browser is in
    me = client.get("/api/me").json()
    assert me["name"] == "Nodira" and me["tenant_name"] == "Falaq Nashr"
    assert client.get("/api/birla/account").json()["user"]["phone"] == "+998901234567"
    with db() as c:
        assert c.execute("SELECT chat_id FROM telegram_links WHERE user_id=?", (me["user_id"],)).fetchone()[0] == CHAT["id"]
        assert c.execute("SELECT COUNT(*) FROM login_requests").fetchone()[0] == 0
    assert buttons(tg)[0].startswith("end:")                                              # «Это не я» alert


def test_known_user_just_taps_войти(client, tg):
    share("+998901112233")
    first = press_button(client)
    msg(text=f"/start login_{first}")
    msg(text="Shop")
    assert poll(client, first) == "ok"

    browser = TestClient(app, headers={"X-Birla-Request": "1"})
    nonce = press_button(browser)
    msg(text=f"/start login_{nonce}")
    assert buttons(tg) == [f"ok:{nonce}", f"no:{nonce}"]                                  # no phone, no name again
    assert poll(browser, nonce) == "waiting"
    tap(f"ok:{nonce}", chat={"id": 1234})                                                 # another chat cannot approve
    assert poll(browser, nonce) == "waiting"
    tap(f"ok:{nonce}")
    assert poll(browser, nonce) == "ok"
    assert browser.get("/api/me").json()["user_id"] == client.get("/api/me").json()["user_id"]


def test_link_alone_cannot_take_the_session(client, tg):
    share("+998905556677")
    nonce = press_button(client)
    msg(text=f"/start login_{nonce}")
    msg(text="Shop")
    thief = TestClient(app, headers={"X-Birla-Request": "1"})                              # has the t.me link, not the cookie
    assert thief.post("/api/auth/telegram/poll", json={"nonce": nonce}).status_code == 404
    assert poll(client, nonce) == "ok"
    assert client.post("/api/auth/telegram/poll", json={"nonce": nonce}).status_code == 404  # used once


def test_cancel_and_expired(client, tg, monkeypatch):
    share("+998903334400")
    nonce = press_button(client)
    msg(text=f"/start login_{nonce}")
    msg(text="Shop")
    poll(client, nonce)
    nonce = press_button(client)
    msg(text=f"/start login_{nonce}")
    tap(f"no:{nonce}")
    assert poll(client, nonce) == "cancelled"
    assert tg[-2][0] == "editMessageText" and tg[-2][1]["text"] == "Вход отменён."

    nonce = press_button(client)
    with db() as c:
        c.execute("UPDATE login_requests SET expires=0 WHERE nonce=?", (nonce,))
    msg(text=f"/start login_{nonce}")
    assert "устарела" in tg[-1][1]["text"]
    assert poll(client, nonce) == "expired"


def test_existing_account_takes_the_phone(client, tg):
    me = register(client, "old@example.test")
    with db() as c:
        c.execute("INSERT INTO telegram_links(tenant_id,user_id,chat_id,linked_at) VALUES(?,?,?,?)",
                  (me["tenant_id"], me["user_id"], CHAT["id"], "2026-01-01"))
    fresh = TestClient(app, headers={"X-Birla-Request": "1"})
    nonce = press_button(fresh)
    msg(text=f"/start login_{nonce}")
    share("+998903334455")
    assert buttons(tg) == [f"ok:{nonce}", f"no:{nonce}"]                                  # straight to confirm
    tap(f"ok:{nonce}")
    assert poll(fresh, nonce) == "ok"
    assert fresh.get("/api/me").json()["user_id"] == me["user_id"]


def test_not_me_button_ends_only_own_sessions(client, tg):
    share("+998904445566")
    nonce = press_button(client)
    msg(text=f"/start login_{nonce}")
    msg(text="Shop")
    poll(client, nonce)
    end = buttons(tg)[0]
    tap(end, chat={"id": 1234}, qid="q1")
    assert client.get("/api/me").status_code == 200
    tap(end, qid="q2")
    assert client.get("/api/me").status_code == 401
    assert tg[-1] == ("answerCallbackQuery", {"callback_query_id": "q2", "text": "Сеанс завершён."})


def test_plain_text_without_a_login_is_help(client, tg):
    msg(text="salom")
    assert "Birla" in tg[-1][1]["text"]
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def invite_login(owner, browser, phone="+998901234567"):
    token = owner.post("/api/invites", json={"telegram_phone": phone, "role": "analyst"}).json()["token"]
    response = browser.post("/api/auth/telegram/start", json={"invite": token})
    assert response.status_code == 200
    return token, response.json()["nonce"]


def test_invited_new_user_joins_without_creating_a_business(client, tg):
    owner = register(client, "owner@example.test")
    browser = TestClient(app, headers={"X-Birla-Request": "1"})
    token, nonce = invite_login(client, browser)
    msg(text=f"/start login_{nonce}")
    share("+998901234567")
    assert buttons(tg) == [f"ok:{nonce}", f"no:{nonce}"]
    # Possessing either link is insufficient without this browser's secret cookie.
    thief = TestClient(app, headers={"X-Birla-Request": "1"})
    tap(f"ok:{nonce}")
    assert thief.post("/api/auth/telegram/poll", json={"nonce": nonce}).status_code == 404
    response = browser.post("/api/auth/telegram/poll", json={"nonce": nonce})
    assert response.json() == {"status": "ok", "invited": True}
    me = browser.get("/api/me").json()
    assert me["tenant_id"] == owner["tenant_id"] and me["role"] == "analyst"
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM tenants").fetchone()[0] == 1
        assert c.execute("SELECT COUNT(*) FROM members WHERE user_id=?", (me["user_id"],)).fetchone()[0] == 1
    assert browser.post("/api/auth/telegram/start", json={"invite": token}).status_code == 403


def test_invited_existing_user_opens_invited_workspace(client, tg):
    owner = register(client, "owner@example.test")
    existing = TestClient(app, headers={"X-Birla-Request": "1"})
    account = register(existing, "existing@example.test")
    with db() as c:
        c.execute("UPDATE users SET phone=? WHERE id=?", ("+998901234567", account["user_id"]))
    share("+998901234567")
    token, nonce = invite_login(client, existing)
    msg(text=f"/start login_{nonce}")
    tap(f"ok:{nonce}")
    assert poll(existing, nonce) == "ok"
    me = existing.get("/api/me").json()
    assert me["user_id"] == account["user_id"] and me["tenant_id"] == owner["tenant_id"]
    assert me["role"] == "analyst"


@pytest.mark.parametrize("invalid", ["wrong_phone", "revoked", "expired"])
def test_invite_login_rejects_invalid_recipient_or_invite(client, tg, invalid):
    register(client, "owner@example.test")
    browser = TestClient(app, headers={"X-Birla-Request": "1"})
    token, nonce = invite_login(client, browser)
    msg(text=f"/start login_{nonce}")
    share("+998901234568" if invalid == "wrong_phone" else "+998901234567")
    if invalid == "wrong_phone":
        assert poll(browser, nonce) == "cancelled"
    else:
        tap(f"ok:{nonce}")
        with db() as c:
            c.execute("DELETE FROM invites" if invalid == "revoked" else "UPDATE invites SET expires=0")
        assert browser.post("/api/auth/telegram/poll", json={"nonce": nonce}).status_code == 403
    assert browser.get("/api/me").status_code == 401
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM members").fetchone()[0] == 1


def test_approved_invite_checks_coverage_again_before_creating_member(client, tg, monkeypatch):
    monkeypatch.setenv("BIRLA_ENV", "production")
    owner = register(client, "owner@example.test")
    browser = TestClient(app, headers={"X-Birla-Request": "1"})
    _, nonce = invite_login(client, browser)
    msg(text=f"/start login_{nonce}")
    share("+998901234567")
    tap(f"ok:{nonce}")
    with db() as c:
        c.execute("INSERT INTO subscription_trials VALUES(?,1,2)", (owner["user_id"],))
    assert browser.post("/api/auth/telegram/poll", json={"nonce":nonce}).status_code == 403
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1
        assert c.execute("SELECT used FROM invites").fetchone()[0] == 0
        c.execute("UPDATE subscription_trials SET valid_until=9999999999")
    assert poll(browser, nonce) == "ok"
    seats = client.get("/api/birla/account/team").json()["capacity"]
    assert seats == {"limit": 2, "members": 1, "pending": 0}


def test_reload_reuses_only_unscanned_browser_request(client, tg):
    nonce = press_button(client)
    with db() as c:
        expiry = c.execute("SELECT expires FROM login_requests WHERE nonce=?", (nonce,)).fetchone()[0]
    for _ in range(20):
        assert press_button(client) == nonce
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM attempts").fetchone()[0] == 1
        assert c.execute("SELECT expires FROM login_requests WHERE nonce=?", (nonce,)).fetchone()[0] == expiry
    assert client.post("/api/auth/telegram/start", json={"referral": "invalid"}).status_code == 400
    other = TestClient(app, headers={"X-Birla-Request": "1"})
    assert press_button(other) != nonce
    msg(text=f"/start login_{nonce}")
    assert press_button(client) != nonce


def test_login_limit_keeps_active_qr_and_reports_remaining_time(client, tg, monkeypatch):
    now = auth.time.time()
    monkeypatch.setattr(auth.time, "time", lambda: now)
    for _ in range(15):
        client.cookies.clear()
        nonce = press_button(client)
    now += 60
    assert press_button(client) == nonce
    client.cookies.clear()
    limited = client.post("/api/auth/telegram/start", json={})
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "840"
    now += 840
    assert press_button(client) != nonce


def test_reload_matches_invitation_and_referral(client, tg):
    owner = register(client, "owner@example.test")
    browser = TestClient(app, headers={"X-Birla-Request": "1"})
    url = "/api/auth/telegram/start"
    token, invite_nonce = invite_login(client, browser)
    assert browser.post(url, json={"invite": token}).json()["nonce"] == invite_nonce
    plain = press_button(browser)
    assert plain != invite_nonce
    with db() as c:
        c.execute("INSERT OR REPLACE INTO referral_codes(user_id, code, created_at) VALUES(?,?,?)",
                  (owner["user_id"], "example", "2026-12-22"))
    referral = browser.post(url, json={"referral": "example"}).json()["nonce"]
    assert referral != plain
    assert browser.post(url, json={"referral": "example"}).json()["nonce"] == referral
    assert press_button(browser) != referral


def test_expired_code_is_not_reused_on_reload(client, tg):
    nonce = press_button(client)
    with db() as c:
        c.execute("UPDATE login_requests SET expires=0 WHERE nonce=?", (nonce,))
    assert press_button(client) != nonce
