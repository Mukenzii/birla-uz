import json

import httpx
import pytest

from backend import collector as col, competitors
from backend.db import db
from test_public import SHOP, PRODUCT, ROBOTS, site

URL = "https://uzum.uz/uz/shop/namuna-shop"


def page(skus, current=1, total=3, last=False):
    state = col.page_state(SHOP)
    p = state["pinia"]["productListPage"]
    unit = p["unitData"]
    template = unit["products"][0]
    unit["products"] = [{**template, "productId": pid, "skuId": sku, "skuGroupId": sku + 100,
                         "prices": {"sell": {"amount": price}, "full": {"amount": price + 1000}}}
                        for pid, sku, price in skus]
    unit["totalProducts"] = total
    p.update(currentPage=current, isLastPage=last)
    return "<script>window.__NUXT__=" + json.dumps(state) + "</script>"


def collect(first, second, **kwargs):
    fetcher = site({"https://uzum.uz/robots.txt": ROBOTS, URL + "?currentPage=2": second})()
    try:
        return col.collect_shop(fetcher, URL, "namuna-shop", first, sleep=lambda _: None, interval=0, **kwargs)
    finally:
        fetcher.close()


def test_pagination_preserves_skus_and_aggregates_prices(client, owner):
    first = page([(11, 111, 50000), (11, 112, 45000)])
    second = page([(12, 121, 30000)], current=2, last=True)
    shop = collect(first, second)
    assert shop["coverage"] == {"scope": "shop", "status": "complete", "pages": 2, "reason": None}
    with db() as c:
        col.save_shop(c, shop, col.iso())
        assert c.execute("SELECT COUNT(*) FROM pub_listing_variants").fetchone()[0] == 3
        assert tuple(c.execute("SELECT min_price,max_price FROM pub_products WHERE id='11'").fetchone()) == (45000, 50000)
        obs = c.execute("SELECT skus FROM pub_product_obs WHERE product_id='11'").fetchone()[0]
        assert len(json.loads(obs)) == 2
    report = client.get("/api/birla/competitors?shop=namuna-shop").json()
    assert report["collection"]["snapshot"]["loaded"] == 3
    assert report["collection"]["snapshot"]["products"] == 2
    assert report["collection"]["state"] == "disabled"
    assert len(report["variants"]) == 3
    assert report["seller"]["revenue"]["monthly_revenue"] is None


@pytest.mark.parametrize("second,reason", [
    (page([(11, 111, 50000)], current=1), "page_mismatch"),
    (page([(11, 111, 50000)], current=2), "repeated_page"),
    (page([(12, 121, 30000)], current=2, total=4, last=True), "catalog_changed"),
    (page([(12, 121, 30000)], current=2, last=True), "count_mismatch"),
    ("<html>Changed layout</html>", "page_unreadable"),
])
def test_incomplete_pages_never_claim_full_coverage(second, reason):
    shop = collect(page([(11, 111, 50000)]), second)
    assert shop["coverage"]["status"] == "partial"
    assert shop["coverage"]["reason"] == reason


def test_page_limit_is_partial():
    shop = collect(page([(11, 111, 50000)]), "unused", max_pages=1)
    assert shop["coverage"]["reason"] == "page_limit"


def test_later_rate_limit_preserves_previous_complete_snapshot(client):
    initial = collect(page([(11, 111, 50000)], total=1, last=True), "unused")
    with db() as c:
        col.save_shop(c, initial, col.iso())
        col.set_flag(c, "enabled", 1)
        col.set_flag(c, "mode", "manual")
        col.enqueue(c, "shop", "namuna-shop", URL, priority=1, source="manual")
    worker = col.Collector(site({"https://uzum.uz/robots.txt": ROBOTS,
        URL: page([(11, 111, 90000)]), URL + "?currentPage=2": httpx.Response(429, headers={"Retry-After": "900"})}),
        interval=0, sleep=lambda _: None)
    try:
        assert worker.step() == "rate_limited"
        assert worker.step() == "holding"
    finally:
        worker.close()
    with db() as c:
        assert c.execute("SELECT sell_price FROM pub_listing_variants").fetchone()[0] == 50000
        status = competitors.collection_status(c, "namuna-shop")
        assert status["state"] == "waiting" and status["snapshot"]["status"] == "complete"


def test_manual_mode_does_not_discover_or_expand_catalog(client):
    log = []
    with db() as c:
        col.set_flag(c, "enabled", 1)
        col.set_flag(c, "mode", "manual")
        col.enqueue(c, "shop", "other", "https://uzum.uz/uz/shop/other")
        col.enqueue(c, "shop", "namuna-shop", URL, priority=1, source="books_pilot")
    worker = col.Collector(site({"https://uzum.uz/robots.txt": ROBOTS,
        URL: page([(11, 111, 50000)], total=1, last=True)}, log), interval=0, sleep=lambda _: None)
    try:
        assert worker.step() == "shop"
        assert worker.step() == "idle"
    finally:
        worker.close()
    assert log == ["https://uzum.uz/robots.txt", URL]


def test_product_counter_is_preserved_only_as_lower_bound(client):
    with db() as c:
        col.save_product(c, col.parse_product(PRODUCT, "11"), col.iso())
        row = c.execute("SELECT orders_counter,orders_lower_bound FROM pub_products").fetchone()
        assert tuple(row) == (None, 1000)
        row = c.execute("SELECT orders_counter,orders_lower_bound FROM pub_product_obs").fetchone()
        assert tuple(row) == (None, 1000)


def test_partial_refresh_keeps_old_variants_but_reports_current_subset(client):
    first = collect(page([(11, 111, 50000), (12, 121, 30000)], total=2, last=True), "unused")
    second = collect(page([(11, 111, 49000)], total=2), "<html>Changed</html>")
    with db() as c:
        col.save_shop(c, first, "2026-12-06T00:00:00+00:00")
        col.save_shop(c, second, "2026-12-07T00:00:00+00:00")
        assert c.execute("SELECT COUNT(*) FROM pub_listing_variants").fetchone()[0] == 2
    report = competitors.analyze("namuna-shop")
    assert report["collection"]["snapshot"]["status"] == "partial"
    assert len(report["variants"]) == 1


def test_complete_refresh_retires_removed_products(client):
    first = collect(page([(11, 111, 50000), (12, 121, 30000)], total=2, last=True), "unused")
    second = collect(page([(11, 111, 49000)], total=1, last=True), "unused")
    with db() as c:
        col.save_shop(c, first, "2026-12-06T00:00:00+00:00")
        col.save_shop(c, second, "2026-12-07T00:00:00+00:00")
        assert c.execute("SELECT COUNT(*) FROM pub_listing_variants").fetchone()[0] == 1
        assert c.execute("SELECT status FROM pub_products WHERE id='12'").fetchone()[0] == "unlisted"
