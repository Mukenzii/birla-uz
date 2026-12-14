# Telegram notification controls

Settings uses the shared Birla UI kit, including the reusable Switch shown in the UI catalogue. Each connected chat has an independent master switch. Off pauses automatic delivery and hides all options without deleting the link or per-kind choices. Existing links keep their prior delivery behavior; the new master defaults to on. Manual bot commands and explicit test messages remain available.

Options appear below the master switch: three presets, five expandable sections with selected counts, section switches, individual choices and quiet hours. Presets change event selections only, preserving the quiet schedule. Security/session controls are a separate settings section.

- Essentials: FBS/DBS acceptance, low stock, sold out, blocked products, sync failures.
- Balanced: essentials plus morning, yesterday, weekly, order statuses, lost/defective.
- All events: all 20 existing kinds.

Preferences are stored in the existing per-chat settings JSON: enabled, quiet, quiet_start, quiet_end and urgent; no schema migration. HH:MM is validated, equal start/end is rejected. Quiet intervals use Asia/Tashkent, inclusive start/exclusive end, and can cross midnight. The default remains 23:00–08:00. Alerts are delivered silently during quiet hours. Hourly reports are skipped if delivery or the reported hour starts in quiet hours. Other report schedules remain unchanged and are shown beside the existing report choices.

When explicitly enabled, the urgent exception allows already-selected FBS/DBS acceptance, sold-out, blocked-product and sync-failure alerts to sound during quiet hours. It never enables a disabled kind or bypasses the master pause. Bot /settings includes the same master toggle and displays the saved quiet schedule. Requests for another user's unlinked chat are rejected.

Verification: backend tests cover master pause/resume, preference retention, quiet boundaries across midnight and within one day, urgent exceptions, strict validation, chat isolation and bot controls. Browser checks used a test workspace with Telegram calls stubbed: reveal/hide, presets, section toggles, custom times, reload persistence, keyboard master switch, dark/light layouts and 320/768/1024/1440 widths. No real Telegram message was sent for these checks.
