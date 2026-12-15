"""Frozen pre-day forecasts and like-for-like actual order values.

Predictions can refresh before their target day, never during or after it.
Actuals remain live so later cancellations are reflected. Missing predictions are
never reconstructed using hindsight. All dates use Birla's Tashkent business day.
"""
import json
from collections import defaultdict
from datetime import date, timedelta
from .db import db


def sources(c, tenant, store):
    rows = c.execute("SELECT id FROM stores WHERE tenant_id=? AND (?='' OR id=?) UNION SELECT DISTINCT store_id FROM records WHERE tenant_id=? AND kind='order' AND (?='' OR store_id=?)",
                     (tenant,store,store,tenant,store,store)).fetchall()
    return sorted(x[0] for x in rows)


def save(tenant, store, points, as_of, generated_at):
    # Guard a request that started before midnight and finished after it.
    if generated_at[:10] != as_of: return
    with db() as c:
        connected = {r['id']: r['connection_id'] for r in c.execute('SELECT id,connection_id FROM stores WHERE tenant_id=?', (tenant,))}
        ids = json.dumps({sid: connected.get(sid) for sid in sources(c,tenant,store)})
        c.executemany("""INSERT INTO birla_forecast_history(tenant_id,store,day,generated_at,amount,units,low,high,store_ids)
          VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,store,day) DO UPDATE SET
          generated_at=excluded.generated_at,amount=excluded.amount,units=excluded.units,
          low=excluded.low,high=excluded.high,store_ids=excluded.store_ids
          WHERE excluded.generated_at>birla_forecast_history.generated_at AND birla_forecast_history.day>?""",
          [(tenant,store,p['day'],generated_at,p['value'],p['units'],p['low'],p['high'],ids,as_of)
           for p in points if p['day']>as_of])


def comparison(tenant, store, as_of, days=30):
    first=(date.fromisoformat(as_of)-timedelta(days=days)).isoformat()
    totals=defaultdict(lambda: {'amount':0,'units':0})
    with db() as c:
        saved={r['day']:dict(r) for r in c.execute('SELECT * FROM birla_forecast_history WHERE tenant_id=? AND store=? AND day>=? ORDER BY day', (tenant,store,first))}
        current_ids=sources(c,tenant,store)
        sync={r['id']:dict(r) for r in c.execute('SELECT s.id,s.connection_id,c.last_success FROM stores s LEFT JOIN connections c ON c.id=s.connection_id AND c.tenant_id=s.tenant_id WHERE s.tenant_id=?', (tenant,))}
        for r in c.execute("SELECT store_id,day,payload FROM records WHERE tenant_id=? AND kind='order' AND day>=? AND day<?", (tenant,first,as_of)):
            p=json.loads(r['payload'])
            try:
                units=max(0,int(p.get('ordered') or 0)-int(p.get('cancelled') or 0))
                amount=units*int(p.get('price') or 0)
            except (ValueError,TypeError): continue
            k=totals[(r['day'],r['store_id'])];k['units']+=units;k['amount']+=amount
    out=[]
    # Closed days remain visible even before tracking was enabled: actuals are
    # useful, but no comparison/accuracy is manufactured for missing forecasts.
    past=[(date.fromisoformat(first)+timedelta(days=i)).isoformat() for i in range(days)]
    for day in sorted(set(past)|set(saved)):
        snap=saved.get(day)
        source_map=json.loads(snap['store_ids']) if snap else {sid:sync.get(sid,{}).get('connection_id') for sid in current_ids}
        ids=list(source_map)
        closed=day<as_of
        # A removed/reconnected store cannot silently turn into zero sales.
        synced=all(not cid or (sid in sync and sync[sid]['connection_id']==cid and (sync[sid]['last_success'] or '')[:10]>day) for sid,cid in source_map.items())
        actual=sum(totals[(day,sid)]['amount'] for sid in ids) if closed and synced else None
        units=sum(totals[(day,sid)]['units'] for sid in ids) if closed and synced else None
        expected=snap['amount'] if snap else None
        diff=actual-expected if actual is not None and expected is not None else None
        status=('in_progress' if day==as_of else 'upcoming') if not closed else ('awaiting_sync' if actual is None else 'complete' if snap else 'no_forecast')
        out.append({'day':day,'expected':expected,'expected_units':snap['units'] if snap else None,
                    'actual':actual,'actual_units':units,'difference':diff,
                    'difference_pct':round(diff/expected*100,1) if diff is not None and expected else None,
                    'generated_at':snap['generated_at'] if snap else None,'status':status})
    complete=[r for r in out if r['status']=='complete']
    expected=sum(r['expected'] for r in complete)
    actual=sum(r['actual'] for r in complete)
    return {'rows':out,'days':len(complete),'expected':expected if complete else None,'actual':actual if complete else None,
            'difference':actual-expected if complete else None,
            'difference_pct':round((actual-expected)/expected*100,1) if complete and expected else None,
            'started_at':min((r['generated_at'] for r in saved.values()),default=None),'as_of':as_of}
