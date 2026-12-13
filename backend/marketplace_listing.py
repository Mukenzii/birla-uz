"""Seller listing adapters. Only documented, fixed marketplace hosts are called.

Uzum's public seller OpenAPI has no create-card operation (checked 2026-12-14).
WB: dev.wildberries.ru/docs/openapi/item-management
Ozon: docs.ozon.ru/api/seller/ and dev.ozon.ru/start/334-Ispolzovanie-polia-type-id-v-Seller-API/
Submission is asynchronous; an accepted request is never reported as a live listing.
"""
import math
from urllib.parse import urlparse
import httpx
from fastapi import HTTPException

BASES = {'uzum': 'https://api-seller.uzum.uz/api/seller-openapi',
         'wb': 'https://content-api.wildberries.ru', 'ozon': 'https://api-seller.ozon.ru'}


def request(market, credentials, method, path, body=None, params=None):
    headers = ({'Client-Id': credentials['client_id'], 'Api-Key': credentials['api_key']}
               if market == 'ozon' else {'Authorization': credentials['api_key']})
    try:
        with httpx.Client(timeout=25, follow_redirects=False) as client:
            r = client.request(method, BASES[market] + path, headers=headers, json=body, params=params)
    except httpx.HTTPError:
        raise HTTPException(502, 'Маркетплейс не ответил. Проверьте статус перед повторной отправкой.') from None
    if r.status_code in (401, 403):
        raise HTTPException(422, 'Ключ не принят. Проверьте срок действия и права доступа к товарам.')
    if r.status_code == 429:
        raise HTTPException(429, 'Лимит запросов маркетплейса. Подождите минуту и повторите.')
    try:
        data = r.json()
    except ValueError:
        raise HTTPException(502, 'Маркетплейс вернул неожиданный ответ. Проверьте статус позже.') from None
    if not r.is_success or (isinstance(data, dict) and data.get('error')):
        message = data.get('errorText') or data.get('message') or 'Проверьте поля и права API-ключа.'
        message = str(message)[:1200]
        for value in credentials.values():
            if value: message = message.replace(str(value), '[скрыто]')
        raise HTTPException(422 if r.status_code < 500 else 502, message)
    return data


def verify(market, credentials):
    if market == 'uzum':
        return request(market, credentials, 'GET', '/v1/shops')
    if market == 'wb':
        return request(market, credentials, 'POST', '/content/v2/get/cards/list',
                       {'settings': {'cursor': {'limit': 1}, 'filter': {'withPhoto': -1}}})
    return request(market, credentials, 'POST', '/v3/product/list',
                   {'filter': {'visibility': 'ALL'}, 'limit': 1})


def categories(market, credentials, query=''):
    if market == 'wb':
        data = request(market, credentials, 'GET', '/content/v2/object/all',
                       params={'name': query, 'locale': 'ru', 'limit': 1000, 'offset': 0})
        return [{'id': x['subjectID'], 'type_id': 0, 'name': x['subjectName'],
                 'path': (x.get('parentName') or '') + ' / ' + x['subjectName']}
                for x in data.get('data', [])]
    if market == 'ozon':
        data = request(market, credentials, 'POST', '/v1/description-category/tree', {'language': 'RU'})
        result = []
        def walk(nodes, parent_id=0, path=''):
            for x in nodes:
                if x.get('disabled'): continue
                cat = x.get('description_category_id') or parent_id
                name = x.get('type_name') or x.get('category_name') or ''
                trail = f'{path} / {name}'.strip(' /')
                if x.get('type_id'):
                    result.append({'id': cat, 'type_id': x['type_id'], 'name': name, 'path': trail})
                walk(x.get('children', []), cat, trail)
        walk(data.get('result', []))
        return [x for x in result if query.casefold() in x['path'].casefold()]
    return []


def attributes(market, credentials, category_id, type_id):
    if market == 'wb':
        data = request(market, credentials, 'GET', f'/content/v2/object/charcs/{category_id}', params={'locale': 'ru'})
        return [{'id': x['charcID'], 'name': x['name'], 'required': x.get('required', False),
                 'numeric': x.get('charcType') == 4, 'dictionary': False, 'multiple': x.get('maxCount', 1) > 1,
                 'unit': x.get('unitName') or '', 'complex': False}
                for x in data.get('data', []) if x.get('charcType') in (1, 4) and not x.get('existNamedField')]
    data = request(market, credentials, 'POST', '/v1/description-category/attribute',
                   {'description_category_id': category_id, 'type_id': type_id, 'language': 'RU'})
    # Type and description come from the selected category and the main form.
    return [{'id': x['id'], 'name': x['name'], 'required': x.get('is_required', False),
             'numeric': x.get('type') in ('Integer', 'Decimal'), 'dictionary': bool(x.get('dictionary_id')),
             'multiple': x.get('is_collection', False), 'unit': '', 'complex': bool(x.get('attribute_complex_id'))}
            for x in data.get('result', []) if x['id'] not in (8229, 4191)]


def dictionary(credentials, category_id, type_id, attribute_id, query='', after=0):
    body = {'description_category_id': category_id, 'type_id': type_id, 'attribute_id': attribute_id,
            'limit': 100}
    if query:
        body['value'] = query
        path = '/v1/description-category/attribute/values/search'
    else:
        body.update(last_value_id=after, language='RU')
        path = '/v1/description-category/attribute/values'
    return request('ozon', credentials, 'POST', path, body)


def validate(p, attrs):
    missing = []
    for field, name in [('title', 'Название'), ('offer_id', 'Артикул'), ('description', 'Описание'),
                        ('category_id', 'Категория'), ('price', 'Цена'), ('weight', 'Вес'),
                        ('length', 'Длина'), ('width', 'Ширина'), ('height', 'Высота')]:
        if not p.get(field): missing.append(name)
    if not p['images']: missing.append('Фото')
    if p['weight'] and p['weight'] < 1: missing.append('Вес от 1 г')
    if any(0 < p[k] < 0.1 for k in ('length','width','height')): missing.append('Размеры от 0,1 см')
    if p['market'] == 'ozon' and not p['type_id']: missing.append('Тип товара')
    if p['market'] == 'ozon' and not p.get('vat'): missing.append('НДС')
    for a in attrs:
        if a['required'] and a['complex']:
            raise HTTPException(422, 'Эта категория требует составные характеристики. Завершите карточку в кабинете маркетплейса.')
    if p['market'] == 'wb' and len(p['title']) > 60:
        raise HTTPException(422, 'Для Wildberries название должно быть не длиннее 60 символов.')
    if p['market'] == 'wb' and p['price'] != int(p['price']):
        raise HTTPException(422, 'Цена Wildberries должна быть указана в целых единицах валюты кабинета.')
    for a in attrs:
        values = p['attributes'].get(str(a['id']), [])
        if a['required'] and not values: missing.append(a['name'])
        if a['complex'] and values:
            raise HTTPException(422, 'Составные характеристики этой категории заполните в кабинете маркетплейса.')
        for value in values:
            if a['dictionary'] and not value.get('dictionary_value_id'):
                raise HTTPException(422, f'Выберите значение из списка: {a["name"]}')
            if a['numeric'] and not a['dictionary']:
                try:
                    if not math.isfinite(float(value['value'])): raise ValueError()
                except (ValueError, KeyError):
                    raise HTTPException(422, f'Введите число: {a["name"]}') from None
    if missing: raise HTTPException(422, 'Заполните: ' + ', '.join(missing))
    for image in p['images']:
        parsed = urlparse(image)
        if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
            raise HTTPException(422, 'Для фото нужна прямая HTTPS-ссылка без пароля.')


def payload(p, attrs):
    allowed = {str(x['id']): x for x in attrs}
    if p['market'] == 'wb':
        characteristics = []
        for key, values in p['attributes'].items():
            if key not in allowed or not values: continue
            value = float(values[0]['value']) if allowed[key]['numeric'] else [v['value'] for v in values]
            characteristics.append({'id': int(key), 'value': value})
        size = {'price': int(p['price'])}
        if p['barcode']: size['skus'] = [p['barcode']]
        if p['tech_size']: size['techSize'] = p['tech_size']
        if p['wb_size']: size['wbSize'] = p['wb_size']
        return [{'subjectID': p['category_id'], 'variants': [{
            'vendorCode': p['offer_id'], 'title': p['title'], 'description': p['description'], 'brand': p['brand'],
            'dimensions': {'length': p['length'], 'width': p['width'], 'height': p['height'], 'weightBrutto': p['weight'] / 1000},
            'sizes': [size], 'characteristics': characteristics}]}]
    at = [{'id': int(k), 'complex_id': 0, 'values': v} for k, v in p['attributes'].items() if k in allowed and v]
    at.append({'id': 4191, 'complex_id': 0, 'values': [{'value': p['description']}]})
    item = {'offer_id': p['offer_id'], 'name': p['title'], 'description_category_id': p['category_id'],
            'type_id': p['type_id'], 'price': str(p['price']), 'vat': p['vat'], 'currency_code': p['currency'],
            'depth': round(p['length'] * 10), 'width': round(p['width'] * 10), 'height': round(p['height'] * 10),
            'dimension_unit': 'mm', 'weight': round(p['weight']), 'weight_unit': 'g',
            'images': p['images'], 'primary_image': p['images'][0], 'attributes': at}
    if p['barcode']: item['barcode'] = p['barcode']
    return {'items': [item]}


def find_existing(market, credentials, offer):
    if market == 'ozon':
        data = request(market, credentials, 'POST', '/v3/product/list',
                       {'filter': {'offer_id': [offer], 'visibility': 'ALL'}, 'limit': 100})
        return next((x for x in data.get('result', {}).get('items', []) if x.get('offer_id') == offer), None)
    # WB searches by partial vendor code. Walk all matches, never assume the first is exact.
    cursor = {'limit': 100}
    for _ in range(20):
        data = request(market, credentials, 'POST', '/content/v2/get/cards/list',
                       {'settings': {'cursor': cursor, 'filter': {'textSearch': offer, 'withPhoto': -1}}})
        for x in data.get('cards', []):
            if x.get('vendorCode') == offer: return x
        if len(data.get('cards', [])) < 100: return None
        next_cursor = data.get('cursor', {})
        if not next_cursor.get('nmID'): break
        cursor = {k: v for k, v in next_cursor.items() if k != 'total'}
        cursor['limit'] = 100
    raise HTTPException(422, 'Слишком много похожих артикулов. Используйте более точный артикул.')


def wb_errors(credentials, offer):
    data = request('wb', credentials, 'POST', '/content/v2/cards/error/list',
                   {'cursor': {'limit': 100}, 'order': {'ascending': False}})
    items = data.get('data', {})
    if isinstance(items, dict): items = items.get('items', [])
    for row in items:
        errors = row.get('errors', {})
        if isinstance(errors, dict) and offer in errors:
            return '; '.join(str(e) for e in errors[offer])[:2000]
    return ''
