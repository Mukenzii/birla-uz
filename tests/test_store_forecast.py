from datetime import date,timedelta
import pytest
from backend import store_forecast as sf
from backend.forecast_model import predict_values
from backend.db import db
from test_forecast_history import clock, order


def series(n=98):
    units={'a':[8+i%7 for i in range(n)],'b':[None]*max(0,n-40)+[2+i%3 for i in range(min(n,40))]}
    amounts={s:[None if x is None else x*(80 if s=='a' else 130) for x in v] for s,v in units.items()}
    return amounts,units


def test_store_forecasts_sum_exactly_and_preserve_validated_portfolio_totals():
    a,u=series();first=date(2026,12,16)
    paths=sf.predict(a,u,first)
    for metric,source in [('amount',a),('units',u)]:
        total=sf.selected(paths,'',metric)
        baseline=[round(v) for v in predict_values(sf.aggregate(source),31,first)[0][1:]]
        assert all(total[i]==sum(p[metric][i] for p in paths.values()) for i in range(30))
        assert sum(total[:7])==sum(baseline[:7])
        assert sum(total)==sum(baseline)
        assert all(isinstance(v,int) and v>=0 for p in paths.values() for v in p[metric])
    assert paths['a']['units'][0]>paths['b']['units'][0]


def test_revenue_uses_own_store_price_not_other_stores():
    a,u=series();first=date(2026,12,16)
    before=sf.predict(a,u,first)
    changed={**a,'b':[None if v is None else v*10 for v in a['b']]}
    after=sf.predict(changed,u,first)
    assert abs(before['a']['amount'][0]-after['a']['amount'][0])<=1
    assert after['b']['amount'][0]>before['b']['amount'][0]


def test_short_history_and_empty_stores_do_not_borrow_another_stores_volume():
    a,u=series();a['empty']=[None]*98;u['empty']=[None]*98
    p=sf.predict(a,u,date(2026,12,16))
    assert p['empty']=={'amount':[0]*30,'units':[0]*30}
    assert sf.evaluate(a,u,date(2026,12,16),'empty')[0]['1']['wape'] is None


def test_evaluation_supplies_only_earlier_store_prefixes(monkeypatch):
    a,u=series();first=date(2026,12,16);seen=[]
    original=sf.predict
    def spy(aa,uu,origin,*args,**kwargs):
        length=(origin-(first-timedelta(days=98))).days
        assert aa=={sid:v[:length] for sid,v in a.items()}
        assert uu=={sid:v[:length] for sid,v in u.items()}
        seen.append(length)
        return original(aa,uu,origin,*args,**kwargs)
    monkeypatch.setattr(sf,'predict',spy)
    scores,_=sf.evaluate(a,u,first)
    assert seen and max(seen)==96
    assert scores['1']['days']==28 and scores['7']['days']==28
    assert scores['30']['days']==12
    assert scores['7']['wape']==scores['7']['baseline_wape']
    assert scores['30']['units_wape']==scores['30']['baseline_units_wape']


def test_new_store_actuals_count_in_portfolio_error_without_future_leakage():
    a={'old':[100]*98,'new':[None]*97+[10000]};u={'old':[1]*98,'new':[None]*97+[100]}
    points,checks=sf.forecast(a,u,date(2026,12,16))
    assert checks['1']['wape']>0
    assert sf.evaluate(a,u,date(2026,12,16),'new')[0]['1']['days']==0
    assert all(0<=r['low']<=r['value']<=r['high'] for r in points)


@pytest.mark.parametrize('count', [0,1,5,14,56])
def test_sparse_and_zero_portfolios_return_safe_ranges(count):
    a={'s':[0]*count};u={'s':[0]*count}
    points,_=sf.forecast(a,u,date(2026,12,16))
    assert len(points)==30 and all(r['value']==r['units']==0 for r in points)
    assert all(0<=r['low']<=r['value']<=r['high'] for r in points)


def test_live_api_store_views_are_additive_and_references_stay_scoped(client,owner,monkeypatch):
    clock(monkeypatch,'2026-12-16');t=owner['tenant_id']
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,last_success) VALUES('c',?,'One','fake','2026-12-16T00:01:00+05:00')",(t,))
        c.execute("INSERT INTO stores VALUES('s1',?,'c','First')",(t,))
        c.execute("INSERT INTO stores VALUES('s2',?,'c','Second')",(t,))
    for i in range(1,99):
        day=(date(2026,12,16)-timedelta(days=i)).isoformat()
        order(t,day,store='s1',ordered=10+i%3,price=80)
        if i<=40:order(t,day,store='s2',ordered=2+i%2,price=130)
    total=client.get('/api/birla/forecast').json()
    one=client.get('/api/birla/forecast?shop=First').json()
    two=client.get('/api/birla/forecast?shop=Second').json()
    for all_row,a,b in zip(total['forecast'],one['forecast'],two['forecast']):
        assert all_row['value']==a['value']+b['value']
        assert all_row['units']==a['units']+b['units']
    assert one['quality']['stores'][0]['method']=='quantity_price'
    assert two['quality']['stores'][0]['method']=='short_history'
    assert total['reference']['day']['units']==one['reference']['day']['units']+two['reference']['day']['units']
