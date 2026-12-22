"""Production-only entitlement checks against disposable users and live sessions."""
import time

import pytest
from fastapi.testclient import TestClient

from backend import review_telegram, telegram_bot
from backend.db import db
from backend.main import app
from conftest import register

ACCESS = "/api/birla/access"
BILLING = "/api/birla/subscriptions"
USERS = "/api/admin/users"
ORDER = {"plan": "standard", "expected_amount": 250000}


@pytest.fixture
def production(client, monkeypatch):
    monkeypatch.setenv("BIRLA_ENV", "production")
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "admin@example.test")
    register(client, "admin@example.test")
    return client


def browser():
    return TestClient(app, headers={"X-Birla-Request": "1"})


def edit(admin, email, action, **changes):
    user = admin.get(USERS, params={"q": email}).json()["items"][0]
    result = admin.post(f'{USERS}/{user["id"]}/subscription',
                        json=dict(action=action, version=user["version"], **changes))
    assert result.is_success, result.text


def test_cancel_repurchase_and_confirm_without_new_session(production):
    admin, seller = production, browser()
    email = "seller@example.test"
    tenant = register(seller, email)["tenant_id"]
    with db() as c:
        c.execute("UPDATE tenants SET created_at='2026-12-22T00:00:00+05:00' WHERE id=?", (tenant,))
    assert admin.get(ACCESS).json()["allowed"]
    assert not seller.get(ACCESS).json()["allowed"]
    edit(admin, email, "change", plan="standard")
    assert seller.get("/api/birla/overview").status_code == 200
    assert seller.post("/api/birla/referrals").is_success
    edit(admin, email, "cancel", confirmed=True)
    assert not seller.get(ACCESS).json()["allowed"]
    for path in ("/api/me", "/api/birla/overview", "/api/report", "/api/connections",
                 "/api/team", "/api/audit", "/api/jobs"):
        assert seller.get(path + "?demo=1").status_code == 402
    assert seller.post("/api/birla/referrals").status_code == 402
    assert seller.post("/api/connections/unknown/sync").status_code == 402
    assert seller.get(USERS).status_code == 403
    assert seller.get(BILLING).json()["code"] is None
    assert seller.get("/api/birla/plans").is_success
    first = seller.post(BILLING, json=ORDER).json()
    assert seller.delete(BILLING + "/" + first["id"]).is_success
    second = seller.post(BILLING, json=ORDER).json()
    assert seller.get("/api/me").status_code == 402
    confirmed = admin.post("/api/admin/subscriptions/" + second["id"],
                           json=dict(paid=True, payment_ref="test-transfer", amount=250000))
    assert confirmed.is_success, confirmed.text
    assert seller.get("/api/me").status_code == 200
    assert seller.get(ACCESS).json()["allowed"]
    assert seller.post(BILLING, json={**ORDER, "previous_order": None}).status_code == 409
    edit(admin, email, "cancel", confirmed=True)
    assert seller.get("/api/me").status_code == 402
    assert seller.post("/api/auth/logout").is_success
    assert seller.get(BILLING).status_code == 401


def test_trial_expiry_and_local_bypass(client, monkeypatch):
    monkeypatch.delenv("BIRLA_ENV", raising=False)
    uid = register(client, "trial@example.test")["user_id"]
    assert not client.get(ACCESS).json()["enforced"]
    with db() as c:
        now = time.time()
        c.execute("INSERT INTO subscription_trials VALUES(?,?,?)", (uid, now - 100, now + 60))
    monkeypatch.setenv("BIRLA_ENV", "production")
    access = client.get(ACCESS).json()
    assert access["can_manage"] and access["trial_days"] == 7
    assert access["trial_until"] == access["valid_until"] == now + 60
    assert client.get("/api/me").status_code == 200
    with db() as c:
        c.execute("UPDATE subscription_trials SET valid_until=? WHERE user_id=?", (now, uid))
    assert client.get("/api/me").status_code == 402
    assert client.get(BILLING).is_success
    monkeypatch.setenv("BIRLA_ENV", "development")
    assert client.get("/api/me").status_code == 200
    with db() as c:
        assert c.execute("SELECT valid_until FROM subscription_trials WHERE user_id=?", (uid,)).fetchone()[0] == now


def test_team_and_telegram_follow_workspace_owner(production):
    admin, owner, teammate = production, browser(), browser()
    email = "owner@example.test"
    register(owner, email)
    edit(admin, email, "change", plan="trial")
    tenant = owner.get("/api/me").json()["tenant_id"]
    register(teammate, "editor@example.test")
    edit(admin, "editor@example.test", "change", plan="business")
    editor = teammate.get("/api/me").json()["user_id"]
    with db() as c:
        c.execute("INSERT INTO members VALUES(?,?,'editor')", (tenant, editor))
        c.execute("INSERT INTO telegram_links(tenant_id,user_id,chat_id,linked_at) VALUES(?,?,123,'now')",
                  (tenant, editor))
    assert teammate.post("/api/workspace", json=dict(tenant_id=tenant)).is_success
    assert teammate.get("/api/me").json()["role"] == "editor"
    assert telegram_bot.chat_links(123)
    assert telegram_bot.recipients(tenant, "orders")
    assert review_telegram.authorized(tenant, 123)
    edit(admin, email, "cancel", confirmed=True)
    assert not teammate.get(ACCESS).json()["can_manage"]
    assert teammate.get("/api/report").status_code == 402
    assert teammate.post(BILLING, json=ORDER).status_code == 403
    assert not telegram_bot.chat_links(123)
    assert not telegram_bot.recipients(tenant, "orders")
    assert not review_telegram.authorized(tenant, 123)
    assert not review_telegram.destinations(tenant)
    edit(admin, email, "change", plan="business")
    assert teammate.get("/api/report").is_success
    assert telegram_bot.chat_links(123)


def test_local_cancellation_changes_billing_only(client, monkeypatch):
    monkeypatch.setenv("BIRLA_ENV", "development")
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "admin@example.test")
    register(client, "admin@example.test")
    seller = browser()
    email = "local@example.test"
    before = register(seller, email)
    edit(client, email, "change", plan="business")
    edit(client, email, "cancel", confirmed=True)
    assert seller.get(BILLING).json()["periods"] == []
    assert seller.get("/api/me").json() == before
    assert seller.get("/api/birla/overview").is_success
    assert seller.get(ACCESS).json()["allowed"]

def test_existing_store_keeps_access_only_until_first_term(production):
    admin, seller = production, browser()
    email = "legacy@example.test"
    uid = register(seller, email)["user_id"]
    assert seller.get(ACCESS).json()["allowed"]
    assert seller.get("/api/report").is_success
    with db() as c:
        assert not c.execute("SELECT 1 FROM subscription_periods WHERE user_id=?", (uid,)).fetchone()
        assert not c.execute("SELECT 1 FROM subscription_changes WHERE user_id=?", (uid,)).fetchone()
    edit(admin, email, "change", plan="standard")
    assert seller.get(ACCESS).json()["valid_until"]
    edit(admin, email, "cancel", confirmed=True)
    assert seller.get("/api/report").status_code == 402


TEAM = "/api/birla/account/team"
INVITES = "/api/invites"


@pytest.mark.parametrize("plan,limit", [("standard", 2), ("business", 5), ("trial", 2)])
def test_pending_invites_reserve_seats_and_release_on_revoke_or_expiry(production, plan, limit):
    seller = browser()
    register(seller, "owner@example.test")
    edit(production, "owner@example.test", "change", plan=plan)
    assert seller.get(BILLING).json()["coworkers"] == {"standard": 2, "business": 5}
    for i in range(limit):
        invite = seller.post(INVITES, json={"telegram_phone": f"+99890123456{i}"})
        assert invite.is_success
    info = seller.get(TEAM).json()
    assert info["capacity"] == {"limit": limit, "members": 0, "pending": limit}
    assert seller.post(INVITES, json={"email": "next@example.test"}).status_code == 409
    assert seller.delete(TEAM + "/invites/" + invite.json()["id"]).is_success
    assert seller.post(INVITES, json={"email": "next@example.test"}).is_success
    with db() as c:
        c.execute("UPDATE invites SET expires=0 WHERE email='next@example.test'")
    assert seller.post(INVITES, json={"telegram_phone": "+998901234569"}).is_success


def test_downgrade_preserves_members_and_blocks_old_link_until_seat_free(production):
    owner = browser()
    register(owner, "owner@example.test")
    edit(production, "owner@example.test", "change", plan="business")
    users = []
    for i in range(3):
        account = browser()
        email = f"member{i}@example.test"
        uid = register(account, email)["user_id"]
        token = owner.post(INVITES, json=dict(email=email)).json()["token"]
        users.append(uid)
        if i < 2:
            assert account.post(INVITES + "/accept", json=dict(token=token)).is_success
    assert owner.patch(TEAM + "/" + users[0], json={"role": "owner"}).is_success
    edit(production, "owner@example.test", "change", plan="standard")
    assert owner.get(TEAM).json()["capacity"] == {"limit": 2, "members": 2, "pending": 1}
    assert account.post(INVITES + "/accept", json=dict(token=token)).status_code == 409
    assert owner.delete(TEAM + "/" + users[1]).is_success
    assert account.post(INVITES + "/accept", json=dict(token=token)).is_success
    assert owner.get(TEAM).json()["capacity"] == {"limit": 2, "members": 2, "pending": 0}
    assert owner.post(INVITES, json=dict(email="new@example.test")).status_code == 409


def test_two_requests_cannot_reserve_the_last_seat_twice(production):
    from concurrent.futures import ThreadPoolExecutor
    owner = browser()
    register(owner, "owner@example.test")
    edit(production, "owner@example.test", "change", plan="standard")
    assert owner.post(INVITES, json={"email": "first@example.test"}).is_success
    with ThreadPoolExecutor(max_workers=2) as pool:
        result = list(pool.map(lambda i: owner.post(INVITES, json={"email":f"other{i}@example.test"}).status_code, range(2)))
    assert sorted(result) == [200, 409]
    assert owner.get(TEAM).json()["capacity"]["pending"] == 2
