import json
from pathlib import Path
import pytest
from backend import features
from conftest import register

@pytest.fixture
def mvp(monkeypatch):
    config = json.loads((Path(__file__).resolve().parents[1] / "config/features.json").read_text())
    monkeypatch.setattr(features, "FEATURES", config)

def test_deferred_endpoints_are_disabled_but_preserved(client, mvp):
    for path in ("/api/birla/uzum-news", "/api/birla/growth/own/audit",
                 "/api/birla/tools/dead-stock", "/api/birla/tools/losses", "/api/birla/ops/warehouse"):
        response = client.get(path)
        assert response.status_code == 404, path
        assert "отключён" in response.json()["detail"]
        assert response.headers["Cache-Control"] == "no-store"
    features.FEATURES["warehouse"] = True
    assert client.get("/api/birla/ops/warehouse").status_code == 401

def test_core_and_retained_endpoints_remain_available(client, mvp):
    register(client, "mvp@example.test")
    for path in ("/api/birla/catalog/products", "/api/birla/ops/fbs", "/api/birla/ops/returns",
                 "/api/birla/ops/actions", "/api/birla/growth/own/supply", "/api/birla/growth/cost-history",
                 "/api/birla/growth/entries/supply", "/api/birla/account",
                 "/api/birla/account/team", "/api/birla/forecast"):
        assert client.get(path).status_code == 200, path
    supply = client.post("/api/birla/growth/entries", json={"kind":"supply", "title":"Retained purchase plan"})
    assert supply.status_code == 200
    assert client.delete("/api/birla/growth/entries/" + supply.json()["id"]).status_code == 200

def test_deferred_workspace_records_cannot_be_changed_until_restored(client, mvp):
    register(client, "planner@example.test")
    features.FEATURES["businessPlanner"] = False
    payload = {"kind":"campaign", "title":"Saved campaign"}
    assert client.post("/api/birla/growth/entries", json=payload).status_code == 404
    features.FEATURES["businessPlanner"] = True
    identity = client.post("/api/birla/growth/entries", json=payload).json()["id"]
    features.FEATURES["businessPlanner"] = False
    assert client.get("/api/birla/growth/entries/campaign").status_code == 404
    assert client.put("/api/birla/growth/entries/" + identity, json=payload).status_code == 404
    assert client.delete("/api/birla/growth/entries/" + identity).status_code == 404
    features.FEATURES["businessPlanner"] = True
    assert client.get("/api/birla/growth/entries/campaign").json()["rows"][0]["title"] == "Saved campaign"

def test_essential_and_restored_market_notifications_are_available(mvp):
    for kind in ("review_replies", "daily", "plan", "evening", "fbs", "stock", "sync"):
        assert features.notification_enabled(kind)
    assert features.notification_enabled("hits")
    assert features.notification_enabled("rivals")
    features.FEATURES["marketResearch"] = False
    assert not features.notification_enabled("hits")
    assert not features.notification_enabled("rivals")


def test_business_plan_categories_can_save_and_reopen_in_mvp(client, mvp):
    register(client, "business-plan@example.test")
    for kind in ("campaign", "promotion", "payout", "cooperation"):
        payload = {"kind": kind, "title": "Plan for " + kind}
        response = client.post("/api/birla/growth/entries", json=payload)
        assert response.status_code == 200
        rows = client.get("/api/birla/growth/entries/" + kind).json()["rows"]
        assert rows[0]["id"] == response.json()["id"]
        assert rows[0]["title"] == payload["title"]


def test_restored_market_sections_and_saved_comparisons(client, mvp):
    from test_birla_growth import public_seed
    from backend.birla_market import _cache
    register(client, "market-restored@example.test")
    public_seed()
    _cache.clear()
    for path in ("/api/birla/market/categories", "/api/birla/market/shops",
                 "/api/birla/competitors?shop=falaq-nashr", "/api/birla/growth/research/niches"):
        assert client.get(path).status_code == 200, path
    for kind in ("favorite", "comparison"):
        response = client.post("/api/birla/growth/entries", json={"kind": kind, "title": "Saved market item",
            "fields": {"a": "101", "b": "102"} if kind == "comparison" else {}})
        assert response.status_code == 200
        identity = response.json()["id"]
        assert client.get("/api/birla/growth/entries/" + kind).json()["rows"][0]["id"] == identity
        assert client.delete("/api/birla/growth/entries/" + identity).status_code == 200
    features.FEATURES["marketResearch"] = False
    assert client.get("/api/birla/market/categories").status_code == 404


def test_restored_telegram_invitations_under_shipping_config(client, mvp):
    from backend.db import db
    from test_birla_account import second_client
    register(client, "team-restored@example.test")
    created = client.post("/api/invites", json={"telegram_phone": "+998901234567", "role": "analyst"})
    assert created.status_code == 200
    token = created.json()["token"]
    assert client.get("/api/birla/account/team").json()["invites"][0]["telegram_phone"] == "+998901234567"
    recipient = second_client()
    register(recipient, "restored-recipient@example.test")
    assert recipient.post("/api/invites/accept", json={"token": token}).status_code == 403
    with db() as c:
        c.execute("UPDATE users SET phone=? WHERE email=?", ("+998901234567", "restored-recipient@example.test"))
        c.execute("INSERT INTO telegram_accounts VALUES(?,?,?,?,?)", ("+998901234567", 123456, 123456, "Recipient", "2026-12-16"))
    assert recipient.post("/api/invites/accept", json={"token": token}).status_code == 200
    tenant = client.get("/api/me").json()["tenant_id"]
    assert recipient.post("/api/workspace", json={"tenant_id": tenant}).status_code == 200
    assert recipient.get("/api/me").json()["role"] == "analyst"


def test_restored_forecast_comparison_under_shipping_config(client, mvp, monkeypatch):
    from test_forecast_history import test_forecast_endpoint_saves_only_real_future_predictions
    owner = register(client, "forecast-restored@example.test")
    test_forecast_endpoint_saves_only_real_future_predictions(client, owner, monkeypatch)
