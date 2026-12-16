import json
import pytest
from backend import card_benchmark as B
from backend.db import db
from conftest import register


def page(pid=123, **fields):
    product={'id':pid,'title':'Detailed title of a book','categoryId':10,'category':{},'photos':[{'id':1},{'id':2},{'id':2}],'description':'Book description',**fields}
    return '<script>window.__NUXT__='+json.dumps({'pinia':{'pdp':{'product':product,'skuList':[]}}})+'</script>'

@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    B._cache.clear()
    class Fetch:
        def get(self,url): raise B.C.Blocked('no network in tests')
        def close(self): pass
    monkeypatch.setattr(B.C,'Fetcher',Fetch)

def test_public_content_and_identity():
    result=B.content_fields(page(),'123')
    assert result['photo_count']==2
    assert result['description']=='Book description'
    assert result['category_id']==10
    with pytest.raises(B.C.StateError):B.content_fields(page(pid=124),'123')
    result=B.content_fields(page(photos=None,description=None),'123')
    assert result['photo_count'] is None and result['description'] is None

def test_live_route_is_read_only_and_cached(client,monkeypatch):
    register(client,'bench@example.test');calls=[]
    def get(self,url):calls.append(url);return 200,page()
    monkeypatch.setattr(B.C.Fetcher,'get',get)
    for _ in range(2):
        response=client.get('/api/birla/listings/card-benchmark?product_id=123')
        assert response.status_code==200
        assert response.json()['source']=='public_page'
    assert calls==['https://uzum.uz/ru/product/item-123']
    with db() as c:assert c.execute('SELECT count(*) FROM listing_drafts').fetchone()[0]==0

def test_unknown_and_fallback_are_not_invented(client):
    register(client,'fallback@example.test')
    assert client.get('/api/birla/listings/card-benchmark?product_id=123').status_code==503
    with db() as c:
        c.execute("INSERT INTO pub_products(id,title,category_id,min_price,observed_at,status) VALUES('123','A book',10,100,'2026-12-01T00:00:00Z','ok')")
    data=client.get('/api/birla/listings/card-benchmark?product_id=123').json()
    assert data['source']=='saved_observation'
    assert data['description'] is None and data['photo_count'] is None
    assert data['observed_at']=='2026-12-01T00:00:00Z'

def test_authentication_and_id_validation(client):
    assert client.get('/api/birla/listings/card-benchmark?product_id=123').status_code==401
    register(client,'validation@example.test')
    for value in ['https://example.com','0','-1','1/../../x','1234567890123']:
        assert client.get('/api/birla/listings/card-benchmark',params={'product_id':value}).status_code==422
