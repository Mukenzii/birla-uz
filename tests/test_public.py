import re
from pathlib import Path

import httpx
import pytest

from backend import collector as col
from backend.collector import Collector, Fetcher, Robots, canonical, parse_product, parse_shop
from backend.db import db
from backend.public_state import StateError, read_state

FIX = Path(__file__).parent / "fixtures"
SHOP = (FIX / "shop_page.html").read_text(encoding="utf-8")
PRODUCT = (FIX / "product_page.html").read_text(encoding="utf-8")
ROBOTS = """User-agent: *
Disallow: /product/
Disallow: /uz/search
Disallow: /*?$
User-agent: Bytespider
Disallow: /
Sitemap: https://uzum.uz/uz/sitemaps/sitemap.xml
"""


def state(src):
    return read_state("window.__NUXT__=" + src)


# ---------------------------------------------------------------- parser safety
def test_reads_serialized_shapes():
    s = state("(function(a,b,arr){arr[1]={x:a};b.y=arr;b['z-k']=2;return {v:b,s:new Set([1]),n:-1,u:void 0}}(5,{},Array(2)))")
    assert s == {"v": {"y": [None, {"x": 5}], "z-k": 2}, "s": [1], "n": -1, "u": None}


@pytest.mark.parametrize("src", [
    "alert(1)",
    "(function(){fetch('x');return {}}())",
    "(function(a){return a()}(1))",
    "(function(a){a[b]=1;return a}([1]))",                       # computed non-literal key
    "(function(a){a[5]=1;return a}(Array(2)))",                   # index beyond serialized length
    "(function(a){a.__proto__={};return a}({}))",                 # prototype key
    "(function(a){a['constructor']=1;return a}({}))",
    "({__proto__:{polluted:1}})",
    "(function(a){window.x=1;return a}({}))",                     # mutation of a non-local
    "({a:function(){}})",
    "({get a(){return 1}})",
    "Array(100000000)",
    "({a:/x/})",
    "(async function(){return {}}())",
    "(function(a){return a}(1,2))",
])
def test_rejects_executable_or_unsafe_state(src):
    with pytest.raises(StateError):
        state(src)


def test_rejects_non_nuxt_assignment_and_oversize():
    with pytest.raises(StateError):
        read_state("window.other={}")
    with pytest.raises(StateError):
        read_state("window.__NUXT__=" + "[" + "1," * 1_100_000 + "1]")


def test_complexity_budget():
    with pytest.raises(StateError):
        state("[" + ",".join(["[1,2,3,4,5]"] * 40000) + "]")


# ---------------------------------------------------------------- page parsers
def test_parse_shop_fixture():
    shop = parse_shop(SHOP, "namuna-shop")
    assert shop["id"] == 9001 and shop["orders"] is None and shop["reviews"] == 120
    assert shop["orders_lower_bound"] == 5400
    assert shop["total_products"] == 4 and shop["official"] is False
    assert [c["title"] for c in shop["categories"]] == ["Sport va hordiq", "Uy-ro‘zg‘or buyumlari"]
    a, b = shop["listing"]
    assert a["sell_price"] == 45000 and a["full_price"] == 95000 and a["stock_type"] == "FBO"
    assert b["reviews"] == 0 and b["available"] is False
    with pytest.raises(StateError):
        parse_shop(SHOP, "other-shop")  # page must match the requested shop


def test_parse_product_fixture_keeps_price_kinds_separate():
    p = parse_product(PRODUCT, "11")
    assert p["shop_slug"] == "namuna-shop" and p["category_id"] == 16638
    assert p["category_path"] == "Qurilish va taʼmirlash / Suv uchun kartrijlar"
    assert p["min_price"] == 45000 and p["max_price"] == 50000 and p["full_price"] == 99000
    assert p["skus"][1]["card_price"] == 48000 and p["skus"][0]["card_price"] is None
    assert p["available"] == 7 and p["orders_counter"] is None
    assert p["orders_lower_bound"] == 1000
    assert "purchase_price" not in p["skus"][0]  # public purchasePrice is not a seller cost
    with pytest.raises(StateError):
        parse_product(PRODUCT.replace("namuna-mahsulot-11", "namuna-mahsulot-12"), "12")


def test_soft_404_shop_is_gone_not_error(client):
    soft = SHOP.replace("isLastPage:b", "isLastPage:b,responseResult:{isValid:false,type:\"404_PAGE_WIDE\"}")
    with pytest.raises(col.Gone):
        parse_shop(soft, "namuna-shop")
    enable()
    collector = Collector(site(routes(**{"https://uzum.uz/uz/shop/namuna-shop": soft})), interval=0, sleep=lambda s: None)
    run(collector, 5)
    with db() as c:
        t = dict(c.execute("SELECT * FROM pub_targets WHERE kind='shop'").fetchone())
        assert t["status"] == "gone" and t["last_error"] is None and t["next_run"] > col.now() + 6 * 86400
        assert col.get_flag(c, "schema_streak") in (None, "0")


def test_soft_404_product_is_gone():
    with pytest.raises(col.Gone):
        parse_product('<script>window.__NUXT__={pinia:{pdp:{product:{},error:true}}}</script>', "11")


def test_product_json_ld_fallback():
    broken = re.sub(r"<script>window\.__NUXT__=.*?</script>", "", PRODUCT, flags=re.S)
    p = parse_product(broken, "11")
    assert p["parser"] == "json-ld" and p["min_price"] == 45000 and p["reviews"] == 60
    assert p["available"] is None and p["orders_counter"] is None  # unknown stays unknown


# ---------------------------------------------------------------- URLs and robots
def test_canonical_urls_dedupe_languages_and_reject_other_hosts():
    assert canonical("https://uzum.uz/ru/product/kastryulka-33?skuId=175") == ("product", "33", "https://uzum.uz/uz/product/kastryulka-33")
    assert canonical("https://uzum.uz/uz/product/kastryulka-33?skuId=176")[1] == "33"
    assert canonical("https://uzum.uz/uz/shop/HST/") == ("shop", "hst", "https://uzum.uz/uz/shop/hst")
    for bad in ["https://evil.test/uz/shop/x", "http://uzum.uz/uz/shop/x", "https://uzum.uz.evil.test/uz/shop/x",
                "https://uzum.uz/uz/shop/x/../../api", "https://uzum.uz/uz/category/a-1", "javascript:alert(1)"]:
        assert canonical(bad) is None, bad


def test_robots_rules():
    r = Robots(ROBOTS)
    assert r.allowed("https://uzum.uz/uz/product/a-1") and r.allowed("https://uzum.uz/uz/shop/hst")
    assert not r.allowed("https://uzum.uz/product/a-1")
    assert not r.allowed("https://uzum.uz/uz/search?q=1")
    assert not r.allowed("https://uzum.uz/uz/shop/hst?")
    assert Robots("User-agent: *\nDisallow: /\nAllow: /uz/shop/").allowed("https://uzum.uz/uz/shop/x")


# ---------------------------------------------------------------- collector against a mock site
def site(routes, log=None):
    def handler(request):
        if log is not None:
            log.append(str(request.url))
        hit = routes.get(str(request.url))
        if hit is None:
            return httpx.Response(404, text="missing")
        return hit if isinstance(hit, httpx.Response) else httpx.Response(200, text=hit)
    return lambda: Fetcher(httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False))


INDEX = """<sitemapindex><sitemap><loc>https://uzum.uz/uz/sitemaps/shops.xml</loc></sitemap>
<sitemap><loc>https://uzum.uz/uz/sitemaps/products_0.xml</loc></sitemap><sitemap><loc>https://uzum.uz/uz/sitemaps/reviews_0.xml</loc></sitemap></sitemapindex>"""
SHOPS = """<urlset><url><loc>https://uzum.uz/uz/shop/namuna-shop</loc></url><url><loc>https://uzum.uz/ru/shop/namuna-shop</loc></url>
<url><loc>https://evil.test/uz/shop/x</loc></url></urlset>"""
PRODUCTS = """<urlset><url><loc>https://uzum.uz/uz/product/namuna-mahsulot-11?skuId=111</loc></url>
<url><loc>https://uzum.uz/uz/product/namuna-mahsulot-11?skuId=112</loc></url></urlset>"""


def routes(**extra):
    base = {
        "https://uzum.uz/robots.txt": ROBOTS,
        "https://uzum.uz/uz/sitemaps/sitemap.xml": INDEX,
        "https://uzum.uz/uz/sitemaps/shops.xml": SHOPS,
        "https://uzum.uz/uz/sitemaps/products_0.xml": PRODUCTS,
        "https://uzum.uz/uz/shop/namuna-shop": SHOP,
        "https://uzum.uz/uz/product/namuna-mahsulot-11": PRODUCT,
    }
    base.update(extra)
    return base


def enable():
    with db() as c:
        col.set_flag(c, "enabled", "1")


def run(collector, n):
    return [collector.step() for _ in range(n)]


def test_collector_discovers_dedupes_and_observes(client):
    enable()
    collector = Collector(site(routes()), interval=0, sleep=lambda s: None)
    done = run(collector, 6)
    assert done[:3] == ["index", "sitemap", "sitemap"]
    assert set(done[3:5]) == {"shop", "product"} and done[5] == "idle"
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM pub_targets WHERE kind='shop'").fetchone()[0] == 1
        assert c.execute("SELECT COUNT(*) FROM pub_targets WHERE kind='product'").fetchone()[0] == 1
        shop = dict(c.execute("SELECT * FROM pub_shops").fetchone())
        assert shop["orders"] is None and shop["status"] == "ok"
        prod = dict(c.execute("SELECT * FROM pub_products WHERE id='11'").fetchone())
        assert prod["source"] == "product_page" and prod["category_id"] == 16638
        assert c.execute("SELECT COUNT(*) FROM pub_products").fetchone()[0] == 2  # listing found product 12 too
        assert c.execute("SELECT COUNT(*) FROM pub_sitemaps WHERE url LIKE '%reviews%'").fetchone()[0] == 0


def test_blocked_response_pauses_and_keeps_snapshot(client):
    enable()
    collector = Collector(site(routes()), interval=0, sleep=lambda s: None)
    run(collector, 5)
    with db() as c:
        c.execute("UPDATE pub_targets SET next_run=0")
    blocked = Collector(site(routes(**{"https://uzum.uz/uz/shop/namuna-shop": httpx.Response(403),
                                       "https://uzum.uz/uz/product/namuna-mahsulot-11": httpx.Response(403)})),
                        interval=0, sleep=lambda s: None)
    assert blocked.step() == "blocked"
    with db() as c:
        assert col.get_flag(c, "enabled") == "0" and "Bloklandi" in col.get_flag(c, "paused_reason")
        assert c.execute("SELECT orders_lower_bound FROM pub_shop_coverage").fetchone()[0] == 5400
    assert blocked.step() == "disabled"


def test_rate_limit_honors_retry_after(client):
    enable()
    collector = Collector(site({"https://uzum.uz/robots.txt": httpx.Response(429, headers={"Retry-After": "900"})}),
                          interval=0, sleep=lambda s: None)
    assert collector.step() == "rate_limited"
    with db() as c:
        assert float(col.get_flag(c, "hold_until")) >= col.now() + 850
    assert collector.step() == "holding"


def test_schema_change_marks_error_without_erasing(client):
    enable()
    run(Collector(site(routes()), interval=0, sleep=lambda s: None), 5)
    with db() as c:
        c.execute("UPDATE pub_targets SET next_run=0")
    broken = Collector(site(routes(**{"https://uzum.uz/uz/shop/namuna-shop": "<html>new layout</html>",
                                      "https://uzum.uz/uz/product/namuna-mahsulot-11": "<html>new layout</html>"})),
                       interval=0, sleep=lambda s: None)
    assert run(broken, 2) == ["error", "error"]
    with db() as c:
        assert c.execute("SELECT status FROM pub_targets WHERE kind='shop'").fetchone()[0] == "error"
        assert c.execute("SELECT orders_lower_bound FROM pub_shop_coverage").fetchone()[0] == 5400
        assert c.execute("SELECT next_run FROM pub_targets WHERE kind='shop'").fetchone()[0] > col.now()


def test_redirects_limited_to_uzum_hosts(client):
    enable()
    hop = httpx.Response(302, headers={"Location": "https://id.uzum.uz/api/auth/redirect"})
    back = httpx.Response(302, headers={"Location": "https://uzum.uz/uz/sitemaps/sitemap.xml?ok"})
    away = httpx.Response(302, headers={"Location": "https://evil.test/steal"})
    ok = Fetcher(httpx.Client(transport=httpx.MockTransport(lambda r: {
        "https://uzum.uz/robots.txt": httpx.Response(200, text=ROBOTS),
        "https://uzum.uz/uz/sitemaps/sitemap.xml": hop,
        "https://id.uzum.uz/api/auth/redirect": back,
        "https://uzum.uz/uz/sitemaps/sitemap.xml?ok": httpx.Response(200, text=INDEX)}[str(r.url)])))
    assert ok.get("https://uzum.uz/uz/sitemaps/sitemap.xml")[0] == 200
    bad = Fetcher(httpx.Client(transport=httpx.MockTransport(lambda r: {
        "https://uzum.uz/robots.txt": httpx.Response(200, text=ROBOTS),
        "https://uzum.uz/uz/shop/x": away}[str(r.url)])))
    with pytest.raises(col.Blocked):
        bad.get("https://uzum.uz/uz/shop/x")
    big = Fetcher(httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, text=ROBOTS if "robots" in str(r.url) else "x" * 4_000_000))))
    with pytest.raises(col.CollectError):
        big.get("https://uzum.uz/uz/shop/x")
    with pytest.raises(col.CollectError):
        big.get("https://uzum.uz/product/a-1")  # robots disallow


# ---------------------------------------------------------------- estimates and API
def observe_shop_at(orders, ts):
    shop = parse_shop(SHOP.replace("orders:5400", f"orders:{orders}"), "namuna-shop")
    # Synthetic exact counters exercise the estimator; live parsers never assert this precision.
    shop["orders"] = orders
    with db() as c:
        col.save_shop(c, shop, col.iso(ts))


def test_shop_estimate_needs_comparable_history(client):
    t = col.now()
    observe_shop_at(5000, t - 2 * 86400)
    with db() as c:
        first = dict(c.execute("SELECT * FROM pub_shops").fetchone())
    assert first["orders_per_day"] is None and first["revenue_per_day_est"] is None  # one snapshot: no estimate
    observe_shop_at(5100, t - 3600)  # 100 orders over ~1.96 days
    with db() as c:
        s = dict(c.execute("SELECT * FROM pub_shops").fetchone())
    assert s["orders_delta"] == 100 and 1.9 < s["window_days"] < 2.0
    assert s["median_price"] == 37500 and s["revenue_per_day_est"] == int(s["orders_per_day"] * 37500)
    observe_shop_at(5050, t)  # counter went down: no estimate, never negative
    with db() as c:
        s = dict(c.execute("SELECT * FROM pub_shops").fetchone())
    assert s["orders_per_day"] is None and s["revenue_per_day_est"] is None


def test_public_routes_shared_but_watches_isolated(client):
    from conftest import register
    observe_shop_at(5000, col.now())
    register(client, "first@example.test")
    assert client.get("/api/public/shops").json()["total"] == 1
    assert client.post("/api/public/track", json={"url": "https://evil.test/uz/shop/x"}).status_code == 422
    assert client.post("/api/public/track", json={"url": "https://uzum.uz/ru/shop/namuna-shop"}).json()["id"] == "namuna-shop"
    assert client.get("/api/public/shops").json()["rows"][0]["watched"] is True
    assert client.get("/api/public/shops/namuna-shop").json()["products"][0]["min_price"] == 45000
    assert client.get("/api/public/products?q=Mahsulot").json()["total"] == 2
    assert client.get("/api/public/products?q=%25").json()["total"] == 0  # LIKE wildcards escaped
    status = client.get("/api/public/status").json()
    assert status["can_control"] is True and status["shops"]["observed"] == 1
    assert client.post("/api/public/collector", json={"action": "start"}).status_code == 200
    with db() as c:
        assert col.get_flag(c, "enabled") == "1"
    register(client, "second@example.test")
    shops = client.get("/api/public/shops").json()
    assert shops["total"] == 1 and shops["rows"][0]["watched"] is False
    assert client.get("/api/public/watch").json() == {"shops": [], "products": []}


def test_public_permissions(client):
    from conftest import register
    assert client.get("/api/public/shops").status_code == 401
    owner = register(client, "boss@example.test")
    code = client.post("/api/invites", json={"email": "viewer@example.test", "role": "analyst"}).json()["token"]
    register(client, "viewer@example.test")
    client.post("/api/invites/accept", json={"token": code})
    client.post("/api/workspace", json={"tenant_id": owner["tenant_id"]})
    assert client.get("/api/public/status").json()["can_control"] is False
    assert client.post("/api/public/collector", json={"action": "start"}).status_code == 403
    assert client.post("/api/public/track", json={"url": "https://uzum.uz/uz/shop/x"}).status_code == 403
