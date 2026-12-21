"""Owner-only platform operations. Tenant ownership does not grant platform access."""
import os
import json
import time
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from .security import authenticated
from .db import db, DATA
from .analytics import stamp
from .uzum import run_sync

router = APIRouter(prefix="/api/admin", tags=["platform-admin"])


ADMIN_FILE = DATA / "platform-admins.json"


def is_platform_admin(user):
    configured = os.getenv("BIRLA_PLATFORM_ADMINS")
    if configured is not None:
        emails = configured.split(",")
    else:
        try:
            emails = json.loads(ADMIN_FILE.read_text())
        except (OSError, ValueError):
            emails = []
    allowed = {email.strip().lower() for email in emails if isinstance(email, str)} if isinstance(emails, list) else set()
    return user["email"].lower() in allowed


def require_admin(user=Depends(authenticated)):
    if not is_platform_admin(user):
        raise HTTPException(403, "Доступ к админке разрешён только владельцу платформы.")
    return user


def connections(c, tenant):
    return [dict(r) for r in c.execute("""SELECT id,name,state,last_success,error,retry_until
        FROM connections WHERE tenant_id=? ORDER BY name""", (tenant,))]


@router.get("/overview")
def overview(user=Depends(require_admin)):
    with db() as c:
        counts = {name: c.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                  for name, table in (("users", "users"), ("clients", "tenants"), ("stores", "stores"), ("connections", "connections"))}
        counts["errors"] = c.execute("SELECT COUNT(*) FROM connections WHERE state='error'").fetchone()[0]
        counts["running"] = c.execute("SELECT COUNT(*) FROM connections WHERE state='running'").fetchone()[0]
        clients = [dict(r) for r in c.execute("""SELECT t.id,t.name,t.created_at,
            (SELECT COUNT(*) FROM members m WHERE m.tenant_id=t.id) members,
            (SELECT COUNT(*) FROM stores s WHERE s.tenant_id=t.id) stores,
            (SELECT MAX(last_success) FROM connections x WHERE x.tenant_id=t.id) last_success,
            (SELECT COUNT(*) FROM connections x WHERE x.tenant_id=t.id AND x.state='error') errors,
            (SELECT COUNT(*) FROM connections x WHERE x.tenant_id=t.id AND x.state='waiting') waiting,
            (SELECT COUNT(*) FROM connections x WHERE x.tenant_id=t.id AND x.state='running') running,
            (SELECT COUNT(*) FROM connections x WHERE x.tenant_id=t.id) connections,
            (SELECT u.email FROM members m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=t.id AND m.role='owner' ORDER BY u.email LIMIT 1) email
            FROM tenants t ORDER BY t.created_at DESC LIMIT 200""")]
        issues = [dict(r) for r in c.execute("""SELECT x.id,x.name,x.tenant_id,t.name client,x.state,x.error,x.last_success,x.retry_until
            FROM connections x JOIN tenants t ON t.id=x.tenant_id WHERE x.state IN ('error','waiting')
            ORDER BY CASE x.state WHEN 'error' THEN 0 ELSE 1 END,x.name LIMIT 100""")]
        jobs = [dict(r) for r in c.execute("""SELECT j.id,j.tenant_id,t.name client,x.name connection,j.state,j.started_at,j.finished_at,j.message
            FROM jobs j JOIN tenants t ON t.id=j.tenant_id LEFT JOIN connections x ON x.id=j.connection_id
            ORDER BY j.started_at DESC,j.id DESC LIMIT 100""")]
        events = [dict(r) for r in c.execute("""SELECT a.id,a.actor,a.action,a.at,t.name client,a.tenant_id
            FROM audit a JOIN tenants t ON t.id=a.tenant_id ORDER BY a.at DESC,a.id DESC LIMIT 100""")]
    return {"generated_at": stamp(), "owner": {"name": user["name"], "email": user["email"]},
            "counts": counts, "clients": clients, "issues": issues, "jobs": jobs, "events": events}


@router.get("/clients/{tenant}")
def client_detail(tenant: str, user=Depends(require_admin)):
    with db() as c:
        client = c.execute("SELECT id,name,created_at FROM tenants WHERE id=?", (tenant,)).fetchone()
        if not client:
            raise HTTPException(404, "Клиент не найден")
        members = [dict(r) for r in c.execute("SELECT u.id,u.name,u.email,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=?", (tenant,))]
        stores = [dict(r) for r in c.execute("SELECT id,name,connection_id FROM stores WHERE tenant_id=? ORDER BY name", (tenant,))]
        return {**dict(client), "members": members, "stores": stores, "connections": connections(c, tenant)}


@router.post("/connections/{connection_id}/retry")
def retry(connection_id: str, bg: BackgroundTasks, user=Depends(require_admin)):
    with db() as c:
        conn = c.execute("SELECT tenant_id,state,retry_until FROM connections WHERE id=?", (connection_id,)).fetchone()
        if not conn:
            raise HTTPException(404, "Подключение не найдено")
        if conn["state"] not in ("error", "waiting"):
            raise HTTPException(409, "Повторный запуск доступен только после ошибки или ожидания.")
        if conn["retry_until"] > time.time():
            raise HTTPException(429, "Пауза Uzum ещё не закончилась. Повторите после её завершения.")
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (conn["tenant_id"], user["email"], "admin.sync.retry:" + connection_id, stamp()))
    bg.add_task(run_sync, connection_id)
    return {"ok": True}
