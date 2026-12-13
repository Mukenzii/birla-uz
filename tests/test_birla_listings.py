import json
import time
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.main import app
from backend.db import db
from backend.security import cipher
from backend import marketplace_listing as seller
from conftest import register

ROOT = '/api/birla/listings'
KEY = 'test-only-secret-key-123456789'

@pytest.fixture
def fake(monkeypatch):
    calls = []
    state = {'exists': False, 'submitted': False, 'photos': False, 'fail': None, 'ozon_errors': [], 'verify_fail': False}
    def request(market, credentials, method, path, body=None, params=None):
        calls.append((market, method, path, body, params))
        if state['verify_fail']: raise HTTPException(422, 'Ключ не принят')
        if path == '/v1/shops': return [{'id': 1, 'name': 'Test shop'}]
        if path.endswith('/object/all'): return {'data': [{'subjectID': 1, 'subjectName': 'Книги', 'parentName': 'Книги'}]}
        if '/object/charcs/' in path: return {'data': [{'charcID': 5, 'name': 'Автор', 'required': True, 'charcType': 1, 'maxCount': 1}, {'charcID': 6, 'name': 'Страницы', 'charcType': 4}]}
        if path.endswith('description-category/tree'): return {'result': [{'description_category_id': 10, 'category_name': 'Книги', 'children': [{'type_id': 20, 'type_name': 'Книга', 'children': []}]}]}
        if path.endswith('description-category/attribute'): return {'result': [{'id': 85, 'name': 'Бренд', 'is_required': True, 'dictionary_id': 1, 'type': 'String'}, {'id': 4191, 'name': 'Описание', 'is_required': True}, {'id': 8229, 'name': 'Тип', 'is_required': True}]}
        if 'attribute/values' in path: return {'result': [{'id': 99, 'value': 'Falaq'}], 'has_next': False}
        if path == '/v3/product/list': return {'result': {'items': [{'offer_id': 'BOOK-001', 'product_id': 100}] if state['exists'] else []}}
        if path.endswith('/get/cards/list'):
            if state['exists'] or state['submitted']:
                return {'cards': [{'vendorCode': 'BOOK-001', 'nmID': 100, 'photos': [{'big': 'image'}] if state['photos'] else []}]}
            return {'cards': []}
        if path in ('/v3/product/import','/content/v2/cards/upload'):
            state['submitted'] = True
            if state['fail']: raise HTTPException(*state['fail'])
            return {'result': {'task_id': 321}} if market == 'ozon' else {'error': False}
        if path == '/v1/product/import/info': return {'result': {'items': [{'offer_id': 'BOOK-001', 'product_id': 100, 'status': 'imported', 'errors': state['ozon_errors']}]}}
        if path.endswith('/media/save'): state['photos'] = True; return {'error': False}
        if path.endswith('/cards/error/list'): return {'data': {'items': []}}
        raise AssertionError(path)
    monkeypatch.setattr(seller, 'request', request)
    monkeypatch.setattr('backend.uzum.run_sync', lambda cid: None)
    return calls, state


def connect(client, market='wb'):
    r = client.post(ROOT+'/connections/'+market, json={'api_key': KEY, 'client_id': '123' if market=='ozon' else ''})
    assert r.status_code == 200, r.text
    return r.json()['id']


def product(market='wb'):
    return {'market': market, 'title': 'Тестовая книга', 'offer_id': 'BOOK-001', 'description': 'Описание книги',
            'price': 550, 'currency': 'UZS' if market == 'uzum' else 'RUB', 'weight': 300, 'length': 22, 'width': 15, 'height': 3,
            'category_id': 1 if market=='wb' else 10, 'type_id': 20 if market=='ozon' else 0, 'images': ['https://example.com/book.jpg'],
            'vat': '0', 'attributes': {'5': [{'value': 'Автор'}]} if market=='wb' else {'85': [{'value': 'Falaq', 'dictionary_value_id': 99}]}}


def create(client, market='wb', **patch):
    p = {**product(market), **patch}
    r = client.post(ROOT, json=p)
    assert r.status_code == 200, r.text
    return r.json()


def age(did):
    with db() as c: c.execute('UPDATE listing_drafts SET updated=?,check_after=0 WHERE id=?', (time.time()-60,did))


def test_connection_gate_encryption_no_credentials_returned(client, fake):
    me=register(client,'list@test.local')
    assert client.post(ROOT,json=product()).status_code==409
    assert all(not x['connected'] for x in client.get(ROOT+'/connections').json())
    cid=connect(client)
    out=client.get(ROOT+'/connections')
    assert KEY not in out.text and cid in out.text
    with db() as c:
        row=c.execute('SELECT secret FROM marketplace_connections WHERE tenant_id=?',(me['tenant_id'],)).fetchone()
        assert KEY not in row[0]
        assert json.loads(cipher().decrypt(row[0].encode()))['api_key']==KEY
        assert c.execute('SELECT count(*) FROM connections').fetchone()[0]==0
    fake[1]['verify_fail']=True
    assert client.post(ROOT+'/connections/ozon',json={'api_key':KEY,'client_id':'123'}).status_code==422
    assert not next(x for x in client.get(ROOT+'/connections').json() if x['market']=='ozon')['connected']


def test_uzum_drafts_persist_without_fake_live_records(client,fake):
    register(client,'uz@test.local'); connect(client,'uzum')
    d=create(client,'uzum')
    assert d['state']=='draft'
    assert client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1}).status_code==422
    with db() as c: assert c.execute("SELECT count(*) FROM records WHERE kind='product'").fetchone()[0]==0
    assert client.get(ROOT).json()[0]['product']['title']==d['product']['title']


def test_draft_revision_and_category_metadata(client,fake):
    register(client,'revision@test.local');connect(client)
    d=create(client);p={**d['product'],'revision':1,'title':'Changed'}
    assert client.put(ROOT+'/'+d['id'],json=p).json()['revision']==2
    assert client.put(ROOT+'/'+d['id'],json=p).status_code==409
    assert client.get(ROOT+'/categories/wb?q=Книги').json()['items'][0]['id']==1
    assert client.get(ROOT+'/attributes/wb?category_id=1').json()[0]['required']
    connect(client,'ozon')
    assert client.get(ROOT+'/categories/ozon?q=Книга').json()['items'][0]['type_id']==20
    assert client.get(ROOT+'/dictionary?category_id=10&type_id=20&attribute_id=85').json()['result'][0]['id']==99


@pytest.mark.parametrize('market',['wb','ozon'])
def test_submit_async_and_no_repeat(client,fake,market):
    register(client,market+'@test.local');connect(client,market);d=create(client,market)
    r=client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1})
    assert r.status_code==200, r.text
    assert r.json()['state']=='processing'
    assert client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1}).status_code==409
    writes=[c for c in fake[0] if c[2] in ('/v3/product/import','/content/v2/cards/upload')]
    assert len(writes)==1
    body=writes[0][3]
    if market=='wb':
        variant=body[0]['variants'][0]
        assert variant['dimensions']['weightBrutto']==0.3
        assert variant['sizes']==[{'price':550}]
        assert variant['characteristics'][0]['value']==['Автор']
    else:
        item=body['items'][0]
        assert item['depth']==220 and item['weight_unit']=='g' and item['type_id']==20
        assert item['attributes'][0]['values'][0]['dictionary_value_id']==99
    age(d['id'])
    checked=client.post(ROOT+'/'+d['id']+'/check').json()
    assert checked['state']==('media_sent' if market=='wb' else 'created')
    if market=='wb':
        age(d['id']);checked=client.post(ROOT+'/'+d['id']+'/check').json()
        assert checked['state']=='created'
        assert len([c for c in fake[0] if c[2].endswith('/media/save')])==1


def test_required_fields_are_validated_on_server(client,fake):
    register(client,'validation@test.local');connect(client)
    d=create(client,attributes={},images=[])
    r=client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1})
    assert r.status_code==422 and 'Автор' in r.text and 'Фото' in r.text
    assert not fake[1]['submitted']


def test_duplicate_offer_prevents_overwrite(client,fake):
    register(client,'dup@test.local');connect(client);d=create(client)
    fake[1]['exists']=True
    assert client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1}).status_code==409
    assert not fake[1]['submitted']


def test_lost_write_response_cannot_be_resubmitted(client,fake):
    register(client,'timeout@test.local');connect(client);d=create(client)
    fake[1]['fail']=(502,'Timeout')
    assert client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1}).json()['state']=='unknown'
    assert client.post(ROOT+'/'+d['id']+'/submit',json={'revision':2}).status_code==409
    assert client.put(ROOT+'/'+d['id'],json={**d['product'],'revision':2}).status_code==409


def test_ozon_imported_with_errors_is_not_success(client,fake):
    register(client,'error@test.local');connect(client,'ozon');d=create(client,'ozon')
    client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1});age(d['id'])
    fake[1]['ozon_errors']=[{'level':'error','description':'Заполните бренд'}]
    r=client.post(ROOT+'/'+d['id']+'/check').json()
    assert r['state']=='attention' and 'бренд' in r['message']


def test_tenant_isolation_and_roles(client,fake):
    me=register(client,'owner@test.local');connect(client);d=create(client)
    other=TestClient(app,headers={'X-Birla-Request':'1'});register(other,'other@test.local')
    assert other.get(ROOT).json()==[]
    assert other.post(ROOT+'/'+d['id']+'/check').status_code==404
    assert other.put(ROOT+'/'+d['id'],json=d['product']).status_code==404
    with db() as c:c.execute("UPDATE members SET role='analyst' WHERE tenant_id=?",(me['tenant_id'],))
    for path,body in [(ROOT,product()),(ROOT+'/connections/wb',{'api_key':KEY}),(ROOT+'/'+d['id']+'/submit',{'revision':1}),(ROOT+'/'+d['id']+'/check',{})]:
        assert client.post(path,json=body).status_code==403
    assert TestClient(app).get(ROOT).status_code==401


def test_connection_rotation_does_not_redirect_inflight_listing(client,fake):
    register(client,'rotation@test.local');connect(client);d=create(client)
    client.post(ROOT+'/'+d['id']+'/submit',json={'revision':1})
    assert client.post(ROOT+'/connections/wb',json={'api_key':KEY}).status_code==409


def test_adapter_never_redirects_or_leaks_keys(monkeypatch):
    import httpx
    seen=[]
    original=httpx.Client
    def handler(req):
        seen.append(req)
        return httpx.Response(400,json={'message':KEY+' invalid'})
    def client(**kwargs):
        assert kwargs['follow_redirects'] is False
        return original(**kwargs,transport=httpx.MockTransport(handler))
    monkeypatch.setattr(seller.httpx,'Client',client)
    with pytest.raises(HTTPException) as ex: seller.request('ozon',{'api_key':KEY,'client_id':'123'},'POST','/v3/product/list',{})
    assert KEY not in ex.value.detail
    assert seen[0].url.host=='api-seller.ozon.ru' and seen[0].headers['Api-Key']==KEY
