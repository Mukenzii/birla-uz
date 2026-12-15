"""Store-level forecasts reconciled to tested portfolio weekly/monthly totals.

Input arrays share calendar dates. None means no recorded store history yet;
zero means an observed day with no net orders. No external forecasting service.
"""
import math
import statistics
from datetime import timedelta
from .forecast_model import predict_values

MODEL_VERSION = "store-quantity-price-v1"
HORIZON = 30
MATURE_DAYS = 56


def observed(values):
    return [float(v) for v in values if v is not None]


def aggregate(series):
    n = max((len(v) for v in series.values()), default=0)
    return [sum(v[i] or 0 for v in series.values()) for i in range(n)]


def _round_group(paths, metric, indices, target=None):
    # Largest-remainder rounding preserves both integer units and period totals.
    values = {(sid, day): max(0, p[metric][day]) for sid, p in paths.items() for day in indices}
    floors = {key: math.floor(value) for key, value in values.items()}
    extra = (round(sum(values.values())) if target is None else target) - sum(floors.values())
    ranked = sorted(values, key=lambda key: (-(values[key]-floors[key]), key))
    for key in ranked[:max(0,extra)]:
        floors[key] += 1
    for (sid, day), value in floors.items():
        paths[sid][metric][day] = value


def predict(amounts, units, first, days=HORIZON, lead=2):
    """Forecast from the first unobserved date; lead=2 starts tomorrow.

    Short history retains the previous model. For mature stores, the near-term
    units level blends the last complete day with exponential smoothing. Revenue
    uses that store's unit-weighted 28-day selling price. No new-store future data
    is used. Weekly/30-day portfolio anchors retain the previous validated model.
    """
    length = max(days, 7)
    paths = {}
    for sid in amounts:
        values, counts = observed(amounts[sid]), observed(units[sid])
        a = predict_values(values, length+lead-1, first)[0][lead-1:]
        u = predict_values(counts, length+lead-1, first)[0][lead-1:]
        if len(counts) >= MATURE_DAYS and lead <= 2:
            level = counts[-MATURE_DAYS]
            for count in counts[-MATURE_DAYS+1:]:
                level = .5*count + .5*level
            near = .5*counts[-1] + .5*level
            volume = sum(counts[-28:])
            price = sum(values[-28:])/volume if volume else 0
            a[0], u[0] = near*price, near
        paths[sid] = {"amount": a, "units": u}
    for metric, series in (("amount", amounts), ("units", units)):
        target = predict_values(aggregate(series), length+lead-1, first)[0][lead-1:]
        anchor = sum(round(v) for v in target[:7])
        near = sum(p[metric][0] for p in paths.values())
        if near > anchor:
            for p in paths.values():
                p[metric][0] *= anchor/near
            near = anchor
        remaining = sum(sum(p[metric][1:7]) for p in paths.values())
        for p in paths.values():
            for i in range(1, 7):
                p[metric][i] *= (anchor-near)/remaining if remaining else 0
        # After the first week use observed 28-day shares, not extrapolated
        # launch-day rates. This avoids magnifying a new store's first spike.
        shares = {sid: sum(v or 0 for v in values[-28:]) for sid, values in series.items()}
        denominator = sum(shares.values())
        for i in range(7, length):
            for sid, p in paths.items():
                p[metric][i] = target[i]*shares[sid]/denominator if denominator else 0
        _round_group(paths,metric,[0])
        head=sum(p[metric][0] for p in paths.values())
        # Rescale the remainder once more to account for the rounded first day.
        rest=sum(sum(p[metric][1:7]) for p in paths.values())
        for p in paths.values():
            for i in range(1,7):
                p[metric][i] *= (anchor-head)/rest if rest else 0
        _round_group(paths,metric,range(1,7),anchor-head)
        for i in range(7,length):
            _round_group(paths,metric,[i])
    return {sid: {m: v[:days] for m,v in p.items()} for sid,p in paths.items()}


def selected(paths, store, metric, days=HORIZON):
    if store:
        return paths.get(store, {}).get(metric, [0]*days)
    return [sum(p[metric][i] for p in paths.values()) for i in range(days)]


def _score(rows, index):
    total = sum(r[2] for r in rows)
    return round(100*sum(abs(r[index]-r[2]) for r in rows)/total, 1) if total else None


def evaluate(amounts, units, first, store="", days=28):
    """Rolling forecasts and uncertainty with all tuning fixed before inference.

    Each prediction receives only the prefix before its origin. Later stores'
    actuals still count in portfolio errors, even if they had no history then.
    Long-range windows overlap and are reported with their sample counts.
    """
    n = len(aggregate(amounts))
    sources = {"amount": amounts, "units": units}
    truth = {m: (s.get(store, [None]*n) if store else aggregate(s)) for m,s in sources.items()}
    residuals = [[] for _ in range(HORIZON)]
    checks = {period: {m: [] for m in sources} for period in (1,7,30)}
    for origin in range(max(14, n-days-HORIZON), n-1):
        # A store needs a real history before claiming a tested prediction.
        own_history = observed(units.get(store, [])[:origin]) if store else aggregate({s:v[:origin] for s,v in units.items()})
        if len(own_history) < 14:
            continue
        prefix_a = {sid:v[:origin] for sid,v in amounts.items()}
        prefix_u = {sid:v[:origin] for sid,v in units.items()}
        origin_day = first-timedelta(days=n-origin)
        prediction = predict(prefix_a, prefix_u, origin_day)
        predicted = {m: selected(prediction,store,m) for m in sources}
        baseline = {m: [round(v) for v in predict_values(observed(truth[m][:origin]),HORIZON+1,origin_day)[0][1:]] for m in sources}
        for h in range(min(HORIZON, n-origin-1)):
            target = origin+1+h
            if target >= n-days:
                residuals[h].append((truth['amount'][target] or 0)-predicted['amount'][h])
        # The existing release was evaluated after at least 56 portfolio days.
        for period in checks:
            target = origin+1
            if origin >= 56 and target >= n-days-period+1 and target+period <= n:
                for m in sources:
                    actual = sum(v or 0 for v in truth[m][target:target+period])
                    checks[period][m].append((sum(predicted[m][:period]),sum(baseline[m][:period]),actual))
    scores = {}
    for period, metrics in checks.items():
        scores[str(period)] = {"days":len(metrics['amount']), "wape":_score(metrics['amount'],0),
                              "baseline_wape":_score(metrics['amount'],1), "units_wape":_score(metrics['units'],0),
                              "baseline_units_wape":_score(metrics['units'],1)}
    return scores,residuals


def forecast(amounts, units, first, store="", lead=2):
    paths = predict(amounts,units,first,lead=lead)
    values = selected(paths,store,'amount')
    counts = selected(paths,store,'units')
    checks,residuals = evaluate(amounts,units,first,store)
    training = observed(amounts.get(store, [])) if store else aggregate(amounts)
    points=[]
    for h,value in enumerate(values):
        errors=sorted(residuals[h])
        if len(errors)>=7 and lead==2:
            low=min(0, errors[math.floor(.1*(len(errors)-1))])
            high=max(0, errors[math.ceil(.9*(len(errors)-1))])
        else:
            spread=max(value*.5, statistics.pstdev(training)*1.65 if len(training)>1 else value)
            low,high=-spread,spread
        points.append({"day":(first+timedelta(days=lead-1+h)).isoformat(),"value":value,"units":counts[h],
                       "low":round(max(0,value+low)),"high":round(max(value,value+high))})
    return points,checks
