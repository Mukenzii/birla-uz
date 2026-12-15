"""Explicit Seller card creation using the already connected Seller account.

Creates or completes a card, then sends SKU data and category attributes.
Never replay an ambiguous creation request. No browser credentials are harvested.
"""
import json
import hashlib
import re
import time
import httpx
from functools import lru_cache
from fastapi import HTTPException
from . import review_automation as sessions, uzum_employee as seller
from .db import db
from .listing_media import folder

SCOPE = 'Карточка, фото, SKU, цены и свойства переданы в Uzum Seller. Остатки не отправлены.'
UNKNOWN = 'Не удалось подтвердить создание карточки. Проверьте Uzum Seller; повторная отправка заблокирована.'


def shops(tenant):
    with sessions.locks[tenant]:
        session = sessions.session_for(tenant, sessions.connection(tenant))
        ident = sessions.read_with_refresh(tenant, session, seller.identity)
        rights = ident['permissions']
        allowed = {str(i) for i in rights.get('PRODUCT_CREATE', [])} & {str(i) for i in rights.get('PRODUCT_READ', [])}
        rows = sessions.read_with_refresh(tenant, session, lambda s: seller.request('GET', '/seller/shop/', token=s['access']))
        return [{'id': str(x['id']), 'name': str(x.get('shopTitle') or x.get('name') or x['id']), 'sku_prefix': x.get('skuTitle','')} for x in rows if str(x['id']) in allowed]


def status(tenant):
    try:
        return {'connected': True, 'shops': shops(tenant), 'message': ''}
    except (HTTPException, seller.SellerError):
        return {'connected': False, 'shops': [], 'message': 'Подключите аккаунт Uzum Seller в разделе отзывов.'}


def validate(p):
    if not p.get('uzum_shop_id'): raise HTTPException(422, 'Выберите магазин Uzum Seller.')
    if not p.get('title') or not p.get('title_uz') or not p.get('category_id') or not p.get('description') or not p.get('description_uz'):
        raise HTTPException(422, 'Для отправки заполните категорию, название и описание на двух языках.')
    if not p.get('images'): raise HTTPException(422, 'Добавьте хотя бы одно фото товара.')
    from .uzum_listing_payload import validate_skus
    validate_skus(p)
    return True


@lru_cache(maxsize=2)
def upload_key(bucket):
    """Read the PUBLIC upload-client key distributed by Uzum's own website."""
    try:
        html = httpx.get('https://seller.uzum.uz/seller/', timeout=15).raise_for_status().text
        path = re.search(r'src=["\'](/seller/js/app\.[a-zA-Z0-9.]+\.js)["\']', html).group(1)
        bundle = httpx.get('https://seller.uzum.uz' + path, timeout=20).raise_for_status().text
        return re.search(r'LOUIS_KEY:"([^"\s]+)"', bundle).group(1)
    except (httpx.HTTPError, AttributeError):
        raise HTTPException(502, 'Не удалось подключить загрузку фото Uzum. Повторите позже.') from None


def image(tenant, url):
    m = re.fullmatch(r'/api/birla/listing-media/([a-f0-9]{32}\.(jpg|png|webp))', url)
    if not m: raise HTTPException(422, 'Для отправки загрузите фото с устройства в Birla.')
    path = folder(tenant) / m[1]
    if not path.is_file(): raise HTTPException(422, 'Фото не найдено. Загрузите его снова.')
    if path.stat().st_size > 5 * 1024 * 1024: raise HTTPException(422, 'Фото превышает 5 МБ.')
    try:
        r = httpx.post('https://images-uploader.uzum.uz/upload',
            headers={'Authorization': upload_key(int(time.time() // 600)), 'Accept-Language': 'ru-RU'},
            files={'file': (path.name, path.read_bytes(), {'jpg':'image/jpeg','png':'image/png','webp':'image/webp'}[m[2]])},
            data={'tags': 'product,product_3x4'}, timeout=45)
        r.raise_for_status()
        data = r.json()['payload']
        if not re.fullmatch(r'[a-zA-Z0-9_-]+', data['key']) or not data['originalUrl'].startswith('https://images.uzum.uz/'):
            raise ValueError()
        return {'key': data['key'], 'url': data['originalUrl']}
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, 'Uzum не принял фото. Проверьте формат и повторите загрузку.') from None


def payload(p, images):
    from .uzum_listing_payload import characteristics
    c = p.get('uzum_card') or {}
    return {'title': {'ru': p['title'], 'uz': p['title_uz']}, 'categoryId': p['category_id'],
        'description': {'ru': p['description'], 'uz': p['description_uz']},
        'shortDescription': c.get('short_description') or None,
        'productImages': [{**x, 'ordering': i} for i, x in enumerate(images)],
        'productFields': {'WARRANTY': c.get('warranty', 6)}, 'vat': 'VAT12' if p.get('vat') == '0.12' else 'VAT0',
        'comments': [{'commentType': label, 'comment': dict(c[key])} for key,label in [('composition','Состав'),('care','Инструкция'),('size_grid','Размеры')] if any((c.get(key) or {}).values())], 'filterValues': [], 'filters': [], 'definedCharacteristics': [g for g in characteristics(p) if g.get('defined')], 'customCharacteristics': [g for g in characteristics(p) if not g.get('defined')],
        'colorImages': [], 'colorCollectionImages': [], 'colorVideos': [], 'productCertificates': [],
        'skuList': [], 'photoOnPreview': False, 'switchbackActive': False, 'imageCollection': None}


def product_filters(tenant, session, p):
    shop = p['uzum_shop_id']; card = p.get('uzum_card') or {}
    def read(path, query):
        return sessions.read_with_refresh(tenant, session, lambda ss: seller.request('GET', f'/seller/shop/{shop}/filters/product' + path, token=ss['access'], params=query))
    fields = read('/active', {'categoryId': p['category_id']})
    out = []
    for f in fields:
        name = 'brand' if f.get('brandFilter') else {8: 'country', 7: 'model'}.get(f['id'])
        value = (p.get('brand') if name == 'brand' else card.get(name or '')) or ''
        if name and card.get('no_' + name) and f.get('emptyValue'):
            vid = f['emptyValue']['id']
        elif value:
            choices = read('/values', {'filterId':f['id'], 'page':0, 'size':50, 'search':value, 'selectedFilterValues':','.join(str(x['filterValueId']) for x in out), 'categoryId':p['category_id']})
            match = next((v for v in choices if value.strip().casefold() in {str(v.get('title','')).strip().casefold(),str(v.get('value','')).strip().casefold()}), None)
            if not match: raise HTTPException(422, 'Значение бренда, страны или модели не найдено в Uzum. Уточните значение или отметьте его отсутствие.')
            vid = match['id']
        elif f.get('required'):
            raise HTTPException(422, 'Выберите бренд или отметьте «Отсутствует бренд»')
        else:
            continue
        out.append({'filterId': f['id'], 'filterValueId':vid})
    return out


def create_remote(shop, session, body):
    try:
        r = httpx.post(seller.BASE + f'/seller/shop/{shop}/product/createProduct',
            headers={'Authorization': 'Bearer ' + session['access'], 'Accept-Language': 'ru-RU'},
            params={'testVariant': 'A'}, json=body, timeout=30)
    except httpx.RequestError:
        raise seller.SellerError(UNKNOWN, retryable=True) from None
    if not 200 <= r.status_code < 300:
        raise seller.SellerError('Uzum отклонил создание карточки. Проверьте поля и права аккаунта.', retryable=r.status_code >= 500)
    try:
        result = r.json()
        if not isinstance(result, dict) or not str(result.get('id', '')).isdigit(): raise ValueError()
        return result
    except ValueError:
        raise seller.SellerError(UNKNOWN, retryable=True) from None



def progress(tenant,did):
    with db() as c:
        row=c.execute('SELECT payload FROM uzum_listing_progress WHERE tenant_id=? AND draft_id=?',(tenant,did)).fetchone()
    return json.loads(row['payload']) if row else {'media':{}}


def save_progress(tenant,did,data):
    with db() as c:
        c.execute('INSERT INTO uzum_listing_progress VALUES(?,?,?) ON CONFLICT(tenant_id,draft_id) DO UPDATE SET payload=excluded.payload',(tenant,did,json.dumps(data,ensure_ascii=False)))


def remote_card(tenant,session,shop,pid):
    return sessions.read_with_refresh(tenant,session,lambda ss:seller.request('GET',f'/seller/shop/{shop}/product',token=ss['access'],params={'productId':int(pid)}))


def remote_skus(tenant,session,shop,pid):
    return sessions.read_with_refresh(tenant,session,lambda ss:seller.request('GET',f'/seller/shop/{shop}/product/{pid}/description-response',token=ss['access']))


def normalize_skus(remote):
    return {**remote,'skuList':[{**x,'id':x.get('skuId',x.get('id')),'skuTitle':x.get('skuFullTitle') or x.get('skuTitle'),
        'barcode':str(x.get('barcode') or '')} for x in remote.get('skuList',[])]}


def write_remote(session,path,body):
    # A timed-out write is never automatically repeated.
    try:
        response=httpx.post(seller.BASE+path,headers={'Authorization':'Bearer '+session['access'],'Accept-Language':'ru-RU'},json=body,timeout=40)
    except httpx.RequestError:
        raise seller.SellerError('Не удалось подтвердить отправку. Нажмите «Проверить статус».',retryable=True) from None
    if not 200<=response.status_code<300:
        raise seller.SellerError('Uzum отклонил поля карточки. Проверьте SKU, ИКПУ, цены и свойства.',retryable=response.status_code>=500)
    if response.content:
        try:
            data=response.json()
            if isinstance(data,dict) and (data.get('success') is False or data.get('error')):
                raise seller.SellerError('Uzum отклонил поля карточки. Проверьте SKU, ИКПУ, цены и свойства.')
        except ValueError: raise seller.SellerError('Не удалось подтвердить отправку. Нажмите «Проверить статус».',retryable=True) from None


def sku_matches(expected,remote):
    rows={x.get('skuFullTitle') or x.get('skuTitle'):x for x in remote.get('skuList',[])}
    for e in expected['skuList']:
        a=rows.get(e['skuTitle'])
        if not a: return False
        if a.get('sellPrice')!=e['sellPrice'] or a.get('fullPrice')!=e['fullPrice']: return False
        if str(a.get('ikpu'))!=str(e['ikpu']): return False
        if e.get('sellerItemCode') and a.get('sellerItemCode')!=e['sellerItemCode']:return False
        if e.get('barcode') and str(a.get('barcode'))!=str(e['barcode']):return False
        if e.get('skuCharacteristicList')!=a.get('skuCharacteristicList',[]):return False
        dims=a.get('skuDimension') or a.get('dimensions') or {}
        if any(float(dims.get(k,0))!=float(v) for k,v in e['dimensions'].items()): return False
    return True


def content_matches(expected,remote):
    from .uzum_card import text_content
    if expected.get('title') != remote.get('title'):return False
    for key in ('description','shortDescription'):
        for lang,value in (expected.get(key) or {}).items():
            if text_content(value).strip()!=text_content((remote.get(key) or {}).get(lang,'')).strip():return False
    if expected.get('vat')!=remote.get('vat') or expected.get('productFields')!=remote.get('productFields'):return False
    comments={x['commentType']:x.get('comment',{}) for x in remote.get('comments',[])}
    for item in expected.get('comments',[]):
        if item['comment']!=comments.get(item['commentType']):return False
    for key in ('video','imageCollection'):
        if expected.get(key):
            marker='key' if key=='video' else 'collectionId'
            if (remote.get(key) or {}).get(marker)!=expected[key].get(marker):return False
    if {x['key'] for x in expected.get('productImages',[])}!={x['key'] for x in remote.get('productImages',[])}:return False
    if {x['colorImage'] for x in expected.get('colorImages',[])}!={x['colorImage'] for x in remote.get('colorImages',[])}:return False
    if expected.get('productCertificates'):
        existing={(x.get('number'),x.get('expirationDate')) for x in remote.get('productCertificates',[])}
        if any((x.get('number'),x.get('expirationDate')) not in existing for x in expected['productCertificates']):return False
    return True


def attributes_match(expected,actual):
    rows={str(x['skuId']):{a['attributeCode']:a.get('attributeValue') for a in x.get('attributeValues',x.get('attributes',[]))} for x in actual.get('skuAttributes',[])}
    for sku in expected:
        attrs=rows.get(str(sku['skuId']),{})
        for a in sku['attributes']:
            value=attrs.get(a['attributeCode']); e=a['attributeValue']
            if e is None:
                if value is not None and value.get('value') is not None:return False
            elif not value or value.get('value')!=e.get('value'):return False
    return True


def publish(did,revision,tenant):
    from .birla_listings import get_draft,public,update
    from .uzum_listing_payload import variants,sku_payload,resolve_groups
    from .uzum_listing_schema import attribute_values
    from .uzum_listing_media import prepare
    with sessions.locks[tenant]:
        row=get_draft(tenant,did)
        if row['revision']!=revision or row['state'] not in ('draft','rejected','created'):
            raise HTTPException(409,'Черновик изменён или уже отправлен. Откройте его заново.')
        p=json.loads(row['payload']);validate(p)
        shop=next((x for x in shops(tenant) if x['id']==p['uzum_shop_id']),None)
        if not shop:raise HTTPException(403,'Нет прав на создание карточки в выбранном магазине.')
        session=sessions.session_for(tenant,sessions.connection(tenant))
        if row['external_id']:
            rights=sessions.read_with_refresh(tenant,session,seller.identity)['permissions']
            if p['uzum_shop_id'] not in {str(x) for x in rights.get('PRODUCT_UPDATE',rights.get('PRODUCT_EDIT',[]))}:
                raise HTTPException(403,'Нет прав на изменение карточки в выбранном магазине.')
        resolve_groups(tenant,session,p)
        job=progress(tenant,did)
        pid=row['external_id']; remote=remote_card(tenant,session,shop['id'],pid) if pid else {}
        if pid and remote.get('category',{}).get('id') not in (None,p['category_id']):raise HTTPException(409,'Категория созданной карточки не может быть изменена.')
        # Validate all SKU and category fields before creating anything on Uzum.
        attrs=[attribute_values(tenant,session,p['category_id'],{**(p.get('uzum_card') or {}).get('specifications',{}),**v.get('specifications',{})}) for v in variants(p)]
        prefix=shop.get('sku_prefix')
        if not prefix:raise HTTPException(422,'Не удалось получить SKU магазина Uzum.')
        expected_skus=sku_payload(p,pid or 0,prefix,remote_skus(tenant,session,shop['id'],pid) if pid else {})
        body=payload(p,[]);body['filterValues']=product_filters(tenant,session,p)
        prepare(tenant,session,p,body,job['media'],lambda:save_progress(tenant,did,job))
        if pid:
            body['id']=int(pid)
            # Preserve existing server-assigned SKU objects during content edits.
            body['skuList']=remote.get('skuList',[])
            for key in ('status','newYearStatus','tnVedCode','okpd2','productType','sourceContent','applyWatermark'):
                if key in remote:body[key]=remote[key]
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            duplicate=c.execute("SELECT 1 FROM listing_drafts WHERE tenant_id=? AND market='uzum' AND id!=? AND state NOT IN ('draft','rejected') AND json_extract(payload,'$.uzum_shop_id')=? AND json_extract(payload,'$.title')=?",(tenant,did,shop['id'],p['title'])).fetchone()
            if duplicate:raise HTTPException(409,'Карточка с этим названием уже отправлена в этот магазин.')
            n=c.execute("UPDATE listing_drafts SET state='sending',revision=revision+1,updated=?,check_after=? WHERE tenant_id=? AND id=? AND revision=? AND state IN ('draft','rejected','created')",(time.time(),time.time()+180,tenant,did,revision)).rowcount
            if not n:raise HTTPException(409,'Черновик изменён или уже отправлен. Откройте его заново.')
        job.update(content=body,skus=expected_skus,attributes=[],stage='content',payload_hash=hashlib.sha256(row['payload'].encode()).hexdigest());save_progress(tenant,did,job)
        try:
            if pid and not content_matches(body,remote):
                write_remote(session,f"/seller/shop/{shop['id']}/product/editProduct",body)
            elif not pid:
                result=create_remote(shop['id'],session,body);pid=str(result['id'])
                update(did,tenant,'processing','Передаём SKU и цены.',pid)
            expected_skus['productId']=int(pid)
            job.update(stage='sku',skus=expected_skus);save_progress(tenant,did,job)
            # Re-read before writing to recover a completed SKU operation after interruption.
            remote=remote_skus(tenant,session,shop['id'],pid)
            expected_skus=sku_payload(p,pid,prefix,remote);job['skus']=expected_skus;save_progress(tenant,did,job)
            if not sku_matches(expected_skus,remote):write_remote(session,f"/seller/shop/{shop['id']}/product/sendSkuData",expected_skus)
            remote=remote_skus(tenant,session,shop['id'],pid)
            rows={x['skuTitle']:x for x in normalize_skus(remote)['skuList']}
            if any(x['skuTitle'] not in rows for x in expected_skus['skuList']):
                raise seller.SellerError('Не удалось подтвердить отправку. Нажмите «Проверить статус».',retryable=True)
            job['attributes']=[{'skuId':rows[x['skuTitle']]['id'],'attributes':a} for x,a in zip(expected_skus['skuList'],attrs)]
            job['stage']='attributes';save_progress(tenant,did,job)
            write_remote(session,f"/seller/shop/{shop['id']}/filters/product/{pid}",{'skuFilters':[],'skuAttributeValues':job['attributes']})
            job['stage']='verify';save_progress(tenant,did,job)
            update(did,tenant,'processing','Проверяем SKU, цены, фото и свойства в Uzum Seller.',pid)
            verify(did,tenant,session)
        except seller.SellerError as e:
            update(did,tenant,'unknown' if e.retryable else 'rejected',str(e))
        except HTTPException as e:
            update(did,tenant,'rejected',str(e.detail))
        except Exception:
            update(did,tenant,'unknown','Не удалось подтвердить отправку. Нажмите «Проверить статус».')
    return public(get_draft(tenant,did))


def verify(did,tenant,session=None):
    from .birla_listings import get_draft,public,update
    row=get_draft(tenant,did)
    if not row['external_id']:
        if row['state']=='sending':update(did,tenant,'unknown',UNKNOWN)
        return public(get_draft(tenant,did))
    p=json.loads(row['payload']);job=progress(tenant,did)
    if job.get('payload_hash') and job['payload_hash'] != hashlib.sha256(row['payload'].encode()).hexdigest():
        return public(row)
    with sessions.locks[tenant]:
        session=session or sessions.session_for(tenant,sessions.connection(tenant))
        try:
            remote=remote_card(tenant,session,p['uzum_shop_id'],row['external_id'])
            fields=sessions.read_with_refresh(tenant,session,lambda ss:seller.request('GET',f"/seller/shop/{p['uzum_shop_id']}/filters/product/{row['external_id']}",token=ss['access']))
            photo_keys={x.get('key') for x in remote.get('productImages',[])}
            content=job.get('content',{})
            photos=bool(content.get('productImages')) and all(x['key'] in photo_keys for x in content['productImages'])
            if (content_matches(content,remote) and photos and job.get('skus') and sku_matches(job['skus'],remote_skus(tenant,session,p['uzum_shop_id'],row['external_id']))
                    and job.get('attributes') and attributes_match(job['attributes'],fields)):
                job['stage']='complete';save_progress(tenant,did,job);update(did,tenant,'created',SCOPE)
            elif remote.get('title',{}).get('ru')==p['title']:
                # This is an existing card. Explicit retry will update that ID and reuse its SKU IDs.
                update(did,tenant,'rejected','Карточка сохранена в Uzum. Завершите отправку SKU и свойств из Birla.')
        except seller.SellerError:pass
    return public(get_draft(tenant,did))
