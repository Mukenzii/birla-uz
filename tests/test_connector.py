import json
import time
from datetime import date, datetime, timedelta, timezone
from email.utils import format_datetime
import httpx
import pytest
from backend.uzum import pages,get,ImportFailure,RateLimited,retry_deadline,run_sync
from backend.db import db, init
from backend.security import cipher

def test_pagination_and_duplicate_detection(monkeypatch):
    monkeypatch.setattr("backend.uzum.get",lambda c,p,args:{"items":[{"id":args["page"]}],"total":2})
    assert len(pages(None,"/",{},"items","total"))==2
    monkeypatch.setattr("backend.uzum.get",lambda *a:{"items":[{"id":1}],"total":2})
    with pytest.raises(ImportFailure):pages(None,"/",{},"items","total")

def test_retry_and_no_error_body_disclosure(monkeypatch):
    monkeypatch.setattr("backend.uzum.time.sleep",lambda s:None)
    calls=[]
    def handler(req):
        calls.append(req)
        return httpx.Response(503 if len(calls)<3 else 200,json={"ok":True},headers={"Retry-After":"0"})
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:assert get(c,"/test")=={"ok":True}
    assert len(calls)==3
    with httpx.Client(transport=httpx.MockTransport(lambda r:httpx.Response(403,text="secret"))) as c:
        with pytest.raises(ImportFailure) as e:get(c,"/")
        assert "secret" not in str(e.value)

@pytest.mark.parametrize("header,delay", [
    ("7200", 7200), ("0", 1), (None, 900), ("garbage", 900),
    ("-1", 900), ("NaN", 900), ("inf", 900), ("9" * 400, 900),
])
def test_retry_after_seconds_and_invalid_values(header, delay):
    assert retry_deadline(header, now=1800000000) == 1800000000 + delay

def test_retry_after_http_date():
    now = 1800000000
    header = format_datetime(datetime.fromtimestamp(now + 5400, timezone.utc), usegmt=True)
    assert retry_deadline(header, now) == now + 5400
    assert retry_deadline(header, now + 6000) == now + 6001

def test_429_stops_requests_without_sleep_or_response_disclosure(monkeypatch):
    calls = []
    monkeypatch.setattr("backend.uzum.time.sleep", lambda _: pytest.fail("Must defer, not sleep"))
    def handler(request):
        calls.append(request)
        return httpx.Response(429, text="secret upstream response", headers={"Retry-After": "7200"})
    before = time.time()
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        with pytest.raises(RateLimited) as caught:
            get(c, "/test")
    assert len(calls) == 1
    assert before + 7200 <= caught.value.retry_until <= time.time() + 7200
    assert "secret" not in str(caught.value)

def test_cooldown_survives_restart_and_toggle_then_success(client, owner, monkeypatch):
    tenant = owner["tenant_id"]
    clock = [time.time()]
    monkeypatch.setattr("backend.uzum.time.time", lambda: clock[0])
    until = clock[0] + 7200
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success) VALUES(?,?,?,?,?)",
                  ("limited", tenant, "Uzum", cipher().encrypt(b"not-real").decode(), "2026-12-01T12:00:00+05:00"))
        c.execute("INSERT INTO records VALUES(?,?,?,?,?,?)",
                  (tenant, "product", "old", "shop", "2026-12-01", json.dumps({"sku": "old", "stock": 5})))
    calls = []
    def collect(_, report=None, days=90, **_k):
        calls.append(1)
        if report:
            report("shops", force=True)
        raise RateLimited(until)
    monkeypatch.setattr("backend.uzum.collect", collect)
    run_sync("limited")
    init()  # Idempotent migration/startup must retain the deadline.
    with db() as c:
        row = c.execute("SELECT * FROM connections WHERE id='limited'").fetchone()
        assert row["state"] == "waiting"
        assert row["progress"] is None
        assert row["retry_until"] == row["next_run"] == until
        assert row["last_success"] == "2026-12-01T12:00:00+05:00"
        assert c.execute("SELECT COUNT(*) FROM records").fetchone()[0] == 1
        assert c.execute("SELECT state FROM jobs").fetchone()[0] == "waiting"
    response = client.post("/api/connections/limited/sync")
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "7200"
    run_sync("limited")  # Worker guard also protects already-queued requests.
    assert client.patch("/api/birla/catalog/connections/limited", json={"enabled": False}).status_code == 200
    run_sync("limited")
    assert client.patch("/api/birla/catalog/connections/limited", json={"enabled": True}).status_code == 200
    assert client.post("/api/connections/limited/sync").status_code == 429
    catalog = client.get("/api/birla/catalog/stores").json()["connections"][0]
    assert catalog["state"] == "waiting" and catalog["next_sync"] == until
    assert catalog["retry_until"] == until
    assert "secret" not in catalog
    assert client.get("/api/birla/overview").json()["connections"][0]["retry_until"] == until
    assert len(calls) == 1
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 1
    clock[0] = until + 1
    monkeypatch.setattr("backend.uzum.collect", lambda _, report=None, days=90, **_k: ([], [], [], []))
    assert client.post("/api/connections/limited/sync").status_code == 200
    with db() as c:
        row = c.execute("SELECT * FROM connections WHERE id='limited'").fetchone()
        assert row["state"] == "ready" and row["retry_until"] == 0 and row["error"] is None
        assert c.execute("SELECT COUNT(*) FROM jobs WHERE state='done'").fetchone()[0] == 1

def test_existing_429_error_becomes_waiting_without_losing_deadline(client, owner):
    until = time.time() + 3600
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,error,next_run) VALUES(?,?,?,?,?,?,?)",
                  ("old-429", owner["tenant_id"], "Uzum", "encrypted", "error",
                   "Uzum HTTP 429. Keyinroq qayta uriniladi.", until))
    init()
    init()
    with db() as c:
        row = c.execute("SELECT state,error,retry_until,next_run FROM connections WHERE id='old-429'").fetchone()
        assert row["state"] == "waiting"
        assert row["retry_until"] == row["next_run"] == until
        assert "Uzum" in row["error"] and "HTTP 429" not in row["error"]

def test_failed_import_preserves_data(client,owner,monkeypatch):
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",("c",t,"Test",cipher().encrypt(b"not-real").decode()))
        c.execute("INSERT INTO records VALUES(?,?,?,?,?,?)",(t,"product","s","shop","2026-12-01",json.dumps({"sku":"s","title":"Existing","store_id":"shop","stock":5})))
    def fail(s,report=None,days=90,**_k):raise ImportFailure("incomplete pages")
    monkeypatch.setattr("backend.uzum.collect",fail)
    run_sync("c")
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM records").fetchone()[0]==1
        assert c.execute("SELECT state FROM connections").fetchone()[0]=="error"
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="error"

def test_successful_sync_adopts_csv_store_and_keeps_each_sku(client,owner,monkeypatch):
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",("c",t,"Test",cipher().encrypt(b"not-real").decode()))
        c.execute("INSERT INTO stores VALUES(?,?,?,?)",("shop",t,None,"Imported"))
    items=[{"sku":f"shop:{i}","title":"Same book","store_id":"shop","stock":i} for i in (1,2,3)]
    monkeypatch.setattr("backend.uzum.collect",lambda s,report=None,days=90,**_k:([{"id":"shop","name":"Live"}],items,[],[]))
    run_sync("c")
    with db() as c:
        assert c.execute("SELECT connection_id FROM stores").fetchone()[0]=="c"
        assert c.execute("SELECT COUNT(*) FROM records WHERE kind='product'").fetchone()[0]==3
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="done"


def test_sync_reports_live_progress(client,owner,monkeypatch):
    """Each page of an import updates the connection's progress; it is cleared when the import ends."""
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",("c",t,"Test",cipher().encrypt(b"not-real").decode()))
    seen=[]
    def fake_get(client,path,params=None):
        if path=="/v1/shops":return [{"id":1,"name":"Live"}]
        page=params["page"]
        if "product" in path:return {"productList":[{"productId":page,"skuList":[]}],"totalProductsAmount":2}
        if "orders" in path:return {"orderItems":[{"id":page,"shopId":1,"orderId":page,"amount":1,"date":0,"status":"CANCELED"}],"totalElements":4}
        return {"payload":{"payments":[]}}
    def snapshot(*a):
        with db() as c:seen.append(json.loads(c.execute("SELECT progress FROM connections").fetchone()[0] or "null"))
    monkeypatch.setattr("backend.uzum.get",fake_get)
    monkeypatch.setattr("backend.uzum.time.monotonic",iter(range(0,1000,5)).__next__)
    real=__import__("backend.uzum",fromlist=["Progress"]).Progress.__call__
    def spy(self,*a,**k):
        real(self,*a,**k);snapshot()
    monkeypatch.setattr("backend.uzum.Progress.__call__",spy)
    run_sync("c")
    stages=[s["stage"] for s in seen if s]
    assert stages[0]=="shops" and "products" in stages and "orders" in stages and stages[-1]=="saving"
    orders=[s for s in seen if s and s["stage"]=="orders"]
    assert [o["done"] for o in orders]==[1,2,3,4] and orders[-1]["total"]==4
    percents=[s["percent"] for s in seen if s]
    assert percents==sorted(percents) and percents[-1]<100
    with db() as c:
        row=c.execute("SELECT state,progress FROM connections").fetchone()
        assert row["state"]=="ready" and row["progress"] is None

def test_restart_releases_stuck_sync(client,owner):
    from backend.db import init
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,next_run) VALUES('c',?,'T','x','running',99999999999)",(t,))
        c.execute("INSERT INTO jobs VALUES('j',?,'c','running','2026-12-07T10:00:00',NULL,NULL)",(t,))
    init()
    with db() as c:
        assert c.execute("SELECT state,next_run FROM connections").fetchone()[:]==("pending",0)
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="error"

def test_429_logs_uzum_reason_without_key(caplog):
    import logging
    def handler(request):
        return httpx.Response(429, text='{"message":"limit"}', headers={"X-RateLimit-Limit-Per-Day": "1000"})
    with caplog.at_level(logging.WARNING, logger="uvicorn.error"):
        with httpx.Client(transport=httpx.MockTransport(handler), headers={"Authorization": "super-secret-key"}) as c:
            with pytest.raises(RateLimited):get(c, "/v1/shops")
    assert "limit-per-day" in caplog.text.lower() and "limit" in caplog.text and "super-secret-key" not in caplog.text

def test_requests_are_spaced_to_uzum_replenish_rate(monkeypatch):
    clock = [100.0]; slept = []
    monkeypatch.setattr("backend.uzum.time.monotonic", lambda: clock[0])
    def sleep(s): slept.append(round(s, 3)); clock[0] += s
    monkeypatch.setattr("backend.uzum.time.sleep", sleep)
    handler = lambda r: httpx.Response(200, json={"ok": 1}, headers={"X-RateLimit-Replenish-Rate": "2"})
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        for _ in range(3): get(c, "/x")
    assert slept == [0.625, 0.625]  # 2 per second with a 25% margin

def test_per_second_429_retries_in_place_instead_of_waiting_15_minutes(monkeypatch):
    clock = [100.0]; calls = []
    monkeypatch.setattr("backend.uzum.time.monotonic", lambda: clock[0])
    monkeypatch.setattr("backend.uzum.time.sleep", lambda s: clock.__setitem__(0, clock[0] + s))
    burst = {"X-RateLimit-Remaining": "0", "X-RateLimit-Burst-Capacity": "2", "X-RateLimit-Replenish-Rate": "2"}
    def handler(request):
        calls.append(request)
        return httpx.Response(429 if len(calls) < 3 else 200, json={"ok": 1}, headers=burst)
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:assert get(c, "/x") == {"ok": 1}
    assert len(calls) == 3
    always = lambda r: httpx.Response(429, headers=burst)
    with httpx.Client(transport=httpx.MockTransport(always)) as c:
        with pytest.raises(RateLimited):get(c, "/x")

def test_full_history_only_on_first_sync_then_quick_and_daily_recheck(client, owner, monkeypatch):
    t = owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES('c',?,'T',?)", (t, cipher().encrypt(b"x").decode()))
    asked = []
    def collect(_, report=None, days=90, known=None):
        asked.append((days, known, report.mode));return [{"id": "s1", "name": "S"}], [], [], []
    monkeypatch.setattr("backend.uzum.collect", collect)
    run_sync("c")  # first sync: the whole history
    run_sync("c")  # right after: today and the overlap only
    with db() as c:c.execute("UPDATE connections SET last_full=?", (time.time() - 25 * 3600,))
    run_sync("c")  # a day later: the two-week re-check, never 90 days again
    run_sync("c")
    assert asked == [(90, None, "full"), (2, {"s1"}, "quick"), (14, {"s1"}, "recheck"), (2, {"s1"}, "quick")]
    with db() as c:
        assert [r[0] for r in c.execute("SELECT message FROM jobs ORDER BY started_at")][-2].endswith("14 kun")

def test_quick_window_covers_days_since_last_success(client, owner, monkeypatch):
    from backend.uzum import sync_window, today
    old = (datetime.combine(today() - timedelta(days=5), datetime.min.time())).isoformat() + "+05:00"
    assert sync_window({"last_success": None, "last_full": 0}) == ("full", 90)
    assert sync_window({"last_success": old, "last_full": time.time()}) == ("quick", 7)
    assert sync_window({"last_success": old, "last_full": time.time() - 25 * 3600}) == ("recheck", 14)

def test_new_shop_gets_full_history_and_no_alerts(client, owner, monkeypatch):
    t = owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success,last_full) VALUES('c',?,'T',?,?,?)",
                  (t, cipher().encrypt(b"x").decode(), datetime.now().astimezone().isoformat(), time.time()))
        c.execute("INSERT INTO stores VALUES('s1',?,'c','Old')", (t,))
        from backend.uzum import today
        old_day = (today() - timedelta(days=30)).isoformat()
        for sid in ("s1", "s2"):
            c.execute("INSERT INTO records VALUES(?,?,?,?,?,?)", (t, "order", sid + ":old", sid, old_day, json.dumps({"id": sid + ":old", "store_id": sid})))
    seen = {}
    def collect(_, report=None, days=90, known=None):
        seen.update(days=days, known=known)
        return [{"id": "s1", "name": "Old"}, {"id": "s2", "name": "New"}], [], [], [], {"rows": [], "shops": []}, {"s1": days, "s2": 90}
    alerted = []
    monkeypatch.setattr("backend.uzum.collect", collect)
    def alerts(tenant, before, orders):alerted.append(orders)
    monkeypatch.setattr("backend.telegram_bot.sync_alerts", alerts)
    monkeypatch.setattr("backend.telegram_bot.run_safely", lambda fn, *a, **k: fn(*a, **k) if fn is alerts else None)
    run_sync("c")
    assert seen == {"days": 2, "known": {"s1"}}
    with db() as c:
        left = {r[0] for r in c.execute("SELECT id FROM records WHERE kind='order'")}
    assert left == {"s1:old"}  # outside s1's 2-day window it stays; s2's 90-day window replaced it
    assert alerted == [[]]

def test_network_errors_are_retried(monkeypatch):
    from backend.uzum import get
    monkeypatch.setattr("backend.uzum.time.sleep", lambda s: None)
    calls = []
    def flaky(request):
        calls.append(1)
        if len(calls) < 3:raise httpx.ReadTimeout("slow", request=request)
        return httpx.Response(200, json={"ok": True})
    with httpx.Client(transport=httpx.MockTransport(flaky)) as c:
        assert get(c, "/x") == {"ok": True}
    def down(request):raise httpx.ConnectError("down", request=request)
    with httpx.Client(transport=httpx.MockTransport(down)) as c:
        with pytest.raises(httpx.ConnectError):get(c, "/x")

def test_expenses_are_read_in_windows_under_uzum_page_cap(monkeypatch):
    from backend.uzum import collect
    windows = []
    def fake_get(client, path, params=None):
        if path == "/v1/shops": return [{"id": 1, "name": "Live"}]
        if "product" in path: return {"productList": [], "totalProductsAmount": 0}
        if "orders" in path: return {"orderItems": [], "totalElements": 0}
        windows.append((params["dateFrom"], params["dateTo"]))
        # The same payment can sit on a window edge: it must be kept once.
        return {"payload": {"payments": [{"id": 7, "shopId": 1, "status": "CONFIRMED", "paymentPrice": 500,
                                           "dateCreated": 1796700000000, "source": "Логистика"}]}}
    monkeypatch.setattr("backend.uzum.get", fake_get)
    shops, products, orders, expenses = collect("x", days=90)[:4]
    assert len(windows) == 9 and all(b - a < 10 * 86400000 + 3600000 for a, b in windows)
    assert all(windows[k][1] + 1 == windows[k + 1][0] for k in range(8))
    assert len(expenses) == 1 and expenses[0]["amount"] == 500
