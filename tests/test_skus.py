"""Orders on Uzum cards with several SKUs must land on the right variant (see backend/skus.py)."""
import json
from datetime import timedelta

from conftest import register
from backend import skus
from backend.analytics import today
from backend.db import db

CARD = [("s1:11", "Fotiman"), ("s1:12", "Yusufni"), ("s1:13", "toplam2"), ("s1:14", "toplam")]


def test_order_code_picks_the_variant_by_its_last_part():
    assert skus.variant_of("FALAQ1-JOSIMALUMRON-Fotiman", CARD) == "s1:11"
    assert skus.variant_of("falaq1-josimalumron-YUSUFNI", CARD) == "s1:12"
    assert skus.variant_of("FALAQ1-X-toplam2", CARD) == "s1:13"          # not confused with "toplam"
    assert skus.variant_of("FALAQ1-X-toplam", CARD) == "s1:14"
    assert skus.variant_of("Fotiman", CARD) == "s1:11"
    assert skus.variant_of("FALAQ1-USOMAMUSLIM-ВИШН", [("a", "ВИШН"), ("b", "СИРЕН")]) == "a"
    assert skus.variant_of("FALAQ1-X-other", CARD) is None
    assert skus.variant_of("anything", [("only", "")]) == "only"           # one-SKU card
    assert skus.variant_of("FALAQ1-X", [("a", ""), ("b", "")]) is None     # no names: stays unmatched


def test_unmapped_sku_matches_only_within_its_store_and_card():
    products = [{"sku": "s1:11", "store_id": "s1", "product_id": 3196946, "variant": "Fotiman"},
                {"sku": "s1:12", "store_id": "s1", "product_id": 3196946, "variant": "Yusufni"},
                {"sku": "s2:21", "store_id": "s2", "product_id": 3196946, "variant": "Fotiman"}]
    idx = skus.index(products)
    assert skus.match("s1:unmapped:3196946:FALAQ1-JOSIMALUMRON-Fotiman", idx) == "s1:11"
    assert skus.match("s2:unmapped:3196946:FALAQ1-JOSIMALUMRON-Fotiman", idx) == "s2:21"
    assert skus.match("s1:unmapped:999:FALAQ1-JOSIMALUMRON-Fotiman", idx) is None
    assert skus.match("s1:11", idx) is None
    orders = [{"sku": "s1:unmapped:3196946:FALAQ1-X-Yusufni"}, {"sku": "s1:11"}, {"sku": "s1:unmapped:1:Y"}]
    assert [o["sku"] for o in skus.remap(orders, products)] == ["s1:12", "s1:11", "s1:unmapped:1:Y"]


def put(tenant, kind, rid, store, day, payload):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)", (tenant, kind, rid, store, day, json.dumps(payload)))


def test_pages_count_unmapped_orders_on_their_variant(client):
    me = register(client, "variants@example.test")
    t = me["tenant_id"] if "tenant_id" in me else None
    with db() as c:
        t = t or c.execute("SELECT tenant_id FROM sessions ORDER BY created DESC LIMIT 1").fetchone()[0]
        c.execute("INSERT INTO stores VALUES('s1',?,NULL,'Falaq_Nashr')", (t,))
    for sku, variant in CARD[:3]:
        put(t, "product", sku, "s1", today().isoformat(), {"sku": sku, "store_id": "s1", "product_id": 7, "variant": variant,
                                                           "title": "Yusufning qizi", "stock": 0, "fbo": 50, "price": 40000})
    for n in range(1, 29):   # the Fotiman variant sells 3 a day, saved before variant matching existed
        day = (today() - timedelta(days=n)).isoformat()
        put(t, "order", f"o{n}", "s1", day, {"sku": "s1:unmapped:7:FALAQ1-JOSIM-Fotiman", "title": "Yusufning qizi Josim",
                                             "day": day, "ordered": 3, "sold": 3, "cancelled": 0, "returned": 0,
                                             "price": 40000, "revenue": 120000, "store_id": "s1", "status": "ISSUED"})

    data = client.get("/api/birla/forecast").json()
    rows = {s["sku"]: s for s in data["skus"]}
    assert rows["s1:11"]["per_day"] == 3 and rows["s1:11"]["title"] == "Yusufning qizi · Fotiman"
    no_sales = {a.get("sku") for a in data["advice"] if a["code"] == "no_sales"}
    assert "s1:11" not in no_sales and {"s1:12", "s1:13"} <= no_sales

    overview = client.get("/api/birla/overview").json()
    variants = overview["buyouts"]["variants"]
    named = {v["id"]: v["variant"] for v in variants}
    assert named["s1:11"] == "Fotiman" and named["s1:13"] == "toplam2"
    assert not any(":unmapped:" in v["id"] for v in variants)


def test_sync_matches_new_orders_to_their_variant(monkeypatch):
    from backend.uzum import collect

    def fake_get(client, path, params=None):
        if path == "/v1/shops":
            return [{"id": 1, "name": "Live"}]
        if "product" in path:
            return {"productList": [{"productId": 7, "title": "Yusufning qizi", "skuList": [
                {"skuId": 11, "skuTitle": "Fotiman"}, {"skuId": 12, "skuTitle": "Yusufni"}]}], "totalProductsAmount": 1}
        if "orders" in path:
            return {"orderItems": [{"id": 5, "shopId": 1, "orderId": 9, "amount": 1, "date": 0, "status": "PROCESSING",
                                    "productId": 7, "skuTitle": "FALAQ1-JOSIMALUMRON-Yusufni", "sellPrice": 40000}],
                    "totalElements": 1}
        return {"payload": {"payments": []}}

    monkeypatch.setattr("backend.uzum.get", fake_get)
    orders = collect("x", days=7)[2]
    assert [(o["sku"], o["sku_mapped"]) for o in orders] == [("1:12", True)]


def test_bare_uzum_image_ids_get_a_thumbnail_suffix():
    from backend.images import thumb
    assert thumb("https://images.uzum.uz/d9umb8q1146g73i668rg") == "https://images.uzum.uz/d9umb8q1146g73i668rg/t_product_240_high.jpg"
    assert thumb("https://images.uzum.uz/abc/t_product_540_high.jpg") == "https://images.uzum.uz/abc/t_product_540_high.jpg"
    assert thumb("https://example.com/a") == "https://example.com/a"
    assert thumb(None) is None and thumb("") is None
