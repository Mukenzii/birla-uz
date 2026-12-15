# Forecast method (0.2.2)

Forecasts measure net ordered units (`ordered - cancelled`, floored at zero) and order value before fees/costs. They are not settled buyouts or profit.

## Store histories and scope

Load up to 112 calendar days. Each store has its own unit and revenue history. `None` before a store’s first recorded order means unknown history; zero after that means a recorded day without net orders. The current partial day is excluded. All store views use the same completed-through date, limited by the oldest connected source’s successful sync, so they reconcile to the portfolio.

The dedicated store page needs at least 14 completed days to publish a forecast. A store with fewer than 56 days retains the previous model and is labelled short-history. Portfolio totals may include provisional short-history estimates. A store with no observations contributes no invented sales; its eventual unexpected sales still count as errors during portfolio validation.

## Near-term quantities and revenue

For mature stores, the next forecast day blends the latest completed day’s units equally with exponential smoothing (alpha 0.5) over up to 56 days. Revenue is forecast units multiplied by that store’s unit-weighted average selling price over 28 days. The two-step lead matches tomorrow’s forecast when training ends yesterday. Stale-data forecasts retain the baseline near-term estimate rather than treating old observations as yesterday.

The previous 0.2.1 model remains the explicit benchmark and weekly/monthly portfolio anchor. It was better at those aggregate horizons than replacing the entire month with a recent daily level. The revised first day is capped at the weekly anchor when necessary; the other six days are scaled to preserve that weekly total. From day eight onward, aggregate daily forecasts are allocated using each store’s observed 28-day sales share. Integer rounding preserves exact portfolio/store sums and weekly/monthly totals. Thus an immature store’s launch-day spike is not extrapolated into its entire monthly share.

## Validation before release

Run from the repository root:

```sh
.venv/bin/python -m backend.forecast_audit --tenant WORKSPACE_ID --output data/forecast-validation.json
```

The CLI opens SQLite in read-only mode and never saves forecasts, calls AI, creates invitations or sends notifications. Output is local and git-ignored. It compares production-rounded predictions with 0.2.1 on matching dates and scope. Each historical origin receives only earlier observations, including for selling prices and store shares. No future store sales are visible to the predictor. Parameters are fixed; the historical check is retrospective, not an untouched external test set.

- Daily: up to 28 two-step predictions, plus a separate recent 14-day comparison.
- Weekly: up to 28 completed seven-day windows starting at the same lead.
- Monthly: available completed 30-day windows (fewer with limited history).
- Per-store: score only when that store had at least 14 observed training days. New stores may have no valid long-horizon windows.
- WAPE = summed absolute error / summed actuals. Lower is better. No score when actual totals are zero.
- Windows overlap. Twelve monthly windows are not twelve independent months.
- Current synchronized records include late cancellations; this is not a reconstruction of exactly what the seller API knew at each historical timestamp.

The CLI release check requires improvement in portfolio daily revenue and unit error over both 28 and 14 days, at least seven tested longer-range windows, and no aggregate weekly/monthly regression beyond rounding tolerance. Per-store tradeoffs are retained in the report: improving total accuracy does not guarantee every store/horizon improves. The initial 0.2.2 audit found a modest weekly revenue regression for the largest store while its daily/monthly errors improved; the short-history store’s daily model stayed unchanged.

## Uncertainty and history

Bands use chronological out-of-sample residuals at each lead, with a wide fallback when fewer than seven usable errors exist. Bounds contain the point and remain nonnegative. They are empirical ranges, not guarantees.

Saved forecasts become immutable when their target day begins. December 15 and other completed-day predictions are not rewritten during upgrades. Only future snapshots refresh. AI advice caches include the forecast model version and are regenerated after an upgrade.
