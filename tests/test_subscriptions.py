"""Exercise Telegram sign-up, billing and admin controls using disposable storage."""
import time
from datetime import datetime

import pytest

from backend import subscriptions as sub, telegram_bot as bot
from backend.analytics import TZ
from backend.db import db
from conftest import register
from tests.test_telegram_auth import tg, msg, share, poll

SELLER = "/api/birla/subscriptions"
ADMIN = "/api/admin/subscriptions"
LINK = "/api/birla/referrals"


@pytest.fixture
def platform(client, monkeypatch, tg):
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "admin@example.test")
    monkeypatch.setenv("BIRLA_PUBLIC_URL", "https://example.test")
    admin = register(client, "admin@example.test")
    with db() as c:
        c.execute("UPDATE users SET phone='+998900000001' WHERE id=?", (admin["user_id"],))
        c.execute("INSERT INTO telegram_accounts VALUES('+998900000001',111,111,'admin','2026-01-01')")
        # A notification link alone must not be enough to get admin messages.
        c.execute("INSERT INTO telegram_links(tenant_id,user_id,chat_id,linked_at) VALUES(?,?,888,'2026-01-01')",
                  (admin["tenant_id"], admin["user_id"]))
    return tg


def signup(client, code):
    client.cookies.clear()
    start = client.post("/api/auth/telegram/start", json={"referral": code})
    assert start.status_code == 200
    nonce = start.json()["nonce"]
    msg(text="/start login_" + nonce)
    share("+998901234567")
    msg(text="Bookstore")
    assert poll(client, nonce) == "ok"
    return client.get("/api/me").json()


def buy(client, amount=250000, plan="standard", extra=0):
    response = client.post(SELLER, json=dict(plan=plan,extra=extra,expected_amount=amount))
    assert response.status_code == 200, response.text
    return response.json()["id"]


def confirm(client, oid, ref, amount=250000):
    return client.post(ADMIN+"/"+oid, json={"paid": True,"payment_ref":ref,"amount":amount})


def test_referrer_earns_only_on_first_confirmed_purchase(client, platform, monkeypatch):
    monkeypatch.setenv("BIRLA_SALES_TELEGRAM", "shop_support")
    inviter = register(client, "ref@example.test")
    code = client.post(LINK).json()["code"]
    assert code == client.post(LINK).json()["code"]
    assert "example" not in code
    buyer = signup(client,code)
    assert buyer["tenant_id"] != inviter["tenant_id"]
    info = client.get(SELLER).json()
    assert info["available"] == 0 and info["trial_until"] == pytest.approx(time.time()+3*86400, abs=3, rel=0)
    assert info["plans"]["business"] == {"price":450000,"stores":5}
    assert info["plans"]["standard"] == {"price":250000,"stores":3}
    assert info["extra"] == 50000
    platform.clear()
    oid = buy(client)
    assert not platform
    assert confirm(client,oid,"ref1").status_code == 403
    assert client.get(ADMIN).status_code == 403
    assert client.get("/api/admin/users").status_code == 403
    client.cookies.clear()  # remove the domain-scoped Telegram session before fixture sign-in
    register(client,"ref@example.test")
    assert client.get(SELLER).json()["available"] == 0
    assert client.delete(SELLER+"/"+oid).status_code == 409
    register(client,"admin@example.test")
    assert client.get(ADMIN).json()["counts"]["pending"] == 1
    assert confirm(client,oid,"ref1",1).status_code == 422
    assert confirm(client,oid,"ref1").status_code == 200
    assert confirm(client,oid,"ref1").status_code == 409
    assert len(platform) == 1
    method,payload = platform[0]
    assert method=="sendMessage" and payload["chat_id"]==111
    assert "10%" in payload["text"] and "250 000" in payload["text"] and oid in payload["text"]
    sub.deliver_notices()
    assert len(platform)==1
    directory = client.get("/api/admin/users?q=ref@").json()
    assert directory["total"]==1 and directory["items"][0]["converted"]==1
    assert directory["items"][0]["invited"]==1
    assert "password" not in str(directory) and "token" not in str(directory)
    # Renewal produces another receipt but no second reward.
    register(client,buyer["email"])
    renewal = buy(client)
    register(client,"admin@example.test")
    assert confirm(client,renewal," REF1 ").status_code == 409
    assert confirm(client,renewal,"ref2").status_code == 200
    assert len(platform)==2 and "Повторная" in platform[-1][1]["text"]
    orders = client.get(ADMIN).json()["items"]
    assert orders[0]["valid_from"]==orders[1]["valid_until"]
    register(client,"ref@example.test")
    assert client.get(SELLER).json()["available"] == 1
    dropped = buy(client,225000)
    from urllib.parse import unquote
    draft = unquote(client.get(SELLER).json()["orders"][0]["drafts"]["en"])
    assert "225,000 UZS" in draft and "250,000" not in draft and dropped in draft
    assert client.delete(SELLER+"/"+dropped).status_code == 200
    assert client.get(SELLER).json()["available"] == 1
    discounted = buy(client,450000,"business",1)
    register(client,"admin@example.test")
    assert confirm(client,discounted,"ref3",450000).status_code==200
    assert len(platform)==2
    register(client,"ref@example.test")
    info = client.get(SELLER).json()
    assert info["available"]==0 and info["orders"][0]["discount"]==50000
    assert buy(client)


def test_existing_and_self_logins_never_attributed(client,platform):
    code=client.post(LINK).json()["code"]
    assert client.post("/api/auth/telegram/start",json={"referral":"invalid"}).status_code==400
    other=register(client,"other@example.test")
    other_code=client.post(LINK).json()["code"]
    for ref in [code,other_code]:
        nonce=client.post("/api/auth/telegram/start",json={"referral":ref}).json()["nonce"]
        msg(chat={"id":111,"type":"private"},sender={"id":111},text="/start login_"+nonce)
        bot.handle({"callback_query":{"id":"q","data":"ok:"+nonce,"message":{"chat":{"id":111},"message_id":1}}})
        assert poll(client,nonce)=="ok"
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM referrals").fetchone()[0]==0


def test_private_admin_command_and_referral_link(client,platform):
    def command(chat, sender, text):
        msg(chat={"id":chat,"type":"private"},sender={"id":sender},text=text)
    command(111,111,"/admin")
    assert "/admin/subscriptions" in platform[-1][1]["text"]
    platform.clear()
    command(111,888,"/admin")
    assert not platform
    command(888,888,"/admin")
    assert "/admin" not in platform[-1][1]["text"]
    command(111,111,"/referral")
    assert client.post(LINK).json()["code"] in platform[-1][1]["text"]


def test_order_price_and_review_guards(client,platform):
    data={"plan":"standard","expected_amount":250000}
    assert client.post(SELLER,json={**data,"discount":10}).status_code==422
    assert client.post(SELLER,json={**data,"extra":-1}).status_code==422
    assert client.post(SELLER,json={**data,"expected_amount":225000}).status_code==409
    oid=buy(client)
    assert client.post(SELLER,json=data).status_code==409
    assert confirm(client,oid,"self").status_code==403
    assert client.post(ADMIN+"/"+oid,json={"paid":False}).status_code==200
    assert confirm(client,oid,"self").status_code==409
    assert not platform


def test_two_referrals_cannot_stack_and_notice_retries(client,platform,monkeypatch):
    inviter=register(client,"ref@example.test")
    for i in range(2):
        buyer=register(client,f"buyer{i}@example.test")
        with db() as c:
            c.execute("INSERT INTO referrals VALUES(?,?,?)",(buyer["user_id"],inviter["user_id"],"2026-01-01"))
        oid=buy(client)
        register(client,"admin@example.test")
        with monkeypatch.context() as m:
            m.setattr(bot,"send",lambda *a,**kw:False)
            assert confirm(client,oid,"order"+str(i)).status_code==200
    with db() as c:
        c.execute("UPDATE subscription_notices SET next_try=0")
    sub.deliver_notices()
    assert len(platform)==2
    register(client,"ref@example.test")
    assert client.get(SELLER).json()["available"]==2
    oid=buy(client,225000)
    register(client,"admin@example.test")
    assert confirm(client,oid,"reward",225000).status_code==200
    register(client,"ref@example.test")
    assert client.get(SELLER).json()["available"]==1
    assert buy(client,405000,"business")


def test_month_end_in_tashkent():
    start=datetime(2028,1,31,12,tzinfo=TZ)
    assert datetime.fromtimestamp(sub.month_after(start.timestamp()),TZ)==datetime(2028,2,29,12,tzinfo=TZ)


def test_telegram_chat_draft_uses_stored_order_and_language(client, platform, monkeypatch):
    from urllib.parse import urlsplit, parse_qs
    monkeypatch.setenv("BIRLA_SALES_TELEGRAM", "@shop_support")
    register(client, "shop@example.test")
    response = client.post(SELLER, json={"plan":"business","extra":2,"expected_amount":550000})
    assert response.status_code == 200
    order = response.json()
    pending = client.get(SELLER).json()["orders"][0]
    assert pending["drafts"] == order["drafts"]
    assert pending["state"] == "pending"
    for lang, greeting, plan in [("en","Hello!","Business"),("ru","Здравствуйте!","Бизнес"),("uz","Assalomu alaykum!","Biznes")]:
        url = urlsplit(order["drafts"][lang])
        assert (url.scheme, url.netloc, url.path) == ("https","t.me","/shop_support")
        text = parse_qs(url.query)["text"][0]
        assert text.startswith(greeting) and plan in text and "7" in text
        assert order["id"] in text and "shop@example.test" not in text
        assert ("550,000 UZS" if lang == "en" else "550 000 UZS") in text
    monkeypatch.setenv("BIRLA_SALES_TELEGRAM","evil.com/?text=oops")
    assert client.get(SELLER).json()["orders"][0]["drafts"] == {}
    assert not platform


@pytest.fixture
def trial_owner(client, platform, monkeypatch):
    monkeypatch.setenv("BIRLA_ENV", "production")
    uid = register(client, "trial@example.test")["user_id"]
    now = time.time()
    with db() as c:
        c.execute("UPDATE users SET phone='+998900000002' WHERE id=?", (uid,))
        c.execute("INSERT INTO telegram_accounts VALUES('+998900000002',222,222,'seller','2026-01-01')")
        c.execute("INSERT INTO subscription_trials VALUES(?,?,?)", (uid, now-4*86400, now-86400))
    return uid


@pytest.mark.parametrize("language,phrase,button", [
    ("ru", "Бесплатный пробный период закончился", "Купить подписку"),
    ("en", "Your free trial has expired", "Buy a subscription"),
    ("uz", "Bepul sinov muddati tugadi", "Obuna sotib olish"),
])
def test_expired_trial_catchup_once(client, trial_owner, platform, monkeypatch, language, phrase, button):
    monkeypatch.setattr(bot, "chat_prefs", lambda chat: {"language": language})
    monkeypatch.setenv("BIRLA_ENV", "development")
    sub.deliver_trial_expiries()
    assert client.get("/api/me").status_code == 200
    assert platform == []
    with db() as c:
        assert not c.execute("SELECT 1 FROM trial_expiry_notices").fetchone()
    monkeypatch.setenv("BIRLA_ENV", "production")
    assert client.get("/api/me").status_code == 402
    assert client.get(SELLER).status_code == 200
    sub.deliver_trial_expiries()
    sub.deliver_trial_expiries()
    assert len(platform) == 1
    method, payload = platform[0]
    assert method == "sendMessage" and payload["chat_id"] == 222 and phrase in payload["text"]
    assert payload["reply_markup"]["inline_keyboard"] == [[
        {"text": button, "url": "https://example.test/subscriptions"}]]


@pytest.mark.parametrize("change", ["renewed", "extended", "cancelled", "unverified", "admin", "coworker"])
def test_no_stale_trial_notice(trial_owner, platform, monkeypatch, change):
    uid = trial_owner
    now = time.time()
    with db() as c:
        start = c.execute("SELECT started_at FROM subscription_trials WHERE user_id=?", (uid,)).fetchone()[0]
        if change == "renewed":
            c.execute("INSERT INTO subscription_grants VALUES(?,?, 'business',?,?)", (uid, uid, now-5, now+600))
        elif change == "extended":
            c.execute("""INSERT INTO subscription_changes(user_id,actor_id,action,changed_at,valid_from,plan,valid_until)
                         VALUES(?,?,'extend',?,?,'trial',?)""", (uid, uid, now, start, now+600))
        elif change == "cancelled":
            c.execute("""INSERT INTO subscription_changes(user_id,actor_id,action,changed_at,valid_from)
                         VALUES(?,?,'cancel',?,?)""", (uid, uid, now, start))
        elif change == "unverified":
            c.execute("UPDATE telegram_accounts SET chat_id=-222 WHERE tg_user_id=222")
        elif change == "admin":
            monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "trial@example.test")
        else:
            c.execute("UPDATE members SET role='editor' WHERE user_id=?", (uid,))
    sub.deliver_trial_expiries()
    assert not platform


def test_assigned_trial_expiry_retry_and_exact_boundary(client, trial_owner, monkeypatch):
    uid = trial_owner
    now = time.time()
    with db() as c:
        c.execute("""INSERT INTO subscription_changes(user_id,actor_id,action,changed_at,valid_from,plan,valid_until)
                     VALUES(?,?,'assign',?,?,'trial',?)""", (uid, uid, now, now, now+3*86400))
    calls = []
    def send(chat):
        calls.append(chat)
        return len(calls) > 1, {}
    monkeypatch.setattr(sub, "send_trial_expiry", send)
    end = now+72*3600
    monkeypatch.setattr(sub.time, "time", lambda: end-1)
    sub.deliver_trial_expiries()
    assert not calls and client.get("/api/me").status_code == 200
    monkeypatch.setattr(sub.time, "time", lambda: end)
    assert client.get("/api/me").status_code == 402
    sub.deliver_trial_expiries()
    sub.deliver_trial_expiries()
    assert calls == [222]
    monkeypatch.setattr(sub.time, "time", lambda: end+61)
    sub.deliver_trial_expiries()
    sub.deliver_trial_expiries()
    assert calls == [222,222]
