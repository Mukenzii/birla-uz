"""Card and SKU serialization shared by validation, submission and verification."""
import re
from decimal import Decimal
from fastapi import HTTPException


def variants(p):
    c=p.get('uzum_card') or {}
    return c.get('variants') or [{**p, 'sku':p.get('offer_id',''), 'ikpu':c.get('ikpu',''), 'discount':c.get('discount',0), 'seller_item_code':c.get('seller_item_code',''),
        **{k:p.get(k,0)*10 for k in ('length','width','height')}}]


def validate_skus(p):
    c=p.get('uzum_card') or {}
    if not re.fullmatch(r'[A-Za-z0-9_]{1,64}',p.get('offer_id','')): raise HTTPException(422,'SKU товара: используйте латинские буквы, цифры и подчёркивание.')
    if p.get('vat') not in ('0','0.12'): raise HTTPException(422,'Выберите ставку НДС.')
    groups=c.get('groups') or []
    if len(groups)>5 or sum(g['kind']=='custom' for g in groups)>3: raise HTTPException(422,'Не более трёх групп характеристик.')
    if groups:
        from itertools import product
        expected={''.join(parts) for parts in product(*[[f"/{g['id']}:{v.get('id') or i}" for i,v in enumerate(g['values'])] for g in groups])}
        if expected!={v['id'] for v in c.get('variants',[])}: raise HTTPException(422,'Обновите варианты SKU после изменения характеристик.')
    elif c.get('variants'): raise HTTPException(422,'Обновите варианты SKU после изменения характеристик.')
    skus=set()
    for v in variants(p):
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,100}',v.get('sku','')) or v['sku'] in skus: raise HTTPException(422,'Укажите уникальный SKU для каждого варианта.')
        skus.add(v['sku'])
        if not re.fullmatch(r'\d{17}',v.get('ikpu','')): raise HTTPException(422,'Укажите действующий ИКПУ из 17 цифр.')
        price=Decimal(str(v.get('price',0))); discount=Decimal(str(v.get('discount',0)))
        if price<=0 or discount<0 or discount>=price or price%10 or discount%10: raise HTTPException(422,'Цена и скидка должны быть кратны 10 сум. Скидка должна быть меньше цены.')
        if any(v.get(k,0)<=0 for k in ('width','height','length','weight')): raise HTTPException(422,'Заполните размеры упаковки и вес.')
        if v.get('barcode') and not re.fullmatch(r'\d{13}',v['barcode']): raise HTTPException(422,'Штрихкод должен содержать 13 цифр.')
    if c.get('properties') or any(v.get('properties') for v in c.get('variants',[])):
        raise HTTPException(422,'Перенесите произвольные свойства в поля справочника Uzum.')


def characteristics(p):
    out=[]
    for gi,g in enumerate((p.get('uzum_card') or {}).get('groups',[])):
        if not g['name'].get('ru') or not g['name'].get('uz') or not g['values']: raise HTTPException(422,'Заполните характеристики на двух языках.')
        if g.get('_seller'):
            out.append(g['_seller']);continue
        values=[]
        for i,v in enumerate(g['values']):
            if not v.get('ru') or not v.get('uz'): raise HTTPException(422,'Заполните характеристики на двух языках.')
            values.append({'title':{'ru':v['ru'],'uz':v['uz']},'skuValue':f'V{gi+1}{i+1}'})
        out.append({'characteristicTitle':g['name'],'characteristicValues':values,'orderingNumber':100+gi,'custom':True})
    return out


def sku_payload(p,pid,prefix,remote=None):
    c=p.get('uzum_card') or {}; old={x['skuTitle']:x for x in (remote or {}).get('skuList',[])}
    result={'productId':int(pid),'skuForProduct':p['offer_id'],'skuList':[], 'skuTitlesForCustomCharacteristics':[]}
    for g in characteristics(p):
        if g.get('defined'): continue
        result['skuTitlesForCustomCharacteristics'].append({'characteristicTitle':g['characteristicTitle'],
            'customCharacteristicValuesSkus':[{'customCharacteristicValueTitle':v['title'],'skuValue':v['skuValue']} for v in g['characteristicValues']]})
    for v in variants(p):
        title=v['sku'] if v['sku'].startswith(prefix+'-') else prefix+'-'+v['sku']
        if any(x['skuTitle']==title for x in result['skuList']):
            raise HTTPException(422,'Укажите уникальный SKU для каждого варианта.')
        item={'skuTitle':title,'fullPrice':int(v['price']),'sellPrice':int(Decimal(str(v['price']))-Decimal(str(v.get('discount',0)))),
            'ikpu':v['ikpu'],'barcode':v.get('barcode') or old.get(title,{}).get('barcode') or None,
            'dimensions':{k:v[k] for k in ('length','width','height','weight')}, 'skuCharacteristicList':[], 'status':None}
        if title in old:item['id']=old[title]['id']
        item_code=v.get('seller_item_code') or old.get(title,{}).get('sellerItemCode')
        if item_code:item['sellerItemCode']=item_code
        for g in c.get('groups',[]):
            parts=v['id'].split('/')
            selected=next((val for i,val in enumerate(g['values']) if f"{g['id']}:{val.get('id') or i}" in parts),None)
            if not selected: raise HTTPException(422,'Обновите варианты SKU после изменения характеристик.')
            item['skuCharacteristicList'].append({'characteristicTitle':g.get('_seller',{}).get('characteristicTitle',g['name']),'characteristicValue':{'ru':selected['ru'],'uz':selected['uz']},'definedType':bool(g.get('_seller'))})
        result['skuList'].append(item)
    # Never delete or replace a SKU added outside this draft.
    if set(old)-{x['skuTitle'] for x in result['skuList']}: raise HTTPException(409,'SKU в Uzum изменились. Проверьте карточку перед обновлением.')
    return result


def resolve_groups(tenant,session,p):
    from . import review_automation as sessions, uzum_employee as seller
    groups=(p.get('uzum_card') or {}).get('groups',[])
    if not groups: return
    rows=sessions.read_with_refresh(tenant,session,lambda ss:seller.request('GET',f"/seller/shop/{p['uzum_shop_id']}/product/getDefinedCharacteristics",token=ss['access'],params={'categoryId':p['category_id']}))
    for g in groups:
        if g['kind']=='custom':continue
        match=next((x for x in rows if (g['kind']=='color' and x['characteristicId']==-1) or x['characteristicTitle']['ru'].casefold()==g['name']['ru'].casefold()),None)
        if not match:
            # Free-form size groups are supported as custom characteristics.
            if g['kind']=='size':continue
            raise HTTPException(422,'Характеристика не найдена в справочнике Uzum.')
        values=[]
        for v in g['values']:
            choice=next((x for x in match['characteristicValues'] if x['title']['ru'].casefold()==v['ru'].casefold() or x['title']['uz'].casefold()==v['uz'].casefold()),None)
            if not choice:raise HTTPException(422,'Выберите значение характеристики из справочника Uzum.')
            v.update(choice['title']);values.append(choice)
        g['_seller']={**match,'characteristicValues':values,'defined':True}
    if sum(not g.get('_seller') for g in groups)>3:raise HTTPException(422,'Не более трёх собственных групп характеристик.')
