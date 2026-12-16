"""Currency-separated operational analytics; settlements never masquerade as orders."""
from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo
import re
import json
from .marketplace_data import amount

ZERO = Decimal(0)

def currency(value):
    return value if isinstance(value,str) and re.fullmatch('[A-Z]{3}',value) else 'RUB'

def market_zone(market):
    return ZoneInfo("Europe/Moscow" if market == "wb" else "UTC")


def market_today(market):
    return datetime.now(market_zone(market)).date()


def build(market, rows, costs, jobs, days, today=None):
    today = today or market_today(market)
    end = today.isoformat(); start = (today-timedelta(days=days-1)).isoformat()
    raw = defaultdict(list)
    for r in rows: raw[r['kind']].append({**json.loads(r['payload']), '_id':r['id'], '_day':r['day']})
    available = lambda kind: bool(jobs.get(kind,{}).get('last_success'))
    catalog, stock, reserved = {}, defaultdict(int), defaultdict(int)
    owners, legacy_costs = defaultdict(set), defaultdict(set)
    stock_ready = available('products') and all(available(k) for k in (('stock_wb','stock_seller') if market=='wb' else ('stock',)))
    for p in raw['products']:
        sku = str(p.get('nmID') if market=='wb' else p.get('id'))
        if market=='ozon':
            if p.get('sku'): owners[str(p['sku'])].add(sku)
            for item in p.get('sources',[]):
                if item.get('sku'): owners[str(item['sku'])].add(sku)
        catalog[sku] = {'sku':sku,'title':p.get('title') or p.get('name') or p.get('vendorCode') or p.get('offer_id') or sku,
                        'article':p.get('vendorCode') or p.get('offer_id') or sku,'currency':currency(p.get('currency_code')),'stock':None}
        if market=='ozon': catalog[sku]['product_id'] = str(p.get('id'))
    # Only an unambiguous SKU can supply a historical cost. Never import
    # another product's canonical price, even if its ID matches a SKU.
    aliases = {alias: next(iter(ids)) for alias, ids in owners.items() if len(ids) == 1}
    for (alias, cur), cost in costs.items():
        if alias in aliases and alias not in catalog and cost is not None:
            legacy_costs[aliases[alias], cur].add(cost)
    if market=='wb':
        for kind in ('stock_wb','stock_seller'):
            for r in raw[kind]: stock[str(r['nmId'])] += int(r.get('quantity',0))
    else:
        for r in raw['stock']:
            stock[str(r['product_id'])] += sum(int(s['present']) for s in r['stocks'])
            reserved[str(r['product_id'])] += sum(int(s.get('reserved',0)) for s in r['stocks'])
    for p in catalog.values():
        p['reserved'] = reserved.get(p.get('product_id',p['sku']),0) if stock_ready and market=='ozon' else None
        if stock_ready: p['stock'] = stock.get(p.get('product_id',p['sku']),0)
    lines, returns = [], []
    if market=='wb':
        for o in raw['orders']:
            if start<=o['_day']<=end:
                lines.append({'id':o['srid'],'sku':str(o['nmId']),'day':o['_day'],'quantity':1,'price':amount(o.get('priceWithDisc')),
                              'currency':'RUB','status':'cancelled' if o.get('isCancel') else 'ordered','title':o.get('supplierArticle',''), 'type':'order'})
        for s in raw['sales']:
            if start<=s['_day']<=end:
                returned = str(s.get('saleID','')).startswith('R')
                row = {'id':s['saleID'],'sku':str(s['nmId']),'day':s['_day'],'quantity':1,'price':amount(s.get('priceWithDisc')),
                       'payout':amount(s.get('forPay')),'currency':'RUB','status':'returned' if returned else 'delivered',
                       'title':s.get('supplierArticle',''),'type':'sale','returned':returned}
                lines.append(row)
                if returned: returns.append(row)
    else:
        for kind in ('orders_fbo','orders_fbs'):
            for o in raw[kind]:
                if not start<=o['_day']<=end: continue
                financial = {str(p.get('product_id')):p for p in o.get('financial_data',{}).get('products',[])}
                for p in o.get('products',[]):
                    f = financial.get(str(p.get('sku')), {})
                    lines.append({'id':o['posting_number'],'sku':aliases.get(str(p['sku']),str(p['sku'])),'title':p.get('name',''), 'day':o['_day'],
                                  'quantity':int(p.get('quantity',0)), 'price':amount(p.get('price')),
                                  'currency':currency(p.get('currency_code') or f.get('currency_code')),
                                  'payout':amount(f.get('payout')),'status':o.get('status','unknown'),'type':'order'})
        for r in raw['returns']:
            if start<=r['_day']<=end:
                p=r.get('product',{}); visual=r.get('visual',{}).get('status',{})
                returns.append({'id':str(r.get('id')),'sku':aliases.get(str(p.get('sku','')),str(p.get('sku',''))),'title':p.get('name',''), 'day':r['_day'],
                                'quantity':int(p.get('quantity',1)),'currency':currency(p.get('price',{}).get('currency') if isinstance(p.get('price'),dict) else p.get('currency_code')),
                                'status':visual.get('display_name') or visual.get('sys_name') or 'returned'})
    products = {}
    def product(sku, cur, title=''):
        key=(sku,cur)
        if key not in products:
            p=catalog.get(sku,{'sku':sku,'title':title or sku,'article':sku,'stock':None,'reserved':None})
            cost = costs.get(key)
            if key not in costs and len(legacy_costs.get(key, ())) == 1:
                cost = next(iter(legacy_costs[key]))
            products[key]={**p,'currency':cur,'ordered':0,'sold':0,'returned':0,'revenue':ZERO,'payout':ZERO,'payout_known':True,'cost':cost,'profit':None,'abc':'C'}
        return products[key]
    for p in catalog.values(): product(p['sku'],p['currency'])
    trend=defaultdict(lambda:defaultdict(lambda:{'orders':0,'revenue':ZERO}))
    for line in lines:
        p=product(line['sku'],line['currency'],line['title']); qty=line['quantity']; cur=line['currency']
        if line['type']=='order' and line['status']!='cancelled': p['ordered']+=qty; trend[cur][line['day']]['orders']+=qty
        sale=(market=='wb' and line['type']=='sale') or (market=='ozon' and line['status']=='delivered')
        if sale:
            sign=-1 if line.get('returned') else 1
            if sign<0: p['returned']+=qty
            else: p['sold']+=qty
            for bucket in (p, trend[cur][line['day']]):
                if line['price'] is None:
                    bucket['revenue'] = None
                elif bucket['revenue'] is not None:
                    bucket['revenue'] += sign * qty * line['price']
            # A zero preliminary payout for a non-free sale is unknown, not zero profit.
            if line.get('payout') is None or (line['payout']==0 and line['price']!=0): p['payout_known']=False
            else: p['payout']+=sign*qty*line['payout']
    if market=='ozon':
        for r in returns: product(r['sku'],r['currency'],r['title'])['returned']+=r['quantity']
    summaries=[]
    currencies=sorted({p['currency'] for p in products.values()}|{l['currency'] for l in lines})
    operations_ready=all(available(k) for k in (('orders','sales') if market=='wb' else ('orders_fbo','orders_fbs')))
    for cur in currencies:
        ps=[p for p in products.values() if p['currency']==cur]
        complete = all(p['revenue'] is not None for p in ps)
        ranked=sorted(ps,key=lambda p:p['revenue'] or ZERO,reverse=True)
        total=sum((max(ZERO,p['revenue'] or ZERO) for p in ranked),ZERO); running=ZERO
        for p in ranked:
            p['abc']='A' if total and running/total<Decimal('.8') else 'B' if total and running/total<Decimal('.95') else 'C'
            if not complete: p['abc']='—'
            running+=max(ZERO,p['revenue'] or ZERO)
            if p['cost'] is not None and p['payout_known'] and not (market=='ozon' and p['returned']):
                p['profit']=p['payout']-p['cost']*(p['sold']-p['returned'])
            p['margin']=p['profit']/p['revenue']*100 if p['profit'] is not None and p['revenue'] is not None and p['revenue']>0 else None
            velocity=p['sold']/days
            p['stock_days']=round(p['stock']/velocity,1) if p['stock'] is not None and velocity>0 else None
            p['low_stock']=p['stock'] is not None and (p['stock']==0 or p['stock_days'] is not None and p['stock_days']<7)
        sold=[p for p in ps if p['sold'] or p['returned']]
        summaries.append({'currency':cur,'orders':sum(p['ordered'] for p in ps) if operations_ready else None,
                          'sold':sum(p['sold'] for p in ps) if operations_ready else None,
                          'returns':sum(p['returned'] for p in ps) if available('sales' if market=='wb' else 'returns') else None,
                          'revenue':sum((p['revenue'] for p in ps),ZERO) if operations_ready and complete else None,
                          'profit':sum((p['profit'] for p in sold),ZERO) if operations_ready and all(p['profit'] is not None for p in sold) else None,
                          'missing_costs':sum(p['cost'] is None for p in sold), 'low_stock':sum(p['low_stock'] for p in ps) if stock_ready else None,
                          'fees':sum((p['revenue']-p['payout'] for p in sold),ZERO) if operations_ready and complete and all(p['payout_known'] for p in sold) else None})
    for p in products.values():
        p['fees'] = p['revenue']-p['payout'] if p['payout_known'] and operations_ready and p['revenue'] is not None else None
        if not operations_ready:
            for key in ('ordered','sold','revenue','profit','margin'): p[key]=None
            p['abc']='—'
    finances=[]
    for r in raw['finance']:
        if not start<=r['_day']<=end: continue
        if market=='wb':
            # Show original DAILY reports; never combine weekly/daily or split a report across dates.
            finances.append({'id':str(r['reportId']),'day':r['_day'],'from':r.get('dateFrom','')[:10],
                             'currency':currency(r.get('currency')),'revenue':amount(r.get('retailAmountSum')),
                             'payout':amount(r.get('bankPaymentSum')),'logistics':amount(r.get('deliveryServiceSum')),
                             'storage':amount(r.get('paidStorageSum')),'kind':'report'})
        else:
            # Preserve the signed amounts of each expense. Do not sum seller_price,
            # sale_price and bonus as if they were independent cash receipts.
            def money_lines(obj,path):
                if isinstance(obj,dict):
                    if 'amount' in obj and 'currency' in obj:
                        n=amount(obj['amount'])
                        if n is not None: finances.append({'id':r['_id']+path,'day':r['_day'],'currency':currency(obj['currency']),'amount':n,'kind':path,'payout':None})
                    else:
                        for k,v in obj.items():
                            if k not in ('sale_price','commission_ratio'): money_lines(v,path+'.'+k)
                elif isinstance(obj,list):
                    for i,v in enumerate(obj): money_lines(v,path+f'[{i}]')
            money_lines(r, str(r.get('accrued_category','accrual')))
    def serial(value):
        if isinstance(value,Decimal): return float(value.quantize(Decimal('.01')))
        if isinstance(value,dict): return {k:serial(v) for k,v in value.items()}
        if isinstance(value,list): return [serial(v) for v in value]
        return value
    return serial({'start':start,'end':end,'timezone':market_zone(market).key, 'summaries':summaries,
                   'products':sorted(products.values(),key=lambda p:p['revenue'] or ZERO,reverse=True),
                   'orders':sorted([l for l in lines if l['type']=='order'],key=lambda l:l['day'],reverse=True),
                   'returns':sorted(returns,key=lambda r:r['day'],reverse=True),
                   'finance':sorted(finances,key=lambda r:r['day'],reverse=True),
                   'trend':{cur:[{'day':d,**v} for d,v in sorted(ds.items())] for cur,ds in trend.items()},
                   'available':operations_ready,'stock_available':stock_ready,'finance_available':available('finance')})
