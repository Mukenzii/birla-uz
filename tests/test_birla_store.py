"""Public store profile: synthetic rows, no network."""
from backend.db import db
from test_competitors import product, seed, shop, BOOKS


def test_store_profile_estimates_and_auth(client):
    from conftest import register
    assert client.get("/api/birla/store", params={"shop": "mybooks"}).status_code == 401
    register(client, "store@example.test")
    with db() as c:
        seed(c)
        c.execute("UPDATE pub_products SET available=10 WHERE id='m0'")
        c.execute("UPDATE pub_products SET available=0 WHERE id='m1'")
    r = client.get("/api/birla/store", params={"shop": "https://uzum.uz/uz/shop/mybooks"}).json()
    assert r["status"] == "ok" and r["shop"]["slug"] == "mybooks"
    rows = {p["id"]: p for p in r["products"]}
    assert len(rows) == 6
    # Monthly orders are split across products and add back up to the store estimate.
    total = sum(p["est_monthly_orders"] for p in r["products"])
    assert abs(total - r["shop"]["revenue"]["monthly_orders"]) < 0.5
    assert rows["m0"]["stock_value"] == 10 * 60000 and rows["m0"]["days_of_stock"] > 0
    assert r["totals"]["out_of_stock"] == 1 and r["totals"]["stock_units"] == 10
    assert r["categories"][0]["products"] == 6
    assert client.get("/api/birla/store", params={"shop": "bad shop!"}).status_code == 422
    assert client.get("/api/birla/store", params={"shop": "nosuchshop"}).json()["status"] == "unknown"
