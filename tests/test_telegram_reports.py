"""Notification switches, the new post-sync alerts, scheduled reports and market alerts."""
import json
from datetime import datetime, timedelta

from backend import telegram_bot as tg
from backend import telegram_reports as rep
from backend.analytics import TZ, today
from backend.db import db
from backend.security import cipher
from tests.test_telegram import bot, link, order, texts  # noqa: F401  (bot is a fixture)


def product(sku="1:1", **kw):
    return {"sku": sku, "title": f"Kitob {sku}", "store_id": "1", "stock": 0, "fbo": 5, "article": "FALAQ1-" + sku, **kw}


def put(t, kind, rid, payload, day=None):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)",
                  (t, kind, rid, payload.get("store_id", "1"), day or payload.get("day") or today().isoformat(), json.dumps(payload)))


def store(t):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO stores VALUES('1',?,NULL,'Falaq_Nashr')", (t,))


def test_prefs_cover_every_kind_and_quiet(client, owner, bot):
    link(client, bot)
    s = client.get("/api/birla/telegram").json()
    assert [k["key"] for k in s["kinds"]] == list(tg.PREFS) and s["quiet"] is True
    assert {g["key"] for g in s["groups"]} == {k["group"] for k in s["kinds"]}
    s = client.patch("/api/birla/telegram/prefs", json={"hourly": False, "quiet": False, "orders": False}).json()
    assert s["prefs"]["hourly"] is False and s["prefs"]["orders"] is False and s["quiet"] is False
    assert client.patch("/api/birla/telegram/prefs", json={"nope": True}).status_code == 422
    with db() as c:  # the legacy column stays in step, so older code paths agree
        assert c.execute("SELECT orders FROM telegram_links").fetchone()[0] == 0
    assert tg.recipients(owner["tenant_id"], "hourly") == []
    assert tg.recipients(owner["tenant_id"], "daily") == [(555, False)]


def test_quiet_nights_mute_alerts_and_drop_night_reports(client, owner, bot, monkeypatch):
    t = owner["tenant_id"]
    link(client, bot)
    monkeypatch.setattr(tg, "night", lambda hour=None: True)
    tg.broadcast(t, "orders", "night alert")
    tg.broadcast(t, "hourly", "night hour", night_report=True)
    sent = [p for m, p in bot if m == "sendMessage"]
    assert [p["text"] for p in sent] == ["night alert"] and sent[0]["disable_notification"] is True
    client.patch("/api/birla/telegram/prefs", json={"quiet": False})
    bot.clear()
    tg.broadcast(t, "hourly", "night hour", night_report=True)
    sent = [p for m, p in bot if m == "sendMessage"]
    assert [p["text"] for p in sent] == ["night hour"] and "disable_notification" not in sent[0]


def test_product_alerts_compare_with_the_snapshot_once(client, owner, bot):
    t = owner["tenant_id"]
    link(client, bot)
    store(t)
    put(t, "product", "1:1", product("1:1", stock=0, fbo=0))
    put(t, "product", "1:2", product("1:2", stock=3, fbo=0))
    put(t, "product", "1:3", product("1:3", fbo=10))
    put(t, "product", "1:4", product("1:4", missing=1))
    with db() as c:
        snap = tg.snapshot(c, t)
    put(t, "product", "1:1", product("1:1", stock=4, fbo=0))                                  # back in stock
    put(t, "product", "1:2", product("1:2", stock=0, fbo=0))                                  # sold out
    put(t, "product", "1:3", product("1:3", fbo=10, paid_storage=True, paid_amount=240, paid_price=24))
    put(t, "product", "1:4", product("1:4", missing=1, defected=2, blocked=True, block_reason="Фото"))
    put(t, "product", "1:9", product("1:9", stock=7))                                         # new: not a change
    tg.sync_alerts(t, snap, [])
    out = "\n".join(texts(bot))
    assert "снова в продаже" in out and "Kitob 1:1" in out and "остаток 4 шт." in out
    assert "Товар закончился" in out and "Kitob 1:2" in out
    assert "платном хранении" in out and "240 сум в день" in out
    assert "заблокирован" in out and "Фото" in out
    assert "+2 шт., всего 3 шт." in out
    assert "Kitob 1:9" not in out
    bot.clear()
    tg.sync_alerts(t, snap, [])
    assert not any("снова в продаже" in x or "платном" in x for x in texts(bot))  # each change is told once
    client.patch("/api/birla/telegram/prefs", json={"out_of_stock": False})
    with db() as c:
        c.execute("DELETE FROM telegram_sent")
    bot.clear()
    tg.sync_alerts(t, snap, [])
    assert not any("закончился" in x for x in texts(bot)) and any("снова в продаже" in x for x in texts(bot))


def test_logistics_dims_and_fbs_alerts(client, owner, bot):
    t = owner["tenant_id"]
    link(client, bot)
    store(t)
    o = {**order(1), "logistics": 5250}
    put(t, "order", o["id"], o)
    with db() as c:
        snap = tg.snapshot(c, t)
        c.execute("INSERT INTO birla_dim_history(tenant_id,sku,title,field,before,after,at) VALUES(?,?,?,?,?,?,?)",
                  (t, "1:1", "Kitob", "dim_actual", "MEDIUM", "LARGE", "2026-12-09T11:00:00+05:00"))
    put(t, "fbs", "f1", {"id": "f1", "order_id": "777", "store_id": "1", "status": "CREATED", "scheme": "FBS", "price": 90000,
                         "items": [{"amount": 2}], "accept_until": "2026-12-10T12:00:00+05:00"})
    tg.sync_alerts(t, snap, [{**o, "logistics": 5500}])
    out = "\n".join(texts(bot))
    assert "Логистика дороже" in out and "5 250 → <b>5 500 сум/шт.</b>" in out and "+4.8%" in out
    assert "Изменились ВГХ" in out and "Фактическая группа: MEDIUM → <b>LARGE</b>" in out
    assert "FBS/DBS-заказы: 1" in out and "Принять до 10.12 12:00" in out
    bot.clear()
    tg.sync_alerts(t, snap, [{**o, "logistics": 5500}])
    assert not any("Логистика" in x or "FBS/DBS" in x for x in texts(bot))


def hour_order(i, hour, price=100000, qty=1, commission=20000, logistics=5000, **kw):
    return {**order(i, price=price, qty=qty, **kw), "hour": hour, "commission": commission, "logistics": logistics}


def test_hourly_text_counts_payout_and_profit(client, owner):
    t = owner["tenant_id"]
    d = today()
    put(t, "order", "1:1", hour_order(1, 9, qty=2, commission=40000, logistics=10000))
    put(t, "order", "1:2", hour_order(2, 8))
    put(t, "order", "1:3", hour_order(3, 9, status="CANCELED", commission=0, logistics=0))
    text = rep.hourly_text(t, d, 9)
    assert "09:00–10:00" in text and "Товаров: <b>2</b>" in text and "200 000 сум" in text
    assert "К выплате: <b>150 000 сум</b>" in text and "Нет себестоимости" in text and "Отменено: <b>1</b> (100 000 сум)" in text
    assert "С начала дня</b> · 00:00–10:00" in text and "300 000 сум" in text
    with db() as c:
        c.execute("INSERT INTO costs VALUES(?,?,?)", (t, "1:1", 30000))
    text = rep.hourly_text(t, d, 9)
    assert "Оценка прибыли: <b>90 000 сум</b>" in text and "Маржа: <b>45.0%</b>" in text
    assert rep.hourly_text(t, d, 3) is None  # a quiet hour sends nothing


def test_daily_text_has_issued_and_expenses(client, owner):
    t = owner["tenant_id"]
    y = today() - timedelta(days=1)
    put(t, "order", "1:1", {**hour_order(1, 10, day=y.isoformat()), "issued": y.isoformat(), "sold": 1}, day=y.isoformat())
    put(t, "expense", "e1", {"id": "e1", "store_id": "1", "day": y.isoformat(), "amount": 5250, "category": "Logistika"}, day=y.isoformat())
    text = rep.daily_text(t, y)
    assert y.strftime("%d.%m.%Y") in text and "Выдано покупателям" in text and "Заказов: 1" in text
    assert "Расходы: 5 250 сум" in text and "Logistika: 5 250 сум" in text


def test_schedule_waits_for_a_sync_and_sends_once(client, owner, bot, monkeypatch):
    t = owner["tenant_id"]
    link(client, bot)
    client.patch("/api/birla/telegram/prefs", json={"quiet": False})
    d = today()
    put(t, "order", "1:1", hour_order(1, 9))
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success) VALUES('c',?,'T',?,?)",
                  (t, cipher().encrypt(b"x").decode(), datetime.combine(d, datetime.min.time(), TZ).replace(hour=9, minute=58).isoformat()))
    monkeypatch.setattr("backend.birla_ops.actions_data", lambda tenant, store="": {"actions": [
        {"tone": "danger", "title": "Пополните остатки", "value": "3 SKU", "items": ["Kitob"]}]})
    at = lambda h, m: datetime.combine(d, datetime.min.time(), TZ).replace(hour=h, minute=m)
    rep.tick(at(10, 6))
    assert not any("ЧАСОВОЙ ОТЧЁТ" in x for x in texts(bot))  # last sync finished before 10:00
    with db() as c:
        c.execute("UPDATE connections SET last_success=?", (at(10, 4).isoformat(),))
    rep.tick(at(10, 6))
    rep.tick(at(10, 7))
    assert sum("ЧАСОВОЙ ОТЧЁТ" in x for x in texts(bot)) == 1
    rep.tick(at(9, 1))
    assert any("План на день" in x and "Пополните остатки" in x for x in texts(bot))
    client.patch("/api/birla/telegram/prefs", json={"evening": False})
    rep.tick(at(21, 5))
    assert not any("Итоги дня —" in x and "🌙" in x for x in texts(bot))


def test_settings_buttons_in_the_bot(client, owner, bot):
    link(client, bot)
    tg.handle({"update_id": 7, "message": {"chat": {"id": 555, "type": "private"}, "text": "/settings"}})
    markup = [p for m, p in bot if m == "sendMessage"][-1]["reply_markup"]["inline_keyboard"]
    assert markup[0][0]["callback_data"] == "pref:enabled"
    assert markup[1][0]["callback_data"] == "pref:hourly" and markup[1][0]["text"].startswith("Включено ·")
    tg.handle({"update_id": 8, "callback_query": {"id": "q", "data": "pref:hourly",
                                                  "message": {"message_id": 3, "chat": {"id": 555}}}})
    assert client.get("/api/birla/telegram").json()["prefs"]["hourly"] is False
    edit = [p for m, p in bot if m == "editMessageReplyMarkup"][-1]
    assert edit["reply_markup"]["inline_keyboard"][1][0]["text"].startswith("Выключено ·")
    # Another chat cannot flip someone else's switches.
    tg.handle({"update_id": 9, "callback_query": {"id": "q2", "data": "pref:hourly", "message": {"message_id": 3, "chat": {"id": 999}}}})
    assert client.get("/api/birla/telegram").json()["prefs"]["hourly"] is False


def test_market_alerts_stay_silent_without_history_then_report(client, owner, bot, monkeypatch):
    t = owner["tenant_id"]
    put(t, "product", "1:1", product("1:1", product_id=100))
    with db() as c:
        c.execute("INSERT INTO pub_products(id,title,shop_slug,shop_title,min_price,category_path,status) VALUES('100','Mening kitobim','me','Me',60000,'Kitoblar','ok')")
        c.execute("INSERT INTO pub_products(id,title,shop_slug,shop_title,min_price,category_path,status) VALUES('200','Raqib kitobi','rival','Rival',80000,'Kitoblar','ok')")
    monkeypatch.setattr("backend.birla_market.rivals_data", lambda pid, limit=8: {"rivals": [
        {"id": "200", "title": "Raqib kitobi", "shop": "Rival", "price": 80000}]})
    assert rep.rivals_text(t) is None and rep.hits_text(t) is None  # no observations yet
    with db() as c:
        c.executemany("INSERT INTO pub_product_obs(product_id,observed_at,source,available,orders_counter) VALUES(?,?,?,?,?)", [
            ("200", "2026-12-01T10:00:00+00:00", "product_page", 50, 100),
            ("200", "2026-12-05T10:00:00+00:00", "product_page", 6, 140)])
    text = rep.rivals_text(t)
    assert "Raqib kitobi" in text and "Осталось 6 шт." in text and "Mening kitobim" in text
    assert rep.rivals_text(t) is None  # once a week per rival product
    hits = rep.hits_text(t)
    assert "Raqib kitobi" in hits and "+40 заказов за 4 дн." in hits


def test_master_switch_preserves_choices_and_blocks_all_automatic_messages(client, owner, bot):
    link(client, bot)
    s = client.patch('/api/birla/telegram/prefs?chat=555', json={'enabled':False, 'orders':False}).json()
    assert s['linked'] and not s['chats'][0]['enabled']
    for kind in tg.PREFS:
        tg.broadcast(owner['tenant_id'], kind, 'must not send')
    assert texts(bot) == []
    s = client.patch('/api/birla/telegram/prefs?chat=555', json={'enabled':True}).json()
    assert not s['chats'][0]['prefs']['orders']
    tg.broadcast(owner['tenant_id'], 'sync', 'resumed')
    assert texts(bot) == ['resumed']


def test_custom_quiet_hours_and_urgent_exception(client, owner, bot, monkeypatch):
    link(client, bot)
    r = client.patch('/api/birla/telegram/prefs', json={'quiet_start':'22:30','quiet_end':'07:15','urgent':True})
    assert r.status_code == 200
    prefs = tg.chat_prefs(555)
    for hour, minute, expected in [(22,29,False),(22,30,True),(0,0,True),(7,14,True),(7,15,False)]:
        assert tg.quiet_at(prefs, datetime(2026,12,14,hour,minute,tzinfo=TZ)) is expected
    monkeypatch.setattr(tg, 'quiet_at', lambda prefs, at=None: True)
    tg.broadcast(owner['tenant_id'], 'orders', 'silent order')
    tg.broadcast(owner['tenant_id'], 'fbs', 'urgent order')
    tg.broadcast(owner['tenant_id'], 'hourly', 'skip report', report_at=datetime(2026,12,14,23,tzinfo=TZ))
    sent = [p for m,p in bot if m == 'sendMessage']
    assert [p['text'] for p in sent] == ['silent order', 'urgent order']
    assert sent[0]['disable_notification'] and not sent[1].get('disable_notification')
    client.patch('/api/birla/telegram/prefs', json={'fbs':False})
    bot.clear()
    tg.broadcast(owner['tenant_id'], 'fbs', 'still disabled')
    assert not texts(bot)


def test_notification_settings_validation_and_chat_isolation(client, owner, bot):
    from tests.test_telegram import start
    link(client, bot)
    start(client.post('/api/birla/telegram/link').json()['url'].split('start=')[1], chat=777)
    for patch in [{'quiet_start':'24:00'}, {'quiet_end':'oops'}, {'quiet_start':'08:00'}, {'enabled':'false'}, {'urgent':1}]:
        assert client.patch('/api/birla/telegram/prefs', json=patch).status_code == 422
    assert client.patch('/api/birla/telegram/prefs?chat=999', json={'enabled':False}).status_code == 409
    client.patch('/api/birla/telegram/prefs?chat=555', json={'enabled':False,'quiet_start':'13:00','quiet_end':'14:00'})
    chats = {x['id']:x for x in client.get('/api/birla/telegram').json()['chats']}
    assert not chats['555']['enabled'] and chats['777']['enabled']
    assert chats['777']['quiet_start'] == '23:00'
    prefs = tg.chat_prefs(555)
    assert tg.quiet_at(prefs, datetime(2026,12,14,13,30,tzinfo=TZ))
    assert not tg.quiet_at(prefs, datetime(2026,12,14,14,0,tzinfo=TZ))
    tg.toggle_pref({'id':'q','data':'pref:enabled','message':{'chat':{'id':555},'message_id':1}})
    assert tg.chat_prefs(555)['enabled']


def test_report_schedule_defaults_validation_and_merging(client, owner, bot):
    link(client, bot)
    schedules = client.get('/api/birla/telegram').json()['chats'][0]['schedules']
    assert schedules['weekly'] == {'days':[6], 'time':'19:00'}
    assert schedules['daily'] == {'days':list(range(7)), 'time':'08:05'}
    for value in [None, [], {'orders':{'days':[0],'time':'09:00'}}, {'daily':{'days':[],'time':'09:00'}},
                  {'daily':{'days':[7],'time':'09:00'}}, {'daily':{'days':[True],'time':'09:00'}},
                  {'daily':{'days':[0,0],'time':'09:00'}}, {'daily':{'days':[0],'time':'24:00'}},
                  {'daily':{'days':[0]}}, {'daily':{'days':[0],'time':'09:00','extra':True}}]:
        assert client.patch('/api/birla/telegram/prefs', json={'schedules':value}).status_code == 422
    s = client.patch('/api/birla/telegram/prefs', json={'schedules':{'daily':{'days':[0,2,4],'time':'09:30'}}}).json()
    assert s['chats'][0]['schedules']['daily']['days'] == [0,2,4]
    client.patch('/api/birla/telegram/prefs', json={'schedules':{'weekly':{'days':[5],'time':'18:45'}}})
    saved = client.get('/api/birla/telegram').json()['chats'][0]['schedules']
    assert saved['daily']['time'] == '09:30' and saved['weekly']['time'] == '18:45'
    client.patch('/api/birla/telegram/prefs', json={'enabled':False})
    assert client.get('/api/birla/telegram').json()['chats'][0]['schedules'] == saved


def test_custom_report_schedule_is_per_chat_and_once_per_day(client, owner, bot, monkeypatch):
    from tests.test_telegram import start
    link(client, bot)
    start(client.post('/api/birla/telegram/link').json()['url'].split('start=')[1], chat=777)
    for chat, time in [(555,'09:30'),(777,'10:45')]:
        client.patch(f'/api/birla/telegram/prefs?chat={chat}', json={**{k:False for k in tg.PREFS}, 'daily':True,
            'quiet':False, 'schedules':{'daily':{'days':[0,2], 'time':time}}})
    monday = datetime(2026,12,14,0,0,tzinfo=TZ)
    monkeypatch.setattr(rep,'last_sync',lambda tenant: monday.replace(hour=23))
    monkeypatch.setattr(rep,'daily_text',lambda tenant, day: f'report {day}')
    bot.clear()
    rep.tick(monday.replace(hour=9,minute=29)); assert not texts(bot)
    rep.tick(monday.replace(hour=9,minute=30)); assert len(texts(bot,555)) == 1 and not texts(bot,777)
    rep.tick(monday.replace(hour=10,minute=45)); assert len(texts(bot,777)) == 1
    rep.tick(monday.replace(hour=10,minute=46)); assert len(texts(bot,555)) == len(texts(bot,777)) == 1
    # Editing the time after delivery does not produce another copy today.
    client.patch('/api/birla/telegram/prefs?chat=555',json={'schedules':{'daily':{'days':[0,2],'time':'11:00'}}})
    rep.tick(monday.replace(hour=11)); assert len(texts(bot,555)) == 1
    rep.tick(monday.replace(day=15,hour=11)); assert len(texts(bot,555)) == 1  # Tuesday not selected


def test_custom_schedules_wait_for_data_respect_pause_and_expire(client, owner, bot, monkeypatch):
    link(client, bot)
    now = datetime(2026,12,14,6,10,tzinfo=TZ)
    client.patch('/api/birla/telegram/prefs',json={**{k:False for k in tg.PREFS},'morning':True,
        'schedules':{'morning':{'days':[0],'time':'06:10'}}})
    monkeypatch.setattr(rep,'morning_text',lambda tenant, day:'morning')
    monkeypatch.setattr(rep,'last_sync',lambda tenant: now - timedelta(minutes=1))
    rep.tick(now); assert not texts(bot)
    monkeypatch.setattr(rep,'last_sync',lambda tenant: now)
    client.patch('/api/birla/telegram/prefs',json={'enabled':False})
    rep.tick(now); assert not texts(bot)
    client.patch('/api/birla/telegram/prefs',json={'enabled':True})
    rep.tick(now)
    sent = [p for m,p in bot if m == 'sendPhoto']
    assert len(sent) == 1 and sent[0]['disable_notification']  # user's quiet hours still apply
    with db() as c: c.execute('DELETE FROM telegram_sent')
    bot.clear()
    rep.tick(now + timedelta(hours=3)); assert not texts(bot)


def test_report_retry_isolated_and_legacy_delivery_not_repeated(client, owner, bot, monkeypatch):
    link(client,bot)
    now = datetime(2026,12,14,9,tzinfo=TZ)
    client.patch('/api/birla/telegram/prefs',json={**{k:False for k in tg.PREFS},'plan':True})
    monkeypatch.setattr(rep,'plan_text',lambda tenant:'plan')
    original = tg.send
    monkeypatch.setattr(tg,'send',lambda *a,**k:False)
    rep.tick(now)
    monkeypatch.setattr(tg,'send',original)
    rep.tick(now + timedelta(minutes=1)); rep.tick(now + timedelta(minutes=2))
    assert texts(bot) == ['plan']
    with db() as c: c.execute('DELETE FROM telegram_sent')
    bot.clear()
    tg.fresh(owner['tenant_id'], [f'plan:{now.date()}'])
    rep.tick(now); assert not texts(bot)


def test_weekly_and_market_reports_can_use_selected_days(client, owner, bot, monkeypatch):
    link(client,bot)
    now = datetime(2026,12,14,15,20,tzinfo=TZ)
    client.patch('/api/birla/telegram/prefs',json={**{k:False for k in tg.PREFS},'weekly':True,'hits':True,
        'schedules':{k:{'days':[0,2],'time':'15:20'} for k in ['weekly','hits']}})
    monkeypatch.setattr(rep,'weekly_text',lambda tenant,end:f'week ending {end}')
    monkeypatch.setattr(rep,'hits_text',lambda tenant:'market report')
    rep.tick(now); rep.tick(now)
    assert len(texts(bot)) == 2 and 'market report' in texts(bot)
    rep.tick(now + timedelta(days=2))
    assert len(texts(bot)) == 4
