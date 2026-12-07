import json
from datetime import timedelta

from conftest import register
from backend.analytics import today
from backend.db import db


def put(tenant, kind, rid, store, day, payload):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)", (tenant, kind, rid, store, day, json.dumps(payload)))


def order(i, day, **kw):
    base = {"id": f"s1:{i}", "order_id": str(1000 + i), "sku": "s1:11", "title": "Kitob", "store_id": "s1", "day": day,
            "ordered": 1, "sold": 0, "cancelled": 0, "returned": 0, "price": 100000, "revenue": 0,
            "commission": 0, "logistics": 0, "status": "PROCESSING", "financial_complete": True, "source": "uzum"}
    base.update(kw)
    return base


def seed(tenant):
    now = today()
    with db() as c:
        c.execute("INSERT INTO stores VALUES(?,?,?,?)", ("s1", tenant, None, "Birla Shop"))
        c.execute("INSERT INTO costs VALUES(?,?,?)", (tenant, "s1:11", 40000))
    put(tenant, "product", "s1:11", "s1", now.isoformat(),
        {"sku": "s1:11", "store_id": "s1", "title": "Kitob", "category": "Kitoblar", "price": 100000})
    d = lambda n: (now - timedelta(days=n)).isoformat()
    # issued 5 days ago -> due in 5 + 3 - 5 ... order date 5 days ago + 3 + 10 = today + 8
    put(tenant, "order", "s1:1", "s1", d(5), order(1, d(5), ordered=2, sold=2, revenue=200000, commission=30000, logistics=10000))
    put(tenant, "order", "s1:2", "s1", d(2), order(2, d(2)))                       # open, in transit
    put(tenant, "order", "s1:3", "s1", d(30), order(3, d(30), returned=1))          # returned
    put(tenant, "order", "s1:4", "s1", d(3), order(4, d(3), cancelled=1, status="CANCELED"))
    put(tenant, "order", "s1:5", "s1", d(40), order(5, d(40), sold=1, revenue=100000, commission=15000, logistics=5000))
    put(tenant, "expense", "uzum:s1:9", "s1", d(1), {"id": "uzum:s1:9", "store_id": "s1", "day": d(1), "amount": 7000,
                                                     "category": "Logistika", "note": "Yetkazish"})
    put(tenant, "expense", "uzum:s1:10", "s1", d(1), {"id": "uzum:s1:10", "store_id": "s1", "day": d(1), "amount": -2000,
                                                      "category": "Uzum Market", "note": "Qaytim"})
    return now


def test_overview_requires_login(client):
    assert client.get("/api/birla/overview").status_code == 401


def test_overview_empty_live(client, owner):
    r = client.get("/api/birla/overview").json()
    assert r["mode"] == "live" and r["has_data"] is False
    assert r["finance"]["sales"] == [] and r["finance"]["forecast"] == []
    assert r["finance"]["assumptions"]["buyout_rate"] is None


def test_overview_shapes_and_formulas(client, owner):
    now = seed(owner["tenant_id"])
    r = client.get("/api/birla/overview").json()
    f = r["finance"]
    assert r["has_data"] and r["stores"] == [{"id": "s1", "name": "Birla Shop"}]
    # cancelled-only row excluded from sales; costs from tenant table; unsold rows have null payout
    assert {s["id"] for s in f["sales"]} == {"1001", "1002", "1003", "1005"}
    sold = next(s for s in f["sales"] if s["id"] == "1001")
    assert sold["payout"] == 160000 and sold["cost"] == 40000 and sold["shop"] == "Birla Shop" and sold["received"] == ""
    assert next(s for s in f["sales"] if s["id"] == "1002")["payout"] is None
    # buyout = sold 3 / (3 sold + 1 returned + 1 cancelled); fees = 60000 / 300000
    a = f["assumptions"]
    assert a["buyout_rate"] == 0.6 and a["fee_ratio"] == 0.2
    by_date = {x["date"]: x for x in f["forecast"]}
    confirmed_due = (now + timedelta(days=-5 + 3 + 10)).isoformat()
    assert by_date[confirmed_due]["confirmed"] == 160000
    estimated_due = (now + timedelta(days=-2 + 3 + 10)).isoformat()
    assert by_date[estimated_due]["estimated"] == round(100000 * 0.6 * 0.8)
    # the 40-day-old sale is due in the past -> treated as paid, not forecast
    assert sum(x["confirmed"] for x in f["forecast"]) == 160000
    assert f["transit"]["all"] == {"amount": 100000, "units": 1, "buyout": 60.0}
    kinds = {e["id"]: (e["kind"], e["amount"]) for e in f["expenses"]}
    assert kinds == {"uzum:s1:9": ("Оплата", 7000), "uzum:s1:10": ("Возврат", 2000)}
    b = r["buyouts"]
    assert [v["id"] for v in b["variants"]] == ["s1:11"] and b["variants"][0]["cost"] == 40000
    statuses = sorted((o["status"], o["qty"]) for o in b["orders"])
    assert statuses == [("bought", 1), ("bought", 2), ("cancelled", 1), ("returned", 1), ("transit", 1)]
    assert all(o["received"] is None for o in b["orders"])


def test_overview_tenant_isolation_and_store_filter(client, owner):
    seed(owner["tenant_id"])
    assert client.get("/api/birla/overview?store=other").json()["has_data"] is False
    register(client, "second@example.test")
    assert client.get("/api/birla/overview").json()["has_data"] is False


def test_birla_origin_allowed_outside_production(client):
    r = client.post("/api/auth/logout", headers={"Origin": "http://127.0.0.1:5178"}, json={})
    assert r.status_code == 200
    assert client.post("/api/auth/logout", headers={"Origin": "http://127.0.0.1:9999"}, json={}).status_code == 403
