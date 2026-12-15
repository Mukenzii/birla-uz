import json
import pytest
import httpx
from fastapi import HTTPException
from backend import uzum_publishing as pub, birla_listings as listings
from backend.db import db
from conftest import register

@pytest.fixture
def draft(client, monkeypatch):
    me=register(client,'publish@test.local'); tenant=me['tenant_id']
    monkeypatch.setattr(pub,'shops',lambda t:[{'id':'129279','name':'Falaq_Nashr'}])
    monkeypatch.setattr(pub.sessions,'connection',lambda t:{})
    monkeypatch.setattr(pub.sessions,'session_for',lambda t,r:{'access':'test'})
    monkeypatch.setattr(pub,'product_filters',lambda *a:[])
    monkeypatch.setattr(pub,'image',lambda t,u:{'key':'photo','url':'https://images.uzum.uz/photo.jpg'})
    p={'market':'uzum','title':'ТЕСТ','title_uz':'SINOV','description':'Описание','description_uz':'Tavsif','category_id':16301,'uzum_shop_id':'129279','images':['/photo'],'vat':'0','uzum_card':{}}
    with db() as c:
        c.execute("INSERT INTO listing_drafts(id,tenant_id,market,payload,state,revision,updated) VALUES('draft',?,'uzum',?,'draft',1,0)",(tenant,json.dumps(p)))
    return tenant,p

def test_payload_content_and_no_inventory():
    p={'title':'RU','title_uz':'UZ','description':'ru','description_uz':'uz','category_id':1,'price':100,'uzum_card':{},'vat':'0.12'}
    body=pub.payload(p,[{'key':'a','url':'https://images.uzum.uz/a.jpg'}])
    assert body['title']=={'ru':'RU','uz':'UZ'}
    assert body['vat']=='VAT12' and body['skuList']==[]
    assert 'price' not in body and 'stock' not in body

def test_submit_once_and_store_remote_id(client,draft,monkeypatch):
    tenant,p=draft; calls=[]
    monkeypatch.setattr(pub,'create_remote',lambda *a: calls.append(a) or {'id':123})
    monkeypatch.setattr(pub.sessions,'read_with_refresh',lambda *a:{'title':{'ru':p['title']}})
    out=pub.publish('draft',1,tenant)
    assert out['external_id']=='123' and out['state']=='created'
    with pytest.raises(HTTPException):pub.publish('draft',1,tenant)
    assert len(calls)==1

def test_unknown_does_not_replay(client,draft,monkeypatch):
    tenant,_=draft; calls=[]
    def fail(*a): calls.append(a);raise pub.seller.SellerError('timeout',retryable=True)
    monkeypatch.setattr(pub,'create_remote',fail)
    assert pub.publish('draft',1,tenant)['state']=='unknown'
    assert pub.verify('draft',tenant)['state']=='unknown'
    with pytest.raises(HTTPException): pub.publish('draft',2,tenant)
    assert len(calls)==1

def test_permissions_revision_and_tenant(client,draft,monkeypatch):
    tenant,_=draft
    with pytest.raises(HTTPException): pub.publish('draft',2,tenant)
    with pytest.raises(HTTPException): pub.publish('draft',1,'another-tenant')
    monkeypatch.setattr(pub,'shops',lambda t:[])
    with pytest.raises(HTTPException) as e:pub.publish('draft',1,tenant)
    assert e.value.status_code==403

def test_photo_rejects_cross_tenant_and_urls(tmp_path,monkeypatch):
    monkeypatch.setattr(pub,'folder',lambda t:tmp_path/t)
    for url in ['https://127.0.0.1/photo','/api/birla/listing-media/../../secret','/api/birla/listing-media/'+'a'*32+'.jpg']:
        with pytest.raises(HTTPException):pub.image('other',url)

def test_malformed_success_is_ambiguous(monkeypatch):
    monkeypatch.setattr(pub.httpx,'post',lambda *a,**kw:httpx.Response(200,json={'unexpected':True}))
    with pytest.raises(pub.seller.SellerError) as e:pub.create_remote('1',{'access':'test'}, {})
    assert e.value.retryable

def test_filter_ids_are_resolved_without_inventing_values(monkeypatch):
    fields=[{'id':6,'brandFilter':True,'required':True,'emptyValue':{'id':13942}}, {'id':8,'required':False,'emptyValue':{'id':53}}]
    calls=[]
    def request(method,path,**kwargs):
        calls.append((path,kwargs['params']))
        return fields if path.endswith('/active') else [{'id':709356,'title':'Falaq Nashr','value':'falaq nashr'}]
    monkeypatch.setattr(pub.seller,'request',request)
    monkeypatch.setattr(pub.sessions,'read_with_refresh',lambda t,s,fn:fn(s))
    p={'uzum_shop_id':'1','category_id':16301,'brand':'Falaq Nashr','uzum_card':{}}
    assert pub.product_filters('t',{'access':'test'},p)==[{'filterId':6,'filterValueId':709356}]
    assert calls[-1][1]['categoryId']==16301
    p['brand']='';p['uzum_card']={'no_brand':True,'no_country':True}
    assert pub.product_filters('t',{'access':'test'},p)==[{'filterId':6,'filterValueId':13942},{'filterId':8,'filterValueId':53}]
    p['uzum_card']={}
    with pytest.raises(HTTPException):pub.product_filters('t',{'access':'test'},p)
