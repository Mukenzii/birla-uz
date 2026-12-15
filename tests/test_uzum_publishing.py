import json
import pytest
import httpx
from fastapi import HTTPException
from backend import uzum_publishing as pub, birla_listings as listings, uzum_listing_schema as schema, uzum_listing_media as media
from backend.db import db
from conftest import register

@pytest.fixture
def draft(client, monkeypatch):
    me=register(client,'publish@test.local'); tenant=me['tenant_id']
    monkeypatch.setattr(pub,'shops',lambda t:[{'id':'129279','name':'Falaq_Nashr','sku_prefix':'FALAQ1'}])
    monkeypatch.setattr(pub.sessions,'connection',lambda t:{})
    monkeypatch.setattr(pub.sessions,'session_for',lambda t,r:{'access':'test'})
    monkeypatch.setattr(pub,'product_filters',lambda *a:[])
    monkeypatch.setattr(pub,'image',lambda t,u:{'key':'photo','url':'https://images.uzum.uz/photo.jpg'})
    p={'market':'uzum','title':'ТЕСТ','title_uz':'SINOV','description':'Описание','description_uz':'Tavsif','category_id':16301,'uzum_shop_id':'129279','images':['/photo'],'vat':'0','offer_id':'TEST','price':10000,'length':22,'width':14,'height':1,'weight':100,'uzum_card':{'ikpu':'04901001006000000'}}
    monkeypatch.setattr(schema,'attribute_values',lambda *a:[{'attributeCode':'isbn','attributeValue':{'valueType':'string','value':'TEST'}}])
    monkeypatch.setattr(media,'prepare',lambda t,s,p,b,*a:b.update(productImages=[{'key':'photo','url':'https://images.uzum.uz/photo.jpg'}]))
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
    tenant,p=draft; calls=[]; remote={'title':{'ru':p['title'],'uz':p['title_uz']},'productImages':[{'key':'photo'}],'skuList':[]}; fields={}
    monkeypatch.setattr(pub,'create_remote',lambda *a:remote.update(a[2]) or calls.append('create') or {'id':123})
    monkeypatch.setattr(pub,'remote_card',lambda *a:remote)
    monkeypatch.setattr(pub,'remote_skus',lambda *a:remote)
    def write(session,path,body):
        calls.append(path)
        if path.endswith('sendSkuData'):remote['skuList']=[{**x,'id':71} for x in body['skuList']]
        else:fields['skuAttributes']=body['skuAttributeValues']
    monkeypatch.setattr(pub,'write_remote',write)
    monkeypatch.setattr(pub.sessions,'read_with_refresh',lambda *a:fields)
    out=pub.publish('draft',1,tenant)
    assert out['external_id']=='123' and out['state']=='created'
    assert remote['skuList'][0]['sellPrice']==10000
    assert fields['skuAttributes'][0]['skuId']==71
    with pytest.raises(HTTPException):pub.publish('draft',1,tenant)
    assert calls.count('create')==1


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

def test_resume_reuses_remote_card_and_sku_after_attribute_failure(client,draft,monkeypatch):
    tenant,p=draft; calls=[]; remote={}; fields={}; failing=[True]
    monkeypatch.setattr(pub,'create_remote',lambda *a:remote.update(a[2]) or calls.append('create') or {'id':123})
    monkeypatch.setattr(pub,'remote_card',lambda *a:remote)
    monkeypatch.setattr(pub,'remote_skus',lambda *a:remote)
    monkeypatch.setattr(pub.seller,'identity',lambda s:{'permissions':{'PRODUCT_UPDATE':['129279']}})
    monkeypatch.setattr(pub.seller,'request',lambda *a,**k:fields)
    monkeypatch.setattr(pub.sessions,'read_with_refresh',lambda t,s,fn:fn(s))
    def write(session,path,body):
        calls.append(path)
        if path.endswith('sendSkuData'):
            remote['skuList']=[{**x,'id':71,'barcode':'1000000000071'} for x in body['skuList']]
        elif '/filters/' in path:
            if failing[0]:raise pub.seller.SellerError('temporary',retryable=True)
            fields['skuAttributes']=body['skuAttributeValues']
        else:remote.update(body)
    monkeypatch.setattr(pub,'write_remote',write)
    out=pub.publish('draft',1,tenant)
    assert out['external_id']=='123' and out['state']=='unknown'
    before=list(calls)
    checked=pub.verify('draft',tenant)
    assert calls==before and checked['state']=='rejected'
    failing[0]=False
    out=pub.publish('draft',checked['revision'],tenant)
    assert out['state']=='created'
    assert calls.count('create')==1
    assert sum(x.endswith('sendSkuData') for x in calls)==1
    assert remote['skuList'][0]['id']==71


def test_old_verification_cannot_mark_edited_payload_as_sent(client,draft,monkeypatch):
    tenant,p=draft
    pub.save_progress(tenant,'draft',{'payload_hash':'old-version','media':{}})
    with db() as c:c.execute("UPDATE listing_drafts SET external_id='123' WHERE id='draft'")
    monkeypatch.setattr(pub,'remote_card',lambda *a:pytest.fail('must not verify an obsolete payload'))
    assert pub.verify('draft',tenant)['state']=='draft'


def test_wrong_tenant_cannot_reuse_submission_progress(client,draft):
    tenant,_=draft
    pub.save_progress(tenant,'draft',{'media':{'photo':'private'}})
    assert pub.progress('another-tenant','draft')=={'media':{}}
