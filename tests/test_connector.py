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
    def fail(s):raise ImportFailure("incomplete pages")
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
    monkeypatch.setattr("backend.uzum.collect",lambda s:([{"id":"shop","name":"Live"}],items,[],[]))
    run_sync("c")
    with db() as c:
        assert c.execute("SELECT connection_id FROM stores").fetchone()[0]=="c"
        assert c.execute("SELECT COUNT(*) FROM records WHERE kind='product'").fetchone()[0]==3
        assert c.execute("SELECT state FROM jobs").fetchone()[0]=="done"
