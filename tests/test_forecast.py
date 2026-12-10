import json
from datetime import timedelta
from types import SimpleNamespace

import pytest

from conftest import register
from backend import birla_forecast as bf
from backend.analytics import today
from backend.db import db


def put(tenant, kind, rid, store, day, payload):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)", (tenant, kind, rid, store, day, json.dumps(payload)))


def tenant_of(client):
    with db() as c:
        return c.execute("SELECT tenant_id FROM sessions ORDER BY created DESC LIMIT 1").fetchone()[0]


def seed(t):
    """Eight weeks: SKU a sells 4 a day and is nearly out of stock, b sells 1 a day with a big Uzum stock."""
    for n in range(1, 57):
        day = (today() - timedelta(days=n)).isoformat()
        for i in range(4):
            put(t, "order", f"a{n}{i}", "s1", day, {"sku": "s1:a", "title": "Kitob A", "day": day, "ordered": 1,
                                                     "cancelled": 0, "price": 50000, "store_id": "s1"})
        put(t, "order", f"b{n}", "s1", day, {"sku": "s1:b", "title": "Kitob B", "day": day, "ordered": 1,
                                             "cancelled": 0, "price": 20000, "store_id": "s1"})
    put(t, "product", "s1:a", "s1", today().isoformat(), {"sku": "s1:a", "title": "Kitob A", "store_id": "s1", "stock": 0, "fbo": 12})
    put(t, "product", "s1:b", "s1", today().isoformat(), {"sku": "s1:b", "title": "Kitob B", "store_id": "s1", "stock": 0, "fbo": 200})


def test_flat_history_projects_flat_with_a_band():
    rows, trend = bf.project([100] * 56)
    assert len(rows) == 30 and trend == 1.0
    assert all(r["value"] == 100 and r["low"] <= 100 <= r["high"] for r in rows)
    assert bf.project([])[0][0]["value"] == 0


def test_weekday_pattern_and_trend_carry_into_the_forecast():
    first = today() + timedelta(days=1)
    days = [first - timedelta(days=56 - i) for i in range(56)]
    series = [200 if d.weekday() == 5 else 100 for d in days]       # Saturdays sell double
    rows, _ = bf.project(series, first=first)
    sat = [r["value"] for r in rows if r["day"] and __import__("datetime").date.fromisoformat(r["day"]).weekday() == 5]
    other = [r["value"] for r in rows if __import__("datetime").date.fromisoformat(r["day"]).weekday() != 5]
    assert min(sat) > max(other)
    growing, trend = bf.project([100] * 28 + [150] * 28)
    assert trend == 1.5 and growing[-1]["value"] > growing[0]["value"]


def test_forecast_endpoint_restock_overstock_and_scope(client):
    register(client, "forecast@example.test")
    t = tenant_of(client)
    seed(t)
    data = client.get("/api/birla/forecast").json()
    assert data["ready"] and len(data["forecast"]) == 30 and len(data["history"]) == bf.SHOWN_DAYS
    assert data["totals"]["amount_30"] == pytest.approx(30 * (4 * 50000 + 20000), rel=0.01)
    a = next(x for x in data["skus"] if x["sku"] == "s1:a")
    assert a["per_day"] == 4 and a["days_left"] == 3 and a["reorder"] == 4 * 44 - 12
    assert data["skus"][0]["sku"] == "s1:a"                          # soonest to run out first
    codes = {x["code"]: x for x in data["advice"]}
    assert codes["restock"]["tone"] == "danger" and codes["restock"]["values"] == [3, 164]
    assert codes["overstock"]["sku"] == "s1:b" and codes["overstock"]["values"] == [200, 200]
    assert data["ai"] == {"configured": False, "model": bf.AI_MODEL, "result": None}
    assert client.get("/api/birla/forecast?store=other").json()["ready"] is False
    assert client.post("/api/birla/forecast/ai", json={}).status_code == 409   # no key: ChatGPT is off


def test_chatgpt_advice_uses_only_the_summary_and_is_cached(client, monkeypatch):
    register(client, "forecast-ai@example.test")
    seed(tenant_of(client))
    bf._ai_cache.clear()
    sent = []

    class Completions:
        def create(self, **kw):
            sent.append(kw)
            items = {"items": [{"title": "Закажите Kitob A", "text": "Хватит на 3 дня.", "tone": "danger"}]}
            message = SimpleNamespace(content=json.dumps(items), refusal=None)
            return SimpleNamespace(choices=[SimpleNamespace(message=message, finish_reason="stop")])

    monkeypatch.setattr(bf, "api_key", lambda: "test-key")
    monkeypatch.setattr(bf, "client", lambda: SimpleNamespace(chat=SimpleNamespace(completions=Completions())))
    first = client.post("/api/birla/forecast/ai", json={"lang": "en"}).json()
    again = client.post("/api/birla/forecast/ai", json={"lang": "en"}).json()
    assert first["items"][0]["tone"] == "danger" and first == again and len(sent) == 1
    kw = sent[0]
    assert kw["model"] == bf.AI_MODEL and kw["response_format"]["json_schema"]["strict"] is True
    assert kw["messages"][0]["role"] == "system" and "Answer in English" in kw["messages"][1]["content"]
    payload = json.loads(kw["messages"][1]["content"].split("\n\n", 1)[1])
    assert set(payload) == {"currency", "last_30_days", "trend_last_4_weeks_vs_previous_4", "forecast_next_30_days", "products"}
    assert client.get("/api/birla/forecast?lang=en").json()["ai"]["result"] == first
    bf._ai_cache.clear()


def test_chatgpt_refusal_is_an_error_not_advice(client, monkeypatch):
    register(client, "forecast-refusal@example.test")
    seed(tenant_of(client))
    bf._ai_cache.clear()
    refused = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=None, refusal="No."), finish_reason="stop")])
    monkeypatch.setattr(bf, "api_key", lambda: "test-key")
    monkeypatch.setattr(bf, "client", lambda: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=lambda **k: refused))))
    assert client.post("/api/birla/forecast/ai", json={}).status_code == 502
    assert bf._ai_cache == {}


def test_every_advice_and_error_text_has_an_english_entry():
    import re
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    english = json.loads((root / "frontend/src/finance/i18n/en.json").read_text())
    source = (root / "backend/birla_forecast.py").read_text()
    texts = set(re.findall(r'"([^"]*[Ѐ-ӿ][^"]*)"', source))
    assert texts and not [t for t in texts if t not in english]


def test_env_file_fills_missing_variables_only(tmp_path, monkeypatch):
    from backend.db import load_env
    env = tmp_path / ".env"
    env.write_text('# comment\nBIRLA_TEST_A="quoted"\nexport BIRLA_TEST_B=plain\nBIRLA_TEST_C=from-file\nBIRLA_TEST_EMPTY=\n')
    monkeypatch.delenv("BIRLA_TEST_A", raising=False)
    monkeypatch.delenv("BIRLA_TEST_B", raising=False)
    monkeypatch.delenv("BIRLA_TEST_EMPTY", raising=False)
    monkeypatch.setenv("BIRLA_TEST_C", "from-shell")
    load_env(env)
    import os
    assert os.environ["BIRLA_TEST_A"] == "quoted" and os.environ["BIRLA_TEST_B"] == "plain"
    assert os.environ["BIRLA_TEST_C"] == "from-shell" and "BIRLA_TEST_EMPTY" not in os.environ
    for k in ("BIRLA_TEST_A", "BIRLA_TEST_B"):
        monkeypatch.delenv(k)
    load_env(tmp_path / "missing")
