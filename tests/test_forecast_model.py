from datetime import date, timedelta
import pytest
from backend import forecast_model as fm
from backend import birla_forecast as bf
from backend.db import db
from test_forecast import seed, put
from test_forecast_history import clock, order


def test_latest_day_and_week_influence_near_term_without_extrapolating_spike_forever():
    first = date(2026,12,16)
    flat, _ = fm.predict_values([100]*98, 30, first)
    spike, _ = fm.predict_values([100]*97+[200], 30, first)
    assert flat[1] < spike[1] < 150
    # By the second week the new near-term adjustment has fully damped out.
    baseline, _ = fm.legacy_values([100]*97+[200],30,first)
    assert spike[7:] == baseline[7:]
    rising, _ = fm.predict_values([100]*91+[150]*7,30,first)
    assert rising[1] > spike[1]


def test_validation_never_passes_target_or_future_values_to_model(monkeypatch):
    values=list(range(1,99)); first=date(2026,12,16)
    calls=[]
    def spy(series, horizon, origin):
        calls.append((list(series),horizon,origin))
        return [series[-1]]*horizon,None
    monkeypatch.setattr(fm,'predict_values',spy)
    result=fm.evaluate(values,first,days=14)
    assert result['days']==14
    for series,horizon,origin in calls:
        assert len(series) == (origin-(first-timedelta(days=len(values)))).days
        assert series == values[:len(series)]
        assert series[-1] < values[len(series)+horizon-1]
    # Last-value forecast is always two units below the actual at lead two.
    assert result['wape']==round(28/sum(values[-14:])*100,1)


@pytest.mark.parametrize('values', [[], [0]*98, [100]*98, [0]*96+[100,0], [100]*95+[10000,0,0]])
def test_bands_are_finite_nonnegative_and_always_contain_point(values):
    rows,_=fm.forecast(values,31,date(2026,12,16))
    assert len(rows)==31
    assert all(0<=r['low']<=r['value']<=r['high'] for r in rows)


def test_short_real_history_does_not_get_padded_into_readiness(client,owner,monkeypatch):
    clock(monkeypatch,'2026-12-16')
    order(owner['tenant_id'],'2026-12-15')
    data=client.get('/api/birla/forecast').json()
    assert not data['ready']
    assert data['quality']['history_days']==1
    assert data['quality']['wape'] is None
    assert data['reference']['month']['days']==1
    with db() as c: assert c.execute('SELECT COUNT(*) FROM birla_forecast_history').fetchone()[0]==0


def test_partial_today_is_excluded_and_stale_sync_does_not_create_zero_days(client,owner,monkeypatch):
    clock(monkeypatch,'2026-12-16');tenant=owner['tenant_id']
    for i in range(1,90): order(tenant,(date(2026,12,16)-timedelta(days=i)).isoformat())
    order(tenant,'2026-12-16',ordered=10000)
    before=client.get('/api/birla/forecast').json()
    assert before['reference']['day']['units']==5
    assert before['reference']['week']['units']==35
    assert before['reference']['month']['units']==150
    assert before['quality']['wape']==0
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success) VALUES('c',?,'One','fake','2026-12-14T12:00:00+05:00')",(tenant,))
        c.execute("INSERT INTO stores VALUES('s1',?,'c','Shop')",(tenant,))
    data=client.get('/api/birla/forecast').json()
    assert data['quality']['stale']
    assert data['quality']['trained_through']=='2026-12-13'
    assert data['forecast'][0]['day']=='2026-12-17'
    assert data['reference']['day']['units']==5
    assert all(r['value']==500 for r in data['forecast'])


def test_named_shop_scopes_forecast_comparison_and_ai(client,owner,monkeypatch):
    tenant=owner['tenant_id'];seed(tenant)
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success) VALUES('c',?,'One','fake',?)",(tenant,bf.stamp()))
        c.execute("INSERT INTO stores VALUES('s1',?,'c','Books')",(tenant,))
    for i in range(1,57):order(tenant,(bf.today()-timedelta(days=i)).isoformat(),store='s2',ordered=100)
    all_data=client.get('/api/birla/forecast').json()
    selected=client.get('/api/birla/forecast?shop=Books').json()
    assert selected['reference']['day']['units']==5
    assert all_data['reference']['day']['units']==105
    assert not client.get('/api/birla/forecast?shop=Missing').json()['ready']
    assert selected['comparison']['rows'][-1]['expected_units']==5
    calls=[]
    monkeypatch.setattr(bf,'api_key',lambda:'fake')
    monkeypatch.setattr(bf,'generate',lambda t,s,f: calls.append((t,s,f)) or None)
    assert client.post('/api/birla/forecast/ai',json={'shop':'Books'}).status_code==200
    assert calls==[(tenant,'s1',False)]


def test_old_model_ai_advice_is_not_reused(client,owner):
    import json,time
    with db() as c:
        c.execute('INSERT INTO birla_ai_advice VALUES(?,?,?,?)',(owner['tenant_id'],'',time.time(),json.dumps({'items':[], 'model':'old'})))
    assert bf._saved(owner['tenant_id'],'') is None


def test_ai_summary_keeps_urgent_items_even_outside_top_sellers(client,owner):
    seed(owner['tenant_id'])
    data=bf.forecast_data(owner['tenant_id'])
    base=dict(data['skus'][-1])
    data['skus']=[dict(base, title='Bestseller '+str(i), amount_28=10000000, days_left=200) for i in range(20)]
    data['skus'].append(dict(base,title='Urgent low-volume book',amount_28=1,days_left=0,stock=0,reorder=10))
    payload=bf.summary(data)
    assert payload['products'][0]['title']=='Urgent low-volume book'
    assert len(payload['products'])==15
    assert payload['products_omitted']==6
