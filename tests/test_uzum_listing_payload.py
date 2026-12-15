import copy
import pytest
from fastapi import HTTPException
from backend.uzum_listing_payload import sku_payload,validate_skus
from backend.uzum_publishing import sku_matches,attributes_match
from backend import uzum_listing_schema as schema


def product():
    return {'offer_id':'BOOK','price':10000,'length':22,'width':14,'height':1,'weight':100,'vat':'0',
        'uzum_card':{'discount':1000,'ikpu':'04901001006000000'}}


def test_sku_prices_dimensions_and_existing_barcode():
    p=product();validate_skus(p)
    old={'skuList':[{'id':72,'skuTitle':'FALAQ1-BOOK','barcode':'1000143727771'}]}
    body=sku_payload(p,12,'FALAQ1',old);v=body['skuList'][0]
    assert (v['id'],v['fullPrice'],v['sellPrice'])==(72,10000,9000)
    assert v['dimensions']=={'length':220,'width':140,'height':10,'weight':100}
    assert v['barcode']=='1000143727771'
    assert sku_matches(body,{'skuList':[v]})
    wrong=copy.deepcopy(v);wrong['dimensions']['length']=22
    assert not sku_matches(body,{'skuList':[wrong]})
    wrong=copy.deepcopy(v);wrong['fullPrice']=9000
    assert not sku_matches(body,{'skuList':[wrong]})


def test_cannot_remove_other_skus():
    with pytest.raises(HTTPException):sku_payload(product(),12,'FALAQ1',{'skuList':[{'id':77,'skuTitle':'OTHER'}]})


def test_custom_variants_keep_individual_prices_and_characteristics():
    p=product()
    p['uzum_card']['groups']=[{'id':'size','kind':'custom','name':{'ru':'Размер','uz':'O‘lcham'},
        'values':[{'id':'s','ru':'Малый','uz':'Kichik'},{'id':'l','ru':'Большой','uz':'Katta'}]}]
    p['uzum_card']['variants']=[{'id':'/size:'+size,'sku':'BOOK-'+size,'price':price,'discount':1000,
        'ikpu':'04901001006000000','length':220,'width':140,'height':10,'weight':100}
        for size,price in [('s',10000),('l',12000)]]
    validate_skus(p)
    body=sku_payload(p,12,'FALAQ1')
    assert [x['sellPrice'] for x in body['skuList']]==[9000,11000]
    assert body['skuList'][1]['skuCharacteristicList'][0]['characteristicValue']['uz']=='Katta'
    assert len(body['skuTitlesForCustomCharacteristics'][0]['customCharacteristicValuesSkus'])==2
    p['uzum_card']['variants'][1]['sku']='FALAQ1-BOOK-s'
    with pytest.raises(HTTPException):sku_payload(p,12,'FALAQ1')


@pytest.mark.parametrize('field,value',[('price',0),('price',10001),('length',0),('vat',''),('offer_id','кириллица')])
def test_invalid_sku_rejected_before_publish(field,value):
    p=product();p[field]=value
    with pytest.raises(HTTPException):validate_skus(p)


def test_attribute_types_and_required_validation(monkeypatch):
    attrs=[{'attributeCode':'pages','attributeName':{'ru':'Страницы'},'attributeType':'sku','required':True,'valueType':'numeric',
            'dataProperties':{'dataType':'numeric','decimal':False,'minValue':1,'unit':{'unitType':'count','primaryUnit':'count_pieces'}}},
        {'attributeCode':'author','attributeName':{'ru':'Автор'},'attributeType':'sku','required':True,'valueType':'localizableStringArray',
            'dataProperties':{'dataType':'string','localizable':True,'maxValues':10}},
        {'attributeCode':'cover','attributeName':{'ru':'Обложка'},'attributeType':'sku','required':True,'valueType':'localizableEnum',
            'dataProperties':{'dataType':'enum'}}]
    monkeypatch.setattr(schema,'raw_schema',lambda *a:{'attributes':attrs})
    monkeypatch.setattr(schema,'enums',lambda *a:[{'code':'soft','localizedValue':{'ru':'Мягкая','uz':'Yumshoq'}}])
    specs={'pages':[{'value':'32'}],'author':[{'value':'Бирла','value_uz':'Birla'}],'cover':[{'code':'soft'}]}
    result=schema.attribute_values('t',{},1,specs)
    assert result[0]['attributeValue']=={'valueType':'numeric','value':32,'unitType':'count','unit':'count_pieces'}
    assert result[1]['attributeValue']['value']==[{'ru':'Бирла','uz':'Birla'}]
    assert result[2]['attributeValue']['value']=='soft'
    assert attributes_match([{'skuId':1,'attributes':result}],{'skuAttributes':[{'skuId':1,'attributeValues':result}]})
    with pytest.raises(HTTPException):schema.attribute_values('t',{},1,{})
    specs['cover']=[{'code':'invented'}]
    with pytest.raises(HTTPException):schema.attribute_values('t',{},1,specs)
