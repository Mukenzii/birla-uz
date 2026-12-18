import json, logging, time
import httpx, pytest
from backend import telegram_bot as tg
from backend.telegram_bot import call as telegram_call
from backend.db import db
from backend.analytics import today
from backend.security import cipher


@pytest.fixture
def bot(monkeypatch):
    """A configured bot whose Telegram calls are recorded instead of sent."""
    sent = []
    monkeypatch.setattr(tg, "token", lambda: "123:fake")
    monkeypatch.setitem(tg._bot, "username", "birla_test_bot")
    def call(method, wait=15, **params):
        sent.append((method, params))
        return True, {"message_id": 1}
    monkeypatch.setattr(tg, "call", call)
    return sent


def texts(sent, chat=None):
    return [p["text"] if m == "sendMessage" else p["caption"] for m, p in sent
            if m in ("sendMessage", "sendPhoto") and (chat is None or p["chat_id"] == chat)]


def start(code, chat=555, username="seller"):
    tg.handle({"update_id": 1, "message": {"chat": {"id": chat, "type": "private"}, "text": f"/start {code}",
                                           "from": {"first_name": "Ali", "username": username}}})


def test_link_flow_from_settings_to_chat(client, owner, bot):
    r = client.post("/api/birla/telegram/link")
    assert r.status_code == 200
    url = r.json()["url"]
    assert url.startswith("https://t.me/birla_test_bot?start=")
    start(url.split("start=")[1])
    s = client.get("/api/birla/telegram").json()
    assert s["linked"] and s["chat"] == "Ali (@seller)" and all(s["prefs"].values())
    assert "подключён" in texts(bot, 555)[-1]
    # A code works once.
    start(url.split("start=")[1], chat=777)
    assert "устарела" in texts(bot, 777)[-1]
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM telegram_links").fetchone()[0] == 1


def test_expired_code_does_not_link(client, owner, bot):
    code = client.post("/api/birla/telegram/link").json()["url"].split("start=")[1]
    with db() as c:c.execute("UPDATE telegram_codes SET expires=?", (time.time() - 1,))
    start(code)
    assert not client.get("/api/birla/telegram").json()["linked"]
    assert "устарела" in texts(bot)[-1]


def test_link_needs_a_token(client, owner):
    assert client.post("/api/birla/telegram/link").status_code == 503
    assert client.get("/api/birla/telegram").json()["configured"] is False


def link(client, bot):
    start(client.post("/api/birla/telegram/link").json()["url"].split("start=")[1])
    bot.clear()


def test_prefs_test_message_and_unlink(client, owner, bot):
    assert client.post("/api/birla/telegram/test").status_code == 409
    link(client, bot)
    r = client.patch("/api/birla/telegram/prefs", json={"stock": False})
    prefs = r.json()["prefs"]
    assert prefs["stock"] is False and all(v for k, v in prefs.items() if k != "stock")
    assert client.post("/api/birla/telegram/test").status_code == 200
    assert "Тестовое" in texts(bot)[-1]
    assert client.delete("/api/birla/telegram").json()["linked"] is False
    assert "отключены" in texts(bot)[-1]


def test_several_people_on_one_login_each_connect_their_own_telegram(client, owner, bot):
    """A shared login: connecting a second Telegram adds it instead of replacing the first."""
    first = client.post("/api/birla/telegram/link").json()["url"].split("start=")[1]
    second = client.post("/api/birla/telegram/link").json()["url"].split("start=")[1]   # both codes stay valid
    start(first, chat=555, username="ali")
    start(second, chat=777, username="vali")
    s = client.get("/api/birla/telegram").json()
    assert s["linked"] and [c["id"] for c in s["chats"]] == ["555", "777"]
    assert {c["name"] for c in s["chats"]} == {"Ali (@ali)", "Ali (@vali)"}
    # Each person's switches are their own, from the site ...
    s = client.patch("/api/birla/telegram/prefs?chat=777", json={"orders": False}).json()
    byid = {c["id"]: c for c in s["chats"]}
    assert byid["777"]["prefs"]["orders"] is False and byid["555"]["prefs"]["orders"] is True
    # ... and from the bot's /settings buttons.
    tg.handle({"update_id": 2, "callback_query": {"id": "q", "data": "pref:stock",
                                                  "message": {"chat": {"id": 555}, "message_id": 9}}})
    byid = {c["id"]: c for c in client.get("/api/birla/telegram").json()["chats"]}
    assert byid["555"]["prefs"]["stock"] is False and byid["777"]["prefs"]["stock"] is True
    # Alerts go to whoever wants them; a test message goes to the chosen chat.
    assert [c for c, _ in tg.recipients(owner["tenant_id"], "orders")] == [555]
    bot.clear()
    assert client.post("/api/birla/telegram/test?chat=777").status_code == 200
    assert texts(bot, 777) and not texts(bot, 555)
    # Disconnecting one person leaves the other connected.
    s = client.delete("/api/birla/telegram?chat=555").json()
    assert s["linked"] and [c["id"] for c in s["chats"]] == ["777"]


def test_old_one_chat_table_is_migrated_with_its_links(tmp_path, monkeypatch):
    import sqlite3
    from backend import db as dbm
    path = tmp_path / "old.sqlite3"
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE telegram_links(tenant_id TEXT NOT NULL,user_id TEXT NOT NULL,chat_id INTEGER NOT NULL,chat_name TEXT,"
                "linked_at TEXT NOT NULL,orders INTEGER NOT NULL DEFAULT 1,statuses INTEGER NOT NULL DEFAULT 1,stock INTEGER NOT NULL "
                "DEFAULT 1,sync INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(tenant_id,user_id))")
    con.execute("INSERT INTO telegram_links(tenant_id,user_id,chat_id,chat_name,linked_at,stock) VALUES('t','u',5,'Ali','x',0)")
    con.commit(); con.close()
    monkeypatch.setattr(dbm, "DB", path)
    dbm.init()
    con = sqlite3.connect(path)
    pk = [r[1] for r in sorted(con.execute("PRAGMA table_info(telegram_links)"), key=lambda r: r[5]) if r[5]]
    assert pk == ["tenant_id", "user_id", "chat_id"]
    assert con.execute("SELECT chat_id,chat_name,stock FROM telegram_links").fetchall() == [(5, "Ali", 0)]
    con.execute("INSERT INTO telegram_links(tenant_id,user_id,chat_id,linked_at) VALUES('t','u',6,'y')")   # a second chat fits


def order(i, status="PROCESSING", returned=0, price=50000, day=None, sku="1:1", qty=1):
    return {"id": f"1:{i}", "order_id": str(i), "sku": sku, "title": f"Kitob {i}", "store_id": "1",
            "day": day or today().isoformat(), "ordered": qty, "cancelled": qty if status == "CANCELED" else 0,
            "returned": returned, "price": price, "status": status}


def test_changes_detects_new_orders_statuses_and_returns():
    assert tg.changes({}, [order(1)]) == ([], [])  # first import: nothing is "new"
    before = {"1:1": ("PROCESSING", 0), "1:2": ("PROCESSING", 0), "1:3": ("TO_WITHDRAW", 0), "1:4": ("PROCESSING", 0)}
    new, moved = tg.changes(before, [order(1, "TO_WITHDRAW"), order(2, "CANCELED"), order(3, "TO_WITHDRAW", returned=1),
                                     order(4), order(5)])
    assert [o["id"] for o in new] == ["1:5"]
    assert [(label, o["id"]) for label, o in moved] == [("✅ Выкуплен", "1:1"), ("❌ Отменён", "1:2"), ("↩️ Возврат", "1:3")]


def test_sync_alerts_follow_prefs_and_stock_alert_once_a_day(client, owner, bot):
    t = owner["tenant_id"]
    link(client, bot)
    with db() as c:
        c.execute("INSERT INTO stores VALUES('1',?,NULL,'Falaq_Nashr')", (t,))
        c.execute("INSERT INTO records VALUES(?,'product','1:1','1',?,?)",
                  (t, today().isoformat(), json.dumps({"sku": "1:1", "title": "Kitob", "store_id": "1", "stock": 0, "fbo": 2})))
        for i in range(1, 4):
            c.execute("INSERT INTO records VALUES(?,'order',?,'1',?,?)", (t, f"1:{i}", today().isoformat(), json.dumps(order(i, qty=10))))
    before = {"1:1": ("PROCESSING", 0)}
    tg.sync_alerts(t, before, [order(1, "TO_WITHDRAW"), order(2)])
    out = texts(bot)
    assert any("Новые заказы: 1" in x and "Falaq_Nashr" in x for x in out)
    assert any("Выкуплен" in x for x in out)
    assert any("Заканчиваются" in x and "2 шт." in x for x in out)
    bot.clear()
    tg.sync_alerts(t, before, [order(1)])
    assert not any("Заканчиваются" in x for x in texts(bot))  # once per product per day
    client.patch("/api/birla/telegram/prefs", json={"orders": False})
    bot.clear()
    tg.sync_alerts(t, before, [order(1), order(9)])
    assert not any("Новые заказы" in x for x in texts(bot))


def test_sync_failure_alerts_once_only_after_it_persists(client, owner, bot, monkeypatch):
    t = owner["tenant_id"]
    link(client, bot)
    bot.clear()
    now = [1_000_000.0]
    monkeypatch.setattr(tg.time, "time", lambda: now[0])
    tg.sync_state(t, True, "Uzum HTTP 401", connection="c1")
    now[0] += 90 * 60
    tg.sync_state(t, True, "Uzum HTTP 401", connection="c1")
    assert texts(bot) == []  # a short outage stays quiet
    tg.sync_state(t, False, connection="c1")
    now[0] += 60
    tg.sync_state(t, True, "Uzum HTTP 401", connection="c1")
    now[0] += 119 * 60
    tg.sync_state(t, True, "Uzum HTTP 401", connection="c1")
    assert texts(bot) == []  # recovery restarts the clock
    now[0] += 60
    tg.sync_state(t, True, "Uzum HTTP 401", connection="c1")
    now[0] += 30 * 60
    tg.sync_state(t, True, "Uzum HTTP 401", connection="c1")
    out = texts(bot)
    assert len(out) == 1 and "не удалась" in out[0] and "HTTP 401" in out[0]
    tg.sync_state(t, False, connection="c1")
    assert len(texts(bot)) == 1  # recovery is silent


def test_run_sync_sends_new_orders_after_saving(client, owner, bot, monkeypatch):
    from backend.uzum import run_sync
    t = owner["tenant_id"]
    link(client, bot)
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES('c',?,'T',?)", (t, cipher().encrypt(b"x").decode()))
    shop = [{"id": "1", "name": "Falaq_Nashr"}]
    monkeypatch.setattr("backend.uzum.collect", lambda s, report=None, days=90, **_k: (shop, [], [order(1)], []))
    run_sync("c")
    assert not texts(bot)  # first import
    monkeypatch.setattr("backend.uzum.collect", lambda s, report=None, days=90, **_k: (shop, [], [order(1), order(2)], []))
    run_sync("c")
    assert any("Новые заказы: 1" in x and "Kitob 2" in x for x in texts(bot))


def test_today_and_stock_commands(client, owner, bot):
    t = owner["tenant_id"]
    link(client, bot)
    with db() as c:
        c.execute("INSERT INTO records VALUES(?,'order','1:1','1',?,?)", (t, today().isoformat(), json.dumps(order(1, qty=2))))
    tg.handle({"update_id": 2, "message": {"chat": {"id": 555, "type": "private"}, "text": tg.BUTTON_TODAY}})
    assert "2 шт." in texts(bot)[-1] and "100 000 сум" in texts(bot)[-1]
    tg.handle({"update_id": 3, "message": {"chat": {"id": 555, "type": "private"}, "text": "/stock"}})
    assert "Запасов хватает" in texts(bot)[-1]
    tg.handle({"update_id": 4, "message": {"chat": {"id": 999, "type": "private"}, "text": "/today"}})
    assert "Настройки" in texts(bot, 999)[-1]  # unknown chat gets how-to-connect help
    tg.handle({"update_id": 5, "message": {"chat": {"id": 555, "type": "private"}, "text": "/stop"}})
    assert not client.get("/api/birla/telegram").json()["linked"]


def test_blocked_bot_unlinks_chat(client, owner, bot, monkeypatch):
    link(client, bot)
    monkeypatch.setattr(tg, "call", lambda method, wait=15, **p: (False, "Forbidden: bot was blocked by the user"))
    assert tg.send(555, "hi") is False
    assert not client.get("/api/birla/telegram").json()["linked"]


def test_token_never_logged(monkeypatch, caplog):
    monkeypatch.setattr(tg, "token", lambda: "999:SECRET-TOKEN")
    def boom(url, **kw):raise httpx.ConnectError(f"cannot reach {url}")
    monkeypatch.setattr(tg.httpx, "post", boom)
    with caplog.at_level(logging.WARNING, logger="uvicorn.error"):
        assert tg.call("getMe") == (False, "ConnectError")
    assert "SECRET-TOKEN" not in caplog.text


def test_a_dropped_connection_is_retried_once(monkeypatch):
    calls = []
    def post(url, json=None, timeout=None):
        calls.append(url)
        if len(calls) == 1:
            raise httpx.ConnectError("dropped")
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1}})
    monkeypatch.setattr(tg, "token", lambda: "123:fake")
    monkeypatch.setattr(tg.httpx, "post", post)
    monkeypatch.setattr(tg.time, "sleep", lambda s: None)
    assert tg.call("sendMessage", chat_id=1, text="x") == (True, {"message_id": 1}) and len(calls) == 2


def test_today_reply_survives_repeated_connection_failures(client, owner, bot, monkeypatch):
    link(client, bot)
    attempts = []
    monkeypatch.setattr(tg, 'token', lambda: 'fake-token')
    monkeypatch.setattr(tg.time, 'sleep', lambda _: None)
    def post(url, **kwargs):
        attempts.append(kwargs['json'])
        if len(attempts) < 4:
            raise httpx.ConnectError('connection reset')
        return httpx.Response(200, json={'ok': True, 'result': {'message_id': 1}})
    monkeypatch.setattr(tg.httpx, 'post', post)
    monkeypatch.setattr(tg, 'call', telegram_call)
    tg.handle({'message': {'chat': {'id': 555, 'type': 'private'}, 'text': tg.BUTTON_TODAY}})
    assert len(attempts) == 4
    assert 'Сегодня' in attempts[-1]['text']
    assert all(p == attempts[0] for p in attempts)
