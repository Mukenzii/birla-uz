import json
from datetime import datetime, timedelta

import pytest

from conftest import register
from backend import birla_market
from backend.analytics import TZ, today
from backend.db import db
from backend.uzum import fbs_orders, split_cancel, when


def put(tenant, kind, rid, store, day, payload):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)", (tenant, kind, rid, store, day, json.dumps(payload)))


def d(n):
    return (today() - timedelta(days=n)).isoformat()


def order(i, day, **kw):
    base = {"id": f"s1:{i}", "order_id": str(1000 + i), "sku": "s1:11", "title": "Kitob", "store_id": "s1", "day": day,
            "ordered": 1, "sold": 0, "cancelled": 0, "returned": 0, "price": 100000, "revenue": 0,
            "commission": 0, "logistics": 0, "status": "PROCESSING", "source": "uzum"}
    base.update(kw)
    return base


def test_cancelled_lines_are_not_counted_as_returns():
    # Uzum: CANCELED line with amount 0 and the units in amountReturns.
    assert split_cancel("CANCELED", False, 0, 0, 1) == (1, 0)      # never reached the buyer: a cancellation
    assert split_cancel("CANCELED", True, 1, 0, 1) == (0, 1)       # received, then returned
    assert split_cancel("TO_WITHDRAW", True, 3, 0, 1) == (0, 1)
    assert split_cancel("PROCESSING", False, 2, 0, 1) == (0, 0)


def test_dates_in_seconds_milliseconds_and_iso():
    assert when(1796700000) == when(1796700000000) == when("1796700000")
    assert when("2026-12-09T10:15:00Z") == "2026-12-09T15:15+05:00"  # Tashkent time
    assert when(None) is None and when("bad") is None


def test_fbs_orders_keep_no_customer_data(monkeypatch):
    calls = []

    def fake_get(client, path, params=None):
        calls.append((path, params))
        assert params["size"] == 50 and params["dateFrom"] < 1e11  # seconds, not milliseconds
        page = params["page"]
        if params["status"] != "CREATED":  # Uzum answers one status per request; the rest are empty here
            return {"payload": {"orders": [], "totalAmount": 0}}
        orders = [{"id": page * 50 + k, "status": "CREATED", "scheme": "DBS", "dateCreated": 1796700000000, "price": 5000,
                   "acceptUntil": 1796710000000, "deliveryInfo": {"customerFullname": "Ism", "customerPhone": "+998",
                                                                  "deliveryAddress": "Manzil"},
                   "orderItems": [{"productTitle": "Kitob", "amount": 2, "skuTitle": "SKU-1"}]} for k in range(50 if page == 0 else 3)]
        return {"payload": {"orders": orders, "totalAmount": 53}}

    monkeypatch.setattr("backend.uzum.get", fake_get)
    start = datetime(2026, 12, 1, tzinfo=TZ)
    rows = fbs_orders(None, "7", start, start + timedelta(days=14))
    assert len(rows) == 53 and len(calls) == 2 + 10  # two pages of CREATED, one empty page per other status
    from backend.uzum import FBS_STATUSES
    assert [c[1]["status"] for c in calls if c[1]["page"] == 0] == list(FBS_STATUSES)
    assert all(c[1]["shopIds"] == "7" for c in calls)
    text = json.dumps(rows, ensure_ascii=False)
    assert "Ism" not in text and "+998" not in text and "Manzil" not in text
    assert rows[0]["items"] == [{"title": "Kitob", "sku": "SKU-1", "amount": 2, "price": None}]
    assert rows[0]["scheme"] == "DBS" and rows[0]["accept_until"]


def test_returns_warehouse_fbs_hours_and_actions(client):
    me = register(client, "ops@example.test")
    t = me["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO stores VALUES(?,?,?,?)", ("s1", t, None, "Birla Shop"))
        c.execute("INSERT INTO costs VALUES(?,?,?)", (t, "s1:11", 150000))
    put(t, "product", "s1:11", "s1", d(0), {"sku": "s1:11", "store_id": "s1", "title": "Kitob", "price": 100000,
                                             "stock": 0, "fbo": 0, "dim_group": "SMALL", "dim_actual": "MEDIUM",
                                             "paid_storage": True, "paid_price": 24, "paid_amount": 48,
                                             "missing": 1, "defected": 2, "blocked": True})
    put(t, "order", "s1:1", "s1", d(2), order(1, d(2), issued=d(1), ordered=2, sold=1, returned=1, revenue=100000,
                                               hour=14, return_cause="Не подошёл размер"))
    put(t, "order", "s1:2", "s1", d(3), order(2, d(3), cancelled=1, status="CANCELED", hour=14))
    put(t, "order", "s1:3", "s1", d(4), order(3, d(4), sold=1, revenue=100000, issued=d(3), hour=9))
    put(t, "fbs", "fbs:s1:1", "s1", d(0), {"id": "fbs:s1:1", "order_id": "1", "store_id": "s1", "status": "CREATED",
                                            "scheme": "FBS", "created": d(0) + "T10:00", "accept_until": d(0) + "T20:00",
                                            "items": [{"title": "Kitob", "amount": 2}]})

    r = client.get("/api/birla/ops/returns?days=30").json()
    assert r["totals"]["units"] == 1 and r["totals"]["cancelled"] == 1
    assert r["reasons"] == [{"cause": "Не подошёл размер", "units": 1, "share": 100.0}]
    assert r["lost"][0]["missing"] == 1 and r["lost"][0]["value"] == 300000

    w = client.get("/api/birla/ops/warehouse").json()
    assert w["ready"] and w["totals"]["mismatches"] == 1 and w["totals"]["paid_per_day"] == 48 and w["totals"]["blocked"] == 1

    f = client.get("/api/birla/ops/fbs").json()
    assert f["ready"] and {g["group"]: g["count"] for g in f["groups"]}["Новые"] == 1 and f["orders"][0]["units"] == 2

    h = client.get("/api/birla/ops/hours?days=30").json()
    assert h["ready"] and h["peak"] == 14 and h["hours"][14]["orders"] == 2

    codes = {a["code"] for a in client.get("/api/birla/ops/actions").json()["actions"]}
    assert {"fbs_new", "low_stock", "paid_storage", "dims", "blocked", "lost", "losing"} <= codes

    assert client.get("/api/birla/ops/returns?days=0").status_code == 422


def test_dimension_changes_are_recorded(client):
    from backend.uzum import dim_changes
    me = register(client, "dims@example.test")
    t = me["tenant_id"]
    put(t, "product", "s1:11", "s1", d(0), {"sku": "s1:11", "store_id": "s1", "title": "Kitob", "dim_group": "SMALL"})
    with db() as c:
        dim_changes(c, t, ["s1"], [{"sku": "s1:11", "title": "Kitob", "dim_group": "MEDIUM", "dim_actual": "LARGE"}])
        rows = [dict(r) for r in c.execute("SELECT field,before,after FROM birla_dim_history WHERE tenant_id=?", (t,))]
    assert rows == [{"field": "dim_group", "before": "SMALL", "after": "MEDIUM"}]  # first sight of dim_actual is not a change


@pytest.fixture
def market(client):
    birla_market._cache.clear()
    with db() as c:
        c.execute("INSERT INTO pub_shops(slug,title,rating,reviews,orders,total_products,official,registered_at,observed_at,median_price,status)"
                  " VALUES('a','Shop A',4.8,100,1200,10,1,'2025-12-01T00:00:00+00:00','2026-12-01T00:00:00+00:00',50000,'ok'),"
                  "('b','Shop B',4.5,10,120,5,0,'2026-06-01T00:00:00+00:00','2026-12-01T00:00:00+00:00',20000,'ok')")
        rows = []
        for i in range(12):
            rows.append((str(i), f"Qizil kitob roman {i}", "a" if i % 2 else "b", "Shop A" if i % 2 else "Shop B", 5,
                         "Romanlar", "Kitoblar / Badiiy / Romanlar", 4.5 + i * 0.03, i * 10, 1, 10000 + i * 5000,
                         20000 + i * 5000 if i % 3 == 0 else None, "FBO" if i < 6 else "FBS"))
        c.executemany("INSERT INTO pub_products(id,title,shop_slug,shop_title,category_id,category,category_path,rating,reviews,"
                      "available,min_price,full_price,stock_type,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'ok')", rows)
    yield
    birla_market._cache.clear()


def test_market_categories_shops_and_compare(client, market):
    register(client, "market@example.test")
    cats = client.get("/api/birla/market/categories").json()
    assert cats["totals"]["products"] == 12 and cats["categories"][0]["title"] == "Kitoblar"
    assert cats["categories"][0]["children"][0]["path"] == "Kitoblar / Badiiy"

    cat = client.get("/api/birla/market/category", params={"path": "Kitoblar", "shop": "a"}).json()
    assert cat["top"][0]["id"] == "11" and cat["formula"]["top"]["median_reviews"] is not None
    assert sum(s["products"] for s in cat["segments"]) == 12 and all(m["shop_slug"] == "a" for m in cat["mine"])
    assert client.get("/api/birla/market/category", params={"path": "Yo'q"}).status_code == 404

    shops = client.get("/api/birla/market/shops?sort=revenue").json()
    assert shops["rows"][0]["slug"] == "a" and shops["rows"][0]["basis"] == "lifetime"
    assert shops["rows"][0]["monthly_revenue"] > shops["rows"][1]["monthly_revenue"] > 0
    assert client.get("/api/birla/market/shops?sort=bad").status_code == 422

    rivals = client.get("/api/birla/market/rivals?id=1").json()["rivals"]
    assert rivals and all(r["shop_slug"] != "a" for r in rivals)

    cmp = client.get("/api/birla/market/compare?a=1&b=10").json()
    assert cmp["mine"]["id"] == "1" and cmp["rival"]["id"] == "10" and "_tokens" not in cmp["mine"]
    assert any(t["code"] == "reviews" for t in cmp["tips"]) and cmp["score"]["total"] == 4
    assert client.get("/api/birla/market/compare?a=1&b=1").status_code == 422
    assert client.get("/api/birla/market/products?shop=a").json()["rows"][0]["shop_slug"] == "a"


def test_shifted_order_list_is_read_again(monkeypatch):
    from backend.uzum import ImportFailure, pages
    passes = {"n": 0}

    def fake_get(client, path, params=None):
        if params["page"] == 0:
            passes["n"] += 1
        shifted = passes["n"] == 1 and params["page"] == 1
        ids = [99] if shifted else [params["page"] * 10 + 1]
        if params["page"] == 0:
            ids = [99]
        return {"orderItems": [{"id": i} for i in ids], "totalElements": 2}

    monkeypatch.setattr("backend.uzum.get", fake_get)
    rows = pages(None, "/v1/finance/orders", {}, "orderItems", "totalElements")
    assert [r["id"] for r in rows] == [99, 11] and passes["n"] == 2

    monkeypatch.setattr("backend.uzum.get", lambda c, p, params=None: {"orderItems": [{"id": 1}], "totalElements": 5})
    with pytest.raises(ImportFailure):
        pages(None, "/v1/finance/orders", {}, "orderItems", "totalElements")


def test_fbs_orders_read_all_shops_in_one_request_per_status(monkeypatch):
    calls = []
    def fake_get(client, path, params=None):
        calls.append(params)
        if params["status"] == "PACKING":
            return {"payload": {"orders": [{"id": 1, "shopId": 11, "status": "PACKING", "dateCreated": 1796700000000},
                                           {"id": 2, "shopId": 22, "status": "PACKING", "dateCreated": 1796700000000},
                                           {"id": 3, "shopId": 99, "status": "PACKING", "dateCreated": 1796700000000}], "totalAmount": 3}}
        return {"payload": {"orders": [], "totalAmount": 0}}
    monkeypatch.setattr("backend.uzum.get", fake_get)
    start = datetime(2026, 12, 1, tzinfo=TZ)
    rows = fbs_orders(None, ["11", "22"], start, start + timedelta(days=21))
    assert {(r["store_id"], r["id"], r["status"]) for r in rows} == {("11", "fbs:11:1", "PACKING"), ("22", "fbs:22:2", "PACKING")}
    assert len(calls) == 11 and all(c["shopIds"] == "11,22" for c in calls)  # a foreign shop's order is dropped
