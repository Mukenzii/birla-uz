"""Guest trial limits, public coverage and AI isolation."""
import json
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import MagicMock

from backend import storefront_trial as trial
from backend.db import db
from test_competitors import seed
from test_shop_lookup import fake, URL, page

API = "/api/store-trial"


def start(client):
    result = client.get(API)
    assert result.json() == {"remaining": 3, "reports": []}
    assert "httponly" in result.headers["set-cookie"].lower()
    assert result.headers["cache-control"] == "no-store"


def create(client, name):
    return client.post(API, json={"shop": name})


def view(client, report):
    return client.get(API, params={"report": report})


def test_three_successes_and_no_read_through(client):
    with db() as c:
        seed(c)
        c.execute("INSERT INTO pub_shop_obs(slug,observed_at,reviews) VALUES('mybooks','2026-12-01T00:00:00+00:00',90)")
    assert create(client, "mybooks").status_code == 400
    start(client)
    first = create(client, "My Books").json()["id"]
    assert create(client, "https://uzum.uz/uz/shop/mybooks").json()["id"] == first
    result = view(client, first).json()
    assert result["remaining"] == 2 and not result["pending"] and not result["plan"]
    r = result["report"]
    assert r["store"]["price"] == 60000 and r["review_change"]["delta"] == 10
    assert r["estimated_30d"] is None
    assert r["reviewed_sample"] == 6 and r["no_reviews"] == 3
    assert {x["slug"] for x in r["rivals"]} == {"bigbooks", "tinybooks"}
    assert r["price_gap_pct"] == 16.5
    assert not ({"variants","collection","own_shops","tenant","history","tips"} & set(r))
    assert client.get("/api/birla/competitors?shop=mybooks").status_code == 401
    for name in ["bigbooks","tinybooks"]:
        assert create(client, name).is_success
    assert create(client,"toyland").json()["detail"] == "exhausted"
    assert create(client,"mybooks").json()["id"] == first
    assert view(client, first).json()["remaining"] == 0
    client.cookies.clear()
    start(client)
    assert view(client, first).status_code == 404
    assert client.post(API+"/"+first+"/plan").status_code == 404


def test_invalid_ambiguous_and_missing_are_free(client,monkeypatch):
    start(client)
    fake(monkeypatch, {},suggestions=[{"slug":"a","title":"Shop A"},{"slug":"b","title":"Shop B"}])
    assert create(client,"https://not-uzum.test/shop/example").status_code == 422
    assert create(client,"..").status_code == 422
    assert len(create(client,"Two Shops").json()["choices"]) == 2
    fake(monkeypatch, {})
    assert create(client,"A Missing Shop").status_code == 404
    assert client.get(API).json()["remaining"] == 3
    fake(monkeypatch,{URL:page([(11,111,50000)],total=1,last=True)})
    first = create(client,URL).json()["id"]
    report = view(client,first).json()["report"]
    assert report["store"]["price"] == 50000 and not report["rivals"]


def test_concurrent_last_slot(client):
    with db() as c:
        seed(c)
    start(client)
    for name in ["mybooks","bigbooks"]:
        assert create(client,name).is_success
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda name:create(client,name), ["tinybooks","toyland"]))
    assert sorted(r.status_code for r in results) == [200,429]
    assert len(client.get(API).json()["reports"]) == 3


def test_cached_plan_fallback_and_provider_budget(client,monkeypatch):
    with db() as c:
        seed(c)
    start(client)
    monkeypatch.setattr(trial.birla_forecast,"api_key",lambda:"test-key")
    with db() as c:
        c.execute("UPDATE pub_products SET rating=0 WHERE reviews=0")
    monkeypatch.setenv("BIRLA_TRIAL_AI_DAILY_LIMIT","2")
    ai = MagicMock()
    monkeypatch.setattr(trial.birla_forecast,"client",lambda:ai)
    call = ai.with_options.return_value.__enter__.return_value.chat.completions.create
    def reply(obj):
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(obj)))])
    plan = {lang:[lang+str(i) for i in range(3)] for lang in trial.LANGUAGES}
    raw = {lang:[steps[0], "Compare with [RIVAL]", steps[2]] for lang, steps in plan.items()}
    call.side_effect = [reply({"en":[]}),reply(raw)]
    first = create(client,"mybooks").json()["id"]
    path = API+"/"+first+"/plan"
    assert not view(client,first).json()["plan"]
    assert client.post(path).status_code == 429
    with db() as c:
        c.execute("UPDATE storefront_plans SET created=?", (time.time()-62,))
    assert client.post(path).is_success
    result = view(client,first).json()
    for lang in plan:
        plan[lang][1] = "Compare with " + result["report"]["rivals"][0]["title"]
    assert result["plan"] == plan
    assert client.get(API).json()["remaining"] == 2
    client.cookies.clear()
    start(client)
    second = create(client,"mybooks").json()["id"]
    assert view(client,second).json()["plan"] == plan
    another = create(client,"tinybooks").json()["id"]
    assert not view(client,another).json()["plan"] and call.call_count == 2
    assert call.call_args.kwargs["store"] is False
    payload = call.call_args.kwargs["messages"][1]["content"]
    assert "test-key" not in payload and "mybooks" in payload
    assert "tenant" not in payload and "cookie" not in payload
    products = json.loads(payload)["products"]
    assert next(p for p in products if p["reviews"] == 0)["rating"] is None
    assert products[0]["rating"] == 4.4


def test_public_route_even_with_cookie(client):
    from backend.main import show_landing
    from test_landing import request_for
    assert show_landing(request_for("/store-analysis?report=abc","unused"))


def test_rival_must_come_from_report():
    advice = {lang: ["Choose", "Compare with Rasim", "Measure"] for lang in trial.LANGUAGES}
    assert trial.bind_rival(advice, [{"title": "Big Books"}]) == {}
    no_peer = {lang: ["Choose", "Add sample pages", "Measure"] for lang in trial.LANGUAGES}
    assert trial.bind_rival(no_peer, []) == no_peer
