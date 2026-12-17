import os
import shutil
import tempfile
os.environ["BIRLA_SCHEDULER"]="0"
os.environ["BIRLA_COLLECTOR"]="0"
os.environ["BIRLA_TELEGRAM"]="0"
# Before any backend import: tests never read or write the real data/ folder (or a
# BIRLA_DATA_DIR from the shell). Each run gets its own disposable, initialized database.
TEST_DATA = tempfile.mkdtemp(prefix="birla-tests-")
os.environ["BIRLA_DATA_DIR"]=TEST_DATA
import pytest
from fastapi.testclient import TestClient
from cryptography.fernet import Fernet
from backend import db as database
from backend.main import app

assert database.DATA == database.Path(TEST_DATA), "backend was imported before tests/conftest.py set BIRLA_DATA_DIR"
database.init()  # tests without the `client` fixture still find every table


@pytest.fixture(scope="session", autouse=True)
def disposable_data_dir():
    yield
    shutil.rmtree(TEST_DATA, ignore_errors=True)

@pytest.fixture(autouse=True)
def no_real_telegram(monkeypatch):
    """Never read a real bot token or reach Telegram."""
    # Existing module suites cover the full retained product; MVP gating has its own tests.
    from backend import features
    monkeypatch.setattr(features, "FEATURES", {key: True for key in features.FEATURES})
    monkeypatch.setattr("backend.telegram_bot.token", lambda: "")
    monkeypatch.setattr("backend.telegram_bot.run_safely", lambda fn, *a, **k: fn(*a, **k))
    monkeypatch.setattr("backend.birla_forecast.api_key", lambda: "")  # never read a real OpenAI key

@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setattr(database,"DB",tmp_path/"test.sqlite3")
    monkeypatch.setenv("BIRLA_ENCRYPTION_KEY",Fernet.generate_key().decode())
    with TestClient(app,headers={"X-Birla-Request":"1"}) as c:yield c

def register(c,email):
    """Sign `c` in as `email`, creating the account on first use. Login itself is Telegram-only
    (see test_telegram_auth.py); other tests just need a session."""
    import secrets,time
    from backend.security import digest
    with database.db() as db:
        user=db.execute("SELECT id FROM users WHERE email=?",(email,)).fetchone()
        if user:
            user=user[0];tenant=db.execute("SELECT tenant_id FROM members WHERE user_id=? ORDER BY rowid LIMIT 1",(user,)).fetchone()[0]
        else:
            user,tenant=secrets.token_hex(16),secrets.token_hex(16)
            db.execute("INSERT INTO users(id,email,password,name) VALUES(?,?,?,?)",(user,email,"","Tester"))
            db.execute("INSERT INTO tenants VALUES(?,?,?)",(tenant,email,"2026-01-01T00:00:00+05:00"))
            db.execute("INSERT INTO members VALUES(?,?,'owner')",(tenant,user))
        token=secrets.token_urlsafe(32)
        db.execute("INSERT INTO sessions(token,user_id,tenant_id,expires,sid,created,agent) VALUES(?,?,?,?,?,?,?)",
                   (digest(token),user,tenant,time.time()+86400*3650,secrets.token_hex(8),time.time(),"pytest"))
    c.cookies.set("birla_session",token)
    return c.get("/api/me").json()

@pytest.fixture
def owner(client):
    return register(client,"one@example.test")
