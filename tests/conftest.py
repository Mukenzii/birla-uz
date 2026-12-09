import os
os.environ["FALAQ_SCHEDULER"]="0"
os.environ["FALAQ_COLLECTOR"]="0"
os.environ["BIRLA_TELEGRAM"]="0"
import pytest
from fastapi.testclient import TestClient
from cryptography.fernet import Fernet
from backend import db as database
from backend.main import app

@pytest.fixture(autouse=True)
def no_real_telegram(monkeypatch):
    """Tests share the real data folder: never read the real bot token or reach Telegram."""
    monkeypatch.setattr("backend.telegram_bot.token", lambda: "")
    monkeypatch.setattr("backend.telegram_bot.run_safely", lambda fn, *a, **k: fn(*a, **k))

@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setattr(database,"DB",tmp_path/"test.sqlite3")
    monkeypatch.setenv("FALAQ_ENCRYPTION_KEY",Fernet.generate_key().decode())
    with TestClient(app,headers={"X-Falaq-Request":"1"}) as c:yield c

def register(c,email):
    r=c.post("/api/auth/register",json={"email":email,"password":"test-password-123","name":"Tester","company":email})
    assert r.status_code==200,r.text
    return c.get("/api/me").json()

@pytest.fixture
def owner(client):
    return register(client,"one@example.test")
