"""WB/Ozon account analytics, isolated from Uzum's UZS accounting."""
import json
import time
import uuid
from datetime import timedelta
from .marketplace_report import market_today
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, ConfigDict
from .db import db
from .security import current, permit
from . import marketplace_data as source

router = APIRouter(prefix='/api/birla/marketplaces')
Market = Literal['wb', 'ozon']


def init():
    with db() as c:
        c.executescript('''
CREATE TABLE IF NOT EXISTS mp_accounts(connection_id TEXT PRIMARY KEY,enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS mp_jobs(
 tenant_id TEXT NOT NULL,connection_id TEXT NOT NULL,market TEXT NOT NULL,kind TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued',run_id TEXT NOT NULL,cursor TEXT NOT NULL DEFAULT '{}',
 start TEXT NOT NULL,end TEXT NOT NULL,next_run REAL NOT NULL DEFAULT 0,
 error TEXT NOT NULL DEFAULT '',last_success REAL,coverage_start TEXT,coverage_end TEXT,pages INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(connection_id,kind));
CREATE TABLE IF NOT EXISTS mp_records(
 tenant_id TEXT NOT NULL,connection_id TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,day TEXT NOT NULL,payload TEXT NOT NULL,
 PRIMARY KEY(connection_id,kind,id));
CREATE INDEX IF NOT EXISTS mp_record_dates ON mp_records(tenant_id,connection_id,kind,day);
CREATE TABLE IF NOT EXISTS mp_stage(
 run_id TEXT NOT NULL,id TEXT NOT NULL,day TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(run_id,id));
CREATE TABLE IF NOT EXISTS mp_pages(run_id TEXT NOT NULL,cursor TEXT NOT NULL,PRIMARY KEY(run_id,cursor));
CREATE TABLE IF NOT EXISTS mp_costs(
 tenant_id TEXT NOT NULL,connection_id TEXT NOT NULL,sku TEXT NOT NULL,currency TEXT NOT NULL,cost TEXT NOT NULL,
 PRIMARY KEY(connection_id,sku,currency));
''')
        c.execute("UPDATE mp_jobs SET state='queued' WHERE state='running'")


def enqueue(tenant, market, cid):
    today = market_today(market)
    end = today.isoformat()
    start = (today-timedelta(days=89)).isoformat()
    with db() as c:
        c.execute('INSERT OR IGNORE INTO mp_accounts(connection_id) VALUES(?)', (cid,))
        for kind in source.KINDS[market]:
            old = c.execute('SELECT * FROM mp_jobs WHERE connection_id=? AND kind=?', (cid,kind)).fetchone()
            if old and old['state'] in ('queued','running','waiting'): continue
            # Refresh the full 90 days, including cancellations and late financial adjustments.
            if old:
                c.execute('DELETE FROM mp_stage WHERE run_id=?', (old['run_id'],))
                c.execute('DELETE FROM mp_pages WHERE run_id=?', (old['run_id'],))
            c.execute('''INSERT INTO mp_jobs(tenant_id,connection_id,market,kind,run_id,start,end)
 VALUES(?,?,?,?,?,?,?) ON CONFLICT(connection_id,kind) DO UPDATE SET
 state='queued',run_id=excluded.run_id,cursor='{}',start=excluded.start,end=excluded.end,error='',pages=0,next_run=0''',
                      (tenant,cid,market,kind,uuid.uuid4().hex,start,end))


def process(job):
    from .birla_listings import credentials
    j = dict(job); now = time.time()
    with db() as c:
        n = c.execute("UPDATE mp_jobs SET state='running',next_run=? WHERE connection_id=? AND kind=? AND state IN ('queued','waiting') AND next_run<=?", (now+120,j['connection_id'],j['kind'],now)).rowcount
    if not n: return
    try:
        _, cred = credentials(j['tenant_id'], j['market'], j['connection_id'])
        rows, cursor = source.step(j['market'],j['kind'],cred,j['start'],j['end'],json.loads(j['cursor']))
        if j['pages'] >= 10000: raise source.ImportError('pagination')
        encoded = json.dumps(cursor, sort_keys=True) if cursor is not None else None
        with db() as c:
            if encoded and c.execute('SELECT 1 FROM mp_pages WHERE run_id=? AND cursor=?', (j['run_id'],encoded)).fetchone(): raise source.ImportError('pagination')
            # A removed/replaced account must not publish an in-flight page.
            if not c.execute('SELECT 1 FROM marketplace_connections WHERE tenant_id=? AND id=?', (j['tenant_id'],j['connection_id'])).fetchone(): return
            for r in rows:
                c.execute('INSERT INTO mp_stage VALUES(?,?,?,?) ON CONFLICT(run_id,id) DO UPDATE SET day=excluded.day,payload=excluded.payload',
                          (j['run_id'],r['id'],r['day'],json.dumps(r['payload'],ensure_ascii=False)))
            if encoded:
                c.execute('INSERT INTO mp_pages VALUES(?,?)', (j['run_id'],encoded))
                delay = 65 if j['market']=='wb' else 1
                c.execute("UPDATE mp_jobs SET state='queued',cursor=?,pages=pages+1,next_run=?,error='' WHERE connection_id=? AND kind=?", (encoded,now+delay,j['connection_id'],j['kind']))
            else:
                # Commit a complete dataset atomically. Failed pages never erase good data.
                c.execute("DELETE FROM mp_records WHERE connection_id=? AND kind=? AND (day='' OR day BETWEEN ? AND ?)", (j['connection_id'],j['kind'],j['start'],j['end']))
                c.execute('''INSERT INTO mp_records SELECT ?,?,?,id,day,payload FROM mp_stage WHERE run_id=?
 ON CONFLICT(connection_id,kind,id) DO UPDATE SET day=excluded.day,payload=excluded.payload''', (j['tenant_id'],j['connection_id'],j['kind'],j['run_id']))
                c.execute('DELETE FROM mp_stage WHERE run_id=?', (j['run_id'],))
                c.execute('DELETE FROM mp_pages WHERE run_id=?', (j['run_id'],))
                c.execute("UPDATE mp_jobs SET state='ready',last_success=?,next_run=?,coverage_start=?,coverage_end=?,error='',pages=pages+1 WHERE connection_id=? AND kind=?",
                          (now,now+1800,j['start'],j['end'],j['connection_id'],j['kind']))
    except Exception as e:
        err = e if isinstance(e, source.ImportError) else source.ImportError('schema')
        state = 'waiting' if err.code in ('rate_limit','unavailable') else 'error'
        with db() as c:
            c.execute('UPDATE mp_jobs SET state=?,error=?,next_run=? WHERE connection_id=? AND kind=?', (state,err.code,now+err.retry,j['connection_id'],j['kind']))


def worker(stop):
    while not stop.wait(2):
        try:
            with db() as c:
                accounts = [dict(r) for r in c.execute('''SELECT mc.* FROM marketplace_connections mc
 LEFT JOIN mp_accounts a ON a.connection_id=mc.id WHERE COALESCE(a.enabled,1)=1''')]
            for a in accounts:
                if stop.is_set(): return
                with db() as c:
                    jobs = c.execute('SELECT * FROM mp_jobs WHERE connection_id=?', (a['id'],)).fetchall()
                if not jobs or all(j['state'] in ('ready','error') and j['next_run']<=time.time() for j in jobs):
                    enqueue(a['tenant_id'],a['market'],a['id'])
                with db() as c:
                    j = c.execute("SELECT * FROM mp_jobs WHERE connection_id=? AND state IN ('queued','waiting') AND next_run<=? ORDER BY next_run,kind LIMIT 1", (a['id'],time.time())).fetchone()
                if j: process(j)
        except Exception:
            # Keep the independent importer alive; never log credentials/payloads.
            import logging
            logging.getLogger(__name__).warning('Marketplace scheduler iteration failed')


def connection(tenant, market):
    with db() as c:
        r = c.execute('SELECT id,name FROM marketplace_connections WHERE tenant_id=? AND market=?', (tenant,market)).fetchone()
    if not r: raise HTTPException(409, 'Подключите API-ключ этого магазина.')
    return dict(r)


def first_sync_progress(market, jobs, enabled):
    """Durable first-import progress; a page or a failed dataset is not completion."""
    by_kind = {j['kind']: j for j in jobs}
    kinds = source.KINDS[market]
    completed = sum(bool(by_kind.get(k, {}).get('last_success')) for k in kinds)
    if completed == len(kinds):
        return None
    pending = [by_kind[k] for k in kinds if k in by_kind and not by_kind[k]['last_success']]
    priority = {'running': 0, 'queued': 1, 'waiting': 2, 'error': 3}
    current_job = min(pending, key=lambda j: priority.get(j['state'], 4)) if pending else None
    state = current_job['state'] if current_job else 'queued'
    return {'state': state if enabled else 'paused', 'completed': completed, 'total': len(kinds),
            'kind': current_job['kind'] if current_job else None,
            'pages': current_job['pages'] if current_job else 0,
            'error': current_job['error'] if current_job else ''}


@router.get('')
def accounts(u=Depends(current)):
    with db() as c:
        result = []
        for market in source.KINDS:
            a = c.execute('''SELECT mc.id,mc.name,COALESCE(a.enabled,1) enabled FROM marketplace_connections mc
 LEFT JOIN mp_accounts a ON a.connection_id=mc.id WHERE mc.tenant_id=? AND mc.market=?''', (u['tenant_id'],market)).fetchone()
            jobs = [dict(r) for r in c.execute('SELECT kind,state,error,last_success,next_run,coverage_start,coverage_end,pages FROM mp_jobs WHERE tenant_id=? AND connection_id=?', (u['tenant_id'],a['id']))] if a else []
            result.append({'market':market,'account':dict(a) if a else None,'datasets':jobs,
                           'first_sync':first_sync_progress(market,jobs,a['enabled']) if a else None})
        return result


@router.post('/{market}/sync')
def sync(market: Market, u=Depends(current)):
    permit(u)
    a = connection(u['tenant_id'],market)
    with db() as c:
        enabled = c.execute('SELECT enabled FROM mp_accounts WHERE connection_id=?', (a['id'],)).fetchone()
    if enabled and not enabled[0]: raise HTTPException(409, 'Сначала включите синхронизацию.')
    enqueue(u['tenant_id'],market,a['id'])
    return {'queued':True}


class Enabled(BaseModel):
    enabled: bool


@router.patch('/{market}')
def enable(market: Market, data: Enabled, u=Depends(current)):
    permit(u, ('owner',))
    a = connection(u['tenant_id'],market)
    with db() as c:
        c.execute('INSERT INTO mp_accounts VALUES(?,?) ON CONFLICT(connection_id) DO UPDATE SET enabled=excluded.enabled', (a['id'],int(data.enabled)))
    if data.enabled: enqueue(u['tenant_id'],market,a['id'])
    return {'ok':True}


class Cost(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    sku: str = Field(min_length=1,max_length=200)
    currency: str = Field(pattern=r'^[A-Z]{3}$')
    cost: float = Field(ge=0,le=1e12)


@router.put('/{market}/cost')
def cost(market: Market, data: Cost, u=Depends(current)):
    permit(u)
    a = connection(u['tenant_id'],market)
    with db() as c:
        c.execute('INSERT INTO mp_costs VALUES(?,?,?,?,?) ON CONFLICT(connection_id,sku,currency) DO UPDATE SET cost=excluded.cost', (u['tenant_id'],a['id'],data.sku,data.currency,str(data.cost)))
    return {'ok':True}


@router.get('/{market}/report')
def report(market: Market, days: int = Query(30,ge=1,le=90), u=Depends(current)):
    a = connection(u['tenant_id'],market)
    with db() as c:
        rows = [dict(r) for r in c.execute('SELECT kind,id,day,payload FROM mp_records WHERE tenant_id=? AND connection_id=?', (u['tenant_id'],a['id']))]
        costs = {(r['sku'],r['currency']):source.amount(r['cost']) for r in c.execute('SELECT * FROM mp_costs WHERE tenant_id=? AND connection_id=?', (u['tenant_id'],a['id']))}
        jobs = {r['kind']: dict(r) for r in c.execute('SELECT kind,last_success,coverage_start,coverage_end FROM mp_jobs WHERE tenant_id=? AND connection_id=?', (u['tenant_id'],a['id']))}
    from .marketplace_report import build
    return build(market,rows,costs,jobs,days)
