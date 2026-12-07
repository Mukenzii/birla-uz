import asyncio

import httpx
import pytest
from fastapi import BackgroundTasks, HTTPException

from backend import collector as C, competitors, shop_lookup as L
from backend.db import db
from test_book_collection import URL, page
from test_public import ROBOTS, site


def fake(monkeypatch, routes, suggestions=(), log=None):
    factory = site({"https://uzum.uz/robots.txt": ROBOTS, **routes}, log)
    def create():
        f = factory()
        f.suggestions = lambda query: list(suggestions)
        return f
    monkeypatch.setattr(L, "ShopFetcher", create)


def test_first_page_is_returned_before_background_pagination(client, owner, monkeypatch):
    log = []
    fake(monkeypatch, {URL: page([(11, 111, 50000)]), URL + "?currentPage=2":
                      page([(12, 121, 30000), (13, 131, 40000)], current=2, last=True)}, log=log)
    bg = BackgroundTasks()
    first = L.lookup(URL, owner["tenant_id"], bg)
    assert first["status"] == "ok" and len(first["variants"]) == 1
    assert first["collection"]["state"] == "loading"
    assert len(bg.tasks) == 1 and URL + "?currentPage=2" not in log
    asyncio.run(bg())
    report = competitors.analyze("namuna-shop")
    assert report["collection"]["snapshot"]["status"] == "complete"
    assert len(report["variants"]) == 3


def test_api_returns_report_even_with_scheduled_collector_disabled(client, owner, monkeypatch):
    fake(monkeypatch, {URL: page([(11, 111, 50000)], total=1, last=True)})
    r = client.post("/api/birla/competitors/analyze", json={"shop": URL})
    assert r.status_code == 200
    assert r.json()["status"] == "ok" and len(r.json()["variants"]) == 1
    assert r.json()["collection"]["snapshot"]["status"] == "complete"


def test_display_name_resolves_using_public_suggestions(client, monkeypatch):
    fake(monkeypatch, {URL: page([(11, 111, 50000)], total=1, last=True)},
         suggestions=[{"slug": "namuna-shop", "title": "Магазин книг", "observed": False}])
    result = L.lookup("Магазин книг", None, BackgroundTasks())
    assert result["seller"]["slug"] == "namuna-shop"


def test_ambiguous_names_require_selection_without_guessing(client, monkeypatch):
    log = []
    fake(monkeypatch, {}, suggestions=[{"slug": "shop-a", "title": "Магазин A"},
                                      {"slug": "shop-b", "title": "Магазин B"}], log=log)
    result = L.lookup("Магазин", None, BackgroundTasks())
    assert result["status"] == "choose" and len(result["choices"]) == 2
    assert not log


def test_nonexistent_address_falls_back_to_name_search(client, monkeypatch):
    fake(monkeypatch, {}, suggestions=[{"slug": "namuna-shop", "title": "Namuna"}])
    result = L.lookup("Namuna", None, BackgroundTasks())
    assert result["status"] == "choose"
    with db() as c:
        assert c.execute("SELECT status FROM pub_targets WHERE entity_id='namuna'").fetchone()[0] == "gone"


@pytest.mark.parametrize("value", ["https://evil.test/uz/shop/a", "http://127.0.0.1/uz/shop/a",
    "https://uzum.uz:bad/uz/shop/a", "https://uzum.uz@evil.test/uz/shop/a", "javascript:alert(1)",
    "https://uzum.uz/uz/product/a-123", "https://uzum.uz/uz/shop/a/../../api", " "])
def test_invalid_input_never_reaches_network(value, client, monkeypatch):
    monkeypatch.setattr(L, "ShopFetcher", lambda: pytest.fail("network must not be used"))
    with pytest.raises(HTTPException) as exc:
        L.lookup(value, None, BackgroundTasks())
    assert exc.value.status_code == 422


def test_url_without_scheme_language_query_and_fragment():
    assert L.input_shop("uzum.uz/ru/shop/BOOKUZ/?foo=1#top") == ("bookuz", True)
    assert L.input_shop("https://www.uzum.uz/uz/shop/bookuz") == ("bookuz", True)


def test_429_is_actionable_and_no_long_queue(client, monkeypatch):
    log = []
    fake(monkeypatch, {URL: httpx.Response(429, headers={"Retry-After": "900"})}, log=log)
    with pytest.raises(HTTPException) as exc:
        L.lookup(URL, None, BackgroundTasks())
    assert exc.value.status_code == 429 and int(exc.value.headers["Retry-After"]) >= 899
    count = len(log)
    with pytest.raises(HTTPException):
        L.lookup(URL, None, BackgroundTasks())
    assert len(log) == count
    with db() as c:
        assert c.execute("SELECT status FROM pub_targets").fetchone()[0] == "error"


def test_missing_store_returns_404_instead_of_pending(client, monkeypatch):
    fake(monkeypatch, {})
    with pytest.raises(HTTPException) as exc:
        L.lookup(URL, None, BackgroundTasks())
    assert exc.value.status_code == 404


def test_concurrent_lookup_does_not_reset_active_lease(client):
    assert L.claim("namuna-shop")
    assert not L.claim("namuna-shop")
    with db() as c:
        assert c.execute("SELECT status FROM pub_targets").fetchone()[0] == "loading"
        C.enqueue(c, "shop", "namuna-shop", URL, priority=0, source="manual")
    assert not L.claim("namuna-shop")


def test_background_failure_keeps_first_page_available(client, monkeypatch):
    fake(monkeypatch, {URL: page([(11, 111, 50000)]), URL + "?currentPage=2": httpx.Response(429)})
    bg = BackgroundTasks()
    assert L.lookup(URL, None, bg)["status"] == "ok"
    asyncio.run(bg())
    report = competitors.analyze("namuna-shop")
    assert report["status"] == "ok" and len(report["variants"]) == 1
    assert report["collection"]["snapshot"]["status"] == "partial"
    with db() as c:
        assert c.execute("SELECT status FROM pub_targets").fetchone()[0] == "error"


def test_public_search_uses_only_its_own_guest_session(client):
    seen = []
    def handler(request):
        seen.append(str(request.url))
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nAllow: /\n")
        if request.url.path == "/uz/shop/bookuz":
            return httpx.Response(200, headers={"Set-Cookie": "access_token=guest-only; Domain=uzum.uz; Path=/; HttpOnly"})
        assert str(request.url) == "https://graphql.uzum.uz"
        assert request.headers["authorization"] == "Bearer guest-only"
        return httpx.Response(200, json={"data": {"getSuggestions": {"blocks": [
            {"__typename": "ShopSuggestionsBlock", "shops": [{"id": 1, "title": "Sandra Home", "url": "sandrahome"}]}]}}})
    f = L.ShopFetcher()
    f.client.close()
    f.client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        assert f.suggestions("Sandra")[0]["slug"] == "sandrahome"
        f.suggestions("Sandra Home")
        assert seen.count(C.BASE + "/uz/shop/bookuz") == 1
    finally:
        f.close()


def test_cyrillic_name_has_latin_fallback():
    class Search:
        def suggestions(self, query):
            return [{"slug": "sandrahome", "title": "Sandra Home"}] if query == "sandra" else []
    assert L.search_choices(Search(), "Сандра")[0]["slug"] == "sandrahome"
