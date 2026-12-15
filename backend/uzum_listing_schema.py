"""Live Seller category requirements. Authentication stays in the backend."""
import time
import httpx
from fastapi import HTTPException
from . import review_automation as sessions, uzum_employee as seller

BASE = 'https://api.uzum.uz/api/assortment/v1'
_cache = {}


def read(tenant, session, path, params=None):
    def request(s):
        try:
            r = httpx.get(BASE + path, headers={'Authorization': 'Bearer ' + s['access'], 'Accept-Language':'ru-RU'}, params=params, timeout=25)
        except httpx.RequestError:
            raise seller.SellerError('Не удалось загрузить свойства Uzum. Повторите позже.', retryable=True) from None
        if r.status_code in (401,403): raise seller.SellerError('Подключите аккаунт Uzum Seller в разделе отзывов.', auth=True)
        if r.status_code != 200: raise seller.SellerError('Не удалось загрузить свойства Uzum. Повторите позже.')
        return r.json()
    return sessions.read_with_refresh(tenant, session, request)


def raw_schema(tenant, session, category):
    key = (tenant,category)
    if key not in _cache or _cache[key][0] < time.time()-300:
        _cache[key] = (time.time(), read(tenant,session,f'/categories/{category}/infomodel'))
    return _cache[key][1]


def enums(tenant, session, code):
    key = (tenant, 'enum', code)
    if key in _cache and _cache[key][0] > time.time()-300: return _cache[key][1]
    values=[]
    for page in range(100):
        data=read(tenant,session,'/attributes/enums',{'attrCode':code,'page':page,'size':100})
        values.extend(data.get('attributeEnums',[]))
        if page+1 >= data.get('metadata',{}).get('totalPages',1): break
    else: raise HTTPException(422,'Справочник Uzum слишком большой. Уточните категорию.')
    _cache[key]=(time.time(),values)
    return values


def schema(tenant, category):
    with sessions.locks[tenant]:
        try:
            connection=sessions.connection(tenant)
        except HTTPException as e:
            if e.status_code != 409: raise
            from .uzum_catalog import schema as cached_schema
            return cached_schema(category)
        try:
            session=sessions.session_for(tenant,connection)
            raw=raw_schema(tenant,session,category)
            fields=[]
            for a in sorted(raw['attributes'],key=lambda x:x.get('ordering',0)):
                if a.get('legacy') or a.get('attributeType') != 'sku': continue
                p=a['dataProperties']; choices=enums(tenant,session,a['attributeCode']) if p['dataType']=='enum' else []
                fields.append({'code':a['attributeCode'],'name':a['attributeName']['ru'].strip(),'name_uz':a['attributeName'].get('uz',''),
                    'required':a['required'],'type':p['dataType'],'localizable':p.get('localizable',False),
                    'max_values':p.get('maxValues',1),'min':p.get('minValue'),'max':p.get('maxValue'),'integer':not p.get('decimal',False),
                    'options':[{'code':v['code'],'value':(v.get('localizedValue') or {}).get('ru') or v.get('value') or v['code'],
                        'value_uz':(v.get('localizedValue') or {}).get('uz') or v.get('value') or v['code']} for v in choices]})
            return {'available':True,'fields':fields}
        except seller.SellerError as e: raise HTTPException(422,str(e)) from None


def attribute_values(tenant,session,category,specs):
    """Serialize exactly the tagged value types used by Seller's attribute editor."""
    out=[]
    attrs=[a for a in raw_schema(tenant,session,category)['attributes'] if not a.get('legacy') and a.get('attributeType')=='sku']
    known={a['attributeCode'] for a in attrs}
    if any(v and k not in known for k,v in specs.items()): raise HTTPException(422,'Свойства изменились. Обновите категорию и проверьте поля.')
    for a in attrs:
        rows=[x for x in specs.get(a['attributeCode'],[]) if x.get('code') or x.get('value') or x.get('value_uz')]
        if not rows:
            if a['required']: raise HTTPException(422,'Заполните обязательные свойства товара.')
            out.append({'attributeCode':a['attributeCode'],'attributeName':a['attributeName']['ru'],'attributeValue':None})
            continue
        p=a['dataProperties']; typ=p['dataType']; multi=a['valueType'].endswith('Array')
        if len(rows)>p.get('maxValues',1): raise HTTPException(422,'Проверьте количество значений свойства.')
        values=[]
        for x in rows:
            if typ=='enum':
                choice=next((v for v in enums(tenant,session,a['attributeCode']) if v['code']==x['code']),None)
                if not choice: raise HTTPException(422,'Выберите значение свойства из справочника Uzum.')
                values.append({'value':choice['code'],'label':choice.get('localizedValue')})
            elif typ=='numeric':
                try:
                    value=float(x['value'])
                    import math
                    if not math.isfinite(value) or (not p.get('decimal') and value!=int(value)) or (p.get('minValue') is not None and value<p['minValue']) or (p.get('maxValue') is not None and value>p['maxValue']): raise ValueError()
                except (ValueError,KeyError): raise HTTPException(422,'Проверьте числовые свойства товара.') from None
                values.append(value)
            elif typ=='string':
                if p.get('localizable'):
                    if not x.get('value') or not x.get('value_uz'): raise HTTPException(422,'Заполните свойство на русском и узбекском.')
                    values.append({'ru':x['value'],'uz':x['value_uz']})
                else: values.append(x['value'])
            elif typ=='boolean': values.append(x['value'].lower() in ('true','1'))
            else: raise HTTPException(422,'Тип свойства Uzum пока не поддерживается.')
        if typ=='enum':
            value={'valueType':'enumArray' if multi else 'enum','value':values if multi else values[0]['value']}
            if not multi and values[0]['label']: value['label']=values[0]['label']
        else:
            value={'valueType':a['valueType'],'value':values if multi else values[0]}
            if typ=='numeric':
                unit=p.get('unit') or {}
                if isinstance(unit,dict) and unit.get('primaryUnit'):
                    value.update(unitType=unit['unitType'],unit=unit['primaryUnit'])
        out.append({'attributeCode':a['attributeCode'],'attributeName':a['attributeName']['ru'],'attributeValue':value})
    return out
