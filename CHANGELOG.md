# Changelog

## 0.3.0 — 2026-12-16

- Added Uzbek (Latin script) alongside Russian and English throughout the interface, with a persistent three-language switcher and locale-aware dates and numbers.
- Filled missing translations in product cards, ABC analytics, workspace forms, validation and server messages. Added catalog parity and placeholder checks for all 3,196 English/Uzbek entries.
- AI forecast advice now prepares all three languages in one request. Older two-language advice caches are refreshed automatically.
- Added a per-chat Telegram language selector for notification labels, buttons, sales-report captions and images. Report images are cached separately per language and still arrive together with their caption.
- Review receipts translate interface labels while preserving customer names, product titles, review text and the saved seller reply.
- Preserved the Birla UI kit and existing financial calculations. Added regression tests for language persistence, Telegram language isolation and review-content preservation. Telegram checks use mocked delivery; no test message is sent to customers.

## 0.2.2 — 2026-12-16

- Forecast stores separately. With at least 56 days of history, near-term revenue uses forecast units and the store’s unit-weighted 28-day price. Shorter histories retain the baseline.
- Reconcile store forecasts to the validated portfolio weekly/monthly totals; store views add up exactly after rounding. New-store long-range shares use observed sales, avoiding extrapolation from launch-day spikes.
- Added a read-only forecast audit CLI with rolling daily, weekly and monthly comparisons, a recent-period check, per-store results and explicit sparse-history limits.
- The real-data audit passed before deployment. Historical saved forecasts are preserved. Updated in-page method and short-history explanation using existing UI-kit components.
- See [forecast methodology](docs/forecast-method.md) for model, evaluation and reconciliation details.

## 0.2.1 — 2026-12-16

- Forecast now responds to the latest completed day, week and month with a weekday pattern; short-term changes fade over the first week. Added chronological error evaluation and empirical uncertainty bands.
- Fixed Forecast ignoring the global store selector. Forecasts, comparisons and AI advice now follow the selected store.
- Excluded partial/stale days and history before the first recorded order; added visible day/week/month references and historical error in existing UI-kit components.
- Preserved saved completed-day forecasts, including December 15. AI advice from the old model regenerates; its input now includes urgent low-stock products even outside the bestsellers.
- Verified Team phone-field validation in the live browser; no live invitations or coworkers created.
- See [forecast methodology](docs/forecast-method.md) for calculation and evaluation limits.

## 0.2.0 — 2026-12-16

- Restored Team in the sidebar, including Telegram invitations, member roles and access management.
- Restored AI Forecast in the sidebar and its forecast/advice APIs, including saved expected-versus-actual revenue comparisons and differences.
- Resumed background forecast history capture. Existing invitations, members, forecasts and UI-kit pages are preserved; no migration is required.
- Generated AI advice still requires a configured provider key and sufficient sales history.
- Updated the shared platform version to `0.2.0`.

## 0.1.0 — 2026-12-16

First versioned MVP release, collecting the work previously shipped under `0.0.1`.

### Seller workspace

- Overview retains the established UI-kit design, 30-day default, urgent issues, missing-cost warnings and 7/14-day payout estimates. Removed the duplicate shortcut-card row.
- Restored Analytics in navigation. Added a compact ABC view inside Analytics, with period/store filters, A/B/C groups and a product table. The standalone detailed ABC page remains disabled.
- Sales & Profit groups Buyouts, Finance and Returns. Products & Stock retains cost-price entry, stock warnings and a simple ABC filter.
- Simplified the calculator to cost and selling price, editable fees, profit, margin and break-even price.
- Enabled Business Plan, purchasing/supply and FBS/DBS workflows.
- Restored Market Research, Categories, Market Stores, Competitors and Product Comparison, including saved selections. Public-market figures remain labelled observations or estimates.
- Added reversible shared feature flags. Dedicated Forecast, advanced ABC/calculator, Growth, Dead Stock, Claims, Warehouse and Team pages remain off; their code and saved data are preserved.

### Telegram and reviews

- Hourly, morning, daily, evening and weekly sales reports now arrive as **one photo message with the formatted report as its caption**.
- Report images use the Birla UI kit, Onest, Birla logo, summary cards, product/store rows and totals. Fixed card-value alignment. Missing cost prices are shown explicitly; profit is never fabricated.
- Hourly text has compact hour and day-to-date sections, bold amounts and explicit store scope. User-selected report days/times, master switch and quiet hours remain supported.
- Review checking runs every ten minutes. Temporary read failures no longer unnecessarily disable automatic replies; expired sessions can refresh.
- Connect an existing Uzum Seller account by email or phone. Store selection shows names rather than numeric IDs.
- Saved Uzbek/Russian reply templates, selected ratings/stores, Telegram receipts, product names and exact Birla review links.
- Review receipts include the customer's name; anonymous reviews remain anonymous. Manual replacements through Telegram require preview and confirmation.
- Telegram-based sign-in and team-invitation flow remain available to existing members; team management UI is currently deferred.

### Product cards and UI

- Uzum-style product-card preparation with bilingual fields, category selection, characteristics, SKU variants, media and step navigation.
- Visible translation actions automatically detect Uzbek/Russian and fill the paired language field.
- WB/Ozon credential gating, category requirements, draft validation and submission/status workflows. Uzum drafts still require completion/publication in the seller cabinet; no direct Uzum publication is claimed.
- Shared UI-kit form controls, headers, icons, spacing, themes and responsive layouts.
- Saved forecast-versus-actual comparisons remain implemented behind the disabled Forecast feature.

### Versioning

- App sidebar, About page, backend OpenAPI and `/api/health` now share version `0.1.0`.
- Repository instructions require version and changelog updates alongside future user-visible changes.

### Validation and limits

- Recent review changes: 49 focused tests passed. Single-message Telegram reports: 45 focused tests passed, and live photo/caption delivery was confirmed in the user's connected Telegram chat.
- This release rebuilds the frontend and checks version consistency and the local health endpoint. Existing marketplace/API limitations remain documented; the release does not imply all marketplace publishing flows were exercised live.
- Market estimates are not settled seller revenue. Report profit excludes taxes and separate expenses, and requires cost prices. No data migration or reset is required for this version update.
