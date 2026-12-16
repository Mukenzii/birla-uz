"""Tenant-isolated product drafts, encrypted marketplace credentials and explicit submission."""
import json
import time
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks
from pydantic import BaseModel, Field, ConfigDict
from .db import db
from .security import current, permit, cipher
from . import marketplace_listing as seller
from .uzum_card import UzumCard, issues as uzum_card_issues

router = APIRouter(prefix='/api/birla/listings')
Market = Literal['uzum', 'wb', 'ozon']
EDITABLE = ('draft', 'rejected')


class Credentials(BaseModel):
    api_key: str = Field(min_length=16, max_length=4096)
    client_id: str = Field(default='', max_length=50, pattern=r'^\d*$')
    name: str = Field(default='', max_length=100)


class AttributeValue(BaseModel):
    value: str = Field(max_length=5000)
    dictionary_value_id: int = Field(default=0, ge=0)


class Product(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, allow_inf_nan=False)
    market: Market = 'uzum'
    title: str = Field(default='', max_length=500)
    title_uz: str = Field(default='', max_length=500)
    offer_id: str = Field(default='', max_length=64)
    description: str = Field(default='', max_length=120000)
    description_uz: str = Field(default='', max_length=120000)
    brand: str = Field(default='', max_length=100)
    price: float = Field(default=0, ge=0, le=1e12)
    currency: Literal['UZS', 'RUB', 'USD', 'CNY', 'EUR', 'KZT', 'BYN', 'KGS', 'AMD'] = 'UZS'
    barcode: str = Field(default='', max_length=100)
    weight: float = Field(default=0, ge=0, le=1e7)
    length: float = Field(default=0, ge=0, le=1e5)
    width: float = Field(default=0, ge=0, le=1e5)
    height: float = Field(default=0, ge=0, le=1e5)
    category_id: int = Field(default=0, ge=0)
    type_id: int = Field(default=0, ge=0)
    category_name: str = Field(default='', max_length=500)
    images: list[str] = Field(default_factory=list, max_length=10)
    attributes: dict[str, list[AttributeValue]] = Field(default_factory=dict)
    vat: str = Field(default='', max_length=10, pattern=r'^(|0|0\.\d{1,3})$')
    tech_size: str = Field(default='', max_length=30)
    wb_size: str = Field(default='', max_length=30)
    connection_id: str = Field(default='', max_length=64)
    revision: int = Field(default=0, ge=0)
    uzum_card: UzumCard | None = None
    uzum_shop_id: str = Field(default='', max_length=20, pattern=r'^\d*$')


def credentials(tenant, market, connection_id=''):
    with db() as c:
        if market == 'uzum':
            row = c.execute("SELECT id,secret FROM connections WHERE tenant_id=? AND (?='' OR id=?) AND state!='disabled' ORDER BY rowid DESC LIMIT 1",
                            (tenant, connection_id, connection_id)).fetchone()
            if row: return row['id'], {'api_key': cipher().decrypt(row['secret'].encode()).decode()}
        else:
            row = c.execute('SELECT id,secret FROM marketplace_connections WHERE tenant_id=? AND market=?', (tenant, market)).fetchone()
            if row and (not connection_id or row['id'] == connection_id):
                return row['id'], json.loads(cipher().decrypt(row['secret'].encode()))
    raise HTTPException(409, 'Подключите API-ключ этого магазина.')


@router.get('/connections')
def connections(u=Depends(current)):
    with db() as c:
        uzum = [dict(x) for x in c.execute("SELECT id,name FROM connections WHERE tenant_id=? AND state!='disabled'", (u['tenant_id'],))]
        other = {x['market']: dict(x) for x in c.execute('SELECT id,market,name FROM marketplace_connections WHERE tenant_id=?', (u['tenant_id'],))}
    return [{'market': m, 'connected': bool(uzum if m == 'uzum' else other.get(m)),
             'accounts': uzum if m == 'uzum' else ([other[m]] if m in other else []), 'direct_publish': m != 'uzum'}
            for m in ('uzum', 'wb', 'ozon')]


@router.get('/uzum-publishing')
def publishing_status(u=Depends(current)):
    permit(u)
    from .uzum_publishing import status
    return status(u['tenant_id'])


@router.post('/connections/{market}')
def connect(market: Market, data: Credentials, tasks: BackgroundTasks, u=Depends(current)):
    permit(u, ('owner',))
    cred = {'api_key': data.api_key.strip(), 'client_id': data.client_id.strip()}
    if market == 'ozon' and not cred['client_id']: raise HTTPException(422, 'Укажите Client ID Ozon.')
    seller.verify(market, cred)  # Read-only check; do not persist rejected credentials.
    cid = uuid.uuid4().hex
    name = data.name.strip() or {'uzum': 'Uzum', 'wb': 'Wildberries', 'ozon': 'Ozon'}[market]
    encrypted = cipher().encrypt((cred['api_key'] if market == 'uzum' else json.dumps(cred)).encode()).decode()
    with db() as c:
        # A new key must not silently redirect an in-flight submission to another seller.
        busy = c.execute("SELECT 1 FROM listing_drafts WHERE tenant_id=? AND market=? AND state NOT IN ('draft','rejected','created') LIMIT 1", (u['tenant_id'], market)).fetchone()
        if busy: raise HTTPException(409, 'Сначала проверьте статус отправленных товаров этого маркетплейса.')
        if market == 'uzum':
            c.execute('INSERT INTO connections(id,tenant_id,name,secret,next_run) VALUES(?,?,?,?,?)', (cid,u['tenant_id'],name,encrypted,time.time()+7200))
        else:
            c.execute('INSERT INTO marketplace_connections(tenant_id,market,id,name,secret) VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,market) DO UPDATE SET id=excluded.id,name=excluded.name,secret=excluded.secret',
                      (u['tenant_id'],market,cid,name,encrypted))
    if market == 'uzum':
        from .uzum import run_sync
        tasks.add_task(run_sync, cid)
    else:
        from .birla_marketplaces import enqueue
        enqueue(u['tenant_id'], market, cid)
    return {'id': cid, 'name': name}


@router.get('/categories/{market}')
def category_list(market: Market, q: str = Query('', max_length=120), u=Depends(current)):
    _, cred = credentials(u['tenant_id'], market)
    rows = seller.categories(market, cred, q.strip())
    return {'items': rows[:100], 'more': len(rows) > 100}


@router.get('/attributes/{market}')
def attribute_list(market: Literal['wb', 'ozon'], category_id: int = Query(gt=0), type_id: int = Query(default=0, ge=0), u=Depends(current)):
    _, cred = credentials(u['tenant_id'], market)
    return seller.attributes(market, cred, category_id, type_id)


@router.get('/card-benchmark')
def card_benchmark(product_id: str = Query(pattern=r'^[1-9]\d{0,11}$'), u=Depends(current)):
    from .card_benchmark import benchmark
    return benchmark(product_id)


@router.get('/uzum-schema')
def uzum_schema(category_id: int = Query(gt=0), u=Depends(current)):
    credentials(u['tenant_id'], 'uzum')
    from .uzum_listing_schema import schema
    return schema(u['tenant_id'], category_id)


@router.get('/dictionary')
def dictionary(category_id: int = Query(gt=0), type_id: int = Query(gt=0), attribute_id: int = Query(gt=0),
               q: str = Query('', max_length=100), after: int = Query(0, ge=0), u=Depends(current)):
    _, cred = credentials(u['tenant_id'], 'ozon')
    return seller.dictionary(cred, category_id, type_id, attribute_id, q.strip(), after)


@router.get('/dictionary/wb')
def wb_dictionary(category_id: int = Query(gt=0), attribute_id: int = Query(gt=0),
                  q: str = Query('', max_length=100), after: int = Query(0, ge=0), u=Depends(current)):
    _, cred = credentials(u['tenant_id'], 'wb')
    return seller.wb_dictionary(cred, category_id, attribute_id, q.strip(), after)


def public(row):
    return {'id': row['id'], 'state': row['state'], 'revision': row['revision'], 'updated': row['updated'],
            'message': row['message'], 'external_id': row['external_id'], 'product': json.loads(row['payload'])}


def get_draft(tenant, did):
    with db() as c:
        row = c.execute('SELECT * FROM listing_drafts WHERE tenant_id=? AND id=?', (tenant, did)).fetchone()
    if not row: raise HTTPException(404, 'Черновик не найден.')
    return row


@router.get('')
def drafts(u=Depends(current)):
    with db() as c:
        return [public(x) for x in c.execute('SELECT * FROM listing_drafts WHERE tenant_id=? ORDER BY updated DESC LIMIT 200', (u['tenant_id'],))]


def checked_product(p, tenant):
    d = p.model_dump()
    d['images'] = [x.strip() for x in d['images'] if x.strip()]
    d['attributes'] = {k: [{**v, 'value': v['value'].strip()} for v in vs if v['value'].strip() or v.get('dictionary_value_id')] for k, vs in d['attributes'].items()}
    if len(d['attributes']) > 200 or any(len(v) > 100 for v in d['attributes'].values()):
        raise HTTPException(422, 'Слишком много характеристик.')
    if any(len(url) > 2048 for url in d['images']): raise HTTPException(422, 'Ссылка на фото слишком длинная.')
    if not d['title']: raise HTTPException(422, 'Укажите название товара.')
    cid, _ = credentials(tenant, p.market, p.connection_id)
    d['connection_id'] = cid
    if p.market == 'uzum':
        d['currency'] = 'UZS'
        from .uzum_card import validate_text_limits
        validate_text_limits(d)
    elif len(p.description) > 10000 or len(p.description_uz) > 10000:
        raise HTTPException(422, 'Описание: не более 10 000 символов.')
    elif p.currency == 'UZS': raise HTTPException(422, 'Выберите валюту кабинета маркетплейса.')
    return d


@router.post('')
def create(p: Product, u=Depends(current)):
    permit(u)
    data = checked_product(p, u['tenant_id'])
    did = uuid.uuid4().hex
    with db() as c:
        c.execute("INSERT INTO listing_drafts(id,tenant_id,market,payload,state,revision,updated) VALUES(?,?,?,?,'draft',1,?)",
                  (did,u['tenant_id'],p.market,json.dumps(data,ensure_ascii=False),time.time()))
    return public(get_draft(u['tenant_id'], did))


@router.put('/{did}')
def save(did: str, p: Product, u=Depends(current)):
    permit(u)
    row = get_draft(u['tenant_id'], did)
    if row['market'] != p.market: raise HTTPException(409, 'Для другого маркетплейса создайте копию.')
    data = checked_product(p, u['tenant_id'])
    if row['external_id'] and row['market'] == 'uzum':
        old = json.loads(row['payload'])
        if data['uzum_shop_id'] != old['uzum_shop_id'] or data['category_id'] != old['category_id']:
            raise HTTPException(409, 'Магазин и категория созданной карточки не могут быть изменены.')
    with db() as c:
        n = c.execute("UPDATE listing_drafts SET payload=?,state='draft',message='',revision=revision+1,updated=? WHERE id=? AND tenant_id=? AND revision=? AND (state IN ('draft','rejected') OR (market='uzum' AND state='created'))",
                      (json.dumps(data,ensure_ascii=False),time.time(),did,u['tenant_id'],p.revision)).rowcount
    if not n: raise HTTPException(409, 'Черновик уже изменён или отправлен. Откройте его заново.')
    return public(get_draft(u['tenant_id'], did))


class Revision(BaseModel):
    revision: int = Field(ge=1)


@router.post('/{did}/validate')
def validate_draft(did: str, version: Revision, u=Depends(current)):
    permit(u)
    row = get_draft(u['tenant_id'], did)
    if row['revision'] != version.revision or row['state'] not in EDITABLE:
        raise HTTPException(409, 'Черновик изменён или уже отправлен. Откройте его заново.')
    p = json.loads(row['payload'])
    _, cred = credentials(u['tenant_id'], p['market'], p['connection_id'])
    if p['market'] != 'uzum':
        if not p['category_id'] or (p['market'] == 'ozon' and not p['type_id']):
            raise HTTPException(422, 'Выберите категорию товара.')
        seller.validate(p, seller.attributes(p['market'], cred, p['category_id'], p['type_id']))
    if p['market'] == 'uzum':
        missing = uzum_card_issues(p)
        return {'valid': not missing, 'issues': missing, 'revision': row['revision']}
    return {'valid': True, 'revision': row['revision']}


def update(did, tenant, state, message='', external_id=None):
    with db() as c:
        c.execute('UPDATE listing_drafts SET state=?,message=?,external_id=COALESCE(?,external_id),updated=?,revision=revision+1 WHERE id=? AND tenant_id=?',
                  (state,message,external_id,time.time(),did,tenant))


@router.post('/{did}/submit')
def submit(did: str, version: Revision, u=Depends(current)):
    permit(u)
    row = get_draft(u['tenant_id'], did)
    p = json.loads(row['payload'])
    if row['state'] not in EDITABLE and not (p['market'] == 'uzum' and row['state'] == 'created'): raise HTTPException(409, 'Товар уже отправлен. Проверьте статус.')
    if p['market'] == 'uzum':
        from .uzum_publishing import publish
        from .uzum_employee import SellerError
        try:
            return publish(did, version.revision, u['tenant_id'])
        except SellerError as e:
            raise HTTPException(422, str(e)) from None
    _, cred = credentials(u['tenant_id'], p['market'], p['connection_id'])
    attrs = seller.attributes(p['market'], cred, p['category_id'], p['type_id'])
    seller.validate(p, attrs)
    body = seller.payload(p, attrs)
    if seller.find_existing(p['market'], cred, p['offer_id']):
        raise HTTPException(409, 'Этот артикул уже есть в магазине. Укажите новый, чтобы не перезаписать товар.')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        duplicate = c.execute("SELECT 1 FROM listing_drafts WHERE tenant_id=? AND market=? AND id!=? AND json_extract(payload,'$.connection_id')=? AND json_extract(payload,'$.offer_id')=? AND state NOT IN ('draft','rejected')",
                              (u['tenant_id'],p['market'],did,p['connection_id'],p['offer_id'])).fetchone()
        if duplicate: raise HTTPException(409, 'Другой черновик с этим артикулом уже отправлен.')
        n = c.execute("UPDATE listing_drafts SET state='sending',updated=?,check_after=?,revision=revision+1 WHERE id=? AND tenant_id=? AND revision=? AND state IN ('draft','rejected')",
                      (time.time(),time.time()+60,did,u['tenant_id'],version.revision)).rowcount
        if not n: raise HTTPException(409, 'Черновик изменён или уже отправлен. Откройте его заново.')
    try:
        result = seller.request(p['market'], cred, 'POST', '/content/v2/cards/upload' if p['market'] == 'wb' else '/v3/product/import', body)
        task_id = str(result.get('result', {}).get('task_id') or '') if p['market'] == 'ozon' else ''
        if p['market'] == 'ozon' and not task_id:
            update(did,u['tenant_id'],'unknown','Ответ не содержит номер задания. Проверьте товар в кабинете; повторная отправка заблокирована.')
        else:
            with db() as c: c.execute('UPDATE listing_drafts SET task_id=? WHERE id=? AND tenant_id=?', (task_id,did,u['tenant_id']))
            update(did,u['tenant_id'],'processing','Карточка обрабатывается маркетплейсом.')
    except HTTPException as e:
        # A lost response/5xx can happen after acceptance. Never automatically retry a write.
        update(did,u['tenant_id'],'unknown' if e.status_code >= 500 else 'rejected',str(e.detail))
    return public(get_draft(u['tenant_id'], did))


@router.post('/{did}/check')
def check(did: str, u=Depends(current)):
    permit(u)
    return refresh_submission(did, u['tenant_id'])


def refresh_submission(did, tenant):
    row = get_draft(tenant, did)
    if row['market'] == 'uzum' and row['external_id']:
        from .uzum_publishing import verify
        return verify(did, tenant)
    if row['state'] in EDITABLE or row['state'] == 'created': return public(row)
    with db() as c:
        claimed = c.execute('UPDATE listing_drafts SET check_after=? WHERE id=? AND tenant_id=? AND check_after<=?',
                            (time.time()+180,did,tenant,time.time())).rowcount
    if not claimed: return public(row)
    try:
        return _check(did, {'tenant_id': tenant})
    finally:
        with db() as c: c.execute('UPDATE listing_drafts SET check_after=? WHERE id=? AND tenant_id=?', (time.time()+30,did,tenant))


def _check(did, u):
    row = get_draft(u['tenant_id'], did)
    if row['state'] in EDITABLE or row['state'] == 'created': return public(row)
    p = json.loads(row['payload'])
    if p['market'] == 'uzum':
        from .uzum_publishing import verify
        return verify(did, u['tenant_id'])
    _, cred = credentials(u['tenant_id'], p['market'], p['connection_id'])
    if p['market'] == 'ozon':
        if not row['task_id']:
            # An import whose response was lost needs a cabinet check; finding an offer alone
            # cannot establish whether its attributes/images were accepted.
            return public(row)
        result = seller.request('ozon', cred, 'POST', '/v1/product/import/info', {'task_id': int(row['task_id'])})
        item = next((x for x in result.get('result', {}).get('items', []) if x.get('offer_id') == p['offer_id']), None)
        if item:
            errors = [x for x in item.get('errors', []) if x.get('level') != 'warning']
            if errors or item.get('status') == 'failed':
                msg = '; '.join(str(x.get('description') or x.get('message') or x.get('code')) for x in errors)
                # Ozon may have created a product despite attribute errors: don't allow an implicit update.
                state = 'attention' if item.get('product_id') else 'rejected'
                update(did,u['tenant_id'],state,msg or 'Проверьте ошибки в кабинете Ozon.',str(item.get('product_id') or ''))
            elif item.get('status') == 'imported' and item.get('product_id'):
                update(did,u['tenant_id'],'created','Карточка создана. Модерация и готовность к продаже — в кабинете Ozon.',str(item['product_id']))
    elif p['market'] == 'wb':
        card = seller.find_existing('wb', cred, p['offer_id'])
        if card:
            nm = str(card['nmID'])
            if row['state'] == 'media_sent':
                if len(card.get('photos', [])) >= len(p['images']):
                    update(did,u['tenant_id'],'created','Карточка и фото добавлены. Модерация и остатки — в кабинете Wildberries.',nm)
                else:
                    update(did,u['tenant_id'],'media_sent','Карточка создана; фото ещё не подтверждены. Если ожидание затянулось, проверьте фото в кабинете.',nm)
            elif row['state'] == 'media_unknown':
                if len(card.get('photos', [])) >= len(p['images']): update(did,u['tenant_id'],'created','Карточка и фото добавлены.',nm)
            else:
                # Persist before the write: a process restart must not repeat media replacement.
                update(did,u['tenant_id'],'media_unknown','Карточка создана. Проверяем загрузку фото.',nm)
                try:
                    seller.request('wb',cred,'POST','/content/v3/media/save',{'nmId':int(nm),'data':p['images']})
                    update(did,u['tenant_id'],'media_sent','Карточка создана. Ожидаем подтверждения фото.',nm)
                except HTTPException as e:
                    update(did,u['tenant_id'],'media_unknown','Карточка создана, фото не подтверждены. ' + str(e.detail),nm)
        else:
            errors = seller.wb_errors(cred,p['offer_id'])
            if errors: update(did,u['tenant_id'],'rejected',errors)
    return public(get_draft(u['tenant_id'], did))


def worker(stop):
    """Resume accepted submissions after restarts, including deferred WB photo upload."""
    import logging
    while not stop.wait(30):
        with db() as c:
            rows = c.execute("SELECT id,tenant_id FROM listing_drafts WHERE state IN ('sending','processing','unknown','media_sent','media_unknown') AND check_after<=? ORDER BY check_after LIMIT 20", (time.time(),)).fetchall()
        for row in rows:
            if stop.is_set(): return
            try:
                refresh_submission(row['id'],row['tenant_id'])
            except HTTPException as e:
                with db() as c:
                    c.execute('UPDATE listing_drafts SET message=?,check_after=? WHERE id=? AND tenant_id=?',
                              (str(e.detail),time.time()+120,row['id'],row['tenant_id']))
            except Exception:
                # No response bodies, credentials or exception messages in background logs.
                logging.getLogger(__name__).error('Listing status check failed')
