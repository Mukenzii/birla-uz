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
    assert data["ai"] == {"configured": False, "model": bf.AI_MODEL, "preparing": False, "result": None}
    assert client.get("/api/birla/forecast?store=other").json()["ready"] is False
    assert client.post("/api/birla/forecast/ai", json={}).status_code == 409   # no key: ChatGPT is off


def fake_chatgpt(monkeypatch, sent):
    class Completions:
        def create(self, **kw):
            sent.append(kw)
            items = {"items": [{"ru_title": "Закажите Kitob A", "ru_text": "Хватит на 3 дня.",
                                "en_title": "Reorder Kitob A", "en_text": "Lasts 3 days.", "uz_title": "Kitob A buyurtma qiling", "uz_text": "3 kunga yetadi.", "tone": "danger"}]}
            message = SimpleNamespace(content=json.dumps(items), refusal=None)
            return SimpleNamespace(choices=[SimpleNamespace(message=message, finish_reason="stop")])

    monkeypatch.setattr(bf, "api_key", lambda: "test-key")
    monkeypatch.setattr(bf, "client", lambda: SimpleNamespace(chat=SimpleNamespace(completions=Completions())))


def test_chatgpt_advice_is_one_request_for_three_languages_and_is_saved(client, monkeypatch):
    register(client, "forecast-ai@example.test")
    seed(tenant_of(client))
    sent = []
    fake_chatgpt(monkeypatch, sent)
    monkeypatch.setattr(bf, "prepare_soon", lambda *a, **k: None)   # tested separately
    ru = client.post("/api/birla/forecast/ai", json={"lang": "ru"}).json()
    en = client.post("/api/birla/forecast/ai", json={"lang": "en"}).json()
    assert ru["items"] == [{"title": "Закажите Kitob A", "text": "Хватит на 3 дня.", "tone": "danger"}]
    assert en["items"] == [{"title": "Reorder Kitob A", "text": "Lasts 3 days.", "tone": "danger"}]
    uz = client.post("/api/birla/forecast/ai", json={"lang": "uz"}).json()
    assert uz["items"][0]["title"] == "Kitob A buyurtma qiling"
    assert client.get("/api/birla/forecast?lang=uz").json()["ai"]["result"] == uz
    assert len(sent) == 1                                              # switching language asked nothing new
    kw = sent[0]
    assert kw["model"] == bf.AI_MODEL and kw["response_format"]["json_schema"]["strict"] is True
    assert kw["messages"][0]["role"] == "system" and "Russian, English and Uzbek" in kw["messages"][1]["content"]
    payload = json.loads(kw["messages"][1]["content"].split("\n\n", 1)[1])
    assert set(payload) == {"currency", "last_30_days", "trend_last_4_weeks_vs_previous_4", "forecast_next_30_days", "products", "products_omitted"}
    # saved in the database, so the page shows it at once in either language (and after a restart)
    assert client.get("/api/birla/forecast?lang=en").json()["ai"]["result"] == en
    assert client.get("/api/birla/forecast?lang=ru").json()["ai"]["result"] == ru
    assert len(sent) == 1


def test_old_or_missing_advice_is_prepared_in_the_background(client, monkeypatch):
    register(client, "forecast-bg@example.test")
    t = tenant_of(client)
    seed(t)
    calls = []
    monkeypatch.setattr(bf, "api_key", lambda: "test-key")
    monkeypatch.setattr(bf, "prepare_soon", lambda tenant, store="": calls.append((tenant, store)))
    assert client.get("/api/birla/forecast").json()["ai"]["result"] is None and calls == [(t, "")]
    import time
    with db() as c:
        c.execute("INSERT OR REPLACE INTO birla_ai_advice VALUES(?,?,?,?)", (t, "", time.time() - bf.AI_TTL - 1, json.dumps(
            {"items": [{"ru": {"title": "Старый", "text": "т"}, "en": {"title": "Old", "text": "t"}, "tone": "neutral"}],
             "generated_at": "2026-12-10T08:00:00+05:00", "model": bf.AI_MODEL, "forecast_model": bf.store_forecast.MODEL_VERSION, "advice_version": bf.AI_CONTEXT_VERSION})))
    old = client.get("/api/birla/forecast?lang=en").json()["ai"]["result"]
    assert old["items"][0]["title"] == "Old" and len(calls) == 2         # the old one is shown while a new one is made
    with db() as c:
        c.execute("UPDATE birla_ai_advice SET at=?", (time.time(),))
    client.get("/api/birla/forecast")
    assert len(calls) == 2                                              # fresh enough: nothing new


def test_background_preparation_saves_advice_and_a_sync_starts_it(client, owner, monkeypatch):
    seed(owner["tenant_id"])
    sent = []
    fake_chatgpt(monkeypatch, sent)
    monkeypatch.setattr(bf.threading, "Thread", lambda target, daemon: SimpleNamespace(start=target))
    bf.prepare_soon(owner["tenant_id"])
    assert len(sent) == 1 and bf._saved(owner["tenant_id"], "")["items"][0]["en"]["title"] == "Reorder Kitob A"
    bf.prepare_soon(owner["tenant_id"])
    assert len(sent) == 1                                               # already fresh
    started = []
    monkeypatch.setattr(bf, "prepare_soon", lambda tenant, store="": started.append(tenant))
    from backend.security import cipher
    from backend.uzum import run_sync
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",
                  ("c", owner["tenant_id"], "Test", cipher().encrypt(b"not-real").decode()))
    monkeypatch.setattr("backend.uzum.collect", lambda s, report=None, days=90, **_k: ([{"id": "s1", "name": "Live"}], [], [], []))
    run_sync("c")
    assert started == [owner["tenant_id"]]


def test_chatgpt_refusal_is_an_error_not_advice(client, monkeypatch):
    register(client, "forecast-refusal@example.test")
    seed(tenant_of(client))
    refused = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=None, refusal="No."), finish_reason="stop")])
    monkeypatch.setattr(bf, "api_key", lambda: "test-key")
    monkeypatch.setattr(bf, "prepare_soon", lambda *a, **k: None)
    monkeypatch.setattr(bf, "client", lambda: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=lambda **k: refused))))
    assert client.post("/api/birla/forecast/ai", json={}).status_code == 502
    assert bf._saved(tenant_of(client), "") is None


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
