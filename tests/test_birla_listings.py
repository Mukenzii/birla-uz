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


@pytest.mark.parametrize('market',['wb','ozon'])
def test_validation_preflight_never_submits_and_checks_revision(client,fake,market):
    register(client,'preflight@test.local'); connect(client,market)
    d=create(client,market)
    assert client.post(ROOT+'/'+d['id']+'/validate',json={'revision':1}).json()['valid']
    assert not fake[1]['submitted']
    assert client.post(ROOT+'/'+d['id']+'/validate',json={'revision':2}).status_code==409
    missing=create(client,market,attributes={},images=[])
    r=client.post(ROOT+'/'+missing['id']+'/validate',json={'revision':1})
    assert r.status_code==422 and 'Фото' in r.text
    assert not fake[1]['submitted']


def test_category_and_dictionary_endpoints_require_key_first(client,fake):
    register(client,'gate@test.local')
    for path in ['/categories/wb','/categories/ozon','/attributes/wb?category_id=1',
                 '/attributes/ozon?category_id=10&type_id=20','/dictionary/wb?category_id=1&attribute_id=5',
                 '/dictionary?category_id=10&type_id=20&attribute_id=85']:
        assert client.get(ROOT+path).status_code==409
    assert fake[0]==[]


def test_wb_named_fields_directories_and_unlimited_values(monkeypatch):
    calls=[]
    def request(market,cred,method,path,body=None,params=None):
        calls.append((path,params))
        if '/object/charcs/' in path:
            return {'data':[
                {'charcID':1,'name':'Страна производства','required':True,'charcType':1,'maxCount':1},
                {'charcID':2,'name':'Автор','charcType':1,'maxCount':0},
                {'charcID':3,'name':'Бренд','required':True,'charcType':0,'existNamedField':True},
                {'charcID':4,'name':'Игнорировать','charcType':0}]}
        return {'data':[{'id':1,'name':'Узбекистан','fullName':'Республика Узбекистан'},{'id':2,'name':'Китай'}]}
    monkeypatch.setattr(seller,'request',request)
    attrs=seller.attributes('wb',{},1,0)
    assert attrs[0]['dictionary'] and attrs[1]['multiple'] and attrs[1]['max_count']==0
    assert attrs[2]['field']=='brand' and len(attrs)==3
    d=seller.wb_dictionary({},1,1,'Уз')
    assert d['result']==[{'id':'Узбекистан','value':'Узбекистан','label':'Узбекистан'}]
    assert calls[-1][0]=='/content/v2/directory/countries'
    from backend.birla_listings import Product
    p=Product(**{**product(),'attributes':{'1':[{'value':'Узбекистан'}],'2':[{'value':'A'},{'value':'B'}]},'brand':'Falaq'}).model_dump()
    seller.validate(p,attrs)
    v=seller.payload(p,attrs)[0]['variants'][0]
    assert v['brand']=='Falaq' and v['characteristics'][0]['value']==['Узбекистан']
    p['brand']=''
    with pytest.raises(HTTPException,match='Бренд'): seller.validate(p,attrs)


def test_ozon_complex_required_fields_and_value_limits(monkeypatch):
    raw=[{'id':1,'name':'Модель','type':'String','dictionary_id':7,'is_required':True,'attribute_complex_id':100003,'is_collection':False,'description':'Выберите модель'},
         {'id':2,'name':'Количество','type':'Integer','is_required':True,'attribute_complex_id':100003},
         {'id':3,'name':'Состав','type':'String','is_collection':True,'max_value_count':2}]
    monkeypatch.setattr(seller,'request',lambda *a,**kw:{'result':raw})
    attrs=seller.attributes('ozon',{},10,20)
    assert attrs[0]['complex_id']==100003 and attrs[0]['description']=='Выберите модель'
    assert attrs[1]['numeric'] and attrs[1]['integer']
    from backend.birla_listings import Product
    p=Product(**{**product('ozon'),'attributes':{'1':[{'dictionary_value_id':99,'value':'Модель'}],'2':[{'value':'2'}]}}).model_dump()
    seller.validate(p,attrs)
    payload=seller.payload(p,attrs)['items'][0]
    assert [a['id'] for a in payload['complex_attributes'][0]['attributes']]==[1,2]
    assert all(a['complex_id']==100003 for a in payload['complex_attributes'][0]['attributes'])
    assert [a['id'] for a in payload['attributes']]==[4191]
    p['attributes']['2']=[{'value':'2.5'}]
    with pytest.raises(HTTPException,match='Количество'):seller.validate(p,attrs)
    p['attributes']['2']=[{'value':'2'}]
    p['attributes']['3']=[{'value':s} for s in ['A','B','C']]
    with pytest.raises(HTTPException,match='не больше 2'):seller.validate(p,attrs)


def test_uzum_card_all_sections_round_trip(client, fake):
    register(client, 'uzum-card@test.local'); connect(client, 'uzum')
    card = {
        'short_description': {'ru': 'Кратко', 'uz': 'Qisqa'},
        'composition': {'ru': 'Бумага', 'uz': 'Qog‘oz'},
        'care': {'ru': 'Хранить сухим', 'uz': 'Quruq saqlang'},
        'size_grid': {'ru': 'A5', 'uz': 'A5'},
        'certificates': ['https://example.com/cert.png'], 'photo360': 'https://example.com/book.zip',
        'country': 'Узбекистан', 'model': 'Книга', 'warranty': 6, 'no_brand': True, 'video': 'https://example.com/book.mp4',
        'shop_sku': 'FALAQ', 'ikpu': '12345678901234567', 'discount': 50,
        'groups': [{'id': 'cover', 'kind': 'custom', 'name': {'ru': 'Обложка', 'uz': 'Muqova'},
                    'values': [{'id': 'hard', 'ru': 'Твёрдая', 'uz': 'Qattiq'}]}],
        'variants': [{'id': '/cover:hard', 'name': 'Твёрдая', 'sku': 'BOOK1', 'price': 550, 'discount': 50,
                      'ikpu': '12345678901234567', 'length': 220, 'width': 150, 'height': 30, 'weight': 300,
                      'images': [], 'properties': [{'name': 'Язык', 'value': 'Узбекский'}]}],
        'properties': [{'name': 'Автор', 'value': 'Автор книги'}],
    }
    d = create(client, 'uzum', uzum_card=card, title_uz='Kitob', description_uz='Tavsif', category_name='Книги')
    loaded = client.get(ROOT).json()[0]['product']['uzum_card']
    for key in ('composition','care','size_grid','short_description','certificates','video','photo360','country','model','warranty','no_brand','shop_sku','properties'):
        assert loaded[key] == card[key]
    assert loaded['groups'][0]['values'][0]['id'] == 'hard'
    assert loaded['variants'][0]['length'] == 220
    r = client.post(ROOT+'/'+d['id']+'/validate', json={'revision': 1})
    assert r.json()['valid'], r.text
    payload = {**d['product'], 'revision': 1}
    payload['uzum_card']['variants'][0]['discount'] = 600
    saved = client.put(ROOT+'/'+d['id'], json=payload).json()
    r = client.post(ROOT+'/'+d['id']+'/validate', json={'revision': saved['revision']})
    assert not r.json()['valid'] and any('скидка' in x for x in r.json()['issues'])
    assert client.post(ROOT+'/'+d['id']+'/submit',json={'revision':saved['revision']}).status_code == 422
    assert not any('/upload' in call[2] or '/import' in call[2] for call in fake[0])


def test_uzum_old_draft_and_incomplete_checklist(client, fake):
    register(client, 'uzum-old@test.local'); connect(client, 'uzum')
    d = create(client, 'uzum')
    assert d['product']['uzum_card'] is None
    response = client.post(ROOT+'/'+d['id']+'/validate', json={'revision': 1})
    assert response.status_code == 200 and not response.json()['valid']
    assert not any('Краткое описание' in x for x in response.json()['issues'])
    assert 'Название на узбекском' in response.json()['issues']
    assert client.post(ROOT, json={**product('uzum'), 'uzum_card': {'discount': -1}}).status_code == 422


def test_card_media_private_and_verified(client, tmp_path, monkeypatch):
    import base64
    from backend import listing_media
    monkeypatch.setattr(listing_media, 'DATA', tmp_path)
    register(client, 'media-owner@test.local')
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==')
    r = client.post('/api/birla/listing-media', content=png, headers={'Content-Type':'image/png'})
    assert r.status_code == 200, r.text
    url = r.json()['url']
    assert client.get(url).content == png
    assert 'no-store' in client.get(url).headers['cache-control']
    assert client.post('/api/birla/listing-media', content=b'<script/>', headers={'Content-Type':'image/png'}).status_code == 422
    assert client.post('/api/birla/listing-media', content=png, headers={'Content-Type':'image/svg+xml'}).status_code == 422
    assert client.post('/api/birla/listing-media', content=b'x'*(5*1024*1024+1), headers={'Content-Type':'image/png'}).status_code == 413
    register(client, 'other-media@test.local')
    assert client.get(url).status_code == 404
    with db() as c: c.execute("UPDATE members SET role='analyst' WHERE user_id=(SELECT id FROM users WHERE email='other-media@test.local')")
    assert client.post('/api/birla/listing-media', content=png, headers={'Content-Type':'image/png'}).status_code == 403


def test_uzum_live_form_limits_and_optional_short_description(client, fake):
    register(client, 'uzum-limits@test.local'); connect(client, 'uzum')
    data = {**product('uzum'), 'title_uz': 'Kitob', 'category_id': 12421, 'category_name': 'Современная проза',
            'description': '<p>' + 'a' * 28000 + '</p>', 'description_uz': '<p>Kitob</p>',
            'uzum_card': {'no_brand': True, 'ikpu': '12345678901234567', 'specifications': {
                'isbn': [{'value':'9780000000000'}], 'book_type':[{'code':'book_type1'}],
                'author':[{'value':'Автор','value_uz':'Muallif'}], 'number_of_pages1':[{'value':'172'}],
                'filter_3267':[{'code':'filter_value_504549'}]}}}
    r = client.post(ROOT, json=data)
    assert r.status_code == 200, r.text
    checked = client.post(ROOT + '/' + r.json()['id'] + '/validate', json={'revision': 1}).json()
    assert checked['valid'], checked
    for patch in ({'title': 'a'*91}, {'title_uz': 'a'*91}, {'description': '<p>'+'a'*28001+'</p>'},
                  {'uzum_card': {'short_description': {'ru': 'a'*391}}}):
        assert client.post(ROOT, json={**data, **patch}).status_code == 422
    assert client.post(ROOT, json={**data, 'uzum_card': {'short_description': {'ru': 'a'*390}}}).status_code == 200


def test_uzum_catalog_is_searchable_and_uses_only_leaf_categories(client, fake):
    register(client, 'uzum-category@test.local')
    assert client.get(ROOT + '/categories/uzum?q=книги').status_code == 409
    connect(client, 'uzum')
    result = client.get(ROOT + '/categories/uzum?q=современная проза').json()
    assert any(x['id'] == 12421 and x['path'].startswith('Книги /') for x in result['items'])
    from backend.uzum_catalog import catalog
    rows = catalog()
    assert len(rows) > 4000 and len({x['id'] for x in rows}) == len(rows)
    assert all(x['path_uz'] and x['name'] for x in rows)
    leaf = next(x for x in rows if x['id'] == 12421)
    assert leaf in client.get(ROOT + '/categories/uzum', params={'q': leaf['path_uz'].split(' / ')[-1]}).json()['items']


def test_uzum_media_rules_are_field_specific(client, monkeypatch, tmp_path):
    from backend import listing_media
    monkeypatch.setattr(listing_media, 'DATA', tmp_path)
    register(client, 'uzum-files@test.local')
    assert client.post('/api/birla/listing-media?kind=certificate', content=b'%PDF-test', headers={'Content-Type':'application/pdf'}).status_code == 422
    assert client.post('/api/birla/listing-media?kind=video', content=b'x' * (3*1024*1024+1), headers={'Content-Type':'video/mp4'}).status_code == 413
    assert client.post('/api/birla/listing-media?kind=description', content=b'x' * (3*1024*1024+1), headers={'Content-Type':'image/jpeg'}).status_code == 413
    r = client.post('/api/birla/listing-media?kind=photo360', content=b'PK\x05\x06' + b'\0'*18, headers={'Content-Type':'application/zip'})
    assert r.status_code == 200
    assert 'attachment' in client.get(r.json()['url']).headers['content-disposition']
    assert client.post('/api/birla/listing-media?kind=photo360', content=b'not a zip', headers={'Content-Type':'application/zip'}).status_code == 422


def test_uzum_book_schema_uses_real_dictionary_codes(client, fake):
    register(client, 'uzum-schema@test.local'); connect(client,'uzum')
    schema = client.get(ROOT+'/uzum-schema?category_id=12421').json()
    assert schema['available']
    fields = {x['code']:x for x in schema['fields']}
    assert len(fields) == 10
    assert fields['author']['required'] and fields['author']['max_values'] == 10
    assert fields['number_of_pages1']['min'] == 1 and fields['number_of_pages1']['max'] == 10000
    assert len(fields['filter_3269']['options']) == 79
    assert not client.get(ROOT+'/uzum-schema?category_id=1').json()['available']
    from backend.uzum_card import issues
    bad = {**product('uzum'), 'category_id':12421,'uzum_card':{'specifications':{
        'book_type':[{'code':'invented'}], 'number_of_pages1':[{'value':'10001'}],
        'author':[{'value':'Only one language'}]}}}
    result = issues(bad)
    assert any('Формат книги: выберите' in x for x in result)
    assert any('Количество страниц: проверьте' in x for x in result)
    assert any('Автор: заполните оба' in x for x in result)


def test_uzum_empty_rich_text_is_not_ready_and_specification_limits(client, fake):
    from backend.uzum_card import issues
    assert 'Описание на русском' in issues({**product('uzum'), 'description': '<p><br></p>'})
    register(client, 'uzum-spec-limits@test.local'); connect(client, 'uzum')
    data = {**product('uzum'), 'uzum_card': {'specifications': {'author':[{'value':'a'}] * 11}}}
    assert client.post(ROOT, json=data).status_code == 422
