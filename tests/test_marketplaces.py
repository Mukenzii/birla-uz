import json
import time
from datetime import date
from decimal import Decimal
import pytest
from fastapi import HTTPException
from backend import birla_marketplaces as mp, marketplace_data as src
from backend.marketplace_report import build
from backend.db import db
from backend.security import cipher
from conftest import register


def connect(client,monkeypatch,market='wb'):
    monkeypatch.setattr('backend.marketplace_listing.verify',lambda *a: None)
    response=client.post('/api/birla/listings/connections/'+market,json={'name':'My store','api_key':'test-private-key-123456789','client_id':'123'})
    assert response.status_code==200,response.text
    return response.json()['id']


def job(cid,kind):
    with db() as c: return c.execute('SELECT * FROM mp_jobs WHERE connection_id=? AND kind=?',(cid,kind)).fetchone()


def rows(cid,kind):
    with db() as c: return c.execute('SELECT * FROM mp_records WHERE connection_id=? AND kind=?',(cid,kind)).fetchall()


def record(kind,record_id,day,**payload): return {'kind':kind,'id':str(record_id),'day':day,'payload':json.dumps(payload)}


def test_connection_queues_sync_and_secrets_stay_server_side(client,owner,monkeypatch):
    cid=connect(client,monkeypatch)
    response=client.get('/api/birla/marketplaces')
    assert 'test-private-key' not in response.text
    assert len(response.json()[0]['datasets'])==6
    with db() as c:
        secret=c.execute('SELECT secret FROM marketplace_connections WHERE id=?',(cid,)).fetchone()[0]
    assert 'test-private-key' not in secret
    assert json.loads(cipher().decrypt(secret.encode()))['api_key']=='test-private-key-123456789'
    assert job(cid,'orders')['state']=='queued'


def test_failed_verification_does_not_replace_existing_key(client,owner,monkeypatch):
    cid=connect(client,monkeypatch)
    def denied(*a): raise HTTPException(400,'Denied')
    monkeypatch.setattr('backend.marketplace_listing.verify',denied)
    assert client.post('/api/birla/listings/connections/wb',json={'api_key':'new-key-123456789999'}).status_code==400
    assert client.get('/api/birla/marketplaces').json()[0]['account']['id']==cid


def test_tenant_isolation_and_analyst_permissions(client,owner,monkeypatch):
    cid=connect(client,monkeypatch)
    assert client.put('/api/birla/marketplaces/wb/cost',json={'sku':'42','currency':'RUB','cost':2.75}).status_code==200
    other=register(client,'another@example.test')
    assert client.get('/api/birla/marketplaces/wb/report').status_code==409
    assert client.post('/api/birla/marketplaces/wb/sync').status_code==409
    assert all(a['account'] is None for a in client.get('/api/birla/marketplaces').json())
    register(client,owner['email'])
    with db() as c: c.execute("UPDATE members SET role='analyst' WHERE tenant_id=?",(owner['tenant_id'],))
    for method,path,body in [('post','/wb/sync',{}),('patch','/wb',{'enabled':False}),('put','/wb/cost',{'sku':'42','currency':'RUB','cost':2})]:
        assert getattr(client,method)('/api/birla/marketplaces'+path,json=body).status_code==403
    assert client.get('/api/birla/marketplaces/wb/report').status_code==200


def test_page_failure_preserves_snapshot_and_resumes_rate_limit(client,owner,monkeypatch):
    cid=connect(client,monkeypatch)
    with db() as c: c.execute('INSERT INTO mp_records VALUES(?,?,?,?,?,?)',(owner['tenant_id'],cid,'products','old','',json.dumps({'nmID':9,'title':'Old'})))
    calls=[]
    def page(m,k,cred,start,end,cursor):
        calls.append(cursor)
        if len(calls)==1:return [src.record('new','',{'nmID':10,'title':'New'})],{'offset':100}
        if len(calls)==2:raise src.ImportError('rate_limit',123)
        return [],None
    monkeypatch.setattr(src,'step',page)
    mp.process(job(cid,'products'))
    assert [r['id'] for r in rows(cid,'products')]==['old']
    with db() as c:c.execute("UPDATE mp_jobs SET next_run=0 WHERE connection_id=?",(cid,))
    mp.process(job(cid,'products'))
    assert job(cid,'products')['state']=='waiting'
    assert job(cid,'products')['next_run']>=time.time()+120
    assert [r['id'] for r in rows(cid,'products')]==['old']
    with db() as c:c.execute("UPDATE mp_jobs SET next_run=0 WHERE connection_id=?",(cid,))
    mp.process(job(cid,'products'))
    assert calls[-1]=={'offset':100}
    assert job(cid,'products')['state']=='ready'
    assert [r['id'] for r in rows(cid,'products')]==['new']


def test_duplicate_ids_and_refresh_do_not_double_sales(client,owner,monkeypatch):
    cid=connect(client,monkeypatch)
    day=date.today().isoformat()
    monkeypatch.setattr(src,'step',lambda *a:([src.record('same',day,{'saleID':'same','nmId':1,'priceWithDisc':100,'forPay':80})]*2,None))
    mp.process(job(cid,'sales'))
    assert len(rows(cid,'sales'))==1
    mp.enqueue(owner['tenant_id'],'wb',cid)
    mp.process(job(cid,'sales'))
    assert len(rows(cid,'sales'))==1
    assert client.get('/api/birla/marketplaces/wb/report').json()['summaries'][0]['revenue'] is None


def test_pause_blocks_manual_sync_and_replacement_hides_other_account(client,owner,monkeypatch):
    cid=connect(client,monkeypatch)
    assert client.patch('/api/birla/marketplaces/wb',json={'enabled':False}).status_code==200
    assert client.post('/api/birla/marketplaces/wb/sync').status_code==409
    client.put('/api/birla/marketplaces/wb/cost',json={'sku':'1','currency':'RUB','cost':99})
    newer=connect(client,monkeypatch)
    assert newer!=cid
    assert client.get('/api/birla/marketplaces/wb/report').json()['products']==[]


def test_wb_decimals_returns_unknown_payout_and_currency_separation():
    r=[record('products',1,'',nmID=1,title='Book'),
       record('orders','o','2026-12-15',srid='o',nmId=1,priceWithDisc=100.25),
       record('orders','cancel','2026-12-15',srid='cancel',nmId=1,priceWithDisc=100.25,isCancel=True),
       record('sales','S1','2026-12-15',saleID='S1',nmId=1,priceWithDisc='100.25',forPay='80.10'),
       record('sales','S2','2026-12-15',saleID='S2',nmId=1,priceWithDisc='100.25',forPay='80.10'),
       record('sales','R1','2026-12-15',saleID='R1',nmId=1,priceWithDisc='100.25',forPay='80.10')]
    jobs={k:{'last_success':1} for k in src.KINDS['wb']}
    report=build('wb',r,{('1','RUB'):Decimal('20.05')},jobs,30,date(2026,12,16))
    s=report['summaries'][0]
    assert (s['orders'],s['sold'],s['returns'],s['revenue'],s['profit'])==(1,2,1,100.25,60.05)
    assert s['fees']==20.15
    assert report['products'][0]['stock']==0
    assert report['products'][0]['low_stock'] is True
    # A marketplace's temporary zero payout cannot be reported as a loss.
    r.append(record('sales','S3','2026-12-15',saleID='S3',nmId=1,priceWithDisc=100,forPay=0))
    assert build('wb',r,{},jobs,30,date(2026,12,16))['summaries'][0]['profit'] is None
    assert build('wb',r,{}, {},30,date(2026,12,16))['products'][0]['stock'] is None
    assert build('wb',r,{}, {},30,date(2026,12,16))['products'][0]['sold'] is None


def test_ozon_sku_aliases_currencies_and_missing_costs():
    r=[record('products',7,'',id=7,name='Book',currency_code='RUB',sources=[{'sku':700},{'sku':701}]),
       record('orders_fbs','1','2026-12-15',posting_number='1',status='delivered',products=[{'sku':701,'name':'Book','quantity':2,'price':'100.50','currency_code':'RUB'}],financial_data={'products':[{'product_id':701,'payout':80.25}]}),
       record('orders_fbo','2','2026-12-15',posting_number='2',status='delivered',products=[{'sku':900,'name':'USD product','quantity':1,'price':'5','currency_code':'USD'}],financial_data={'products':[{'product_id':900,'payout':4}]})]
    jobs={k:{'last_success':1} for k in src.KINDS['ozon']}
    out=build('ozon',r,{('7','RUB'):Decimal(40)},jobs,30,date(2026,12,16))
    assert {s['currency']:s['revenue'] for s in out['summaries']}=={'RUB':201,'USD':5}
    p=next(p for p in out['products'] if p['sku']=='7')
    assert (p['title'],p['sold'],p['profit'])==('Book',2,80.5)
    assert next(s for s in out['summaries'] if s['currency']=='USD')['profit'] is None


def test_wb_finance_report_id_keeps_int64_precision():
    rid=90071992547409999
    r=[record('finance',rid,'2026-12-15',reportId=rid,dateFrom='2026-12-15',dateTo='2026-12-15',currency='RUB',bankPaymentSum='89.11',retailAmountSum='100.12')]
    f=build('wb',r,{}, {'finance':{'last_success':1}},30,date(2026,12,16))['finance'][0]
    assert f['id']==str(rid) and f['payout']==89.11


def test_ozon_finance_does_not_sum_alternative_prices():
    r=[record('finance','x','2026-12-15',accrued_category='POSTING',posting={'products':[{'commission':{'seller_price':{'amount':'100','currency':'RUB'},'sale_price':{'amount':'90','currency':'RUB'},'sale_commission':{'amount':'-20','currency':'RUB'}}}]})]
    f=build('ozon',r,{}, {},30,date(2026,12,16))['finance']
    assert [x['amount'] for x in f]==[100,-20]
    assert all(x['payout'] is None for x in f)


def test_current_stock_and_finance_endpoints(monkeypatch):
    calls=[]
    def request(m,c,h,p,b=None,params=None):
        calls.append((h,p,b,params))
        if p.endswith('stocks'):return {'items':[], 'total_items':0, 'cursor':''}
        if p.endswith('by-day'):return {'accruals':[], 'last_id':''}
        if 'warehouses' in p:return None
        if p.endswith('/list'):return []
    monkeypatch.setattr(src,'request',request)
    for m,k in [('wb','stock_wb'),('wb','stock_seller'),('wb','finance'),('ozon','stock'),('ozon','finance')]:
        rows,next_cursor=src.step(m,k,{},'2026-12-15','2026-12-15',{})
        assert rows==[] and next_cursor is None
    assert calls[2][1]=='/api/finance/v1/sales-reports/list'
    assert calls[2][2]['period']=='daily'
    assert calls[3][1]=='/v4/product/info/stocks'
    assert calls[4][1]=='/v1/finance/accrual/by-day'


def test_ozon_pagination_and_month_windows(monkeypatch):
    calls=[]
    def request(m,c,h,p,b=None,params=None):
        calls.append(b)
        return {'result':{'postings':[], 'has_next':False}}
    monkeypatch.setattr(src,'request',request)
    rows,cursor=src.step('ozon','orders_fbs',{},'2026-10-01','2026-12-15',{})
    assert cursor=={'day':'2026-10-31'}
    assert calls[0]['filter']['to']=='2026-10-30T23:59:59Z'


def test_malformed_response_is_not_empty_success(monkeypatch):
    monkeypatch.setattr(src,'request',lambda *a,**kw:{'error':'invalid'})
    with pytest.raises(KeyError):src.step('ozon','products',{},'2026-12-15','2026-12-15',{})
    monkeypatch.setattr(src,'request',lambda *a,**kw:{'items':[], 'cursor':'same'})
    # Empty list is terminal even if Ozon echoes the last cursor.
    assert src.step('ozon','stock',{},'2026-12-15','2026-12-15',{'cursor':'same'})==([],None)


def test_ozon_stock_preserves_reported_present_and_reserved():
    r=[record('products',7,'',id=7,name='Book',currency_code='RUB',sources=[{'sku':700}]),
       record('stock',7,'',product_id=7,stocks=[{'present':8,'reserved':2,'type':'fbo'},{'present':3,'reserved':1,'type':'fbs'}])]
    jobs={k:{'last_success':1} for k in src.KINDS['ozon']}
    p=build('ozon',r,{},jobs,30,date(2026,12,16))['products'][0]
    assert (p['stock'],p['reserved'])==(11,3)
    del jobs['products']
    assert build('ozon',r,{},jobs,30,date(2026,12,16))['products'][0]['stock'] is None


@pytest.mark.parametrize('status,code,retry',[(401,'permission',3600),(403,'permission',3600),(402,'subscription',3600),(429,'rate_limit',121),(503,'unavailable',120)])
def test_http_failures_are_safe_and_retryable(monkeypatch,status,code,retry):
    import httpx
    class Client:
        def __init__(self,**kw): assert kw['follow_redirects'] is False
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def request(self,*args,**kwargs):
            assert kwargs['headers']['Authorization']=='PRIVATE-KEY'
            return httpx.Response(status,headers={'Retry-After':'121'},text='PRIVATE-KEY upstream trace')
    monkeypatch.setattr(src.httpx,'Client',Client)
    with pytest.raises(src.ImportError) as exc:src.request('wb',{'api_key':'PRIVATE-KEY'},'statistics','/api/v1/supplier/orders',params={})
    assert (exc.value.code,exc.value.retry)==(code,retry)
    assert 'PRIVATE' not in str(exc.value)


@pytest.mark.parametrize('market', ['wb', 'ozon'])
def test_first_import_progress_survives_pages_reload_pause_and_refresh(client, owner, monkeypatch, market):
    cid = connect(client, monkeypatch, market)
    def progress():
        return next(a for a in client.get('/api/birla/marketplaces').json() if a['market'] == market)['first_sync']
    assert progress()['completed'] == 0
    assert progress()['total'] == 6
    assert progress()['state'] == 'queued'
    # A successful page is not a completed dataset, even after a restart.
    monkeypatch.setattr(src, 'step', lambda *a: ([], {'offset': 100}))
    mp.process(job(cid, 'products'))
    mp.init()
    assert progress()['completed'] == 0
    assert progress()['pages'] == 1
    # Completing the products import advances exactly one section, even if empty.
    monkeypatch.setattr(src, 'step', lambda *a: ([], None))
    with db() as c:
        c.execute('UPDATE mp_jobs SET next_run=0 WHERE connection_id=?', (cid,))
    mp.process(job(cid, 'products'))
    assert progress()['completed'] == 1
    assert client.patch('/api/birla/marketplaces/'+market, json={'enabled': False}).status_code == 200
    assert progress()['state'] == 'paused'
    assert progress()['completed'] == 1
    client.patch('/api/birla/marketplaces/'+market, json={'enabled': True})
    assert progress()['state'] == 'queued'
    for kind in src.KINDS[market]:
        if kind != 'products':
            mp.process(job(cid, kind))
    assert progress() is None
    # Routine full-window refreshes must not replay the first-import banner.
    mp.enqueue(owner['tenant_id'], market, cid)
    assert progress() is None
    # Replacing the account starts its own first import, without inherited progress.
    connect(client, monkeypatch, market)
    assert progress()['completed'] == 0


def test_first_import_waits_for_failed_sections(client, owner, monkeypatch):
    cid = connect(client, monkeypatch)
    with db() as c:
        c.execute("UPDATE mp_jobs SET state='ready',last_success=123 WHERE connection_id=?", (cid,))
        c.execute("UPDATE mp_jobs SET state='waiting',last_success=NULL,error='rate_limit',pages=3 WHERE connection_id=? AND kind='finance'", (cid,))
    p = client.get('/api/birla/marketplaces').json()[0]['first_sync']
    assert p == {'state': 'waiting', 'completed': 5, 'total': 6, 'kind': 'finance', 'pages': 3, 'error': 'rate_limit'}
    with db() as c:
        c.execute("UPDATE mp_jobs SET state='error',error='permission' WHERE connection_id=? AND kind='finance'", (cid,))
    p = client.get('/api/birla/marketplaces').json()[0]['first_sync']
    assert p['state'] == 'error'
    assert p['completed'] == 5
    assert p['error'] == 'permission'
    # A not-yet-created job must not make an incomplete import look complete.
    with db() as c:
        c.execute("DELETE FROM mp_jobs WHERE connection_id=? AND kind='finance'", (cid,))
    assert client.get('/api/birla/marketplaces').json()[0]['first_sync']['completed'] == 5


@pytest.mark.parametrize('kind', ['stock_wb', 'stock_seller'])
def test_wb_stock_uses_documented_data_envelope(monkeypatch, kind):
    item = {'nmId': 47254354, 'chrtId': 91663228, 'warehouseId': 123456, 'quantity': 43}
    monkeypatch.setattr(src, 'request', lambda *a, **kw: {'data': {'items': [item]}})
    result, cursor = src.step('wb', kind, {}, '2026-12-15', '2026-12-16', {})
    assert result == [src.record('47254354:91663228:123456', '', item)]
    assert cursor is None
    monkeypatch.setattr(src, 'request', lambda *a, **kw: {'data': {'items': []}})
    assert src.step('wb', kind, {}, '2026-12-15', '2026-12-16', {}) == ([], None)
    monkeypatch.setattr(src, 'request', lambda *a, **kw: {'data': {}})
    with pytest.raises(KeyError):
        src.step('wb', kind, {}, '2026-12-15', '2026-12-16', {})
