# Forecast method (0.2.1)

Forecasts measure net ordered units (`ordered - cancelled`, floored at zero) and their order value before fees/costs. These are not settled buyouts or net profit.

## Inputs and scope

- Tenant and selected store apply to the forecast, comparison, reference totals and generated advice.
- Load up to 112 days to support evaluation; each prediction fits only the most recent 56 available complete days.
- Do not fill the time before the first recorded order with invented zero-sales history. At least 14 completed days are needed before publishing a forecast.
- Exclude the current day. For connected stores, also exclude days not followed by a successful sync for every selected source. Show stale-data status instead of teaching partial days as full days.

## Model

For the first two prediction steps, the level is 15% latest completed day, 55% seven-day daily mean and 30% thirty-day daily mean. A recency-weighted weekday pattern is shrunk 35% towards no weekday effect. Over the following five steps, this adjustment fades to the previous damped-trend/weekday baseline. Thus a single strong day changes the near-term estimate without being extrapolated across the entire month.

The UI starts tomorrow; when training ends yesterday, that is step two. Revenue and units are projected separately. Bands use the 10th/90th percentile of chronological, out-of-sample residuals at the corresponding lead time. With sparse evidence, the fallback band is widened. Bounds always contain the point and never fall below zero; they are empirical ranges, not guaranteed limits.

## Historical check

The page shows WAPE: sum of absolute prediction errors divided by sum of actual order values. Lower is better. For each of up to 28 target days, a two-step forecast is rebuilt using only dates before its origin, with at least 56 days of prior history. No target/future value enters that prediction. No score is invented when actual totals are zero or there is insufficient history.

This evaluation uses the **currently synchronized records**, including later cancellations. It is not a reconstruction of exactly what the API knew at every past timestamp and is not guaranteed future accuracy. Seven- and thirty-day forecasts are not assigned the near-term error score.

## Saved comparisons

Pre-day saved forecasts remain immutable when their day begins. Upgrading the model does not rewrite December 15 or other completed-day predictions. Only future predictions refresh. Generated AI advice is cached by model version so advice based on the old model is regenerated.

## Verification

Focused tests cover chronological evaluation, weekday alignment, recent changes, sparse history, incomplete/stale days, nonnegative bands, store/tenant scope, unchanged historical comparisons and AI cache invalidation. Team invitation/login tests use isolated databases and mocked Telegram; no live coworker is added.
