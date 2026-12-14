# Telegram notification controls

Settings uses the shared Birla UI kit, including the reusable Switch shown in the UI catalogue. Each connected chat has an independent master switch. Off pauses automatic delivery and hides all options without deleting the link or per-kind choices. Existing links keep their prior delivery behavior; the new master defaults to on. Manual bot commands and explicit test messages remain available.

Options appear below the master switch: three presets, visible report-time cards, expandable event sections, section switches, individual choices and quiet hours. Presets change event selections only, preserving the quiet schedule. Security/session controls are a separate settings section.

- Essentials: FBS/DBS acceptance, low stock, sold out, blocked products, sync failures.
- Balanced: essentials plus yesterday's sales, store tasks, today's sales, order statuses and lost/defective alerts.
- All events: all 20 existing kinds.

Preferences are stored in the existing per-chat settings JSON: enabled, quiet, quiet_start, quiet_end and urgent; no schema migration. HH:MM is validated, equal start/end is rejected. Quiet intervals use Asia/Tashkent, inclusive start/exclusive end, and can cross midnight. The default remains 23:00–08:00. Alerts are delivered silently during quiet hours. Hourly reports are skipped if delivery or the reported hour starts in quiet hours. Scheduled reports have per-chat delivery days and times displayed directly on their cards. Hourly reports remain automatic after each completed hour and fresh sync.

When explicitly enabled, the urgent exception allows already-selected FBS/DBS acceptance, sold-out, blocked-product and sync-failure alerts to sound during quiet hours. It never enables a disabled kind or bypasses the master pause. Bot /settings includes the same master toggle and displays saved report and quiet schedules. Requests for another user's unlinked chat are rejected.

Verification: backend tests cover master pause/resume, preference retention, quiet boundaries across midnight and within one day, urgent exceptions, strict validation, chat isolation and bot controls. Browser checks used a test workspace with Telegram calls stubbed: reveal/hide, presets, section toggles, custom times, reload persistence, keyboard master switch, dark/light layouts and 320/768/1024/1440 widths. No real Telegram message was sent for these checks.

## Custom report schedules

Each chat stores `schedules` overrides keyed by morning, daily, plan, evening, weekly, hits and rivals. Each schedule has a nonempty, unique `days` list (Monday=0 through Sunday=6) and a validated `time` in HH:MM. Partial updates merge by report kind and preserve other schedules. Existing choices inherit the previous displayed defaults; no database migration is required. Presets and the master pause do not reset schedules.

The scheduler checks each chat independently, every 30 seconds, in Asia/Tashkent. Delivery starts at the selected minute, with up to three hours of same-day catch-up. Yesterday's summary waits for a sync after midnight; the morning report waits for a sync after its chosen time. Quiet hours mute these reports without shifting their delivery time. The weekly summary covers the seven days ending on the selected delivery day; multiple selected days each produce a rolling weekly summary.

Delivery keys include chat, report and date. A successful delivery is not repeated after changing the time or restarting. Failed builds/sends release the slot for retry; empty reports consume it. Old global delivery keys are respected to prevent duplicates during this upgrade. Disabling the report or main switch stops scheduled delivery; it does not erase its schedule.

Tests cover input validation, partial updates, two independent chat times, selected-day filtering, duplicate prevention, delayed sync, quiet delivery, master pause, catch-up expiry, failure retry, legacy delivery keys and custom weekly/market schedules. The UI was verified by saving weekdays at 09:30, reloading, checking other schedules were retained, and checking the expanded editor at 320px. No real Telegram message was sent during verification.

## Direct time-control correction

The exact HH:MM input is now visible immediately for enabled reports, followed by weekday buttons. There is no Reports accordion or nested schedule disclosure to open. Reports are named by content (store overview, yesterday's sales, today's sales, last seven days, store tasks), not by daily/weekly delivery frequency. The event controls remain separate.

When no reports are enabled, a setup card still shows an editable exact time, days and content selection. Enable and save applies that schedule and enables the chosen report in one request. Existing report choices and schedules are preserved. Browser verification saved 14:37, reloaded and confirmed 14:37 persisted, including the all-reports-off entry path. Layout was checked at 320 and 1440 pixels without horizontal overflow.

## Essential daily summaries

Only three business summaries expose delivery time and weekday editors: yesterday's sales (`daily`), store tasks (`plan`), and today's sales so far (`evening`). Each is always visible as a UI-kit card with a content description and its own switch; enabling reveals the exact HH:MM and weekday controls. The balanced preset selects these summaries. Existing subscriptions are not changed automatically.

Additional reports (hourly, overnight, last seven days) and market reports use checkbox controls, with saved schedules shown as read-only text. Existing per-chat schedules are preserved and honored for backwards compatibility. Event alerts remain event-driven after sync. Quiet hours are a separate sound control. Overnight sales is labeled with its actual 00:00–08:00 data period.

Selection rationale: yesterday's results show completed-day revenue and payouts, store tasks bring together FBS acceptance, replenishment and storage actions, and today's snapshot supports an end-of-day check. Uzum's official FBS guide emphasizes regularly maintaining stock to avoid interrupting sales: https://seller.uzum.uz/manual/8.fbs/ . Immediate operational alerts therefore retain their event-based delivery.

Verification of the simplified controls: with all 20 kinds enabled, the browser exposed exactly three report time inputs (plus two separate quiet-hour inputs). Store tasks saved at 09:17 and survived reload; yesterday's 14:37 choice remained unchanged. Additional reports displayed read-only schedules. The 320px layout had no horizontal overflow. The 32 Telegram/report tests, production build and UI token audit passed. Telegram calls were stubbed during browser testing.

## Explicit custom hour and minute controls

Each essential summary now always exposes separate UI-kit Hour (00–23) and Minute (00–59) selectors, including when its individual switch is off. The selected HH:MM is printed below the controls. For a disabled summary, Enable and save submits its chosen time/days and enables that summary together. The notification master still controls whether the full options section is shown.

Browser verification selected 17:43 for a disabled store-task summary, enabled/saved it and confirmed persistence after reload. All hours and all minutes were available. The selectors and dropdown were checked at 320px; document width and scroll width both measured 320px after correcting inherited Select minimum widths. Production build and UI-kit audit passed. No real Telegram message was sent.
