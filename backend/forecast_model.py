"""Deterministic order forecasts, with chronological evaluation on completed days.

No fitted value is reported as validation: each historical prediction only uses
observations strictly before its origin. This is a retrospective check on the
currently synced orders (including later cancellations), not archived accuracy.
"""
import math
import statistics
from datetime import timedelta

MODEL_VERSION = "recent-day-week-month-v1"
FIT_DAYS = 56
VALIDATION_DAYS = 28


def legacy_values(series, horizon, first):
    """The previous release's model, retained as a long-horizon baseline."""
    values = [float(v) for v in series[-FIT_DAYS:]]
    n = len(values)
    if not n or not sum(values):
        return [0.0] * horizon, None
    days = [first - timedelta(days=n - i) for i in range(n)]
    mean = statistics.mean(values)
    weekday = [1.0] * 7
    if n >= 28:
        for w in range(7):
            picked = [v for v, d in zip(values, days) if d.weekday() == w]
            if picked:
                weekday[w] = min(1.6, max(0.4, statistics.mean(picked) / mean))
    recent = values[-14:]
    older = values[-28:-14] or recent
    level = .65 * statistics.mean(recent) + .35 * statistics.mean(older)
    trend = sum(values[-28:]) / sum(values[-56:-28]) if n >= 56 and sum(values[-56:-28]) > 0 else None
    monthly = min(1.25, max(.8, trend or 1.0))
    return [level * weekday[(first + timedelta(days=h)).weekday()] * monthly ** ((h + 1) / 60)
            for h in range(horizon)], trend


def predict_values(series, horizon, first):
    values = [max(0.0, float(v)) for v in series[-FIT_DAYS:]]
    baseline, trend = legacy_values(values, horizon, first)
    if not values or not sum(values):
        return baseline, trend
    n = len(values)
    # The latest complete day matters near term; its influence fades within a
    # week rather than treating a single spike as a new month-long trend.
    level = .15 * values[-1] + .55 * statistics.mean(values[-7:]) + .30 * statistics.mean(values[-30:])
    mean = statistics.mean(values)
    result = []
    for h, old in enumerate(baseline):
        weekday = (first + timedelta(days=h)).weekday()
        picked = [v for i, v in enumerate(values) if (first - timedelta(days=n-i)).weekday() == weekday]
        factor = 1.0
        if n >= 28 and picked:
            weighted = sum(v * (i+1) for i, v in enumerate(picked)) / sum(range(1, len(picked)+1))
            factor += .65 * (weighted / mean - 1)
        weight = min(1.0, max(0.0, 1 - (h - 1) / 5))
        result.append(max(0.0, weight * level * factor + (1-weight) * old))
    return result, trend


def evaluate(series, first, horizon=2, days=VALIDATION_DAYS):
    """Rolling-origin forecast error; a two-step lead matches tomorrow from yesterday."""
    n = len(series)
    samples = []
    # Require the same 56-day fit window used by the baseline before evaluation.
    for origin in range(max(FIT_DAYS, n-days-horizon+1), n-horizon+1):
        origin_day = first - timedelta(days=n-origin)
        predicted, _ = predict_values(series[:origin], horizon, origin_day)
        baseline, _ = legacy_values(series[:origin], horizon, origin_day)
        actual = float(series[origin+horizon-1])
        samples.append((predicted[-1], baseline[-1], actual))
    total = sum(s[2] for s in samples)
    def wape(index):
        return round(sum(abs(s[index]-s[2]) for s in samples) / total * 100, 1) if total else None
    return {"days": len(samples), "horizon": horizon, "wape": wape(0), "baseline_wape": wape(1)}


def forecast(series, horizon, first):
    values, trend = predict_values(series, horizon, first)
    rows = []
    n = len(series)
    for h, value in enumerate(values):
        # Empirical, out-of-sample residuals at this lead time. Long leads get
        # wider bounds when evidence is sparse. The point is always in its band.
        residuals = []
        for origin in range(max(28, n-VALIDATION_DAYS-h), n-h):
            predicted, _ = predict_values(series[:origin], h+1, first-timedelta(days=n-origin))
            residuals.append(float(series[origin+h])-predicted[-1])
        if len(residuals) >= 7:
            residuals.sort()
            low = min(0.0, residuals[math.floor(.1*(len(residuals)-1))])
            high = max(0.0, residuals[math.ceil(.9*(len(residuals)-1))])
        else:
            spread = max(value*.5, statistics.pstdev(series) * 1.65 if len(series)>1 else value)
            low, high = -spread, spread
        rows.append({"day": (first+timedelta(days=h)).isoformat(), "value": round(value),
                     "low": round(max(0, value+low)), "high": round(max(value, value+high))})
    return rows, round(trend,3) if trend is not None else None
