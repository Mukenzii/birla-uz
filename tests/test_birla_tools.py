import json
from datetime import timedelta

from fastapi.testclient import TestClient

from backend.analytics import today
from backend.db import db
from backend.main import app
from conftest import register


def seed(tenant):
    day = today().isoformat()
    with db() as c:
        c.execute("INSERT INTO stores VALUES('s1',?,NULL,'One')", (tenant,))
        c.execute("INSERT INTO stores VALUES('s2',?,NULL,'Two')", (tenant,))
        for sku, store, stock, price, missing, damaged, cost in [('s1:1','s1',10,100,2,1,40),('s1:2','s1',5,50,0,0,None),('s2:3','s2',7,500,1,0,0)]:
            p={'sku':sku,'store_id':store,'title':sku,'stock':stock,'fbo':0,'price':price,'missing':missing,'defected':damaged,'paid_amount':3,'sold_total':25,'barcode':'code'}
            c.execute('INSERT INTO records VALUES(?,?,?,?,?,?)',(tenant,'product',sku,store,day,json.dumps(p)))
            if cost is not None: c.execute('INSERT INTO costs VALUES(?,?,?)',(tenant,sku,cost))
        for i, sku, sold, age in [(1,'s1:1',4,1),(2,'s1:2',0,2),(3,'s2:3',2,1),(4,'s1:2',5,40)]:
            date=(today()-timedelta(days=age)).isoformat()
            o={'sku':sku,'store_id':sku.split(':')[0],'day':date,'sold':sold,'ordered':5,'cancelled':0,'returned':0,'price':100,'id':str(i)}
            c.execute('INSERT INTO records VALUES(?,?,?,?,?,?)',(tenant,'order',str(i),o['store_id'],date,json.dumps(o)))


def test_dead_stock_dates_costs_store_scope_and_classification(client):
    me=register(client,'stock@test.local');seed(me['tenant_id'])
    data=client.get('/api/birla/tools/dead-stock?days=30&shop=One').json()
    rows={r['sku']:r for r in data['rows']}
    assert set(rows)=={'s1:1','s1:2'}
    assert rows['s1:1']['capital']==400 and rows['s1:1']['sold']==4
    assert rows['s1:1']['group']=='A' and rows['s1:2']['group']=='C'
    assert rows['s1:2']['capital'] is None and rows['s1:2']['sold']==0
    extended=client.get('/api/birla/tools/dead-stock?days=60&shop=One').json()
    assert next(r for r in extended['rows'] if r['sku']=='s1:2')['sold']==5
    free=client.get('/api/birla/tools/dead-stock?shop=Two').json()['rows'][0]
    assert free['capital']==0  # explicit zero cost is known, not missing
    assert client.get('/api/birla/tools/dead-stock?days=5').status_code==422
    assert client.get('/api/birla/tools/dead-stock?shop=Other').json()['rows']==[]


def test_claim_creation_is_idempotent_and_snapshots_quantities(client):
    me=register(client,'claims@test.local');seed(me['tenant_id'])
    r=client.post('/api/birla/tools/claims',json={'skus':['s1:1','s1:1']})
    assert r.status_code==200 and r.json()['created']==1
    assert client.post('/api/birla/tools/claims',json={'skus':['s1:1']}).json()['created']==0
    data=client.get('/api/birla/tools/losses?shop=One').json()
    assert data['items'][0]['claim_id'] and len(data['claims'])==1
    c=data['claims'][0]
    assert c['requested']==300 and c['paid']==0 and c['status']=='draft'
    assert c['missing']==2 and c['damaged']==1
    # A draft remains an independent snapshot after inventory changes.
    with db() as dbh: dbh.execute("DELETE FROM records WHERE tenant_id=? AND kind='product' AND id='s1:1'",(me['tenant_id'],))
    assert client.get('/api/birla/tools/losses').json()['claims'][0]['requested']==300
    assert client.post('/api/birla/tools/claims',json={'skus':['s1:2']}).status_code==422


def test_claim_amount_and_status_validation(client):
    me=register(client,'payout@test.local');seed(me['tenant_id'])
    client.post('/api/birla/tools/claims',json={'skus':['s1:1']})
    cid=client.get('/api/birla/tools/losses').json()['claims'][0]['id']
    endpoint='/api/birla/tools/claims/'+cid
    for status, paid in [('draft',50),('partial',0),('partial',300),('paid',200),('submitted',20),('rejected',20),('paid',400)]:
        assert client.patch(endpoint,json={'requested':300,'paid':paid,'status':status}).status_code==422
    assert client.patch(endpoint,json={'requested':300,'paid':100,'status':'partial','reference':'A-1'}).status_code==200
    assert client.patch(endpoint,json={'requested':300,'paid':300,'status':'paid','reference':'A-1'}).status_code==200
    assert client.get('/api/birla/tools/losses').json()['claims'][0]['paid']==300


def test_tools_tenant_isolation_and_permissions(client):
    me=register(client,'one@test.local');seed(me['tenant_id'])
    client.post('/api/birla/tools/claims',json={'skus':['s1:1']})
    cid=client.get('/api/birla/tools/losses').json()['claims'][0]['id']
    other=TestClient(app,headers={'X-Birla-Request':'1'});register(other,'other@test.local')
    assert other.get('/api/birla/tools/losses').json()['items']==[]
    assert other.get('/api/birla/tools/losses').json()['claims']==[]
    assert other.post('/api/birla/tools/claims',json={'skus':['s1:1']}).status_code==422
    assert other.patch('/api/birla/tools/claims/'+cid,json={'requested':300,'paid':0,'status':'submitted'}).status_code==404
    with db() as c:c.execute("UPDATE members SET role='analyst' WHERE tenant_id=?",(me['tenant_id'],))
    assert client.get('/api/birla/tools/losses').status_code==200
    assert client.post('/api/birla/tools/claims',json={'skus':['s1:1']}).status_code==403
    assert client.patch('/api/birla/tools/claims/'+cid,json={'requested':300,'paid':0,'status':'draft'}).status_code==403
    assert client.post('/api/birla/tools/review-drafts').status_code==403
    settings=client.get('/api/birla/tools/review-settings').json()
    assert client.put('/api/birla/tools/review-settings',json=settings).status_code==403
    assert TestClient(app).get('/api/birla/tools/losses').status_code==401


def test_review_templates_persist_and_drafts_do_not_send_or_overwrite(client):
    register(client,'reviews@test.local')
    settings=client.get('/api/birla/tools/review-settings').json()
    assert not settings['posting_available']
    settings['language']='uz';settings['templates']['uz']['5']='Rahmat!'
    assert client.put('/api/birla/tools/review-settings',json=settings).status_code==200
    assert client.get('/api/birla/tools/review-settings').json()['templates']['uz']['5']=='Rahmat!'
    for rating in [5,2]:assert client.post('/api/reviews',json={'product':'Book','text':'Review','rating':rating}).status_code==200
    assert client.post('/api/birla/tools/review-drafts').json()=={'created':1,'sent':0}
    rows=client.get('/api/reviews').json();five=next(r for r in rows if r['rating']==5)
    assert five['draft']=='Rahmat!'
    client.post('/api/reviews/'+five['id']+'/draft',json={'draft':'Personal reply'})
    settings['include_low']=True;client.put('/api/birla/tools/review-settings',json=settings)
    assert client.post('/api/birla/tools/review-drafts').json()=={'created':1,'sent':0}
    assert client.post('/api/birla/tools/review-drafts').json()=={'created':0,'sent':0}
    assert next(r for r in client.get('/api/reviews').json() if r['rating']==5)['draft']=='Personal reply'
    settings['templates']['ru']['5']=' '
    assert client.put('/api/birla/tools/review-settings',json=settings).status_code==422
    other=TestClient(app,headers={'X-Birla-Request':'1'});register(other,'review-other@test.local')
    assert other.get('/api/reviews').json()==[]
    assert other.get('/api/birla/tools/review-settings').json()['templates']['uz']['5']!='Rahmat!'
