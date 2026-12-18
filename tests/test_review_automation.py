import json
import time
import pytest
from conftest import register
from backend import review_automation as auto, uzum_employee as seller
from backend.db import db
from backend.security import cipher

URL='/api/birla/review-automation'

@pytest.fixture(autouse=True)
def gaps(monkeypatch):
    """Record the pauses between older-review replies instead of sleeping."""
    waited=[]
    monkeypatch.setattr(auto,'pause',waited.append)
    return waited

@pytest.fixture
def remote(monkeypatch):
    class Remote:
        items=[]
        sent=[]
        access={'access':'test-access','refresh':'test-refresh','expires':time.time()+4000}
        def detail(self, session, rid):
            r=next(dict(x) for x in self.items if str(x['reviewId'])==str(rid))
            reply=next((x[1] for x in self.sent if str(x[0])==str(rid)),None)
            if reply:r['reply']={'content':reply,'status':'PUBLISHED'}
            return r
        def reply(self, session, rid, text):self.sent.append((rid,text))
    r=Remote();r.items=[];r.sent=[]
    monkeypatch.setattr(seller,'login',lambda phone,password:r.access)
    monkeypatch.setattr(seller,'identity',lambda s:{'permissions':{'PRODUCT_REVIEW_READ':[1,2],'PRODUCT_REVIEW_CREATE':[1,2]}})
    monkeypatch.setattr(seller,'eligible_shops',lambda s,i:[{'id':'1','name':'Books'},{'id':'2','name':'Other tenant'}])
    monkeypatch.setattr(seller,'reviews',lambda s,shops,page=0:r.items if page==0 else [])
    monkeypatch.setattr(seller,'review',r.detail)
    monkeypatch.setattr(seller,'reply',r.reply)
    return r


def setup(client, owner):
    with db() as c:
        tenant=c.execute('SELECT id FROM tenants LIMIT 1').fetchone()[0]
        c.execute("INSERT INTO stores VALUES('1',?,NULL,'Books')",(tenant,))
    r=client.post(URL+'/connect',json={'phone':'+998 90 123 45 67','password':'private-password'})
    assert r.status_code==200,r.text
    assert client.put(URL+'/settings',json={'selected':['1'],'ratings':[4,5],'language':'uz'}).status_code==200
    return tenant


def item(rid=10,rating=5,created=None,shop=1):
    return {'reviewId':rid,'shop':{'id':shop},'product':{'title':'Book'},'rating':rating,'content':'Great','dateCreated':(created or time.time())*1000,'replyStatus':None}


def test_connection_encrypts_and_filters_shops(client,owner,remote):
    tenant=setup(client,owner)
    data=client.get(URL).json()
    assert data['shops']==[{'id':'1','name':'Books'}]
    assert not data['enabled'] and 'secret' not in data and 'password' not in data
    assert '1234567' not in data['phone']
    with db() as c:secret=c.execute('SELECT secret FROM uzum_employee').fetchone()[0]
    assert 'test-access' not in secret and 'private-password' not in secret
    assert json.loads(cipher().decrypt(secret.encode()))['refresh']=='test-refresh'
    assert client.put(URL+'/settings',json={'selected':['2'],'ratings':[5]}).status_code==403


def test_store_names_resolve_for_existing_connections_and_renames(client,owner,remote):
    tenant=setup(client,owner)
    with db() as c:
        c.execute('UPDATE uzum_employee SET shops=? WHERE tenant_id=?',
                  (json.dumps([{'id':'1','name':'1'}]),tenant))
        c.execute("INSERT INTO tenants VALUES('other','Other','2026-12-15')")
        c.execute("INSERT INTO stores VALUES('1','other',NULL,'Wrong tenant store')")
    data=client.get(URL).json()
    assert data['shops']==[{'id':'1','name':'Books'}]
    assert data['selected']==['1']
    with db() as c:
        c.execute("UPDATE stores SET name='Renamed Books' WHERE tenant_id=?",(tenant,))
    assert client.get(URL).json()['shops']==[{'id':'1','name':'Renamed Books'}]


def test_connect_uses_catalog_names_when_seller_returns_ids(client,owner,remote,monkeypatch):
    setup(client,owner)
    monkeypatch.setattr(seller,'eligible_shops',lambda s,i:[{'id':'1','name':'1'},{'id':'2','name':'2'}])
    data=client.post(URL+'/connect',json={'login':'owner@example.com','password':'private-password'}).json()
    assert data['shops']==[{'id':'1','name':'Books'}]
    with db() as c:
        assert json.loads(c.execute('SELECT shops FROM uzum_employee').fetchone()[0])==data['shops']


def test_auto_only_new_selected_ratings_once(client,owner,remote):
    tenant=setup(client,owner)
    assert client.post(URL+'/enabled',json={'enabled':True}).status_code==200
    remote.items=[item(10),item(11,1),item(12,5,time.time()-86400)]
    auto.sync(tenant,automatic=True);auto.sync(tenant,automatic=True)
    assert len(remote.sent)==1 and remote.sent[0][0]=='10'
    assert 'rahmat' in remote.sent[0][1]
    data=client.get(URL+'/reviews').json()
    assert {r['id']:r['state'] for r in data}=={'10':'published','11':'pending','12':'pending'}


def test_older_reviews_only_after_explicit_opt_in(client,owner,remote):
    tenant=setup(client,owner)
    day=86400
    assert client.post(URL+'/older',json={'enabled':True}).status_code==409  # automation must be on first
    assert client.post(URL+'/enabled',json={'enabled':True}).status_code==200
    old=[item(20+i,5,time.time()-(i+1)*day) for i in range(3)]
    unknown=item(30,5);unknown['dateCreated']=None
    remote.items=[item(10),*old,item(11,1,time.time()-day),unknown]
    auto.sync(tenant,automatic=True)
    assert [x[0] for x in remote.sent]==['10']  # older reviews wait for the opt-in
    data=client.get(URL).json()
    assert data['older'] is False and data['older_pending']==3  # unselected rating and unknown date excluded
    with db() as c:c.execute('UPDATE uzum_employee SET checked=? WHERE tenant_id=?',(time.time(),tenant))
    data=client.post(URL+'/older',json={'enabled':True}).json()
    assert data['older'] is True
    with db() as c:assert c.execute('SELECT checked FROM uzum_employee').fetchone()[0]==0  # worker starts within a minute
    remote.items.append(item(13))
    auto.sync(tenant,automatic=True)
    assert [x[0] for x in remote.sent]==['10','13','20','21','22']  # new first, then older from most recent
    assert client.get(URL).json()['older_pending']==0
    auto.sync(tenant,automatic=True)
    assert len(remote.sent)==5  # never twice, never the excluded ones
    with db() as c:
        assert c.execute("SELECT state FROM uzum_review_queue WHERE id='30'").fetchone()[0]=='pending'
        assert any(r[0]=='review.automation.older.enabled' for r in c.execute('SELECT action FROM audit'))


def test_older_replies_wait_5_to_10_seconds_apart_outside_the_lock(client,owner,remote,gaps,monkeypatch):
    tenant=setup(client,owner)
    client.post(URL+'/enabled',json={'enabled':True});client.post(URL+'/older',json={'enabled':True})
    remote.items=[item(20+i,5,time.time()-(i+1)*86400) for i in range(4)]
    free=[]
    def wait(seconds):
        gaps.append(seconds)
        got=[]
        import threading
        t=threading.Thread(target=lambda:got.append(auto.locks[tenant].acquire(blocking=False)) or (got[0] and auto.locks[tenant].release()))
        t.start();t.join()
        free.append(got[0])
    monkeypatch.setattr(auto,'pause',wait)
    auto.sync(tenant,automatic=True)
    assert [x[0] for x in remote.sent]==['20','21','22','23']
    assert len(gaps)==3 and all(5<=g<=10 for g in gaps)  # no wait before the first reply of a batch
    assert all(free)  # settings and manual replies are never blocked while waiting
    gaps.clear();remote.sent.clear()
    remote.items=[item(30),item(31,5,time.time()-86400*9)]
    auto.sync(tenant,automatic=True)
    assert [x[0] for x in remote.sent]==['30','31'] and len(gaps)==1  # a new reply also gets a gap before the next older one


def test_stopping_mid_run_sends_no_more_older_replies(client,owner,remote,gaps,monkeypatch):
    tenant=setup(client,owner)
    client.post(URL+'/enabled',json={'enabled':True});client.post(URL+'/older',json={'enabled':True})
    remote.items=[item(20+i,5,time.time()-(i+1)*86400) for i in range(3)]
    monkeypatch.setattr(auto,'pause',lambda s:client.post(URL+'/older',json={'enabled':False}))
    auto.sync(tenant,automatic=True)
    assert [x[0] for x in remote.sent]==['20']


def test_older_opt_in_resets_on_pause_rules_and_roles(client,owner,remote):
    tenant=setup(client,owner)
    client.post(URL+'/enabled',json={'enabled':True});client.post(URL+'/older',json={'enabled':True})
    assert client.post(URL+'/enabled',json={'enabled':False}).json()['older'] is False
    client.post(URL+'/enabled',json={'enabled':True});client.post(URL+'/older',json={'enabled':True})
    assert client.put(URL+'/settings',json={'selected':['1'],'ratings':[5],'language':'ru'}).json()['older'] is False
    client.post(URL+'/enabled',json={'enabled':True});client.post(URL+'/older',json={'enabled':True})
    assert client.post(URL+'/older',json={'enabled':False}).json()['older'] is False
    with db() as c:c.execute("UPDATE members SET role='editor'")
    assert client.post(URL+'/older',json={'enabled':True}).status_code==403
    remote.items=[item(20,5,time.time()-86400)]
    auto.sync(tenant,automatic=True)
    assert remote.sent==[]


def test_refresh_never_posts_and_manual_send_verifies(client,owner,remote):
    setup(client,owner);remote.items=[item()]
    assert client.post(URL+'/sync').status_code==200
    assert not remote.sent
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thank you'}).status_code==200
    assert len(remote.sent)==1
    client.post(URL+'/reviews/10/reply',json={'text':'Another'})
    assert len(remote.sent)==1


def test_ambiguous_send_never_retries_and_pauses(client,owner,remote,monkeypatch):
    tenant=setup(client,owner);remote.items=[item()]
    def timeout(s,r,t):raise seller.SellerError('Unknown send result')
    monkeypatch.setattr(seller,'reply',timeout)
    client.post(URL+'/sync')
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thanks'}).status_code==400
    assert client.get(URL+'/reviews').json()[0]['state']=='uncertain'
    assert not client.get(URL).json()['enabled']
    monkeypatch.setattr(seller,'reply',remote.reply)
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thanks'}).status_code==409
    assert not remote.sent


def test_no_post_when_external_reply_exists(client,owner,remote):
    setup(client,owner);remote.items=[item()];client.post(URL+'/sync')
    remote.items[0]['reply']={'content':'A human replied','status':'PUBLISHED'}
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thanks'}).status_code==200
    assert not remote.sent


def test_pause_disconnect_and_rule_changes(client,owner,remote):
    tenant=setup(client,owner)
    client.post(URL+'/enabled',json={'enabled':True})
    client.put(URL+'/settings',json={'selected':['1'],'ratings':[5]})
    assert not client.get(URL).json()['enabled']
    remote.items=[item()];auto.sync(tenant,automatic=True);assert not remote.sent
    client.delete(URL+'/connection');assert client.get(URL).json()=={'connected':False}
    with db() as c:assert not c.execute('SELECT secret FROM uzum_employee').fetchone()


def test_tenant_isolation_and_roles(client,owner,remote):
    setup(client,owner);remote.items=[item()];client.post(URL+'/sync')
    register(client,'other@example.test')
    assert client.get(URL).json()=={'connected':False}
    assert client.get(URL+'/reviews').json()==[]
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thanks'}).status_code==409
    with db() as c:c.execute("UPDATE members SET role='editor'")
    assert client.post(URL+'/connect',json={'phone':'998901234567','password':'x'}).status_code==403
    assert client.post(URL+'/enabled',json={'enabled':True}).status_code==403
    with db() as c:c.execute("UPDATE members SET role='analyst'")
    assert client.post(URL+'/sync').status_code==403
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thanks'}).status_code==403


def test_revoked_permission_blocks_post(client,owner,remote,monkeypatch):
    setup(client,owner);remote.items=[item()];client.post(URL+'/sync')
    monkeypatch.setattr(seller,'identity',lambda s:{'permissions':{}})
    assert client.post(URL+'/reviews/10/reply',json={'text':'Thanks'}).status_code==400
    assert not remote.sent


def test_refresh_tokens_persist_before_use(client,owner,remote,monkeypatch):
    remote.access['expires']=time.time()-1
    setup(client,owner)
    refreshed={'access':'new','refresh':'rotated','expires':time.time()+3600}
    monkeypatch.setattr(seller,'refresh',lambda s:refreshed)
    assert client.post(URL+'/sync').status_code==200
    with db() as c:r=c.execute('SELECT secret FROM uzum_employee').fetchone()
    assert json.loads(cipher().decrypt(r[0].encode()))==refreshed


@pytest.mark.parametrize('failing_read',['identity','reviews','review'])
def test_recover_early_session_expiry_without_reposting(client,owner,remote,monkeypatch,failing_read):
    tenant=setup(client,owner)
    remote.items=[item()]
    auto.sync(tenant)
    original=getattr(seller,failing_read)
    refreshed={'access':'fresh','refresh':'rotated','expires':time.time()+3600}
    refreshes=[]
    monkeypatch.setattr(seller,'refresh',lambda session:(refreshes.append(session['access']) or refreshed))
    def stale(session,*args,**kwargs):
        if session['access']!='fresh':raise seller.SellerError('Expired early',auth=True)
        return original(session,*args,**kwargs)
    monkeypatch.setattr(seller,failing_read,stale)
    if failing_read=='review':
        result=client.post(URL+'/reviews/10/reply',json={'text':'Only once'})
        assert remote.sent==[('10','Only once')]
    else:
        result=client.post(URL+'/enabled',json={'enabled':True})
        assert result.json()['enabled'] and not remote.sent
    assert result.status_code==200,result.text
    assert refreshes==['test-access']
    with db() as c:
        persisted=json.loads(cipher().decrypt(c.execute('SELECT secret FROM uzum_employee').fetchone()[0].encode()))
    assert persisted['access']=='fresh'


def test_persistent_auth_error_refreshes_once_and_pauses(client,owner,remote,monkeypatch):
    setup(client,owner);calls=[]
    def invalid(session):raise seller.SellerError('Still invalid',auth=True)
    monkeypatch.setattr(seller,'identity',invalid)
    monkeypatch.setattr(seller,'refresh',lambda session:(calls.append(1) or dict(remote.access)))
    assert client.post(URL+'/enabled',json={'enabled':True}).status_code==400
    assert calls==[1] and not client.get(URL).json()['enabled'] and not remote.sent


def test_temporary_read_failure_keeps_enabled_until_next_check(client,owner,remote,monkeypatch):
    tenant=setup(client,owner)
    client.post(URL+'/enabled',json={'enabled':True})
    def timeout(*args,**kwargs):raise seller.SellerError('Temporary outage',retryable=True)
    monkeypatch.setattr(seller,'reviews',timeout)
    assert client.post(URL+'/sync').status_code==400
    state=client.get(URL).json()
    assert state['enabled'] and state['checked']>time.time()-10
    assert not remote.sent
    monkeypatch.setattr(seller,'reviews',lambda *a,**k:[])
    auto.sync(tenant,automatic=True)
    assert client.get(URL).json()['error']==''


def test_temporary_write_failure_still_pauses(client,owner,remote,monkeypatch):
    tenant=setup(client,owner);client.post(URL+'/enabled',json={'enabled':True})
    remote.items=[item()];auto.sync(tenant)
    def timeout(*args):raise seller.SellerError('Write outcome unknown',retryable=True)
    monkeypatch.setattr(seller,'reply',timeout)
    assert client.post(URL+'/reviews/10/reply',json={'text':'Once'}).status_code==400
    assert not client.get(URL).json()['enabled']
    assert client.get(URL+'/reviews').json()[0]['state']=='uncertain'


def test_unauthorized_post_is_never_retried(client,owner,remote,monkeypatch):
    tenant=setup(client,owner);remote.items=[item()];auto.sync(tenant)
    posts=[];refreshes=[]
    def invalid(*args):posts.append(1);raise seller.SellerError('Expired during write',auth=True)
    monkeypatch.setattr(seller,'reply',invalid)
    monkeypatch.setattr(seller,'refresh',lambda session:(refreshes.append(1) or dict(remote.access)))
    assert client.post(URL+'/reviews/10/reply',json={'text':'Once'}).status_code==400
    assert posts==[1] and not refreshes
    assert client.get(URL+'/reviews').json()[0]['state']=='uncertain'


def test_reconnect_keeps_eligible_selected_shops(client,owner,remote,monkeypatch):
    tenant=setup(client,owner)
    result=client.post(URL+'/connect',json={'login':'owner@example.test','password':'pass'})
    assert result.json()['selected']==['1'] and not result.json()['enabled']
    with db() as c:
        c.execute("INSERT INTO stores VALUES('2',?,NULL,'Second')",(tenant,))
    monkeypatch.setattr(seller,'eligible_shops',lambda s,i:[{'id':'2','name':'Second'}])
    result=client.post(URL+'/connect',json={'login':'owner@example.test','password':'pass'})
    assert result.json()['selected']==[]


def test_wrong_shop_and_unknown_date_do_not_send(client,owner,remote):
    tenant=setup(client,owner);client.post(URL+'/enabled',json={'enabled':True})
    remote.items=[item()];remote.items[0]['dateCreated']=None
    auto.sync(tenant,automatic=True);assert not remote.sent
    remote.items=[item(22,shop=2)]
    with pytest.raises(seller.SellerError):auto.sync(tenant,automatic=True)
    assert not remote.sent


def test_adapter_observed_contract_and_no_secret_errors(monkeypatch):
    calls=[]
    class R:
        status_code=200;content=b'{}'
        def json(self):return {'payload':[]}
    def request(method,url,**kw):calls.append((method,url,kw));return R()
    monkeypatch.setattr(seller.httpx,'request',request)
    s={'access':'test'}
    assert seller.reviews(s,['1'])==[]
    assert calls[-1][1].endswith('/seller/product-reviews')
    assert calls[-1][2]['json']=={'shopIds':[1],'filter':'ALL'}
    seller.reply(s,'123','Thanks')
    assert calls[-1][2]['json']==[{'reviewId':123,'content':'Thanks'}]
    R.status_code=403
    with pytest.raises(seller.SellerError) as error:seller.reply(s,'123','Thanks')
    assert 'test' not in str(error.value)


def test_pagination_and_moderation_reconciliation(client,owner,remote,monkeypatch):
    tenant=setup(client,owner)
    pages=[]
    def fetch(s,shops,page=0):
        pages.append(page)
        return [item(100+i) for i in range(20)] if page==0 else [item(200)]
    monkeypatch.setattr(seller,'reviews',fetch)
    auto.sync(tenant)
    assert pages==[0,1] and len(client.get(URL+'/reviews').json())==21
    remote.items=[item(100)];remote.items[0]['replyStatus']='DECLINED'
    monkeypatch.setattr(seller,'reviews',lambda s,shops,page=0:remote.items)
    auto.sync(tenant)
    assert next(x for x in client.get(URL+'/reviews').json() if x['id']=='100')['state']=='rejected'
    assert not remote.sent


def test_inbox_pages_filters_and_clamps(client,owner,remote,monkeypatch):
    tenant=setup(client,owner)
    monkeypatch.setattr(seller,'reviews',lambda s,shops,page=0:[item(100+i) for i in range(20)] if page==0 else [item(200+i) for i in range(5)] if page==1 else [])
    auto.sync(tenant)
    with auto.db() as c:c.execute("UPDATE uzum_review_queue SET state='published' WHERE tenant_id=? AND id IN ('100','101')",(tenant,))
    first=client.get(URL+'/reviews',params={'page':0,'size':10}).json()
    second=client.get(URL+'/reviews',params={'page':1,'size':10}).json()
    assert first['total']==25 and len(first['items'])==10 and first['page']==0
    assert not {r['id'] for r in first['items']}&{r['id'] for r in second['items']}
    open_=client.get(URL+'/reviews',params={'page':0,'size':100,'filter':'pending'}).json()
    assert open_['total']==23 and not {'100','101'}&{r['id'] for r in open_['items']}
    last=client.get(URL+'/reviews',params={'page':99,'size':10}).json()
    assert last['page']==2 and len(last['items'])==5
    assert client.get(URL+'/reviews',params={'size':101,'page':0}).status_code==422
    assert isinstance(client.get(URL+'/reviews').json(),list)


def test_restart_claim_and_changed_rating_block_send(client,owner,remote,monkeypatch):
    tenant=setup(client,owner);client.post(URL+'/enabled',json={'enabled':True})
    remote.items=[item()];auto.sync(tenant)
    with db() as c:c.execute("UPDATE uzum_review_queue SET state='sending'")
    assert client.post(URL+'/reviews/10/reply',json={'text':'Again'}).status_code==409
    with db() as c:c.execute("UPDATE uzum_review_queue SET state='pending'")
    monkeypatch.setattr(seller,'review',lambda s,r:item(10,1))
    auto.sync(tenant,automatic=True)
    assert not remote.sent


@pytest.mark.parametrize('login,expected,masked', [
    ('  Owner+shop@EXAMPLE.COM  ', 'Owner+shop@example.com', 'O***@example.com'),
    ('+998 (90) 123-45-67', '998901234567', '+998 ••• •• 4567'),
])
def test_login_accepts_email_and_phone(client,owner,remote,monkeypatch,login,expected,masked):
    setup(client,owner)
    calls=[]
    def sign_in(username,password):
        calls.append((username,password));return remote.access
    monkeypatch.setattr(seller,'login',sign_in)
    r=client.post(URL+'/connect',json={'login':login,'password':'private-password'})
    assert r.status_code==200,r.text
    assert calls==[(expected,'private-password')]
    assert r.json()['login']==masked
    assert expected not in r.text
    with db() as c:assert c.execute('SELECT phone FROM uzum_employee').fetchone()[0]==masked


@pytest.mark.parametrize('login',['owner@','owner@@example.com','owner @example.com','owner@example','1234567'])
def test_invalid_login_never_calls_uzum(client,owner,remote,monkeypatch,login):
    def unexpected(*args):pytest.fail('Invalid login reached Uzum')
    monkeypatch.setattr(seller,'login',unexpected)
    assert client.post(URL+'/connect',json={'login':login,'password':'private-password'}).status_code==422


def test_adapter_passes_email_as_username(monkeypatch):
    calls=[]
    def request(method,path,**kwargs):
        calls.append(kwargs['form'])
        return {'access_token':'fake-access','refresh_token':'fake-refresh','expires_in':3600}
    monkeypatch.setattr(seller,'request',request)
    seller.login('owner+shop@example.com','test-password')
    assert calls==[{'grant_type':'password','username':'owner+shop@example.com','password':'test-password','referer':''}]
