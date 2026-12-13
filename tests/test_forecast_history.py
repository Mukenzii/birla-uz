import json
from datetime import date, timedelta
from fastapi.testclient import TestClient
from backend import birla_forecast as bf, forecast_history as fh
from backend.db import db
from backend.main import app
from conftest import register


def clock(monkeypatch, day):
    monkeypatch.setattr(bf,'today',lambda:date.fromisoformat(day))
    monkeypatch.setattr(bf,'stamp',lambda:day+'T12:00:00+05:00')


def order(tenant,day,store='s1',ordered=5,cancelled=0,price=100):
    p={'day':day,'store_id':store,'sku':store+':book','ordered':ordered,'cancelled':cancelled,'price':price,'sold':0}
    with db() as c:c.execute('INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)',(tenant,'order',store+day,store,day,json.dumps(p)))


def point(day,amount=500):
    return {'day':day,'value':amount,'units':5,'low':amount//2,'high':amount*2}


def snapshot(tenant,day='2026-12-15',value=500,store=''):
    fh.save(tenant,store,[point(day,value)],'2026-12-14','2026-12-14T12:00:00+05:00')


def result(tenant,day='2026-12-16',store=''):
    return fh.comparison(tenant,store,day)


def row(data,day='2026-12-15'):
    return next(x for x in data['rows'] if x['day']==day)


def test_predictions_refresh_before_day_then_freeze(client,owner):
    tenant=owner['tenant_id'];order(tenant,'2026-12-13');snapshot(tenant)
    fh.save(tenant,'',[point('2026-12-15',600)],'2026-12-14','2026-12-14T14:00:00+05:00')
    # An older concurrent request cannot overwrite a newer pre-day forecast.
    fh.save(tenant,'',[point('2026-12-15',900)],'2026-12-14','2026-12-14T13:00:00+05:00')
    assert row(result(tenant))['expected']==600
    for day in ['2026-12-15','2026-12-16']:
        fh.save(tenant,'',[point('2026-12-15',9999)],day,day+'T12:00:00+05:00')
    assert row(result(tenant))['expected']==600


def test_closed_day_difference_uses_same_order_basis_not_payout(client,owner):
    t=owner['tenant_id'];order(t,'2026-12-13');snapshot(t)
    order(t,'2026-12-15',ordered=8,cancelled=2,price=100)
    r=row(result(t))
    assert r['actual']==600 and r['actual_units']==6
    assert r['difference']==100 and r['difference_pct']==20 and r['status']=='complete'
    assert result(t)['expected']==500 and result(t)['actual']==600 and result(t)['days']==1
    # Later cancellation changes actuals, but never the forecast.
    order(t,'2026-12-15',ordered=8,cancelled=5,price=100)
    r=row(result(t));assert r['expected']==500 and r['difference']==-200 and r['difference_pct']==-40


def test_today_future_and_unknown_forecasts_are_not_completed(client,owner):
    t=owner['tenant_id'];order(t,'2026-12-13');snapshot(t)
    today=row(result(t,'2026-12-15'))
    assert today['status']=='in_progress' and today['actual'] is None and today['difference'] is None
    future=row(result(t,'2026-12-14'));assert future['status']=='upcoming' and future['actual'] is None
    missing=row(result(t),'2026-12-13')
    assert missing['status']=='no_forecast' and missing['expected'] is None and missing['difference'] is None


def test_zero_sales_and_zero_prediction_are_distinct_from_missing(client,owner):
    t=owner['tenant_id'];order(t,'2026-12-13');snapshot(t,value=0)
    r=row(result(t));assert r['actual']==0 and r['difference']==0 and r['difference_pct'] is None
    order(t,'2026-12-15',ordered=1)
    r=row(result(t));assert r['difference']==100 and r['difference_pct'] is None


def test_actual_waits_for_all_sources_to_sync_after_day_end(client,owner):
    t=owner['tenant_id']
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success) VALUES('c',?,'One','fake','2026-12-15T23:59:59+05:00')",(t,))
        c.execute("INSERT INTO stores VALUES('s1',?,'c','Shop')",(t,))
    order(t,'2026-12-13');snapshot(t);order(t,'2026-12-15')
    r=row(result(t));assert r['status']=='awaiting_sync' and r['actual'] is None
    with db() as c:c.execute("UPDATE connections SET last_success='2026-12-16T00:01:00+05:00' WHERE id='c'")
    assert row(result(t))['status']=='complete'
    # A removed store is not recategorized as manual data/zero sales.
    with db() as c:c.execute("DELETE FROM stores WHERE tenant_id=?",(t,))
    assert row(result(t))['status']=='awaiting_sync'


def test_source_population_and_tenant_scope_are_preserved(client,owner):
    t=owner['tenant_id'];order(t,'2026-12-13');snapshot(t);snapshot(t,store='s1')
    order(t,'2026-12-15',ordered=3);order(t,'2026-12-15',store='new-shop',ordered=1000)
    assert row(result(t))['actual']==300
    assert row(result(t,store='s1'))['actual']==300
    other=TestClient(app,headers={'X-Birla-Request':'1'});me=register(other,'different-forecast@test.local')
    assert result(me['tenant_id'])['days']==0
    assert row(result(me['tenant_id']))['expected'] is None
    assert not TestClient(app).get('/api/birla/forecast').is_success


def test_forecast_endpoint_saves_only_real_future_predictions(client,owner,monkeypatch):
    t=owner['tenant_id'];clock(monkeypatch,'2026-12-14')
    for i in range(1,57):order(t,(date(2026,12,14)-timedelta(days=i)).isoformat())
    initial=client.get('/api/birla/forecast').json()
    assert len(initial['forecast'])==30 and initial['forecast'][0]['day']=='2026-12-15'
    assert initial['comparison']['days']==0
    assert row(initial['comparison'])['expected']==initial['forecast'][0]['value']
    expected=initial['forecast'][0]['value']
    clock(monkeypatch,'2026-12-16');order(t,'2026-12-15',ordered=8)
    updated=client.get('/api/birla/forecast').json()
    assert row(updated['comparison'])['expected']==expected
    assert row(updated['comparison'])['difference']==800-expected
    assert row(updated['comparison'],'2026-12-13')['expected'] is None


def test_capture_without_ai_and_without_visiting_page(client,owner,monkeypatch):
    t=owner['tenant_id'];clock(monkeypatch,'2026-12-14')
    for i in range(1,57):order(t,(date(2026,12,14)-timedelta(days=i)).isoformat())
    assert not bf.api_key()
    bf.capture_forecasts(t)
    assert row(result(t))['expected']==500


def test_weekdays_stay_aligned_when_today_is_not_in_learning_data(client,owner,monkeypatch):
    t=owner['tenant_id'];clock(monkeypatch,'2026-12-14')
    for i in range(1,57):
        d=date(2026,12,14)-timedelta(days=i)
        order(t,d.isoformat(),ordered=10 if d.weekday()==5 else 2)
    points=bf.forecast_data(t)['forecast']
    saturdays=[p['value'] for p in points if date.fromisoformat(p['day']).weekday()==5]
    others=[p['value'] for p in points if date.fromisoformat(p['day']).weekday()!=5]
    assert min(saturdays)>max(others)


def test_midnight_request_cannot_backdate_snapshot(client,owner):
    t=owner['tenant_id'];order(t,'2026-12-13')
    fh.save(t,'',[point('2026-12-15')],'2026-12-14','2026-12-15T00:00:01+05:00')
    assert row(result(t))['expected'] is None
