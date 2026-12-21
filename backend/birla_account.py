"""Birla account routes: profile, workspace, sessions, team and activity log.

Every query is scoped to the signed-in user's current workspace (tenant). Owner-only actions never
leave a workspace without an owner.
"""
import math
import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .analytics import stamp
from .db import db
from .security import current, digest, permit, session_token

router = APIRouter(prefix="/api/birla/account")
Role = Literal["owner", "editor", "analyst"]


def log(c, u, action):
    c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)", (u["tenant_id"], u["email"], action, stamp()))


def token_of(request: Request) -> str:
    return digest(session_token(request))


def owners(c, tenant):
    return c.execute("SELECT COUNT(*) FROM members WHERE tenant_id=? AND role='owner'", (tenant,)).fetchone()[0]


# ------------------------------------------------------------------ profile and workspace
@router.get("")
def account(request: Request, u=Depends(current)):
    with db() as c:
        ws = c.execute("SELECT id,name,created_at FROM tenants WHERE id=?", (u["tenant_id"],)).fetchone()
        spaces = [dict(r) for r in c.execute(
            "SELECT t.id,t.name,m.role FROM tenants t JOIN members m ON m.tenant_id=t.id WHERE m.user_id=? ORDER BY t.name",
            (u["user_id"],))]
        sessions = c.execute("SELECT COUNT(*) FROM sessions WHERE user_id=? AND expires>?",
                             (u["user_id"], time.time())).fetchone()[0]
        members = c.execute("SELECT COUNT(*) FROM members WHERE tenant_id=?", (u["tenant_id"],)).fetchone()[0]
        phone = c.execute("SELECT phone FROM users WHERE id=?", (u["user_id"],)).fetchone()[0]
    return {"user": {"id": u["user_id"], "email": u["email"], "name": u["name"], "phone": phone},
            "workspace": {**dict(ws), "role": u["role"], "members": members},
            "workspaces": spaces, "sessions": sessions}


class Profile(BaseModel):
    name: str = Field(min_length=1, max_length=100)


@router.patch("/profile")
def profile(a: Profile, u=Depends(current)):
    with db() as c:
        c.execute("UPDATE users SET name=? WHERE id=?", (a.name.strip(), u["user_id"]))
        log(c, u, "account.profile")
    return {"ok": True}


class WorkspaceName(BaseModel):
    name: str = Field(min_length=1, max_length=100)


@router.patch("/workspace")
def rename_workspace(a: WorkspaceName, u=Depends(current)):
    permit(u, ("owner",))
    with db() as c:
        c.execute("UPDATE tenants SET name=? WHERE id=?", (a.name.strip(), u["tenant_id"]))
        log(c, u, "workspace.renamed")
    return {"ok": True}


@router.get("/sessions")
def sessions(request: Request, u=Depends(current)):
    mine = token_of(request)
    with db() as c:
        rows = c.execute("SELECT token,sid,created,agent,expires FROM sessions WHERE user_id=? AND expires>? ORDER BY created DESC",
                         (u["user_id"], time.time())).fetchall()
    return {"sessions": [{"id": r["sid"], "created": r["created"], "agent": r["agent"] or "Браузер",
                          "expires": r["expires"], "current": r["token"] == mine} for r in rows]}


@router.delete("/sessions/{sid}")
def end_session(sid: str, request: Request, u=Depends(current)):
    with db() as c:
        row = c.execute("SELECT token FROM sessions WHERE sid=? AND user_id=?", (sid, u["user_id"])).fetchone()
        if not row:
            raise HTTPException(404, "Сеанс не найден.")
        if row["token"] == token_of(request):
            raise HTTPException(422, "Текущий сеанс завершается кнопкой «Выйти».")
        c.execute("DELETE FROM sessions WHERE sid=?", (sid,))
        log(c, u, "account.session.ended")
    return {"ok": True}


@router.post("/sessions/revoke-others")
def revoke_others(request: Request, u=Depends(current)):
    with db() as c:
        ended = c.execute("DELETE FROM sessions WHERE user_id=? AND token!=?", (u["user_id"], token_of(request))).rowcount
        log(c, u, "account.sessions.revoked")
    return {"ok": True, "ended_sessions": ended}


# ------------------------------------------------------------------ team
@router.get("/team")
def team(u=Depends(current)):
    with db() as c:
        members = [dict(r) | {"me": r["user_id"] == u["user_id"]} for r in c.execute(
            """SELECT u.id user_id,u.email,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id
               WHERE m.tenant_id=? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END,u.email""",
            (u["tenant_id"],))]
        invites = []
        capacity = None
        if u["role"] == "owner":
            from .subscriptions import team_capacity
            capacity = team_capacity(c, u["tenant_id"])
            invites = [{"id": r["token"][:24], "email": r["email"], "telegram_phone": r["telegram_phone"], "role": r["role"], "expires": r["expires"]}
                       for r in c.execute("""SELECT token,email,telegram_phone,role,expires FROM invites
                                             WHERE tenant_id=? AND used=0 AND expires>? ORDER BY expires DESC""",
                                          (u["tenant_id"], time.time()))]
    return {"members": members, "invites": invites, "role": u["role"], "capacity": capacity}


@router.delete("/team/invites/{invite_id}")
def revoke_invite(invite_id: str, u=Depends(current)):
    permit(u, ("owner",))
    if not invite_id.isalnum() or len(invite_id) != 24:
        raise HTTPException(404, "Приглашение не найдено.")
    with db() as c:
        n = c.execute("DELETE FROM invites WHERE tenant_id=? AND used=0 AND substr(token,1,24)=?",
                      (u["tenant_id"], invite_id)).rowcount
        if not n:
            raise HTTPException(404, "Приглашение не найдено.")
        log(c, u, "team.invite.revoked")
    return {"ok": True}


class RoleChange(BaseModel):
    role: Role


@router.patch("/team/{user_id}")
def change_role(user_id: str, a: RoleChange, u=Depends(current)):
    permit(u, ("owner",))
    with db() as c:
        row = c.execute("SELECT role FROM members WHERE tenant_id=? AND user_id=?", (u["tenant_id"], user_id)).fetchone()
        if not row:
            raise HTTPException(404, "Участник не найден.")
        if row["role"] == "owner" and a.role != "owner" and owners(c, u["tenant_id"]) <= 1:
            raise HTTPException(409, "В пространстве должен остаться хотя бы один владелец.")
        c.execute("UPDATE members SET role=? WHERE tenant_id=? AND user_id=?", (a.role, u["tenant_id"], user_id))
        log(c, u, f"team.role.{a.role}")
    return {"ok": True}


@router.delete("/team/{user_id}")
def remove_member(user_id: str, u=Depends(current)):
    if user_id != u["user_id"]:
        permit(u, ("owner",))  # anyone may leave; only owners remove others
    with db() as c:
        row = c.execute("SELECT role FROM members WHERE tenant_id=? AND user_id=?", (u["tenant_id"], user_id)).fetchone()
        if not row:
            raise HTTPException(404, "Участник не найден.")
        if row["role"] == "owner" and owners(c, u["tenant_id"]) <= 1:
            raise HTTPException(409, "В пространстве должен остаться хотя бы один владелец.")
        c.execute("DELETE FROM members WHERE tenant_id=? AND user_id=?", (u["tenant_id"], user_id))
        c.execute("DELETE FROM sessions WHERE tenant_id=? AND user_id=?", (u["tenant_id"], user_id))
        log(c, u, "team.left" if user_id == u["user_id"] else "team.removed")
    return {"ok": True}


# ------------------------------------------------------------------ activity log
@router.get("/audit")
def audit(page: int = 0, size: int = 25, q: str = "", u=Depends(current)):
    permit(u, ("owner",))
    size = max(1, min(int(size), 100))
    page = max(0, int(page))
    pattern = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")[:100] + "%"
    where = "tenant_id=? AND (actor LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\')"
    args = [u["tenant_id"], pattern, pattern]
    with db() as c:
        total = c.execute(f"SELECT COUNT(*) FROM audit WHERE {where}", args).fetchone()[0]
        rows = [dict(r) for r in c.execute(
            f"SELECT id,actor,action,at FROM audit WHERE {where} ORDER BY id DESC LIMIT ? OFFSET ?",
            args + [size, page * size])]
    return {"rows": rows, "total": total, "page": page, "size": size, "pages": max(1, math.ceil(total / size))}
