"""Tenant-owned stock reports, manual compensation register and review drafts.
No requests, claims or replies are sent to a marketplace by these routes.
"""
import json
import uuid
from collections import Counter
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from .analytics import stamp, today
from .birla_ops import _load, _n, _since, resolver
from .db import db
from .security import current, permit

router = APIRouter(prefix="/api/birla/tools")


def selected_store(tenant, shop):
    if not shop or shop == 'all':
        return ''
    with db() as c:
        row = c.execute('SELECT id FROM stores WHERE tenant_id=? AND (id=? OR name=?)', (tenant, shop, shop)).fetchone()
    return row['id'] if row else '__unknown_store__'


def audit(c, u, action):
    c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)", (u['tenant_id'], u['email'], action, stamp()))


def catalog(tenant, store=""):
    rows, names = _load(tenant, ['product', 'order'], store)
    with db() as c:
        costs = {r['sku']: r['cost'] for r in c.execute('SELECT sku,cost FROM costs WHERE tenant_id=?', (tenant,))}
    return rows, names, costs


def stock_report(tenant, days=30, store=""):
    rows, names, costs = catalog(tenant, store)
    units, revenue = Counter(), Counter()
    resolve = resolver(rows['product'])
    since, end = _since(days), today().isoformat()
    for o in rows['order']:
        if since <= (o.get('day') or '') <= end:
            qty = max(0, _n(o.get('sold')))
            sku = resolve(o)
            units[sku] += qty
            revenue[sku] += qty * max(0, _n(o.get('price')))
    products = sorted(rows['product'], key=lambda p: (-revenue[p.get('sku')], str(p.get('sku'))))
    total = sum(revenue[p.get('sku')] for p in products)
    running, result = 0, []
    for p in products:
        sku = p.get('sku')
        group = 'C' if not revenue[sku] else 'A' if running < total * .8 else 'B' if running < total * .95 else 'C'
        running += revenue[sku]
        stock = max(0, _n(p.get('stock'))) + max(0, _n(p.get('fbo')))
        if not stock:
            continue
        cost = costs.get(sku)
        if cost is None and p.get('purchase_price') is not None:
            cost = max(0, _n(p['purchase_price']))
        result.append({'sku': sku, 'title': p.get('title') or sku, 'variant': p.get('variant'),
                       'store_id': p.get('store_id'), 'store': names.get(p.get('store_id'), p.get('store_id')),
                       'stock': stock, 'sold': units[sku], 'sold_total': p.get('sold_total'),
                       'revenue': revenue[sku], 'group': group, 'cost': cost,
                       'capital': None if cost is None else stock * cost,
                       'storage': p.get('paid_amount'), 'observed_at': p.get('observed_at')})
    result.sort(key=lambda r: (r['sold'] != 0, -(r['capital'] or 0), r['title']))
    return {'rows': result, 'since': since, 'to': end, 'days': days,
            'stores': [{'id': k, 'name': v} for k, v in names.items()],
            'orders_from': min((o.get('day') for o in rows['order'] if o.get('day')), default=None),
            'generated_at': stamp()}


@router.get('/dead-stock')
def dead_stock(days: int = 30, shop: str = '', u=Depends(current)):
    store = selected_store(u['tenant_id'], shop)
    if days not in (30, 60, 90) or len(store) > 100:
        raise HTTPException(422, 'Выберите период 30, 60 или 90 дней.')
    return stock_report(u['tenant_id'], days, store)


def losses_data(tenant, store=''):
    rows, names, _ = catalog(tenant, store)
    with db() as c:
        claims = [dict(r) for r in c.execute('SELECT * FROM birla_claims WHERE tenant_id=? AND (?=\'\' OR store_id=?) ORDER BY created_at DESC', (tenant, store, store))]
    claims = [{**json.loads(r['payload']), 'id': r['id'], 'sku': r['sku'], 'store_id': r['store_id'],
               'created_at': r['created_at'], 'updated_at': r['updated_at']} for r in claims]
    by_sku = {c['sku']: c['id'] for c in claims}
    items = []
    for p in rows['product']:
        missing, damaged = max(0, _n(p.get('missing'))), max(0, _n(p.get('defected')))
        if not missing + damaged:
            continue
        price = max(0, _n(p.get('price')))
        items.append({'sku': p['sku'], 'store_id': p.get('store_id') or '',
                      'store': names.get(p.get('store_id'), p.get('store_id')), 'title': p.get('title') or p['sku'],
                      'barcode': p.get('barcode') or '', 'missing': missing, 'damaged': damaged,
                      'price': price, 'estimate': (missing + damaged) * price, 'claim_id': by_sku.get(p['sku']),
                      'observed_at': p.get('observed_at')})
    items.sort(key=lambda r: -r['estimate'])
    return {'items': items, 'claims': claims, 'ready': any(p.get('missing') is not None or p.get('defected') is not None for p in rows['product']),
            'stores': [{'id': k, 'name': v} for k, v in names.items()], 'generated_at': stamp()}


@router.get('/losses')
def losses(shop: str = '', u=Depends(current)):
    store = selected_store(u['tenant_id'], shop)
    return losses_data(u['tenant_id'], store)


class ClaimCreate(BaseModel):
    skus: list[str] = Field(min_length=1, max_length=100)


@router.post('/claims')
def create_claims(a: ClaimCreate, u=Depends(current)):
    permit(u)
    available = {r['sku']: r for r in losses_data(u['tenant_id'])['items']}
    if any(s not in available for s in a.skus):
        raise HTTPException(422, 'Остатки изменились. Обновите список и выберите товары ещё раз.')
    created = 0
    with db() as c:
        for sku in dict.fromkeys(a.skus):
            row = available[sku]
            payload = {k: row[k] for k in ('title', 'store', 'barcode', 'missing', 'damaged', 'price', 'estimate')}
            payload.update(requested=row['estimate'], paid=0, status='draft', reference='', note='')
            created += c.execute('INSERT OR IGNORE INTO birla_claims VALUES(?,?,?,?,?,?,?)',
                                 (str(uuid.uuid4()), u['tenant_id'], sku, row['store_id'], json.dumps(payload, ensure_ascii=False), stamp(), stamp())).rowcount
        audit(c, u, 'claims.drafts.created')
    return {'created': created}


class ClaimUpdate(BaseModel):
    requested: int = Field(ge=0, le=10**13)
    paid: int = Field(ge=0, le=10**13)
    status: Literal['draft', 'submitted', 'partial', 'paid', 'rejected']
    reference: str = Field(default='', max_length=200)
    note: str = Field(default='', max_length=2000)

    @model_validator(mode='after')
    def consistent(self):
        if self.paid > self.requested:
            raise ValueError('Выплата не может превышать сумму запроса.')
        if self.status == 'paid' and (self.requested == 0 or self.paid != self.requested):
            raise ValueError('Укажите полную сумму выплаты.')
        if self.status == 'partial' and not 0 < self.paid < self.requested:
            raise ValueError('Укажите частичную выплату.')
        if self.status in ('draft', 'submitted', 'rejected') and self.paid:
            raise ValueError('Выберите статус частичной или полной выплаты.')
        return self


@router.patch('/claims/{cid}')
def update_claim(cid: str, a: ClaimUpdate, u=Depends(current)):
    permit(u)
    with db() as c:
        row = c.execute('SELECT payload FROM birla_claims WHERE tenant_id=? AND id=?', (u['tenant_id'], cid)).fetchone()
        if not row:
            raise HTTPException(404, 'Запрос не найден.')
        payload = json.loads(row['payload']) | a.model_dump()
        c.execute('UPDATE birla_claims SET payload=?,updated_at=? WHERE tenant_id=? AND id=?', (json.dumps(payload, ensure_ascii=False), stamp(), u['tenant_id'], cid))
        audit(c, u, 'claim.updated')
    return {'ok': True}


DEFAULT_TEMPLATES = {
    'ru': {'5': 'Благодарим за отзыв! Рады, что покупка вам понравилась.',
           '4': 'Спасибо за оценку. Будем рады узнать, что можно сделать лучше.',
           '3': 'Спасибо за обратную связь. Расскажите, пожалуйста, что не оправдало ожиданий.',
           'low': 'Сожалеем, что вы столкнулись с проблемой. Пожалуйста, напишите нам в чате магазина, чтобы мы помогли.'},
    'uz': {'5': 'Fikringiz uchun rahmat! Xaridingiz sizga yoqqanidan xursandmiz.',
           '4': 'Bahoingiz uchun rahmat. Xizmatimizni qanday yaxshilash mumkinligini yozib qoldiring.',
           '3': 'Fikringiz biz uchun muhim. Nima kutilganidek bo‘lmaganini ayta olasizmi?',
           'low': 'Muammoga duch kelganingizdan afsusdamiz. Yordam berishimiz uchun do‘kon chatiga yozing.'},
}


def review_settings(tenant):
    with db() as c:
        row = c.execute('SELECT payload FROM birla_review_settings WHERE tenant_id=?', (tenant,)).fetchone()
    return json.loads(row['payload']) if row else {'templates': DEFAULT_TEMPLATES, 'language': 'ru', 'include_low': False}


@router.get('/review-settings')
def get_review_settings(u=Depends(current)):
    return review_settings(u['tenant_id']) | {'posting_available': False, 'source': 'manual'}


class ReviewSettings(BaseModel):
    templates: dict[str, dict[str, str]]
    language: Literal['ru', 'uz'] = 'ru'
    include_low: bool = False

    @model_validator(mode='after')
    def valid_templates(self):
        if set(self.templates) != {'ru', 'uz'}:
            raise ValueError('Нужны шаблоны на русском и узбекском.')
        for lang in self.templates.values():
            if set(lang) != {'5', '4', '3', 'low'} or any(not v.strip() or len(v) > 3000 for v in lang.values()):
                raise ValueError('Заполните все шаблоны, до 3000 символов каждый.')
        return self


@router.put('/review-settings')
def save_review_settings(a: ReviewSettings, u=Depends(current)):
    permit(u)
    with db() as c:
        c.execute('INSERT INTO birla_review_settings VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at', (u['tenant_id'], json.dumps(a.model_dump(), ensure_ascii=False), stamp()))
        audit(c, u, 'review.templates.saved')
    return {'ok': True}


@router.post('/review-drafts')
def generate_review_drafts(u=Depends(current)):
    permit(u)
    settings = review_settings(u['tenant_id'])
    made = 0
    with db() as c:
        for r in c.execute("SELECT id,rating FROM reviews WHERE tenant_id=? AND state='new' AND draft=''", (u['tenant_id'],)).fetchall():
            rating = r['rating']
            if not rating or rating < 1 or rating > 5 or (rating <= 3 and not settings['include_low']):
                continue
            key = str(rating) if rating >= 3 else 'low'
            c.execute("UPDATE reviews SET draft=?,state='draft' WHERE tenant_id=? AND id=?", (settings['templates'][settings['language']][key], u['tenant_id'], r['id']))
            made += 1
        audit(c, u, 'review.drafts.generated')
    return {'created': made, 'sent': 0}
