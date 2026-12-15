import json
from datetime import timedelta
from fastapi.testclient import TestClient
from backend.analytics import today
from backend.db import db
from backend.main import app
from backend.birla_growth import economics
from conftest import register
from test_birla_tools import seed


def public_seed():
    with db() as c:
        for pid,title,shop,price,reviews in [('101','Книга по истории мира','alpha',100,20),('102','Книга история искусства','beta',200,10),('103','Книга история древнего мира','beta',300,0)]:
            c.execute("INSERT INTO pub_products(id,title,shop_slug,shop_title,category_id,category,category_path,min_price,full_price,reviews,rating,status,observed_at,source) VALUES(?,?,?,?,1,'Книги','Книги / История',?,?,?,4.7,'ok',?,'shop_listing')",(pid,title,shop,shop,price,price*2,reviews,today().isoformat()))
        for pid,source,age,reviews in [('101','shop_listing',7,10),('101','shop_listing',0,20),('102','shop_listing',0,10),('103','shop_listing',7,50),('103','shop_listing',0,5),('101','product_page',1,300)]:
            c.execute('INSERT INTO pub_product_obs(product_id,observed_at,source,reviews) VALUES(?,?,?,?)',(pid,(today()-timedelta(days=age)).isoformat(),source,reviews))


def entry(kind='campaign',**kw):
    value={'kind':kind,'title':'Test campaign','fields':{'impressions':1000,'clicks':50,'orders':5,'spend':100,'revenue':400}}
    if kind!='campaign': value['fields']={}
    value.update(kw)
    return value


def test_research_observations_and_niche_aggregation(client):
    register(client,'research@test.local');public_seed()
    r=client.get('/api/birla/growth/research/niches').json()['rows'][0]
    assert (r['products'],r['shops'],r['price'],r['interest'])==(3,2,200,10)
    assert r['concentration']==66.7
    hits=client.get('/api/birla/growth/research/hits').json()['rows']
    assert len(hits)==1 and hits[0]['id']=='101'
    assert hits[0]['growth']==10 and hits[0]['days']==7  # no cross-source comparison, reset ignored
    prices=client.get('/api/birla/growth/research/pricing?q=искусства').json()['rows']
    assert len(prices)==1 and prices[0]['price']==200 and prices[0]['delta']==0
    words=client.get('/api/birla/growth/research/keywords?q=книга').json()['rows']
    assert all(r['title']!='книга' for r in words)
    assert next(r for r in words if r['title']=='история')['cards']==2
    assert len(client.get('/api/birla/growth/research/partners').json()['rows'])==2
    assert client.get('/api/birla/growth/research/pricing?category=missing').json()['rows']==[]


def test_replenishment_cost_unknown_zero_and_scope(client):
    me=register(client,'supply@test.local');seed(me['tenant_id'])
    data=client.get('/api/birla/growth/own/supply?lead=7&cover=90&shop=One').json()
    r=next(r for r in data['rows'] if r['id']=='s1:1')
    assert r['sold']==4 and r['qty']==3 and r['budget']==120
    unknown=next(r for r in data['rows'] if r['id']=='s1:2')
    assert unknown['budget'] is None and unknown['days'] is None
    assert client.get('/api/birla/growth/own/supply?lead=-1').status_code==422
    assert client.get('/api/birla/growth/own/supply?shop=Missing').json()['rows']==[]
    audits=client.get('/api/birla/growth/own/audit?q=история&shop=One').json()['rows']
    assert len(audits)==2 and all('история' in r['detail'] for r in audits)


def test_campaign_economics_validation_and_persistence(client):
    register(client,'campaign@test.local')
    created=client.post('/api/birla/growth/entries',json=entry())
    assert created.status_code==200
    identity=created.json()['id']
    saved=client.get('/api/birla/growth/entries/campaign').json()['rows'][0]
    assert saved['metrics']['CTR, %']==5 and saved['metrics']['ROAS']==4
    assert saved['metrics']['Цена заказа, сум']==20
    assert client.put('/api/birla/growth/entries/'+identity,json=entry(status='done',start='2026-12-01',end='2026-12-10')).status_code==200
    assert client.get('/api/birla/growth/entries/campaign').json()['rows'][0]['status']=='done'
    invalid=[entry(fields={'impressions':1,'clicks':2}),entry(fields={'spend':-1}),entry(fields={'impressions':1.5}),entry(fields={'other':1}),entry(start='2026-12-10',end='2026-12-01'),entry(title='  '),entry('cooperation',fields={'share_percent':101}),entry('payout',fields={'amount':10,'received':11}),entry('promotion',fields={'regular_price':10,'sale_price':11})]
    for payload in invalid: assert client.post('/api/birla/growth/entries',json=payload).status_code==422
    assert economics('campaign',{})['ROAS'] is None
    promo=economics('promotion',{'regular_price':100,'sale_price':80,'fee_percent':10,'cost':40,'logistics':5,'units':10})
    assert promo['Маржа на единицу до налогов, сум']==27 and promo['Маржа на план, сум']==270
    partner=economics('cooperation',{'unit_price':100,'unit_cost':40,'units':10,'shipping':100,'share_percent':20})
    assert partner['Ваша доля, сум']==400


def test_workspace_tenant_and_role_boundaries(client):
    me=register(client,'workspace@test.local')
    identity=client.post('/api/birla/growth/entries',json=entry()).json()['id']
    other=TestClient(app,headers={'X-Birla-Request':'1'});register(other,'other-growth@test.local')
    assert other.get('/api/birla/growth/entries/campaign').json()['rows']==[]
    assert other.put('/api/birla/growth/entries/'+identity,json=entry()).status_code==404
    assert other.delete('/api/birla/growth/entries/'+identity).status_code==404
    with db() as c:c.execute("UPDATE members SET role='analyst' WHERE tenant_id=?",(me['tenant_id'],))
    assert client.get('/api/birla/growth/entries/campaign').status_code==200
    for method,path,payload in [('post','/api/birla/growth/entries',entry()),('put','/api/birla/growth/entries/'+identity,entry()),('delete','/api/birla/growth/entries/'+identity,None)]:
        assert client.request(method,path,json=payload).status_code==403
    assert TestClient(app).get('/api/birla/growth/research/niches').status_code==401


def test_cost_history_captures_versions_without_duplicates(client):
    me=register(client,'costhistory@test.local');seed(me['tenant_id'])
    for cost in (45,45,50):assert client.post('/api/costs',json={'sku':'s1:1','cost':cost}).status_code==200
    rows=client.get('/api/birla/growth/cost-history?shop=One').json()['rows']
    changes=[(r['before_cost'],r['after_cost']) for r in rows if r['sku']=='s1:1']
    assert changes==[(45,50),(40,45),(None,40)]
    assert client.get('/api/birla/growth/cost-history?shop=Missing').json()['rows']==[]


def test_comparison_snapshots_favorites_and_all_planning_kinds(client):
    register(client,'plans@test.local');public_seed()
    from backend.birla_market import _cache
    _cache.clear()
    for kind in ['task','promotion','cooperation','payout','supply','favorite']:
        assert client.post('/api/birla/growth/entries',json=entry(kind,title=kind)).status_code==200
        assert len(client.get('/api/birla/growth/entries/'+kind).json()['rows'])==1
    response=client.post('/api/birla/growth/entries',json=entry('comparison',fields={'a':'101','b':'102'}))
    assert response.status_code==200
    snap=client.get('/api/birla/growth/entries/comparison').json()['rows'][0]
    assert snap['snapshot']['mine']['price']==100 and snap['snapshot']['rival']['price']==200
    with db() as c:c.execute("UPDATE pub_products SET min_price=150 WHERE id='101'")
    assert client.get('/api/birla/growth/entries/comparison').json()['rows'][0]['snapshot']['mine']['price']==100
    assert client.delete('/api/birla/growth/entries/'+response.json()['id']).status_code==200
    assert client.get('/api/birla/growth/entries/comparison').json()['rows']==[]
    _cache.clear()


def test_research_pagination_keeps_complete_totals(client):
    register(client,'pages@test.local')
    with db() as c:
        for i in range(45):
            c.execute("INSERT INTO pub_products(id,title,category_path,min_price,reviews,status) VALUES(?,?,'Test',?,?,'ok')",(str(i),'Product '+str(i),100+i,i))
    first=client.get('/api/birla/growth/research/pricing').json()
    second=client.get('/api/birla/growth/research/pricing?page=1').json()
    last=client.get('/api/birla/growth/research/pricing?page=2').json()
    assert first['total']==second['total']==last['total']==45
    assert len(first['rows'])==len(second['rows'])==20 and len(last['rows'])==5
    assert not {r['id'] for r in first['rows']} & {r['id'] for r in second['rows']}
    assert client.get('/api/birla/growth/research/pricing?page=-1').status_code==422
