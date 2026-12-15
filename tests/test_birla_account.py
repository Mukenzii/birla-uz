"""Birla account routes: profile, workspace, sessions, team roles, activity log."""
from fastapi.testclient import TestClient

from backend.db import db
from backend.main import app
from conftest import register

def second_client():
    return TestClient(app, headers={"X-Birla-Request": "1"})


def join(owner, other, email, role="editor"):
    """Owner invites `email`, `other` (signed in as that email) accepts and switches to the workspace."""
    token = owner.post("/api/invites", json={"email": email, "role": role}).json()["token"]
    assert other.post("/api/invites/accept", json={"token": token}).status_code == 200
    tenant = owner.get("/api/me").json()["tenant_id"]
    assert other.post("/api/workspace", json={"tenant_id": tenant}).status_code == 200
    return other.get("/api/me").json()["user_id"]


def test_account_profile_and_workspace(client):
    assert client.get("/api/birla/account").status_code == 401
    register(client, "owner@example.test")
    a = client.get("/api/birla/account").json()
    assert a["user"]["email"] == "owner@example.test" and a["workspace"]["role"] == "owner"
    assert client.patch("/api/birla/account/profile", json={"name": "  Нодира "}).status_code == 200
    assert client.patch("/api/birla/account/workspace", json={"name": "Birla Books"}).status_code == 200
    a = client.get("/api/birla/account").json()
    assert a["user"]["name"] == "Нодира" and a["workspace"]["name"] == "Birla Books"
    assert client.patch("/api/birla/account/profile", json={"name": ""}).status_code == 422


def test_sessions_list_end_one_and_others(client):
    register(client, "owner@example.test")
    other, third = second_client(), second_client()
    register(other, "owner@example.test")
    register(third, "owner@example.test")
    rows = client.get("/api/birla/account/sessions").json()["sessions"]
    assert len(rows) == 3 and sum(r["current"] for r in rows) == 1
    mine = next(r for r in rows if r["current"])
    assert client.delete(f"/api/birla/account/sessions/{mine['id']}").status_code == 422  # use «Выйти»
    victim = next(r for r in rows if not r["current"])
    assert client.delete(f"/api/birla/account/sessions/{victim['id']}").status_code == 200
    assert client.delete(f"/api/birla/account/sessions/{victim['id']}").status_code == 404
    assert [other.get("/api/me").status_code, third.get("/api/me").status_code].count(401) == 1
    assert client.post("/api/birla/account/sessions/revoke-others").json()["ended_sessions"] == 1
    assert other.get("/api/me").status_code == 401 and third.get("/api/me").status_code == 401
    assert client.get("/api/me").status_code == 200
    assert client.post("/api/birla/account/password", json={"current": "x" * 12, "new": "y" * 12}).status_code in (404, 405)
    assert client.post("/api/auth/login", json={"email": "owner@example.test", "password": "x" * 12}).status_code in (404, 405)


def test_team_roles_last_owner_and_permissions(client):
    register(client, "owner@example.test")
    owner_id = client.get("/api/me").json()["user_id"]
    ed = second_client()
    register(ed, "editor@example.test")
    ed_id = join(client, ed, "editor@example.test", "editor")
    team = client.get("/api/birla/account/team").json()
    assert {m["email"]: m["role"] for m in team["members"]} == {"owner@example.test": "owner", "editor@example.test": "editor"}
    # Editors cannot manage the team, see invites or the log.
    assert ed.patch(f"/api/birla/account/team/{owner_id}", json={"role": "analyst"}).status_code == 403
    assert ed.delete(f"/api/birla/account/team/{owner_id}").status_code == 403
    assert ed.get("/api/birla/account/audit").status_code == 403
    assert ed.get("/api/birla/account/team").json()["invites"] == []
    assert ed.patch("/api/birla/account/workspace", json={"name": "Hijack"}).status_code == 403
    # The last owner can be neither demoted nor removed.
    assert client.patch(f"/api/birla/account/team/{owner_id}", json={"role": "editor"}).status_code == 409
    assert client.delete(f"/api/birla/account/team/{owner_id}").status_code == 409
    assert client.patch(f"/api/birla/account/team/{ed_id}", json={"role": "boss"}).status_code == 422
    # Promote the editor, then the first owner may step down.
    assert client.patch(f"/api/birla/account/team/{ed_id}", json={"role": "owner"}).status_code == 200
    assert client.patch(f"/api/birla/account/team/{owner_id}", json={"role": "analyst"}).status_code == 200
    # Members of another workspace are out of reach.
    stranger = second_client()
    register(stranger, "stranger@example.test")
    stranger_id = stranger.get("/api/me").json()["user_id"]
    assert ed.patch(f"/api/birla/account/team/{stranger_id}", json={"role": "analyst"}).status_code == 404
    assert ed.delete(f"/api/birla/account/team/{stranger_id}").status_code == 404
    # Removing a member ends their sessions in this workspace.
    assert ed.delete(f"/api/birla/account/team/{owner_id}").status_code == 200
    with db() as c:
        assert not c.execute("SELECT 1 FROM members WHERE user_id=? AND tenant_id=?",
                             (owner_id, ed.get("/api/me").json()["tenant_id"])).fetchone()


def test_invites_listed_and_revoked(client):
    register(client, "owner@example.test")
    client.post("/api/invites", json={"email": "new@example.test", "role": "analyst"})
    invites = client.get("/api/birla/account/team").json()["invites"]
    assert len(invites) == 1 and invites[0]["email"] == "new@example.test"
    assert client.delete("/api/birla/account/team/invites/" + "0" * 24).status_code == 404
    assert client.delete("/api/birla/account/team/invites/bad-id").status_code == 404
    assert client.delete("/api/birla/account/team/invites/" + invites[0]["id"]).status_code == 200
    assert client.get("/api/birla/account/team").json()["invites"] == []


def test_audit_paging_and_search(client):
    register(client, "owner@example.test")
    for i in range(30):
        client.patch("/api/birla/account/profile", json={"name": f"N{i}"})
    page = client.get("/api/birla/account/audit", params={"size": 10, "page": 1}).json()
    assert page["total"] == 30 and len(page["rows"]) == 10 and page["pages"] == 3
    assert client.get("/api/birla/account/audit", params={"q": "nothing-like-this"}).json()["total"] == 0
    assert client.get("/api/birla/account/audit", params={"size": 999}).json()["size"] == 100


def test_telegram_invite_requires_verified_recipient(client):
    register(client, "owner@example.test")
    created = client.post("/api/invites", json={"telegram_phone": "+998 (90) 123-45-67", "role": "editor"})
    assert created.status_code == 200
    token = created.json()["token"]
    pending = client.get("/api/birla/account/team").json()["invites"][0]
    assert pending["telegram_phone"] == "+998901234567" and pending["email"] == ""
    recipient = second_client()
    register(recipient, "recipient@example.test")
    assert recipient.post("/api/invites/accept", json={"token": token}).status_code == 403
    with db() as c:
        c.execute("UPDATE users SET phone=? WHERE email=?", ("+998901234567", "recipient@example.test"))
    # A phone on its own is insufficient: Telegram must have verified it.
    assert recipient.post("/api/invites/accept", json={"token": token}).status_code == 403
    with db() as c:
        c.execute("INSERT INTO telegram_accounts VALUES(?,?,?,?,?)", ("+998901234567", 123456, 123456, "Recipient", "2026-12-12"))
    assert client.post("/api/invites/accept", json={"token": token}).status_code == 403
    assert recipient.post("/api/invites/accept", json={"token": token}).status_code == 200
    assert recipient.post("/api/invites/accept", json={"token": token}).status_code == 403
    tenant = client.get("/api/me").json()["tenant_id"]
    recipient.post("/api/workspace", json={"tenant_id": tenant})
    assert recipient.get("/api/me").json()["role"] == "editor"
    assert recipient.post("/api/invites", json={"telegram_phone": "+998901234567"}).status_code == 403


def test_telegram_invite_validation_expiry_and_revocation(client):
    register(client, "owner@example.test")
    for value in ("", "@username", "123", "abc998901234567"):
        assert client.post("/api/invites", json={"telegram_phone": value}).status_code == 422
    assert client.post("/api/invites", json={}).status_code == 422
    assert client.post("/api/invites", json={"telegram_phone": "+998901234567", "email": "a@b.test"}).status_code == 422
    for revoke in (False, True):
        token = client.post("/api/invites", json={"telegram_phone": "+998901234567"}).json()["token"]
        if revoke:
            pending = client.get("/api/birla/account/team").json()["invites"][0]
            assert client.delete("/api/birla/account/team/invites/" + pending["id"]).status_code == 200
        else:
            with db() as c:
                c.execute("UPDATE invites SET expires=0")
        assert client.post("/api/invites/accept", json={"token": token}).status_code == 403
