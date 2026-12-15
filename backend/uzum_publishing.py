"""Explicit Seller card creation using the already connected Seller account.

Creates the content step only. SKU setup, stock and moderation remain in Seller.
Never replay an ambiguous creation request. No browser credentials are harvested.
"""
import json
import re
import time
import httpx
from functools import lru_cache
from fastapi import HTTPException
from . import review_automation as sessions, uzum_employee as seller
from .db import db
from .listing_media import folder

SCOPE = 'Карточка создана в Uzum Seller. Завершите SKU, характеристики и модерацию в кабинете. Остатки не отправлены.'
UNKNOWN = 'Не удалось подтвердить создание карточки. Проверьте Uzum Seller; повторная отправка заблокирована.'


def shops(tenant):
    with sessions.locks[tenant]:
        session = sessions.session_for(tenant, sessions.connection(tenant))
        ident = sessions.read_with_refresh(tenant, session, seller.identity)
        rights = ident['permissions']
        allowed = {str(i) for i in rights.get('PRODUCT_CREATE', [])} & {str(i) for i in rights.get('PRODUCT_READ', [])}
        rows = sessions.read_with_refresh(tenant, session, lambda s: seller.request('GET', '/seller/shop/', token=s['access']))
        return [{'id': str(x['id']), 'name': str(x.get('shopTitle') or x.get('name') or x['id'])} for x in rows if str(x['id']) in allowed]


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
    # Rich text can contain private Birla URLs that Seller cannot fetch.
    if any('/api/birla/listing-media/' in p.get(k, '') for k in ('description', 'description_uz')):
        raise HTTPException(422, 'Встроенные фото в описании пока не передаются. Используйте основные фото товара.')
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
    c = p.get('uzum_card') or {}
    return {'title': {'ru': p['title'], 'uz': p['title_uz']}, 'categoryId': p['category_id'],
        'description': {'ru': p['description'], 'uz': p['description_uz']},
        'shortDescription': c.get('short_description') or None,
        'productImages': [{**x, 'ordering': i} for i, x in enumerate(images)],
        'productFields': {'WARRANTY': c.get('warranty', 6)}, 'vat': 'VAT12' if p.get('vat') == '0.12' else 'VAT0',
        'comments': [], 'filterValues': [], 'filters': [], 'definedCharacteristics': [], 'customCharacteristics': [],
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


def publish(did, revision, tenant):
    from .birla_listings import get_draft, public, update
    row = get_draft(tenant, did)
    if row['revision'] != revision or row['state'] not in ('draft', 'rejected'):
        raise HTTPException(409, 'Черновик изменён или уже отправлен. Откройте его заново.')
    p = json.loads(row['payload']); validate(p)
    with sessions.locks[tenant]:
        try:
            if p['uzum_shop_id'] not in {x['id'] for x in shops(tenant)}:
                raise HTTPException(403, 'Нет прав на создание карточки в выбранном магазине.')
            session = sessions.session_for(tenant, sessions.connection(tenant))
        except seller.SellerError as e:
            raise HTTPException(409, str(e)) from None
        # Prepare uploads before claiming the irreversible creation operation.
        try:
            filters = product_filters(tenant, session, p)
        except seller.SellerError as e:
            raise HTTPException(422, str(e)) from None
        body = payload(p, [image(tenant, x) for x in p['images']])
        body['filterValues'] = filters
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            duplicate = c.execute("SELECT 1 FROM listing_drafts WHERE tenant_id=? AND market='uzum' AND id!=? AND state NOT IN ('draft','rejected') AND json_extract(payload,'$.uzum_shop_id')=? AND json_extract(payload,'$.title')=?", (tenant,did,p['uzum_shop_id'],p['title'])).fetchone()
            if duplicate: raise HTTPException(409, 'Карточка с этим названием уже отправлена в этот магазин.')
            n = c.execute("UPDATE listing_drafts SET state='sending',revision=revision+1,updated=?,check_after=? WHERE tenant_id=? AND id=? AND revision=? AND state IN ('draft','rejected')", (time.time(),time.time()+180,tenant,did,revision)).rowcount
            if not n: raise HTTPException(409, 'Черновик изменён или уже отправлен. Откройте его заново.')
        # Never auth-retry or automatically replay this POST.
        try:
            result = create_remote(p['uzum_shop_id'], session, body)
            pid = result.get('id') if isinstance(result, dict) else None
            if not pid or not str(pid).isdigit():
                update(did, tenant, 'unknown', UNKNOWN)
            else:
                update(did, tenant, 'processing', 'Проверяем созданную карточку в Uzum Seller.', str(pid))
                verify(did, tenant, session)
        except seller.SellerError as e:
            update(did, tenant, 'unknown' if e.retryable else 'rejected', UNKNOWN if e.retryable else str(e))
        except Exception:
            update(did, tenant, 'unknown', UNKNOWN)
    return public(get_draft(tenant, did))


def verify(did, tenant, session=None):
    from .birla_listings import get_draft, public, update
    row = get_draft(tenant, did)
    if not row['external_id']:
        if row['state'] == 'sending': update(did,tenant,'unknown',UNKNOWN)
        return public(get_draft(tenant, did))
    p = json.loads(row['payload'])
    with sessions.locks[tenant]:
        session = session or sessions.session_for(tenant, sessions.connection(tenant))
        try:
            result = sessions.read_with_refresh(tenant,session,lambda s: seller.request('GET',f"/seller/shop/{p['uzum_shop_id']}/product",token=s['access'],params={'productId':int(row['external_id'])}))
            if result.get('title', {}).get('ru') == p['title']:
                update(did,tenant,'created',SCOPE)
        except seller.SellerError:
            pass  # Remote ID is retained; checking again is read-only.
    return public(get_draft(tenant, did))
