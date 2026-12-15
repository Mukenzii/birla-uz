"""Growth research from observed public cards and tenant-owned planning records.
No external advertising, repricing, messages or marketplace mutations occur here.
"""
import json
import math
import statistics
import uuid
import time
from functools import lru_cache
from . import db as database
from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Literal

from .features import require_workspace
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, model_validator

from .analytics import stamp, today
from .birla_ops import _n, _since, resolver
from .birla_tools import audit, catalog, selected_store
from .db import db
from .security import current, permit

router = APIRouter(prefix='/api/birla/growth')


def public_cards(query="", category=""):
    clause, params = "", []
    if category:
        clause += " AND COALESCE(category_path,category)=?"
        params.append(category)
    if query.strip() and query.isascii():
        for term in query.strip().split():
            clause += " AND instr(lower(title),lower(?))>0"
            params.append(term)
    with db() as c:
        return [dict(r) for r in c.execute("SELECT * FROM pub_products WHERE status='ok' AND COALESCE(archived,0)=0"+clause, params)]


def median(xs):
    xs = [x for x in xs if x is not None]
    return round(statistics.median(xs)) if xs else None


def report(columns, rows, note):
    return {'columns': [{'key': k, 'label': label} for k, label in columns], 'rows': rows,
            'note': note, 'generated_at': stamp()}


def words(s):
    import re
    return set(re.findall(r"[^\W_]{3,}", (s or '').lower())) - {'для', 'или', 'the', 'with', 'and', 'uchun'}


def research(kind, query='', category='', page=0):
    result = _research_cached(str(database.DB), int(time.time() // 120), kind, query, category)
    return result | {'rows': result['rows'][page*20:page*20+20], 'total': len(result['rows']), 'page': page}


@lru_cache(maxsize=2)
def _research_cached(database_path, window, kind, query, category):
    cards = public_cards(query, category)
    with db() as c:
        categories = [r[0] for r in c.execute("SELECT DISTINCT COALESCE(category_path,category) cat FROM pub_products WHERE status='ok' AND COALESCE(archived,0)=0 AND cat IS NOT NULL ORDER BY cat")]
    if category:
        cards = [p for p in cards if (p['category_path'] or p['category']) == category]
    query_words = words(query)
    if query.strip():
        cards = [p for p in cards if query.lower() in (p['title'] or '').lower() or (query_words and query_words <= words(p['title']))]
    base_note = 'Только собранные публичные карточки. Отзывы — сигнал интереса, не продажи. Это не позиции в поиске Uzum.'
    if kind == 'niches':
        groups = defaultdict(list)
        for p in cards:
            groups[p['category_path'] or p['category'] or 'Без категории'].append(p)
        rows = []
        for name, group in groups.items():
            reviews = sum(p['reviews'] or 0 for p in group)
            by_shop = Counter()
            for p in group:
                by_shop[p['shop_slug']] += p['reviews'] or 0
            rows.append({'id': name, 'title': name, 'products': len(group), 'shops': len(by_shop),
                         'price': median([p['min_price'] for p in group]), 'reviews': reviews,
                         'concentration': round(max(by_shop.values(), default=0) / reviews * 100, 1) if reviews else None,
                         'interest': round(reviews / len(group), 1)})
        rows.sort(key=lambda r: -r['interest'])
        out = report([('title','Ниша'),('products','Товары'),('shops','Магазины'),('price','Медианная цена, сум'),('interest','Отзывы на товар'),('concentration','Доля лидера по отзывам, %')], rows, base_note)
    elif kind == 'partners':
        groups = defaultdict(list)
        for p in cards:
            if p['shop_slug']: groups[p['shop_slug']].append(p)
        rows=[]
        for slug, group in groups.items():
            rows.append({'id':slug,'title':group[0]['shop_title'] or slug,'products':len(group),
                         'reviews':sum(p['reviews'] or 0 for p in group),'price':median([p['min_price'] for p in group]),
                         'detail':'Идеи для обсуждения: совместная закупка, набор взаимодополняющих товаров, обмен опытом логистики. Соответствие оцените по ассортименту; готовность магазина к сотрудничеству неизвестна.'})
        rows.sort(key=lambda r:-r['reviews'])
        out=report([('title','Магазин'),('products','Товаров в выборке'),('reviews','Отзывы'),('price','Медианная цена, сум')],rows,base_note+' Магазины из выбранной ниши — кандидаты для самостоятельной проверки, не подтверждённые партнёры.')
    elif kind == 'hits':
        ids = {p['id']: p for p in cards}
        with db() as c:
            observations = [dict(r) for r in c.execute("SELECT product_id,observed_at,source,reviews,sell_price FROM pub_product_obs WHERE observed_at>=? AND reviews IS NOT NULL ORDER BY observed_at", (_since(30),))]
        histories = defaultdict(list)
        for o in observations:
            if o['product_id'] in ids:
                histories[(o['product_id'], o['source'])].append(o)
        best = {}
        for (pid, source), hist in histories.items():
            if len(hist) < 2:
                continue
            first, last = hist[0], hist[-1]
            span = (date.fromisoformat(last['observed_at'][:10]) - date.fromisoformat(first['observed_at'][:10])).days
            if span < 1 or last['reviews'] < first['reviews']:
                continue
            p = ids[pid]
            delta = last['reviews'] - first['reviews']
            row = {'id': pid, 'title': p['title'], 'shop': p['shop_title'], 'price': p['min_price'],
                   'growth': delta, 'days': span, 'daily': round(delta / span, 2), 'observed': last['observed_at'][:10],
                   'detail': f"{first['observed_at'][:10]} → {last['observed_at'][:10]}: {first['reviews']} → {last['reviews']} отзывов. Источник: {'витрина магазина' if source == 'shop_listing' else 'карточка товара'}."}
            if pid not in best or span > best[pid]['days']:
                best[pid] = row
        rows = sorted(best.values(), key=lambda r: -r['daily'])
        out = report([('title','Товар'),('shop','Магазин'),('price','Цена, сум'),('growth','Новых отзывов'),('days','Дней наблюдения'),('daily','Отзывов в день')], rows, base_note + ' Для роста нужны два наблюдения одного источника за разные дни.')
    elif kind == 'keywords':
        counts = Counter()
        for p in cards:
            counts.update(words(p['title']) - query_words)
        rows = [{'id': word, 'title': word, 'cards': n, 'share': round(n / len(cards) * 100, 1)} for word, n in counts.most_common(200)]
        out = report([('title','Слово в названиях'),('cards','Карточек'),('share','Доля выборки, %')], rows, base_note + ' Частота слов в карточках не равна частоте поисковых запросов.')
    else:
        prices = [p['min_price'] for p in cards if p['min_price'] is not None]
        mid = median(prices)
        rows = [{'id': p['id'], 'title': p['title'], 'shop': p['shop_title'], 'price': p['min_price'],
                 'delta': round((p['min_price'] / mid - 1)*100, 1) if mid and p['min_price'] is not None else None,
                 'discount': round((1-p['min_price']/p['full_price'])*100, 1) if p['full_price'] and p['min_price'] is not None else None,
                 'reviews': p['reviews'], 'rating': p['rating'], 'observed': (p['observed_at'] or '')[:10],
                 'detail': f"Категория: {p['category_path'] or p['category'] or '—'}. Остаток: {p['available'] if p['available'] is not None else 'неизвестен'}."}
                for p in sorted(cards, key=lambda p: -(p['reviews'] or 0))]
        out = report([('title','Товар'),('shop','Магазин'),('price','Цена, сум'),('delta','К медиане выборки, %'),('discount','Скидка, %'),('reviews','Отзывы'),('rating','Оценка'),('observed','Обновлено')], rows, base_note)
    out['categories'] = categories
    out['observed_at'] = max((p['observed_at'] or '' for p in cards), default='')
    return out


@router.get('/research/{kind}')
def get_research(kind: Literal['niches','hits','keywords','pricing','partners'], q: str = Query('', max_length=100), category: str = Query('', max_length=500), page: int = Query(0,ge=0,le=100000), u=Depends(current)):
    return research(kind, q, category, page)


def own_report(tenant, kind, store='', lead=7, cover=30, query=''):
    data, names, costs = catalog(tenant, store)
    products = data['product']
    sales = Counter()
    resolve = resolver(products)
    for o in data['order']:
        if _since(30) <= (o.get('day') or '') <= today().isoformat():
            sales[resolve(o)] += max(0, _n(o.get('sold')))
    rows = []
    for p in products:
        sku = p['sku']
        cost = costs.get(sku, p.get('purchase_price'))
        stock = max(0,_n(p.get('stock'))) + max(0,_n(p.get('fbo')))
        row = {'id': sku, 'title': p.get('title') or sku, 'store': names.get(p.get('store_id'),''), 'cost': cost}
        if kind in ('supply','signals'):
            daily = sales[sku]/30
            quantity = max(0, math.ceil(daily*(lead+cover)-stock))
            row.update(stock=stock, sold=sales[sku], days=round(stock/daily,1) if daily else None,
                       qty=quantity, budget=quantity*cost if cost is not None else None)
            reasons = []
            if daily and stock/daily <= lead: reasons.append('Закажите сейчас: остатка не хватит до поставки')
            elif quantity: reasons.append('Пополните запас на выбранный период')
            if stock and not sales[sku]: reasons.append('Нет выкупов за 30 дней: проверьте цену и спрос')
            if cost is None: reasons.append('Укажите себестоимость')
            if _n(p.get('paid_amount')) > 0: reasons.append('Проверьте платное хранение')
            if _n(p.get('missing')) + _n(p.get('defected')): reasons.append('Проверьте потери и компенсацию')
            row['detail'] = '; '.join(reasons) or 'Действий не требуется'
            row['priority'] = 1 if daily and stock/daily <= lead else 2 if quantity else 3
            if kind == 'signals' and not reasons: continue
        else:
            title = p.get('title') or ''
            checks = []
            if len(title.strip()) < 20: checks.append('Уточните название: тип товара и важные характеристики')
            if len(title) > 200: checks.append('Сократите повторяющиеся слова в названии')
            if not (p.get('photo') or p.get('image') or p.get('image_url')): checks.append('Проверьте главное фото: в загруженных данных его нет')
            if _n(p.get('price')) <= 0: checks.append('Укажите цену')
            missing = words(query) - words(title)
            if missing: checks.append('Проверьте уместность ключевых слов: ' + ', '.join(sorted(missing)))
            if not stock: checks.append('Нет доступного остатка')
            row.update(price=p.get('price'), stock=stock, issues=len(checks), detail='; '.join(checks) or 'Базовые проверки пройдены', suggestion=title)
        rows.append(row)
    if kind in ('supply','signals'):
        rows.sort(key=lambda r:(r['priority'], -r['qty'], r['title']))
        cols=[('title','Товар'),('store','Магазин'),('stock','Остаток'),('sold','Выкуплено за 30 дней'),('days','Запаса, дней'),('qty','Заказать, шт.'),('budget','Бюджет, сум')]
        note='Расчёт: выкупы за 30 дней ÷ 30 × (срок доставки + запас в днях) − остаток. Поставки в пути не вычтены. Проверьте полноту истории перед закупкой.'
    else:
        rows.sort(key=lambda r:-r['issues'])
        cols=[('title','Товар'),('store','Магазин'),('price','Цена, сум'),('stock','Остаток'),('issues','Проверить'),('detail','Рекомендации')]
        note='Проверка загруженных данных по понятным правилам. Изменения карточек сохраняйте в кабинете Uzum. Отсутствующее поле может означать неполную синхронизацию.'
    return report(cols,rows,note)


@router.get('/own/{kind}')
def own(kind: Literal['supply','signals','audit'], shop: str = '', lead: int = Query(7,ge=0,le=180), cover: int = Query(30,ge=1,le=365), q: str = Query('',max_length=100), u=Depends(current)):
    return own_report(u['tenant_id'],kind,selected_store(u['tenant_id'],shop),lead,cover,q)


Kind = Literal['task','campaign','promotion','cooperation','payout','supply','favorite','comparison']


class Entry(BaseModel):
    kind: Kind
    title: str = Field(min_length=1,max_length=300)
    status: Literal['planned','active','done','cancelled'] = 'planned'
    start: date | None = None
    end: date | None = None
    note: str = Field(default='',max_length=5000)
    fields: dict[str, str | int | float] = Field(default_factory=dict,max_length=30)

    @model_validator(mode='after')
    def validate_entry(self):
        if not self.title.strip(): raise ValueError('Укажите название.')
        if self.start and self.end and self.end < self.start: raise ValueError('Конец периода раньше начала.')
        allowed = {
            'task': {'sku','owner','priority'}, 'campaign': {'channel','impressions','clicks','orders','spend','revenue'},
            'promotion': {'sku','regular_price','sale_price','cost','fee_percent','logistics','units'},
            'cooperation': {'partner','contact','units','unit_price','unit_cost','shipping','share_percent'},
            'payout': {'amount','received','reference'}, 'supply': {'sku','qty','unit_cost','supplier'},
            'favorite': {'ref','type'}, 'comparison': {'a','b'},
        }[self.kind]
        texts={'sku','owner','priority','channel','partner','contact','reference','supplier','ref','type','a','b'}
        for key,value in self.fields.items():
            if key not in allowed: raise ValueError('Неизвестное поле.')
            if key in texts:
                if not isinstance(value,str) or len(value)>500: raise ValueError('Неверное текстовое поле.')
            elif not isinstance(value,(int,float)) or isinstance(value,bool) or not math.isfinite(value) or not 0<=value<=10**13:
                raise ValueError('Укажите неотрицательное число.')
            elif key.endswith('percent') and value>100: raise ValueError('Процент должен быть от 0 до 100.')
            elif key in {'impressions','clicks','orders','units','qty'} and value != int(value): raise ValueError('Укажите целое количество.')
        f=self.fields
        if self.kind=='campaign' and f.get('clicks',0)>f.get('impressions',0): raise ValueError('Кликов больше показов.')
        if self.kind=='promotion' and f.get('sale_price',0)>f.get('regular_price',0): raise ValueError('Цена акции выше обычной.')
        if self.kind=='payout' and f.get('received',0)>f.get('amount',0): raise ValueError('Получено больше ожидаемой выплаты.')
        return self


def economics(kind,f):
    def n(k): return float(f.get(k,0))
    if kind=='campaign':
        return {'CTR, %': round(n('clicks')/n('impressions')*100,2) if n('impressions') else None,
                'Цена клика, сум': round(n('spend')/n('clicks'),2) if n('clicks') else None,
                'Цена заказа, сум': round(n('spend')/n('orders'),2) if n('orders') else None,
                'ROAS': round(n('revenue')/n('spend'),2) if n('spend') else None,
                'Доля рекламы в выручке, %': round(n('spend')/n('revenue')*100,2) if n('revenue') else None}
    if kind=='promotion':
        margin=n('sale_price')*(1-n('fee_percent')/100)-n('cost')-n('logistics')
        return {'Скидка, %': round((1-n('sale_price')/n('regular_price'))*100,1) if n('regular_price') else None,
                'Маржа на единицу до налогов, сум': round(margin), 'Маржа на план, сум': round(margin*n('units'))}
    if kind=='cooperation':
        profit=(n('unit_price')-n('unit_cost'))*n('units')-n('shipping')
        return {'Выручка, сум':round(n('unit_price')*n('units')), 'Маржа до налогов, сум':round(profit),
                'Доля партнёра, сум':round(profit*n('share_percent')/100), 'Ваша доля, сум':round(profit*(1-n('share_percent')/100))}
    if kind=='payout': return {'Осталось получить, сум':round(n('amount')-n('received'))}
    if kind=='supply': return {'Бюджет закупки, сум':round(n('qty')*n('unit_cost'))}
    return {}


def entries(tenant,kind):
    with db() as c:
        rows=[dict(r) for r in c.execute('SELECT * FROM birla_workspace WHERE tenant_id=? AND kind=? ORDER BY updated_at DESC',(tenant,kind))]
    out=[]
    for row in rows:
        payload=json.loads(row['payload'])
        out.append(payload | {'id':row['id'],'created_at':row['created_at'],'updated_at':row['updated_at'], 'metrics':economics(kind,payload.get('fields',{}))})
    return out


@router.get('/entries/{kind}')
def list_entries(kind: Kind,u=Depends(current)):
    require_workspace(kind)
    return {'rows':entries(u['tenant_id'],kind)}


@router.post('/entries')
def create_entry(a:Entry,u=Depends(current)):
    permit(u)
    require_workspace(a.kind)
    identity=str(uuid.uuid4())
    payload=a.model_dump(mode='json')
    if a.kind=='comparison':
        from .birla_market import compare_data
        if not a.fields.get('a') or not a.fields.get('b'): raise HTTPException(422,'Выберите два товара.')
        payload['snapshot']=compare_data(a.fields['a'],a.fields['b'])
    with db() as c:
        c.execute('INSERT INTO birla_workspace VALUES(?,?,?,?,?,?,?)',(identity,u['tenant_id'],a.kind,json.dumps(payload,ensure_ascii=False),stamp(),stamp(),u['email']))
        audit(c,u,'growth.'+a.kind+'.created')
    return {'id':identity}


@router.put('/entries/{identity}')
def update_entry(identity:str,a:Entry,u=Depends(current)):
    permit(u)
    require_workspace(a.kind)
    with db() as c:
        old=c.execute('SELECT payload FROM birla_workspace WHERE tenant_id=? AND id=? AND kind=?',(u['tenant_id'],identity,a.kind)).fetchone()
        if not old: raise HTTPException(404,'Запись не найдена.')
        payload=a.model_dump(mode='json')
        previous=json.loads(old['payload'])
        if a.kind=='comparison':
            payload['fields']=previous['fields']
            payload['snapshot']=previous.get('snapshot')
        c.execute('UPDATE birla_workspace SET payload=?,updated_at=? WHERE tenant_id=? AND id=?',(json.dumps(payload,ensure_ascii=False),stamp(),u['tenant_id'],identity))
        audit(c,u,'growth.'+a.kind+'.updated')
    return {'ok':True}


@router.delete('/entries/{identity}')
def delete_entry(identity:str,u=Depends(current)):
    permit(u)
    with db() as c:
        row=c.execute('SELECT kind FROM birla_workspace WHERE tenant_id=? AND id=?',(u['tenant_id'],identity)).fetchone()
        if row: require_workspace(row['kind'])
        if not c.execute('DELETE FROM birla_workspace WHERE tenant_id=? AND id=?',(u['tenant_id'],identity)).rowcount: raise HTTPException(404,'Запись не найдена.')
        audit(c,u,'growth.entry.deleted')
    return {'ok':True}


@router.get('/cost-history')
def cost_history(shop:str='',u=Depends(current)):
    data,_,_=catalog(u['tenant_id'],selected_store(u['tenant_id'],shop))
    titles={p['sku']:p.get('title') or p['sku'] for p in data['product']}
    with db() as c:
        rows=[dict(r) for r in c.execute('SELECT id,sku,before_cost,after_cost,at FROM birla_cost_history WHERE tenant_id=? ORDER BY id DESC',(u['tenant_id'],)) if r['sku'] in titles]
    for r in rows: r['title']=titles[r['sku']]
    return report([('title','Товар'),('sku','SKU'),('before_cost','Было, сум'),('after_cost','Стало, сум'),('at','Изменено')],rows,'История ведётся с включения функции. Изменение себестоимости учитывается в новых расчётах Birla.')
