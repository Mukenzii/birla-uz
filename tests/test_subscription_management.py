"""Exercise admin changes against the same seller coverage used at checkout."""
from datetime import datetime
import time

import pytest

from backend.analytics import TZ
from backend.db import db, init
from backend.subscriptions import month_after
from conftest import register

USERS = "/api/admin/users"
ADMIN = "/api/admin/subscriptions"
SELLER = "/api/birla/subscriptions"
OWNER = "admin@example.test"
PHONE = "+998901234567"


@pytest.fixture
def seller(client, monkeypatch):
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", OWNER)
    register(client, OWNER)
    return client.post(USERS, json=dict(name="Tester", phone=PHONE, plan="standard")).json()["id"]


def state(client):
    return client.get(USERS, params={"q": PHONE}).json()["items"][0]


def edit(client, uid, version, action, **values):
    return client.post(f"{USERS}/{uid}/subscription", json=dict(version=version, action=action, **values))


def purchase(client, plan, ref):
    register(client, PHONE)
    amount = 450000 if plan == "business" else 250000
    order = client.post(SELLER, json=dict(plan=plan, expected_amount=amount)).json()
    register(client, OWNER)
    response = client.post(ADMIN+"/"+order["id"], json=dict(paid=True, payment_ref=ref, amount=amount))
    assert response.is_success


def test_change_extend_and_cancel_visible_to_seller(client, seller):
    initial = state(client)
    changed = edit(client, seller, initial["version"], "change", plan="business").json()
    assert changed["plan"] == "business" and changed["valid_until"] == initial["valid_until"]
    assert edit(client, seller, initial["version"], "extend", months=1).status_code == 409
    days = edit(client, seller, changed["version"], "extend", days=17).json()
    assert days["valid_until"] == initial["valid_until"] + 17*86400
    months = edit(client, seller, days["version"], "extend", months=3).json()
    assert months["valid_until"] == month_after(days["valid_until"], 3)
    init()  # Startup cannot silently undo a grant or extension.
    register(client, PHONE)
    summary = client.get(SELLER).json()
    assert summary["grant"]["plan"] == "business"
    assert summary["grant"]["valid_until"] == months["valid_until"]
    assert not summary["orders"]
    register(client, OWNER)
    assert edit(client, seller, months["version"], "cancel").status_code == 422
    cancelled = edit(client, seller, months["version"], "cancel", confirmed=True).json()
    assert not cancelled["periods"] and state(client)["plan"] is None
    register(client, PHONE)
    assert not client.get(SELLER).json()["periods"]
    register(client, OWNER)
    assigned = edit(client, seller, cancelled["version"], "change", plan="trial").json()
    assert assigned["plan"] == "trial"
    assert assigned["valid_until"] == pytest.approx(time.time()+7*86400, abs=3, rel=0)
    assert client.get(ADMIN).json()["counts"]["revenue"] == 0
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM audit WHERE action LIKE 'admin.subscription.%'").fetchone()[0] == 5
        assert c.execute("SELECT COUNT(*) FROM subscription_notices").fetchone()[0] == 0
        assert c.execute("SELECT COUNT(*) FROM referral_rewards").fetchone()[0] == 0


def test_renewal_is_preserved_and_historical_receipts_are_immutable(client, seller):
    before = state(client)
    purchase(client, "business", "first")
    assert edit(client, seller, before["version"], "cancel", confirmed=True).status_code == 409
    paid = client.get(ADMIN).json()["items"][0]
    current = state(client)
    changed = edit(client, seller, current["version"], "change", plan="trial").json()
    assert [p["plan"] for p in changed["periods"]] == ["trial", "business"]
    assert changed["periods"][0]["valid_until"] == paid["valid_from"]
    extended = edit(client, seller, changed["version"], "extend", days=2).json()
    assert extended["periods"][1]["valid_until"] == paid["valid_until"] + 2*86400
    purchase(client, "standard", "second")
    assert client.get(ADMIN).json()["items"][0]["valid_from"] == extended["valid_until"]
    all_paid = client.get(ADMIN).json()
    cancelled = edit(client, seller, state(client)["version"], "cancel", confirmed=True).json()
    assert not cancelled["periods"] and cancelled["valid_until"] is None
    assert client.get(ADMIN).json() == all_paid
    register(client, PHONE)
    summary = client.get(SELLER).json()
    assert summary["periods"] == [] and summary["grant"] is None
    assert len(summary["orders"]) == 2
    start = time.time()
    purchase(client, "business", "fresh")
    assert start <= client.get(ADMIN).json()["items"][0]["valid_from"] <= time.time()


def test_invalid_edits_and_non_admin_are_rejected(client, seller):
    version = state(client)["version"]
    for params in [dict(action="extend", days=0),dict(action="extend", months=1, days=1),
                   dict(action="extend", months=1.5),dict(action="cancel", confirmed="yes"),
                   dict(action="change", plan="free"),dict(action="change", plan="standard"),
                   dict(action="change", plan="business", amount=0)]:
        assert edit(client, seller, version, **params).status_code == 422
    assert state(client)["version"] == version
    assert edit(client, "unknown", version, "extend", days=2).status_code == 404
    register(client, PHONE)
    assert edit(client, seller, version, "extend", days=3).status_code == 403
    client.cookies.clear()
    assert edit(client, seller, version, "extend", days=3).status_code == 401


def test_admin_can_assign_to_legacy_user_without_coverage(client, seller):
    legacy = register(client, "old@example.test")
    register(client, OWNER)
    old = client.get(USERS, params={"q":"old@example.test"}).json()["items"][0]
    assert old["plan"] is None
    result = edit(client, legacy["user_id"], old["version"], "change", plan="standard").json()
    assert result["plan"] == "standard"
    assert result["valid_until"] == month_after(result["periods"][0]["valid_from"])
    jan = datetime(2028,1,31,19,15,tzinfo=TZ).timestamp()
    assert month_after(jan) == datetime(2028,2,29,19,15,tzinfo=TZ).timestamp()
    assert month_after(jan,2) == datetime(2028,3,31,19,15,tzinfo=TZ).timestamp()


@pytest.mark.parametrize("months", [1, 3, 6, 12])
def test_assign_and_extend_preset(client, seller, months):
    original = state(client)
    assert edit(client, seller, original["version"], "change", plan="business", months=months).status_code == 422
    cancelled = edit(client, seller, original["version"], "cancel", confirmed=True).json()
    for plan, invalid in [("trial", 3), ("business", 2), ("standard", 13)]:
        assert edit(client, seller, cancelled["version"], "change", plan=plan, months=invalid).status_code == 422
    assigned = edit(client, seller, cancelled["version"], "change", plan="business", months=months).json()
    assert assigned["valid_until"] == month_after(assigned["periods"][0]["valid_from"], months)
    purchase(client, "standard", "renewal")
    prior = state(client)
    assert prior["periods"][1]["valid_from"] == assigned["valid_until"]
    extended = edit(client, seller, prior["version"], "extend", months=months).json()
    assert extended["periods"][0] == prior["periods"][0]
    assert extended["valid_until"] == month_after(prior["valid_until"], months)
    assert edit(client, seller, prior["version"], "extend", months=months).status_code == 409
    assert client.get(ADMIN).json()["counts"]["paid"] == 1


def test_year_and_quarter_clamp_end_of_month_in_tashkent():
    leap_day = datetime(2028, 2, 29, 0, 15, tzinfo=TZ).timestamp()
    assert month_after(leap_day, 12) == datetime(2029, 2, 28, 0, 15, tzinfo=TZ).timestamp()
    january = datetime(2028, 1, 31, 23, 50, tzinfo=TZ).timestamp()
    assert month_after(january, 3) == datetime(2028, 4, 30, 23, 50, tzinfo=TZ).timestamp()
