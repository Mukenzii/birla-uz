"""Competitor analysis: synthetic public-market rows only (no network, no real sellers)."""
import json

from backend import competitors as K
from backend.db import db


def shop(c, slug, title, orders, reviews, rating, sections, registered="2024-12-06T00:00:00+00:00",
         official=0, total=None, opd=None):
    c.execute("""INSERT INTO pub_shops(slug,id,title,rating,reviews,orders,total_products,official,brand,registered_at,
                 observed_at,categories,status,orders_per_day,window_days) VALUES(?,?,?,?,?,?,?,?,0,?,?,?,'ok',?,?)""",
              (slug, abs(hash(slug)) % 10**6, title, rating, reviews, orders, total, official, registered,
               "2026-12-06T00:00:00+00:00", json.dumps(sections), opd, 1.0 if opd else None))
    c.execute("INSERT INTO pub_shop_obs(slug,observed_at,rating,reviews,orders,total_products,median_price,listed) "
              "VALUES(?,?,?,?,?,?,?,?)", (slug, "2026-12-06T00:00:00+00:00", rating, reviews, orders, total, None, 0))


def product(c, pid, slug, title, price, reviews=0, rating=0, full=None, stock="FBS", category=None, orders=None):
    c.execute("""INSERT INTO pub_products(id,title,shop_slug,shop_title,category_id,category,rating,reviews,orders_counter,
                 min_price,full_price,stock_type,observed_at,source,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'ok')""",
              (pid, title, slug, slug, category, f"Cat {category}" if category else None, rating, reviews, orders,
               price, full or price, stock, "2026-12-06T00:00:00+00:00",
               "product_page" if category else "shop_listing"))


BOOKS = [{"id": 1, "title": "Kitoblar", "products": 20}]
TOYS = [{"id": 2, "title": "O'yinchoqlar", "products": 20}]


def seed(c):
    shop(c, "mybooks", "My Books", orders=1200, reviews=100, rating=4.5, sections=BOOKS, total=8)
    for i in range(6):
        product(c, f"m{i}", "mybooks", f"Roman kitob qissa {i}", 60000, reviews=(0 if i > 2 else 10), rating=4.4)
    # Same niche, bigger, cheaper, better rated, more discounts, FBO, more products, an extra category.
    shop(c, "bigbooks", "Big Books", orders=24000, reviews=6000, rating=4.9, sections=BOOKS, total=40)
    for i in range(8):
        product(c, f"b{i}", "bigbooks", f"Roman kitob qissa nashr {i}", 45000, reviews=200, rating=4.9,
                full=60000, stock="FBO")
    product(c, "bw", "bigbooks", "Bolalar ertak toplami rangli", 50000, reviews=900, rating=4.9, stock="FBO")
    # Same niche, small.
    shop(c, "tinybooks", "Tiny Books", orders=50, reviews=5, rating=4.7, sections=BOOKS, total=3)
    product(c, "t1", "tinybooks", "Roman kitob", 58000, reviews=2, rating=4.7)
    # Different niche but huge: must not be the main competitor.
    shop(c, "toyland", "Toy Land", orders=900000, reviews=90000, rating=4.8, sections=TOYS, total=500)
    product(c, "y1", "toyland", "Robot konstruktor oyinchoq", 300000, reviews=5000, rating=4.8)


def test_main_competitor_revenue_and_tips(client):
    with db() as c:
        seed(c)
    out = K.analyze("https://uzum.uz/uz/shop/mybooks")
    assert out["status"] == "ok"
    assert out["main"]["slug"] == "bigbooks"
    assert "toyland" not in [x["slug"] for x in out["competitors"]]
    rev = out["main"]["revenue"]
    assert rev["basis"] == "lifetime" and rev["monthly_orders"] > 900 and rev["monthly_revenue"] > 0
    assert 0 < out["share"]["seller"] < 0.2
    codes = {t["code"] for t in out["tips"]}
    assert {"price_high", "rating_gap", "assortment", "discount", "fbo", "zero_reviews", "winning_products",
            "review_rate"} <= codes
    winners = next(t for t in out["tips"] if t["code"] == "winning_products")["products"]
    assert winners[0]["id"] == "bw"  # a best-seller the seller has nothing like
    impacts = [t["impact"] for t in out["tips"]]
    assert impacts == sorted(impacts, reverse=True)


def test_growth_estimate_preferred_over_lifetime(client):
    with db() as c:
        shop(c, "g", "G", orders=1000, reviews=1, rating=5, sections=BOOKS, opd=10)
        product(c, "g1", "g", "Roman", 10000, reviews=9)
    with db() as c:
        prof = K.load_profiles(c, ["g"])["g"]
    assert prof["revenue"]["basis"] == "growth"
    assert prof["revenue"]["monthly_orders"] == 300
    assert prof["revenue"]["monthly_revenue"] == 300 * 10000


def test_unknown_and_invalid_shop(client):
    assert K.analyze("not a shop!")["status"] == "invalid"
    assert K.analyze("https://evil.test/uz/shop/x")["status"] == "invalid"
    assert K.analyze("nosuchshop")["status"] == "unknown"


def test_routes_auth_and_immediate_cached_result(client):
    from conftest import register
    assert client.get("/api/birla/competitors", params={"shop": "mybooks"}).status_code == 401
    register(client, "seller@example.test")
    with db() as c:
        seed(c)
        c.execute("INSERT INTO pub_targets(kind,entity_id,url,priority,next_run,status,discovered_at,source) "
                  "VALUES('shop','kitobxona','https://uzum.uz/uz/shop/kitobxona',5,9e9,'pending','x','sitemap')")
        c.execute("INSERT INTO pub_targets(kind,entity_id,url,priority,next_run,status,discovered_at,source) "
                  "VALUES('shop','shoesland','https://uzum.uz/uz/shop/shoesland',5,9e9,'pending','x','sitemap')")
    r = client.get("/api/birla/competitors", params={"shop": "mybooks"})
    assert r.status_code == 200 and r.json()["main"]["slug"] == "bigbooks"
    assert client.get("/api/birla/competitors", params={"shop": "bad shop!"}).status_code == 422
    assert client.get("/api/birla/competitors/search", params={"q": "book"}).json()["rows"][0]["slug"] == "bigbooks"
    q = client.post("/api/birla/competitors/analyze", json={"shop": "mybooks"})
    assert q.status_code == 200 and q.json()["status"] == "ok"
    assert q.json()["seller"]["slug"] == "mybooks"
    assert q.json()["seller"]["top_products"]
    with db() as c:
        niche = dict(c.execute("SELECT entity_id,priority FROM pub_targets WHERE entity_id IN ('kitobxona','shoesland')"))
    assert niche == {"kitobxona": 5, "shoesland": 5}  # Lookup does not expand to unrelated queued work.
    assert client.post("/api/birla/competitors/analyze", json={"shop": "javascript:alert(1)"}).status_code == 422


def test_own_brand_shops_are_not_competitors(client):
    from conftest import register
    from backend import competitors
    assert competitors.same_brand({"title": "Falaq_Nashr"}, {"title": "Falaqnashr"})
    assert competitors.same_brand({"title": "Falaq_Nashr"}, {"title": "Falaq oilasi"})
    assert not competitors.same_brand({"title": "Falaq_Nashr"}, {"title": "Hilol nashr kitoblari"})
    register(client, "own@example.test")
    with db() as c:
        seed(c)
        shop(c, "mybooks2", "MyBooks", orders=5000, reviews=900, rating=4.9, sections=BOOKS, total=8)
        for i in range(6):
            product(c, f"o{i}", "mybooks2", f"Roman kitob qissa {i}", 60000, reviews=50, rating=4.9)
    r = client.get("/api/birla/competitors", params={"shop": "mybooks"}).json()
    assert "mybooks2" in [s["slug"] for s in r["own_shops"]]
    assert "mybooks2" not in [s["slug"] for s in r["competitors"]]
    # The user can overrule the name match either way.
    assert client.post("/api/birla/competitors/own", json={"shop": "mybooks", "slug": "mybooks2", "mine": False}).json()["ok"]
    r = client.get("/api/birla/competitors", params={"shop": "mybooks"}).json()
    assert "mybooks2" in [s["slug"] for s in r["competitors"]] and not r["own_shops"]
    client.post("/api/birla/competitors/own", json={"shop": "mybooks", "slug": "bigbooks", "mine": True})
    r = client.get("/api/birla/competitors", params={"shop": "mybooks"}).json()
    assert [s["reason"] for s in r["own_shops"] if s["slug"] == "bigbooks"] == ["marked"]
    assert client.post("/api/birla/competitors/own", json={"shop": "mybooks", "slug": "mybooks", "mine": True}).status_code == 422


def test_unique_titles_still_match_by_category():
    from backend import competitors
    seller = {"section_vec": {"1": 1.0}, "leaves": {"a": 3}, "avg_price": 60000}
    other = {"section_vec": {"1": 1.0}, "leaves": {}, "avg_price": 70000}
    assert competitors.similarity(seller, other, 0.0)["total"] > competitors.MIN_SIMILARITY
    other["section_vec"] = {"9": 1.0}
    assert competitors.similarity(seller, other, 0.0)["total"] == 0.0


def test_my_stores_are_offered_with_their_public_address(client, owner):
    import json as _json
    from backend.db import db as _db
    t = owner["tenant_id"]
    with _db() as c:
        c.execute("INSERT INTO stores(id,tenant_id,name) VALUES('501',?,'Shop_A'),('502',?,'Shop_B'),('503',?,'Shop_C')", (t, t, t))
        c.execute("INSERT INTO pub_products(id,title,shop_slug,shop_id) VALUES('9001','A','shop-a',501),('9002','B','shop-b',777)")
        for pid, store in (("9002", "502"), ("9003", "503")):
            c.execute("INSERT INTO records VALUES(?,?,?,?,?,?)", (t, "product", "p" + pid, store, "2026-12-10",
                                                                  _json.dumps({"product_id": int(pid)})))
    rows = {r["name"]: r["slug"] for r in client.get("/api/birla/competitors/mine").json()["rows"]}
    assert rows == {"Shop_A": "shop-a", "Shop_B": "shop-b", "Shop_C": None}   # by shop id, by product, unknown
    with _db() as c:  # the unknown store's product is queued, so its address is learned
        assert [r["entity_id"] for r in c.execute("SELECT entity_id FROM pub_targets WHERE kind='product' AND source='own-store'")] == ["9003"]
