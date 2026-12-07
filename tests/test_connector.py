import json
import httpx
import pytest
from backend.uzum import pages,get,ImportFailure,run_sync
from backend.db import db
from backend.security import cipher

def test_pagination_and_duplicate_detection(monkeypatch):
    monkeypatch.setattr("backend.uzum.get",lambda c,p,args:{"items":[{"id":args["page"]}],"total":2})
    assert len(pages(None,"/",{},"items","total"))==2
    monkeypatch.setattr("backend.uzum.get",lambda *a:{"items":[{"id":1}],"total":2})
    with pytest.raises(ImportFailure):pages(None,"/",{},"items","total")

def test_retry_and_no_error_body_disclosure(monkeypatch):
    monkeypatch.setattr("backend.uzum.time.sleep",lambda s:None)
    calls=[]
    def handler(req):
        calls.append(req)
        return httpx.Response(429 if len(calls)<3 else 200,json={"ok":True},headers={"Retry-After":"0"})
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:assert get(c,"/test")=={"ok":True}
    assert len(calls)==3
    with httpx.Client(transport=httpx.MockTransport(lambda r:httpx.Response(403,text="secret"))) as c:
        with pytest.raises(ImportFailure) as e:get(c,"/")
        assert "secret" not in str(e.value)

def test_failed_import_preserves_data(client,owner,monkeypatch):
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",("c",t,"Test",cipher().encrypt(b"not-real").decode()))
        c.execute("INSERT INTO records VALUES(?,?,?,?,?,?)",(t,"product","s","shop","2026-12-01",json.dumps({"sku":"s","title":"Existing","store_id":"shop","stock":5})))
    def fail(s,report=None):raise ImportFailure("incomplete pages")
    monkeypatch.setattr("backend.uzum.collect",fail)
    run_sync("c")
    with db() as c:
        assert c.execute("SELECT COUNT(*) FROM records").fetchone()[0]==1
        assert c.execute("SELECT state FROM connections").fetchone()[0]=="error"
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="error"

def test_successful_sync_adopts_csv_store_and_keeps_each_sku(client,owner,monkeypatch):
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",("c",t,"Test",cipher().encrypt(b"not-real").decode()))
        c.execute("INSERT INTO stores VALUES(?,?,?,?)",("shop",t,None,"Imported"))
    items=[{"sku":f"shop:{i}","title":"Same book","store_id":"shop","stock":i} for i in (1,2,3)]
    monkeypatch.setattr("backend.uzum.collect",lambda s,report=None:([{"id":"shop","name":"Live"}],items,[],[]))
    run_sync("c")
    with db() as c:
        assert c.execute("SELECT connection_id FROM stores").fetchone()[0]=="c"
        assert c.execute("SELECT COUNT(*) FROM records WHERE kind='product'").fetchone()[0]==3
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="done"


def test_sync_reports_live_progress(client,owner,monkeypatch):
    """Each page of an import updates the connection's progress; it is cleared when the import ends."""
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret) VALUES(?,?,?,?)",("c",t,"Test",cipher().encrypt(b"not-real").decode()))
    seen=[]
    def fake_get(client,path,params=None):
        if path=="/v1/shops":return [{"id":1,"name":"Live"}]
        page=params["page"]
        if "product" in path:return {"productList":[{"productId":page,"skuList":[]}],"totalProductsAmount":2}
        if "orders" in path:return {"orderItems":[{"id":page,"shopId":1,"orderId":page,"amount":1,"date":0,"status":"CANCELED"}],"totalElements":4}
        return {"payload":{"payments":[]}}
    def snapshot(*a):
        with db() as c:seen.append(json.loads(c.execute("SELECT progress FROM connections").fetchone()[0] or "null"))
    monkeypatch.setattr("backend.uzum.get",fake_get)
    monkeypatch.setattr("backend.uzum.time.monotonic",iter(range(0,1000,5)).__next__)
    real=__import__("backend.uzum",fromlist=["Progress"]).Progress.__call__
    def spy(self,*a,**k):
        real(self,*a,**k);snapshot()
    monkeypatch.setattr("backend.uzum.Progress.__call__",spy)
    run_sync("c")
    stages=[s["stage"] for s in seen if s]
    assert stages[0]=="shops" and "products" in stages and "orders" in stages and stages[-1]=="saving"
    orders=[s for s in seen if s and s["stage"]=="orders"]
    assert [o["done"] for o in orders]==[1,2,3,4] and orders[-1]["total"]==4
    percents=[s["percent"] for s in seen if s]
    assert percents==sorted(percents) and percents[-1]<100
    with db() as c:
        row=c.execute("SELECT state,progress FROM connections").fetchone()
        assert row["state"]=="ready" and row["progress"] is None

def test_restart_releases_stuck_sync(client,owner):
    from backend.db import init
    t=owner["tenant_id"]
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,next_run) VALUES('c',?,'T','x','running',99999999999)",(t,))
        c.execute("INSERT INTO jobs VALUES('j',?,'c','running','2026-12-07T10:00:00',NULL,NULL)",(t,))
    init()
    with db() as c:
        assert c.execute("SELECT state,next_run FROM connections").fetchone()[:]==("pending",0)
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="error"
