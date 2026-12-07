import json
from datetime import timedelta

from conftest import register
from backend.analytics import today
from backend.db import db


def put(tenant, kind, rid, store, day, payload):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)", (tenant, kind, rid, store, day, json.dumps(payload)))


def order(i, day, sku="s1:11", **kw):
    base = {"id": f"s1:{i}", "order_id": str(1000 + i), "sku": sku, "title": "Kitob", "store_id": "s1", "day": day,
            "ordered": 1, "sold": 0, "cancelled": 0, "returned": 0, "price": 100000, "revenue": 0,
            "commission": 0, "logistics": 0, "status": "PROCESSING"}
    base.update(kw)
    return base


def seed(tenant, conn_id="c1"):
    now = today()
    d = lambda n: (now - timedelta(days=n)).isoformat()
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,last_success,next_run) VALUES(?,?,?,?,?,?,?)",
                  (conn_id, tenant, "Main", "encrypted-secret", "ready", "2026-12-01T00:00:00+05:00", 0))
        c.execute("INSERT INTO stores VALUES(?,?,?,?)", ("s1", tenant, conn_id, "Birla Shop"))
        c.execute("INSERT INTO costs VALUES(?,?,?)", (tenant, "s1:11", 40000))
        c.execute("INSERT INTO jobs VALUES(?,?,?,?,?,?,?)", ("j1", tenant, conn_id, "done", "2026-12-01T00:00:00",
                                                            "2026-12-01T00:01:00", "2 SKU"))
        c.execute("""INSERT INTO pub_products(id,title,shop_slug,rating,reviews,orders_counter,observed_at,source,status)
                     VALUES('777','Kitob roman','birla',4.8,120,900,'x','product_page','ok')""")
    put(tenant, "product", "s1:11", "s1", now.isoformat(),
        {"sku": "s1:11", "store_id": "s1", "title": "Kitob roman", "category": "Kitoblar", "price": 100000,
         "stock": 20, "fbo": 10, "barcode": "123"})
    put(tenant, "product", "s1:12", "s1", now.isoformat(),
        {"sku": "s1:12", "store_id": "s1", "title": "Daftar", "category": "Kanselyariya", "price": 15000, "stock": 0})
    put(tenant, "order", "s1:1", "s1", d(5), order(1, d(5), ordered=3, sold=3, revenue=300000, commission=45000, logistics=15000))
    put(tenant, "order", "s1:2", "s1", d(50), order(2, d(50), sold=1, revenue=100000, commission=15000, logistics=5000))
    put(tenant, "order", "s1:3", "s1", d(10), order(3, d(10), returned=1))
    put(tenant, "order", "s1:4", "s1", d(2), order(4, d(2)))  # still open
    put(tenant, "expense", "uzum:s1:9", "s1", d(1), {"id": "uzum:s1:9", "store_id": "s1", "amount": 7000})
    put(tenant, "expense", "manual:1", "s1", d(1), {"id": "manual:1", "store_id": "s1", "amount": 5000})


def role(user, value):
    with db() as c:
        c.execute("UPDATE members SET role=? WHERE tenant_id=? AND user_id=?", (value, user["tenant_id"], user["user_id"]))


def test_requires_login(client):
    for path in ("/api/birla/catalog/products", "/api/birla/catalog/stores", "/api/birla/catalog/product?sku=x"):
        assert client.get(path).status_code == 401


def test_products_join_and_formulas(client, owner):
    seed(owner["tenant_id"])
    r = client.get("/api/birla/catalog/products").json()
    rows = {x["sku"]: x for x in r["rows"]}
    k = rows["s1:11"]
    assert k["store"] == "Birla Shop" and k["stock"] == 30 and k["cost"] == 40000
    assert k["sold_30"] == 3 and k["sold_90"] == 4 and k["returned_90"] == 1 and k["ordered_90"] == 6
    assert k["revenue_90"] == 400000 and k["revenue_30"] == 300000
    assert k["buyout"] == 0.8  # 4 sold / (4 + 1 returned)
    assert k["profit_90"] == 400000 - 60000 - 20000 - 40000 * 4
    assert k["margin"] == round(k["profit_90"] / 400000, 4)
    assert k["days_left"] == 300.0  # 30 units / (3 sold in 30 days / 30)
    assert k["public"]["rating"] == 4.8 and k["public"]["match"] == "title"
    d = rows["s1:12"]
    assert d["cost"] is None and d["profit_90"] is None and d["buyout"] is None and d["days_left"] is None
    assert r["rows"][0]["sku"] == "s1:11"  # highest revenue first
    assert client.get("/api/birla/catalog/products?store=nope").json()["rows"] == []


def test_product_detail_daily_series(client, owner):
    seed(owner["tenant_id"])
    r = client.get("/api/birla/catalog/product", params={"sku": "s1:11"}).json()
    assert len(r["daily"]) == 90 and sum(d["sold"] for d in r["daily"]) == 4
    assert r["orders"][0]["order_id"] == "1004"
    assert client.get("/api/birla/catalog/product", params={"sku": "s1:999"}).status_code == 404


def test_stores_stats_and_no_secret(client, owner):
    seed(owner["tenant_id"])
    r = client.get("/api/birla/catalog/stores").json()
    conn = r["connections"][0]
    assert "secret" not in json.dumps(r) and "encrypted-secret" not in json.dumps(r)
    assert conn["enabled"] and conn["job"]["message"] == "2 SKU"
    shop = conn["stores"][0]
    assert shop["products"] == 2 and shop["orders_30"] == 3 and shop["revenue_30"] == 300000


def test_rename_disable_enable(client, owner):
    seed(owner["tenant_id"])
    assert client.patch("/api/birla/catalog/connections/c1", json={"name": "Asosiy"}).status_code == 200
    assert client.patch("/api/birla/catalog/connections/c1", json={"enabled": False}).status_code == 200
    with db() as c:
        row = c.execute("SELECT name,state,next_run FROM connections WHERE id='c1'").fetchone()
    assert row["name"] == "Asosiy" and row["state"] == "disabled" and row["next_run"] > 1e17
    assert client.get("/api/birla/catalog/stores").json()["connections"][0]["enabled"] is False
    client.patch("/api/birla/catalog/connections/c1", json={"enabled": True})
    with db() as c:
        assert c.execute("SELECT state FROM connections WHERE id='c1'").fetchone()["state"] == "ready"


def test_delete_keeps_or_purges_with_confirmation(client, owner):
    t = owner["tenant_id"]
    seed(t)
    assert client.delete("/api/birla/catalog/connections/c1", params={"purge": "true", "confirm": "wrong"}).status_code == 422
    r = client.delete("/api/birla/catalog/connections/c1", params={"purge": "true", "confirm": "Main"}).json()
    assert r["records_removed"] == 7  # 2 products + 4 orders + 1 Uzum expense; the manual expense stays
    with db() as c:
        left = [x[0] for x in c.execute("SELECT id FROM records WHERE tenant_id=?", (t,))]
        assert left == ["manual:1"]
        assert c.execute("SELECT COUNT(*) FROM connections").fetchone()[0] == 0


def test_delete_without_purge_detaches(client, owner):
    t = owner["tenant_id"]
    seed(t)
    assert client.delete("/api/birla/catalog/connections/c1").status_code == 200
    r = client.get("/api/birla/catalog/stores").json()
    assert r["connections"] == [] and r["detached"][0]["id"] == "s1"
    assert len(client.get("/api/birla/catalog/products").json()["rows"]) == 2


def test_permissions(client, owner):
    seed(owner["tenant_id"])
    role(owner, "editor")
    assert client.patch("/api/birla/catalog/connections/c1", json={"name": "E"}).status_code == 200
    assert client.delete("/api/birla/catalog/connections/c1").status_code == 403
    role(owner, "analyst")
    assert client.patch("/api/birla/catalog/connections/c1", json={"name": "A"}).status_code == 403
    assert client.get("/api/birla/catalog/products").status_code == 200


def test_tenant_isolation(client):
    first = register(client, "first@example.test")
    seed(first["tenant_id"])
    register(client, "second@example.test")  # now signed in as another business
    assert client.get("/api/birla/catalog/products").json()["rows"] == []
    assert client.get("/api/birla/catalog/stores").json()["connections"] == []
    assert client.get("/api/birla/catalog/product", params={"sku": "s1:11"}).status_code == 404
    assert client.patch("/api/birla/catalog/connections/c1", json={"name": "x"}).status_code == 404
    assert client.delete("/api/birla/catalog/connections/c1").status_code == 404
    with db() as c:
        assert c.execute("SELECT name FROM connections WHERE id='c1'").fetchone()["name"] == "Main"


def test_disabled_connection_cannot_sync(client, owner):
    from backend.db import db
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,next_run) VALUES('cx-off',?,'off','x','disabled',0)",
                  (owner["tenant_id"],))
    assert client.post("/api/connections/cx-off/sync").status_code == 409
