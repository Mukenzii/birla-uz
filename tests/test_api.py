from conftest import register
from backend.db import db
from backend.security import cipher

PRODUCT="sku,title,store_id,price,stock\nS1,Kitob,shop1,10000,5\n"
ORDER="id,sku,title,store_id,order_id,day,ordered,sold,cancelled,returned,price,commission,logistics\no1,S1,Kitob,shop1,1,2026-12-01,3,2,0,1,10000,2000,1000\n"

def test_tenant_isolation_and_import(client,owner):
    assert client.post("/api/import",json={"kind":"products","csv_text":PRODUCT}).status_code==200
    assert client.post("/api/import",json={"kind":"orders","csv_text":ORDER}).status_code==200
    r=client.get("/api/report?period=custom&start=2026-12-01&end=2026-12-01").json()
    assert r["products"][0]["stock"]==5
    assert r["metrics"]["revenue"]==20000
    assert r["metrics"]["contribution"] is None
    assert r["stores"][0]["id"]=="shop1"
    first_cookie=client.cookies.get("birla_session")
    other=register(client,"two@example.test")
    assert client.get("/api/report").json()["products"]==[]
    assert client.get("/api/team").json()[0]["email"]=="two@example.test"
    assert client.post("/api/workspace",json={"tenant_id":owner["tenant_id"]}).status_code==403
    assert client.post("/api/import",json={"kind":"products","csv_text":PRODUCT.replace(",5",",9")}).status_code==200
    client.cookies.set("birla_session",first_cookie,domain="testserver.local",path="/")
    assert client.get("/api/report").json()["products"][0]["stock"]==5

def test_atomic_csv_validation(client,owner):
    bad=PRODUCT+"S2,Bad,shop1,10000,-1\n"
    assert client.post("/api/import",json={"kind":"products","csv_text":bad}).status_code==422
    assert client.get("/api/report").json()["products"]==[]

def test_auth_csrf_and_origin(client):
    assert client.get("/api/report").status_code==401
    assert client.post("/api/auth/logout",headers={"X-Birla-Request":""},json={}).status_code==403
    assert client.post("/api/auth/logout",headers={"Origin":"https://elsewhere.test"},json={}).status_code==403

def test_invitation_identity_and_analyst_permissions(client,owner):
    code=client.post("/api/invites",json={"email":"reader@example.test","role":"analyst"}).json()["token"]
    register(client,"wrong@example.test")
    assert client.post("/api/invites/accept",json={"token":code}).status_code==403
    register(client,"reader@example.test")
    assert client.post("/api/invites/accept",json={"token":code}).status_code==200
    assert client.post("/api/workspace",json={"tenant_id":owner["tenant_id"]}).status_code==200
    assert client.get("/api/report").status_code==200
    for path,payload in [("/api/costs",{"sku":"s","cost":1}),("/api/import",{"kind":"products","csv_text":PRODUCT}),("/api/invites",{"email":"x@y.test"}),("/api/watch",{"product_id":"x","enabled":True})]:
        assert client.post(path,json=payload).status_code==403
    assert client.get("/api/audit").status_code==403

def test_review_and_connection_scope(client,owner,monkeypatch):
    monkeypatch.setattr("backend.main.run_sync",lambda cid:None)
    key="test-token-not-a-real-secret"
    cid=client.post("/api/connections",json={"name":"Uzum","api_key":key}).json()["id"]
    assert key not in client.get("/api/connections").text
    with db() as c:
        encrypted=c.execute("SELECT secret FROM connections WHERE id=?",(cid,)).fetchone()[0]
        assert encrypted!=key
        assert cipher().decrypt(encrypted.encode()).decode()==key
    client.post("/api/reviews",json={"product":"Kitob","text":"Good","rating":5})
    rid=client.get("/api/reviews").json()[0]["id"]
    register(client,"other@example.test")
    assert client.get("/api/connections").json()==[]
    assert client.get("/api/reviews").json()==[]
    assert client.post(f"/api/reviews/{rid}/draft",json={"draft":"test"}).status_code==404
    assert client.post(f"/api/connections/{cid}/sync",json={}).status_code==404

def test_demo_and_invalid_dates(client):
    d=client.get("/api/demo").json()
    assert d["demo"] and len(d["products"])==12
    assert d["market"]["daily_available"] is False
    assert client.get("/api/demo?start=2027-12-01&end=2026-01-01").status_code==422


def test_old_session_cookie_and_old_settings_still_work(client, owner):
    import os
    from backend.security import LEGACY_SESSION_COOKIE, SESSION_COOKIE
    token = client.cookies.get(SESSION_COOKIE)
    me = client.get("/api/me").json()
    client.cookies.clear()
    client.cookies.set(LEGACY_SESSION_COOKIE, token)          # browser still holding the pre-rename cookie
    assert client.get("/api/me").json() == me
    assert client.post("/api/auth/logout", json={}).status_code == 200
    assert client.get("/api/me").status_code == 401
    # FALAQ_X values set before the rename are copied to BIRLA_X when backend.db loads
    import importlib, backend.db as database
    os.environ["FALAQ_RENAME_CHECK"] = "1"
    os.environ.pop("BIRLA_RENAME_CHECK", None)
    try:
        importlib.reload(database)
        assert os.environ["BIRLA_RENAME_CHECK"] == "1"
    finally:
        os.environ.pop("FALAQ_RENAME_CHECK", None); os.environ.pop("BIRLA_RENAME_CHECK", None)
