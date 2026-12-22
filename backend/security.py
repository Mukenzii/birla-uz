import hashlib, hmac, math, os, secrets, time
from cryptography.fernet import Fernet
from fastapi import HTTPException, Request
from .db import db, DATA

def digest(v): return hashlib.sha256(v.encode()).hexdigest()
def password_hash(password):
    salt=secrets.token_hex(16)
    value=hashlib.scrypt(password.encode(),salt=salt.encode(),n=16384,r=8,p=1).hex()
    return salt+":"+value
def verify(password, stored):
    salt, expected=stored.split(":")
    return hmac.compare_digest(hashlib.scrypt(password.encode(),salt=salt.encode(),n=16384,r=8,p=1).hex(),expected)

def cipher():
    env=os.getenv("BIRLA_ENCRYPTION_KEY")
    if env: return Fernet(env.encode())
    if os.getenv("BIRLA_ENV")=="production":
        raise RuntimeError("BIRLA_ENCRYPTION_KEY is required in production")
    path=DATA/"local.key"
    try:
        fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,"wb") as f:f.write(Fernet.generate_key())
    except FileExistsError:pass
    return Fernet(path.read_bytes())

SESSION_COOKIE="birla_session"
LEGACY_SESSION_COOKIE="falaq_session"   # cookie name before the rename; still accepted until it expires

def session_token(request:Request)->str:
    return request.cookies.get(SESSION_COOKIE) or request.cookies.get(LEGACY_SESSION_COOKIE,"")

def authenticated(request:Request):
    token=session_token(request)
    with db() as c:
        row=c.execute("""SELECT u.id user_id,u.email,u.name,t.id tenant_id,t.name tenant_name,m.role
        FROM sessions s JOIN users u ON u.id=s.user_id JOIN tenants t ON t.id=s.tenant_id
        JOIN members m ON m.user_id=u.id AND m.tenant_id=t.id WHERE s.token=? AND s.expires>?""",(digest(token),time.time())).fetchone()
    if not row:raise HTTPException(401,"Hisobga kiring.")
    return dict(row)

def current(request:Request):
    """All seller endpoints require a live membership and entitlement, even for old sessions."""
    from .subscriptions import access_for, enforcement_enabled
    user = authenticated(request)
    if not enforcement_enabled():
        return user
    with db() as c:
        if not access_for(c, user)["allowed"]:
            raise HTTPException(402, "Требуется активная подписка.")
    return user


def permit(user, roles=("owner","editor")):
    if user["role"] not in roles: raise HTTPException(403,"Bu amal uchun ruxsat yo‘q.")

def rate_limit(ip):
    with db() as c:
        now = time.time()
        c.execute("DELETE FROM attempts WHERE at<=?", (now - 900,))
        count, oldest = c.execute("SELECT COUNT(*), MIN(at) FROM attempts WHERE ip=?", (ip,)).fetchone()
        if count >= 15:
            retry = max(1, math.ceil(oldest + 900 - now))
            raise HTTPException(429, "Juda ko‘p urinish. 15 daqiqadan so‘ng qaytaring.",
                                headers={"Retry-After": str(retry)})
        c.execute("INSERT INTO attempts VALUES(?,?)", (ip, now))
