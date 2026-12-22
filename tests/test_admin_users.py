"""Manual grants use real subscription periods but never record fictional payments."""
import time

import pytest
from backend import subscriptions
from backend.db import db
from conftest import register
from tests.test_telegram_auth import tg, press_button, msg, share, tap, poll

USERS = "/api/admin/users"
SELLER = "/api/birla/subscriptions"
ADMIN = "/api/admin/subscriptions"
FORM = dict(name="  Aziza  ", workspace="Test store", phone="+998 90 123 45 67", plan="trial")


@pytest.fixture
def admin(client, monkeypatch):
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "admin@example.test")
    return register(client, "admin@example.test")


@pytest.mark.parametrize("plan", ["trial", "standard", "business"])
def test_grant_login_and_renewal(client, admin, tg, plan):
    now = time.time()
    response = client.post(USERS, json={**FORM, "plan": plan})
    assert response.status_code == 201, response.text
    user = response.json()
    end = user["valid_until"]
    expected = now+7*86400 if plan == "trial" else subscriptions.month_after(now)
    assert abs(end - expected) < 3
    entry, = client.get(USERS, params={"q":user["phone"]}).json()["items"]
    assert entry["plan"] == plan and entry["valid_until"] == end
    assert entry["sessions"] == entry["payments"] == 0
    assert entry["verified_at"] is None and not tg
    assert client.get(ADMIN).json()["counts"]["revenue"] == 0
    with db() as c:
        record = c.execute("SELECT * FROM audit WHERE action=?", ("admin.user.created."+plan,)).fetchone()
        assert record["actor"] == admin["email"] and record["tenant_id"] != admin["tenant_id"]
        assert c.execute("SELECT COUNT(*) FROM referral_rewards").fetchone()[0] == 0
    client.cookies.clear()
    nonce = press_button(client)
    msg(text="/start login_"+nonce)
    share("901234567")
    assert poll(client, nonce) == "waiting"
    tap("ok:"+nonce)
    assert poll(client, nonce) == "ok"
    me = client.get("/api/me").json()
    assert me["user_id"] == user["id"] and me["name"] == "Aziza"
    assert me["tenant_name"] == "Test store" and me["role"] == "owner"
    assert client.get(USERS).status_code == 403
    info = client.get(SELLER).json()
    assert not info["orders"]
    if plan == "trial":
        assert info["trial_until"] == end and info["grant"] is None
    else:
        assert info["grant"]["plan"] == plan and info["grant"]["valid_until"] == end
    order = client.post(SELLER, json={"plan":"business","expected_amount":450000}).json()
    client.cookies.clear()
    register(client, "admin@example.test")
    assert client.post(ADMIN+"/"+order["id"], json={"paid":True,"amount":450000,"payment_ref":"renewal"}).is_success
    paid, = client.get(ADMIN).json()["items"]
    assert paid["valid_from"] == end
    assert client.get(USERS, params={"q":"Aziza"}).json()["items"][0]["plan"] == plan


def test_create_is_admin_only_and_atomic(client, admin):
    for invalid in ({"phone":"not-a-number"}, {"name":" "}, {"phone":"+99812345678"},
                    {"plan":"invalid"}, {"role":"admin"}, {"phone":"123abc456789"}):
        assert client.post(USERS, json={**FORM, **invalid}).status_code == 422
    created = client.post(USERS, json={**FORM, "workspace":""})
    assert created.status_code == 201
    assert client.post(USERS, json={**FORM, "phone":"901234567", "plan":"business"}).status_code == 409
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM tenants").fetchone()[0] == 2
        assert c.execute("SELECT COUNT(*) FROM subscription_grants").fetchone()[0] == 0
        assert c.execute("SELECT COUNT(*) FROM tenants WHERE name='Aziza'").fetchone()[0] == 1
    client.cookies.clear()
    assert client.post(USERS, json=FORM).status_code == 401
    register(client, "ordinary@example.test")
    assert client.post(USERS, json=FORM).status_code == 403


@pytest.mark.parametrize("plan", ["standard", "business"])
@pytest.mark.parametrize("months", [1, 3, 6, 12])
def test_manual_subscription_duration(client, admin, plan, months):
    response = client.post(USERS, json={**FORM, "plan": plan, "months": months})
    assert response.status_code == 201
    account = response.json()
    with db() as c:
        grant, = c.execute("SELECT * FROM subscription_grants WHERE user_id=?", (account["id"],))
        assert grant["plan"] == plan
        assert account["valid_until"] == grant["valid_until"] == subscriptions.month_after(grant["valid_from"], months)
        assert not c.execute("SELECT 1 FROM subscription_orders").fetchone()
    register(client, account["phone"])
    assert client.get(SELLER).json()["grant"]["valid_until"] == account["valid_until"]


def test_invalid_duration_cannot_create_partial_account(client, admin):
    for months in [0, 2, 9, 13, True, 3.5, "3"]:
        assert client.post(USERS, json={**FORM, "plan": "standard", "months": months}).status_code == 422
    assert client.post(USERS, json={**FORM, "months": 12}).status_code == 422
    with db() as c:
        for table in ["users", "members", "tenants"]:
            assert c.execute("SELECT COUNT(*) FROM " + table).fetchone()[0] == 1
