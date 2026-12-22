# Birla

Split hero landing — start the API on port 8877 and run `npm run dev` in `landing` on port 5179. Header and hero share 24px side margins, reduced to 12px at widths up to 620px. The globe menu sits 8px below the floating header and matches the header surface, with separate backdrop layers so each blurs the page behind it. Sign-in keeps its gray background in the white header. The desktop heading and description align at cap height. The hero uses the pricing particles at 75% density and 70% opacity. It shows a localized dashboard preview with scroll-linked tilt.

Analytics and automation for marketplace sellers, built first for **Uzum** sellers in Uzbekistan, with **Wildberries** and **Ozon** account analytics alongside. It covers own-store sales and profit, stock and supply, review auto-replies, Telegram alerts and reports, forecasts, product-card creation, and public Uzum market research.

- **Current release: 0.23.1.** `frontend/package.json` is the single source of truth. The sidebar, About page and `/api/health` all read it. Release notes are in [CHANGELOG.md](CHANGELOG.md).
- **Working branch:** `main`.
- **Stack:** FastAPI + SQLite backend in one Python process with background worker threads, and a React + Vite + TypeScript frontend with the Birla UI kit.
- **Languages:** the interface, AI advice and Telegram messages are available in Russian, English and Uzbek (Latin script).
- **Public home.** The combined server build serves the [landing page](landing/README.md) to guests on `/` and `/overview`. The header offers EN, RU and UZ on phones and desktops. Use `/landing/?lang=en`, `?lang=ru` or `?lang=uz` to open a specific translation. Sign in opens the Telegram screen in the same tab with the selected language and any referral. Existing sessions go directly to the dashboard or renewal gate. Direct invitations, admin links and explicit login and demo URLs keep their original flow.
- **Public store reports.** Both home-page audit forms open `/store-analysis` before sign-in. The report compares up to three similar Uzum stores, prices, products, ratings and review counts using only public observations. It displays the observation date and listing sample size. Partial coverage, differing catalogues and missing counters limit comparison. A 30-day estimate needs observed order growth over at least a day. The final call to action leads to Telegram sign-in.
- **Listing comparisons.** The report counts pairs of unique matching full titles in each shop, ignoring case and common punctuation and skipping conflicting category IDs. One listing can match multiple shops. Up to 50 pairs are shown by absolute price difference. Variants, dates and delivery terms may differ. Review concentration uses the three most-reviewed listings divided by known listing reviews. Review coverage excludes missing counters. Rival percentages are medians of available shop percentages. The report links up to 12 unreviewed listings. The seven-day plan uses the largest matched gap when available. Reanalysing an older report without these fields upgrades the saved snapshot in place.
- **Store profiles.** The public report compares each rival with the selected shop without charging another analysis. It shows dated observations, registration date, price range, middle 50% of listed prices (at least four observations), share of discounted listings with known current and original prices, median discount among discounted items, FBO share where shipping is known, review changes and each shop’s three most-reviewed listings. Review windows depend on available observations and can differ. Missing figures stay unavailable.
- **Free analyses.** `/api/store-trial` records three successful distinct stores per anonymous browser cookie for up to a year. The cookie is HttpOnly and Secure in production. This is a browser limit, so clearing cookies or using another browser starts a separate allowance. The IP guard allows 24 submissions per 15 minutes. Reports are saved snapshots. Reopening, selecting a language and retrying AI cost no attempts. This allowance is separate from the seven-day subscription trial.
- **Public AI advice.** The seven-day plan and its loading message omit provider branding. OpenAI receives the displayed public shop and product facts, with no seller API credentials, private data or visitor identifiers. The service caches one multilingual plan per identical snapshot and limits provider attempts including retries. When unavailable, the report gives a rule-based plan and offers retry after a one-minute cooldown. Max simultaneous public lookups is three per process.
- **Telegram QR sign-in.** On desktop, select “Sign in with a QR code” to request a QR. Opening or reloading the sign-in page, resizing it and finishing the rate-limit countdown do not initiate login. Requesting the code again reuses an unscanned link for the same browser, invitation and referral without extending its five-minute lifetime. After 15 new requests per IP in a 15-minute window, both sign-in buttons are disabled until the server’s Retry-After interval ends. The QR keeps a light Ocean background in both themes. The rounded QR and blue ripple adapt [mishanaer/qr](https://github.com/mishanaer/qr) at e4f2bbc (see `frontend/src/finance/login/qr/NOTICE.txt`). Scan with a phone, then approve in the bot within five minutes. Keep the original tab open. The existing browser-bound poll completes the session there. Phones retain the direct Telegram button.
- **Sign-in:** The Telegram sign-in screen uses the account language and theme controls. Desktop slides rotate every five seconds using localized, light 3× WebP images under `frontend/src/finance/login/screens`. Compact layouts omit the carousel. Telegram confirmation, cancellation, invitations and referral redirects use the existing session flow.
- **Separate from FalaqSync:** its own code, database, accounts and environment. Never copy FalaqSync's `.env`.

> **For agents:** read [AGENTS.md](AGENTS.md) before changing anything. Every change also updates this README (or the matching `docs/` page), `CHANGELOG.md` and the version, in the same commit.

## Contents

- [Quick start](#quick-start)
- [Deploy Birla on a Linux server](README.deploy.md)
- [Local Docker services](docs/docker.md)
- [How it runs](#how-it-runs)
- [Repository map](#repository-map)
- [Product areas](#product-areas)
- [Telegram](#telegram)
- [Uzum review auto-replies](#uzum-review-auto-replies)
- [Backups](#backups)
- [Configuration](#configuration)
- [Working on Birla](#working-on-birla)
- [Documentation index](#documentation-index)
- [Deliberate limits](#deliberate-limits)
- [Data meaning](#data-meaning), [Public market collector](#public-market-collector), [Competitor analysis](#competitor-analysis-birla--конкуренты), [CSV files](#csv-files), [Production preparation](#production-preparation)

## Quick start

**Server deployment** — [Follow the production README](README.deploy.md) for a fresh server or a migration from the live Mac, including HTTPS, Telegram, backups and recovery.

**Live local Docker service** — On the configured Mac, check `./docker-live.sh ps` and open [the app](http://127.0.0.1:5178/). This uses real accounts, private storage and one Telegram poller. Local access stays unrestricted. See [live setup and recovery](docs/docker.md#live-local-service).

**Docker preview** — Run `./docker-local.sh` and open [Birla on port 8878](http://127.0.0.1:8878/overview?demo=1). It uses its own database with Telegram, scheduled tasks and collection disabled. See [local Docker setup](docs/docker.md) for preview commands.

### Native installation

Requirements: Python 3.11+ (developed on 3.14), Node.js 22+ with npm, and a macOS or Linux shell (on Windows, use WSL).

```sh
git clone --branch feat/birla-buyouts-prototype https://github.com/Mukenzii/birla-uz.git
cd birla-uz
cp .env.example .env      # then fill in what you need; see Configuration
sh run.sh
```

`run.sh` creates `.venv`, installs `requirements.txt`, installs and builds the app and landing page into `frontend/dist`, then starts the server at http://127.0.0.1:8877. Sign in through Telegram. Demo mode is clearly labelled and never touches live seller data.

Later starts:

```sh
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8877 --workers 1
```

Always keep `--workers 1`. The schedulers run inside the server process, so a second worker would run every job twice.

For manual builds, run `npm ci` in both `frontend/` and `landing/` once per lockfile change. Rebuild both from the frontend and restart the backend:

```sh
cd frontend && npm run build && cd ..
```

Test public routing with the combined FastAPI or Docker server. For standalone landing development run `cd landing && npm run dev` on port 5179. Frontend hot reload during development: `cd frontend && npm run dev`, which serves on http://127.0.0.1:5178 and proxies `/api` to port 8877. Start the backend with `BIRLA_ORIGIN=http://127.0.0.1:5178` so the dev server's requests are accepted.

## How it runs

### Ports

| Port | What | Notes |
| --- | --- | --- |
| 8878 | Docker preview | Loopback only, mapped to container port 8877 |
| 80 / 443 | Production Compose proxy | Caddy forwards to the private app service |
| 8877 | FastAPI backend (`backend.main:app`) | Serves `/api/*` and the built frontend from `frontend/dist` |
| 5178 | Vite dev server or `vite preview` of `frontend/dist` | Proxies `/api` to 8877. The preview serves the last build, so rebuild to see frontend changes |

### Background workers (all in the one backend process)

| Worker | Module | When | Switch |
| --- | --- | --- | --- |
| Own-store Uzum sync | `uzum.py` via `main.scheduler` | every `BIRLA_SYNC_MINUTES` (30) per connection | `BIRLA_SCHEDULER` |
| WB/Ozon imports | `birla_marketplaces.worker` | resumable pages | `BIRLA_SCHEDULER` |
| Listing submissions | `birla_listings.worker` | queued explicit submissions only | `BIRLA_SCHEDULER` |
| Review auto-replies + Telegram receipts | `review_automation.worker` | every 10 min per workspace | `BIRLA_SCHEDULER` |
| Forecast history | `birla_forecast.history_worker` | daily snapshots | `BIRLA_SCHEDULER` |
| Backups | `backup.worker` | daily at or after 04:00 Tashkent | `BIRLA_SCHEDULER`, `BIRLA_BACKUP` |
| Public Uzum collector | `collector.worker` | idle until started in the UI | `BIRLA_COLLECTOR` |
| Telegram bot (long polling) | `telegram_bot.poller` | continuous | `BIRLA_TELEGRAM` |
| Trial expiry | `subscriptions.notice_worker` | Every 45 s, including overdue trials, with retry backoff | `BIRLA_ENV=production` and `BIRLA_TELEGRAM` |
| Referral payment alerts | `subscriptions.notice_worker` | After confirmation and retry every 45 s with backoff | `BIRLA_TELEGRAM` |
| Scheduled Telegram reports | `telegram_reports.reporter` | 30 s tick, Asia/Tashkent time | `BIRLA_TELEGRAM_REPORTS` |
| Uzum News monitor | `news_monitor.worker` | off: `uzumNews` feature is disabled | `BIRLA_NEWS` |

A restart marks any running sync as interrupted and retries it. It does not count as a sync failure for Telegram alerts.

### Running as macOS services

On the maintainer's Mac, both servers run as launchd agents that restart themselves:

- `io.birla.uz.backend`: uvicorn on 127.0.0.1:8877. Its environment (for example `BIRLA_TELEGRAM_REPORTS=0`) is set in the plist.
- `io.birla.uz.frontend`: `vite preview` of `frontend/dist` on port 5178.

Plists live in `~/Library/LaunchAgents/` and logs in `~/Library/Logs/Birla/`. Restart the backend with its own settings, then check the version:

```sh
launchctl kickstart -k gui/$(id -u)/io.birla.uz.backend
curl -s http://127.0.0.1:8877/api/health
```

The preview needs no restart after `npm run build`, because it serves the files from `dist` directly.

### Data

`data/` (gitignored) holds the SQLite database `analytics.sqlite3`, the development encryption key `local.key`, the Telegram token file and media. It is backed up daily into `backups/` (see [Backups](#backups)). Never commit either folder. Schema changes are additive migrations in `backend/db.py`: `CREATE TABLE IF NOT EXISTS` plus guarded `ALTER TABLE ... ADD COLUMN`, applied on startup.

## Repository map

```
backend/            FastAPI app, workers and marketplace adapters (Python)
  main.py           app, routes for core data, startup of all workers, static frontend
  db.py             SQLite schema and additive migrations
  backup.py         daily database/key backups, retention and restore
  security.py       sessions, roles (owner/editor/analyst), Fernet cipher, rate limits
  features.py       product feature flags from config/features.json
  locales/          notification-keys.json: Telegram templates that may be translated
frontend/           React + Vite app
  src/finance/      the Birla app: pages, routes.ts, api.ts, ui/ (UI kit), i18n/ (en.json, uz.json)
  index.html, finance.html   two build entry points
tests/              pytest suite (isolated temp databases, mocked marketplace/Telegram transports)
docs/               feature docs, method notes and synthetic CSV examples
config/features.json  product scope switches shared by backend and frontend
.github/            Telegram notification workflow for repository events
AGENTS.md           rules every agent must follow (versions, languages, safety)
CHANGELOG.md        dated release notes
```

Backend modules by area:

| Area | Modules |
| --- | --- |
| Subscriptions and referrals | `subscriptions.py`, `/subscriptions`, `/admin/users`, `/admin/subscriptions` ([setup and limits](docs/admin.md)) |
| Accounts, workspaces, roles | `birla_account.py`, `security.py`, `telegram_auth.py` (sign-in through the bot), `admin_api.py` (platform owners only) |
| Own Uzum store | `uzum.py` (Seller API sync), `birla_api.py`, `birla_catalog.py`, `birla_ops.py` (returns, warehouse, FBS/DBS, losses), `birla_tools.py`, `skus.py`, `analytics.py` |
| WB and Ozon | `birla_marketplaces.py`, `marketplace_data.py`, `marketplace_report.py` (currencies kept apart, settlements never shown as orders) |
| Product cards | `birla_listings.py`, `marketplace_listing.py`, `uzum_card.py`, `uzum_publishing.py`, `uzum_listing_*.py`, `uzum_catalog.py`, `listing_media.py`, `listing_translation.py`, `card_benchmark.py` |
| Reviews | `review_automation.py` (Uzum coworker session, inbox, auto-replies), `review_telegram.py` (receipts and edits through the bot), `uzum_employee.py` (seller-cabinet adapter) |
| Telegram | `telegram_bot.py` (linking, alerts, commands), `telegram_reports.py` (scheduled reports), `report_image.py`, `telegram_icons.py`, `notification_locale.py` (offline translation) |
| Forecasts and advice | `forecast_model.py`, `forecast_history.py`, `forecast_audit.py`, `store_forecast.py`, `birla_forecast.py` (optional OpenAI advice) |
| Public market | `collector.py`, `public_state.py`, `public_market.py`, `birla_market.py`, `birla_store.py`, `shop_lookup.py`, `competitors.py`, `competitors_api.py`, `birla_growth.py` |
| Retired | `news_monitor.py`, `uzum_news.py` (Uzum News, disabled since 0.10.1) |

## Product areas

Pages are defined in `frontend/src/finance/routes.ts`. Some are hidden by flags in `config/features.json`.

| Group | Pages | Flag |
| --- | --- | --- |
| Overview | Обзор (`/overview`), Маркетплейсы (`/marketplaces`, WB/Ozon) | |
| Sales and money | Аналитика, ABC-анализ, Финансы, Продажи и прибыль (`/buyouts`), Калькулятор | `advancedAbc` (ABC page), `advancedCalculator` (calculator extras) |
| Products and stock | Товары и остатки, Создать карточку (`/products/new`), Закупки и поставки, FBS/DBS заказы, Возвраты, Неликвиды, Потери и компенсации, ВГХ и хранение | `deadStock` (Неликвиды), `claims` (Потери и компенсации), `warehouse` (ВГХ и хранение) |
| Reviews | Отзывы и ответы (`/reviews`): Uzum inbox with auto-replies, templates, manual drafts | |
| Planning | Прогноз и советы, Бизнес-план, Рост магазина | `forecast`, `businessPlanner`, `growth` |
| Market research | Исследование рынка, Категории, Магазины рынка, Конкуренты, Сравнение товаров | `marketResearch` |
| Workspace | Магазины, Команда, Настройки, Помощь | `team` |

Current flags: `forecast`, `marketResearch`, `businessPlanner` and `team` are on. `advancedCalculator`, `advancedAbc`, `uzumNews`, `growth`, `deadStock`, `claims` and `warehouse` are off.

## Telegram

- **Free trial.** New trials last 7 days. Owners see the remaining days in the sidebar and a reminder during the final three days. Production sends the verified owner a localized private Telegram message linking to Subscriptions when the trial expires without renewal. Existing terms keep their dates. Local installations never send automatic expiry notices.
- **Subscription access.** In `BIRLA_ENV=production` expired and cancelled accounts see a locked overview and owners can open `/subscriptions`. The API checks each protected request. Open tabs check every 10 seconds and on focus. The workspace owner covers 2 coworkers on Standard or 5 on Business, including pending invitations. Existing never-subscribed stores keep access. Local development leaves access and invitations unrestricted. [Production rules](docs/admin.md#production-access).
- **Manage subscriptions.** In Admin → Users, choose Subscription on an existing account to switch its current plan, add days or calendar months, confirm immediate cancellation or assign a new plan. These changes preserve payment and referral history. [Rules and renewal handling](docs/admin.md#managing-existing-subscriptions).
- **Manual seller accounts.** Under [Admin → Users](docs/admin.md#manual-seller-accounts), platform admins can create a separate workspace for a Telegram phone number and assign Trial, Standard or Business. The user verifies the number when signing in. Choose 1, 3, 6 or 12 calendar months when granting Standard or Business. The same presets and custom extensions are available in Users → Subscription. A grant does not count as revenue.
- **Subscriptions and referrals.** Sellers can compare monthly plans and open an editable purchase message to the configured Telegram sales account. Use `/referral` to get a personal link and `/admin` for the owner panel. Confirm actual payments manually. A new customer’s first payment earns the referrer 10% off one future payment. [Setup and limits](docs/admin.md).
- **Sign-in and linking:** the site has one "Войти через Telegram" button and every step happens in the bot (`telegram_auth.py`). Each linked chat keeps its own language, quiet hours and per-kind switches ([docs/notification-settings.md](docs/notification-settings.md)).
- **Alerts** (`telegram_bot.py`): new orders, buyouts/cancellations/returns, FBS/DBS orders to accept, logistics dearer than at order time, review receipts, low and out-of-stock, back in stock, paid storage, changed dimensions, blocked products, lost or defective units, market hits and rivals running out, and sync problems.
- **Sync problems:** "Uzum sync failed" is sent only after a connection has kept failing for `BIRLA_SYNC_ALERT_MINUTES` (120), once per outage. Brief network drops and restarts stay silent, and recovery is never announced (0.10.5, 0.10.6).
- **Scheduled reports** (`telegram_reports.py`): morning 08:00, yesterday 08:05, plan 09:00, evening 21:00 and weekly on Sunday at 19:00, Asia/Tashkent time. Each is one photo with a formatted caption ([docs/telegram-report-images.md](docs/telegram-report-images.md)). Turn the reporter off with `BIRLA_TELEGRAM_REPORTS=0`. The local service currently runs with reports **off**.
- **Icons:** messages and buttons use the BirlaBlueMotion custom emoji pack (`telegram_icons.py`). Telegram retries without icons if it rejects them.
- **Translation:** messages are written in Russian and translated offline per chat from `notification-keys.json` plus `frontend/src/finance/i18n/{en,uz}.json`. Customer text, product, store and workspace names are never translated.

## Uzum review auto-replies

Details are in [docs/uzum-coworker-replies.md](docs/uzum-coworker-replies.md). In short:

- The owner connects an Uzum Seller account (owner or employee) with review permissions. The password is used once and only encrypted session tokens are stored.
- Rules: selected shops, ratings (default 4–5), reply language and one saved template per rating. No AI text is sent.
- By default only reviews left after automation is switched on are answered, at most 20 per 10-minute check. Every send checks for an existing reply, claims the review durably before posting, verifies the result and never repeats an uncertain send.
- **Answer older reviews too** (0.11.0): an owner-confirmed opt-in that also answers older unanswered reviews through the same path, new reviews first. It is cleared by stopping it, pausing automation, saving rules or reconnecting.
- Replies to older reviews are spaced a random 5–10 seconds apart (`OLDER_REPLY_GAP` in `review_automation.py`, 0.11.2). The wait happens outside the workspace lock, and the rules are re-read before each reply, so stopping or pausing takes effect before the next one.
- The inbox under Отзывы и ответы → Автоматизация is paged on the server at 4 reviews per page (0.10.4).

## Backups

`backend/backup.py` makes one archive a day: `backups/birla-YYYYMMDD-HHMMSS.tar.gz`, mode 0600, gitignored. Added in 0.11.1.

- **Contents:** a consistent `VACUUM INTO` snapshot of the live database (taken while the server keeps writing and checked with `PRAGMA quick_check`), `local.key`, `telegram.token`, `listing-media/` and a `manifest.json` with the time, version and workspace count.
- **When:** the backend's worker checks every 10 minutes and backs up once per Tashkent day, at or after `BIRLA_BACKUP_HOUR` (04:00). A Mac that slept through 04:00 backs up when it wakes.
- **Retention:** the newest `BIRLA_BACKUP_KEEP_DAILY` (5) archives plus the newest archive of each of the last `BIRLA_BACKUP_KEEP_WEEKLY` (4) weeks. That covers about a month in under 2 GB.
- **Disk guard:** a run is skipped, not attempted, when it would leave less than `BIRLA_BACKUP_MIN_FREE_MB` (1024) free. The snapshot briefly needs about the database's size (1.2 GB) before it is compressed (about 190 MB).
- **Result:** `backups/status.json` records the last run (`ok`, archive, size, or the reason it failed or was skipped). Failures are also logged as `Backup failed` in the backend log.

```sh
.venv/bin/python -m backend.backup            # back up now
.venv/bin/python -m backend.backup --list     # list archives
```

**Restoring:** stop the backend first (`launchctl bootout gui/$(id -u)/io.birla.uz.backend`), then run:

```sh
.venv/bin/python -m backend.backup --restore backups/birla-YYYYMMDD-HHMMSS.tar.gz
```

Restore checks the archive's database before touching anything. It then replaces the database, key, token and media, keeps the current ones beside them with a `.before-restore-<time>` suffix, and deletes the old `-wal`/`-shm` files. Start the backend again with `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.birla.uz.backend.plist`.

**Limits:** archives sit on the same disk as the data, so they protect against corruption, bad migrations and mistakes, not against losing the machine. Copy them somewhere else, for example an external drive, by setting `BIRLA_BACKUP_DIR`. Each archive contains the encryption key next to the data it protects, so keep any copy private. In production, where `BIRLA_ENCRYPTION_KEY` is set as an environment variable, the key is not in the archive and must be backed up separately.

## Configuration

Settings come from environment variables and the local `.env` file. Existing environment variables take precedence. See `.env.example`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BIRLA_DOMAIN` | unset | Required by the production Compose overlay for HTTPS, browser origin and public links |
| `BIRLA_ENV` | `development` | `production` enforces subscriptions and team limits, enables trial expiry reminders, enables secure cookies and requires `BIRLA_ENCRYPTION_KEY` |
| `BIRLA_ORIGIN` | `http://127.0.0.1:8877` | Comma-separated browser origins allowed to send changes |
| `BIRLA_PUBLIC_URL` | empty | App address used in Telegram links (for example a LAN address) |
| `BIRLA_ENCRYPTION_KEY` | generated into `data/local.key` in development | Fernet key for stored marketplace credentials and sessions |
| `BIRLA_DATA_DIR` | `./data` | Database, key and media location |
| `BIRLA_SCHEDULER` | `1` | Own-store sync, marketplace, listing, review and forecast workers |
| `BIRLA_SYNC_MINUTES` | `30` | Minutes between own-store Uzum syncs |
| `BIRLA_SYNC_ALERT_MINUTES` | `120` | How long sync must keep failing before the Telegram alert |
| `BIRLA_TELEGRAM` | `1` | Telegram bot polling and alerts |
| `BIRLA_TELEGRAM_TOKEN` | empty (`data/telegram.token`) | Bot token from @BotFather |
| `BIRLA_TELEGRAM_REPORTS` | `1` | Scheduled Telegram reports |
| `BIRLA_OPENAI_API_KEY` / `BIRLA_OPENAI_MODEL` | empty / `gpt-5.6` | OpenAI key for forecast and guest advice. Model override applies to forecast only |
| `BIRLA_TRIAL_MODEL` / `BIRLA_TRIAL_AI_DAILY_LIMIT` | `gpt-4.1-mini` / `60` | Public report model and maximum calls in a rolling 24 hours. Set the limit to zero to disable new AI calls |
| `BIRLA_PAYOUT_HOLD_DAYS` / `BIRLA_DELIVERY_DAYS` | `10` / `3` | Payout timing assumptions in finance views |
| `BIRLA_COLLECTOR` | `1` | Public collector worker (still waits for **Ishga tushirish**) |
| `BIRLA_COLLECT_INTERVAL` | `2` | Seconds between collector requests |
| `BIRLA_SHOP_REVISIT_HOURS` / `BIRLA_PRODUCT_REVISIT_HOURS` | `24` / `72` | Revisit intervals |
| `BIRLA_SHOP_SHARE` | `3` | Shop pages fetched per product page |
| `BIRLA_PLATFORM_ADMINS` | unset | Admin email allowlist. When unset admin routes check the local `platform-admins.json` file. Explicitly empty denies access. Collector permissions are documented separately below. |
| `BIRLA_SALES_TELEGRAM` | empty | Public Telegram username for seller subscription enquiries. Buying from the UI is disabled if missing. |
| `BIRLA_NEWS` | `1` | Uzum News monitor; has no effect while the `uzumNews` feature is off |
| `BIRLA_BACKUP` | `1` | Daily backup worker (also needs `BIRLA_SCHEDULER`) |
| `BIRLA_BACKUP_DIR` | `./backups` | Where archives are written |
| `BIRLA_BACKUP_HOUR` | `4` | Earliest Tashkent hour for the daily backup |
| `BIRLA_BACKUP_KEEP_DAILY` / `BIRLA_BACKUP_KEEP_WEEKLY` | `5` / `4` | Retention |
| `BIRLA_BACKUP_MIN_FREE_MB` | `1024` | Free space a backup must leave, or it is skipped |

Fonts: the UI kit and Telegram images use bundled Onest fonts under the SIL Open Font License (`backend/assets/reports/OFL.txt`).

## Working on Birla

The full rules are in [AGENTS.md](AGENTS.md). The essentials:

1. **Document as you go.** Every change or addition updates this README (or its `docs/` page) so the next agent can follow it.
2. **Version and changelog.** Each user-visible change bumps the version (`cd frontend && npm version patch|minor --no-git-tag-version`) and adds a dated `CHANGELOG.md` entry describing what actually shipped and what was not verified.
3. **Three languages.** Every user-facing string needs entries in `frontend/src/finance/i18n/en.json` and `uz.json`. Telegram templates with placeholders also go in `backend/locales/notification-keys.json`.
4. **Check before committing:**

   ```sh
   .venv/bin/python -m pytest -q                       # backend
   node frontend/src/finance/i18n/i18n.test.cjs         # translations
   for f in frontend/src/finance/*.test.cjs frontend/src/finance/ui/*.test.cjs; do node "$f"; done
   node frontend/src/finance/ui/audit.mjs               # UI kit contract
   cd frontend && npm run build                         # TypeScript + production build
   ```

5. **Restart and confirm:** restart the backend and check that `/api/health` and the built frontend report the new version.
6. **Never commit** `data/`, `backups/`, `.env`, keys, tokens or personal instruction files such as `CLAUDE.md`. The GitHub repository is public.
7. **Pushes notify the team:** `.github/workflows/telegram.yml` posts pushes, PRs, issues and releases to the team's Telegram group. Fetch before pushing, because other agents commit to the same branch. Tag each pushed release `vX.Y.Z` and never move a published tag.
8. **Safety:** marketplace writes (replies, card submissions) are never blindly retried, and tests must use mocked transports. Do not post to live Uzum, WB, Ozon or Telegram while testing.

## Documentation index

| Doc | Topic |
| --- | --- |
| [docs/mvp-scope.md](docs/mvp-scope.md) | Original MVP scope |
| [docs/uzum-coworker-replies.md](docs/uzum-coworker-replies.md) | Review auto-replies, older-review opt-in, Telegram receipts, seller-cabinet contract |
| [docs/notification-settings.md](docs/notification-settings.md) | Telegram notification controls |
| [docs/telegram-report-images.md](docs/telegram-report-images.md) | Report images |
| [docs/MARKETPLACES.md](docs/MARKETPLACES.md) | Ozon and Wildberries analytics |
| [docs/marketplace-products.md](docs/marketplace-products.md), [docs/listing-fields.md](docs/listing-fields.md), [docs/uzum-seller-form-api.md](docs/uzum-seller-form-api.md), [docs/product-card-translation.md](docs/product-card-translation.md) | Product creation, forms, translation |
| [docs/forecast-method.md](docs/forecast-method.md) | Forecast method |
| [docs/admin.md](docs/admin.md) | Platform administration |
| `docs/*.csv` | Synthetic CSV import examples |
| [AGENT_HANDOFF.md](AGENT_HANDOFF.md) | Historical handoff notes from early development (Dec 6); partly outdated |

## Deliberate limits

This is a runnable product in active development, not a finished public SaaS.

- Public market coverage grows with collection time. At the default pace (one request every 2 s, one worker), a full pass over about 35.7k shops takes about 20 h, and about 1.6M products takes weeks. History starts when collection starts. Estimates are not verified revenue or profit.
- Automated tests use isolated databases and mocked marketplace and Telegram transports. They do not prove that every external operation succeeds in production.
- Uzum card creation prepares drafts and submits only on an explicit action. WB/Ozon listing adapters need marketplace credentials, and real publication depends on account permissions and moderation ([marketplace scope](docs/marketplace-products.md)).
- Review replies need a connected Uzum Seller account with review permissions and use internal seller-cabinet endpoints, which Uzum may change.
- SEO checks phrase presence, not search rank or volume. Seasonality and storage pricing show missing-data limits explicitly.
- Not built yet: integrated checkout, recurring payments, per-plan store quotas, email delivery and verification, password reset, MFA, tenant deletion, a production recovery console.
- SQLite and in-process single-worker scheduling suit local and small deployments. A public launch needs durable job scheduling, production migrations and backups, monitored HTTPS hosting and a security review.

## Data meaning

Own-store sales are grouped by order date, not payment settlement date. Sold units are issued units net of cancellation/returns. Revenue is net sold quantity × seller price, before fees. It is not bank cash received.
Commission and logistics come from reported fields; missing fields make financial totals unavailable. Current cost entries apply across the viewed history; historical cost versioning is not implemented. Contribution subtracts costs and selected expenses and excludes tax. Do not treat it as audited net profit. Expense categories must be reconciled to avoid fees counted twice.
Each SKU stays separate. Unknown stock stays null, not zero. Replenishment assumes the viewed period's average daily pace and 30-day target; it does not model future demand or suppliers.
Uzum refresh retrieves the last 90 days and retains older imported history. CSV reports only cover uploaded rows; missing dates are not proof of zero sales.
Market estimates use the latest eligible observation as of the report end date: price × weekly buyer counter. Store/category totals cover observed products only. Different observations can have different timestamps, and historic price/counter errors affect estimates.

## Public market collector

Three data classes stay separate: own-store data (authorized Seller API / CSV, tenant scoped), public observations (shared `pub_*` tables, identical for every business), and derived estimates (computed columns, always labelled *Taxmin*). Demo data never enters either store.

How it works (`backend/collector.py`, `backend/public_state.py`, `backend/public_market.py`):
- Discovery only through feeds Uzum advertises: `/uz/sitemaps/sitemap.xml` → `shops.xml` (all shops) and `products_N.xml` (one URL per SKU; deduplicated by product id, RU/UZ merged). Product shards are read lazily when the product queue runs low.
- robots.txt is read and applied (`*` group, wildcards, longest match). Only `https://uzum.uz/uz/shop/<slug>` and `/uz/product/<slug>-<id>` pages are fetched. Redirects may only pass through `uzum.uz` / `id.uzum.uz` (anonymous cookie hop), max 6; page bodies are capped at 3 MB, sitemaps at 15 MB.
- Page state is read with a restricted AST reader (esprima). No eval, no JS VM. Product pages fall back to JSON-LD when the state is unreadable. A page must match the requested shop/product.
- 401/403 or a final page off `uzum.uz` pauses the collector with a reason. 429/503 holds work for Retry-After (60 s–6 h). Ten consecutive shape failures pause it as a schema change. Failed targets back off exponentially; the last good snapshot is never erased.
- Shops revisit every 24 h, products every 72 h (`BIRLA_SHOP_REVISIT_HOURS`, `BIRLA_PRODUCT_REVISIT_HOURS`). Pace `BIRLA_COLLECT_INTERVAL` seconds (default 2). `BIRLA_COLLECTOR=0` disables the worker thread. The worker does nothing until started from **Bozor holati**.
- Who may start/pause: emails in `BIRLA_PLATFORM_ADMINS`; if unset, any owner in development and nobody in production. Owners/editors can queue a single shop/product URL (200/day per business); it is also added to that business's watchlist.

What a shop page gives: id, title, rating, review count, public orders counter, total products, official/brand flags, registration date, top-level category counts and the first 24 listed products (sell/full price, rating, reviews, FBO/FBS). Seller legal/account details on the page are not stored.
What a product page gives: category path, rating, reviews, rounded public orders counter (`1000` shown as `1000+`), public available amount (marketplace availability, **not** FBS stock), SKU sell/card/full prices. The public `purchasePrice` field is not stored and is not a seller cost.

Estimate definitions:
- *Buyurtma / kun* = growth of a shop's public orders counter between the latest observation and the oldest one 20 h–8 days earlier, divided by elapsed days. Any decrease inside the window → empty (counter correction), never negative. A single observation → empty.
- *Tushum / kun (taxmin)* = orders per day × median sell price of that shop's listed products in the latest observation. Listed products are the first page only, so the median may not represent the shop's actual basket.
- *Sharh / kun* for products = review-count growth between shop-listing observations 20 h–8 days apart. Reviews are a velocity signal, not unit sales.
- Product rounded lifetime counters are never multiplied into revenue. Stock decreases are not used as sales.

## Competitor analysis (Birla → Конкуренты)

Open `http://127.0.0.1:5178/finance.html#/competitors`, enter your Uzum store (link or address) and press **Анализировать**. Code: `backend/competitors.py`, routes in `backend/competitors_api.py`:

- `GET /api/birla/competitors?shop=` returns the analysis (or `pending` while the store is queued).
- `GET /api/birla/competitors/search?q=` suggests stores.
- `POST /api/birla/competitors/analyze {shop}` queues the pages that improve the analysis (owner/editor, 50 a day per business).

Algorithm, public Uzum pages only:

1. **Profile.** Sections and product counts (shop page), leaf categories (product pages), product-title words, review-weighted average price, rating, reviews, discount share, FBO share.
2. **Candidates.** Shops sharing a section or leaf category, plus shops whose product titles contain the seller's characteristic words.
3. **Similarity.** With leaf data on both sides: 0.45·(0.6·leaf + 0.4·section) + 0.35·text + 0.20·price. Without it: 0.30·(0.5·section) + 0.50·text + 0.20·price. Text is the TF-IDF cosine of titles; price is exp(−|ln(a/b)|). A shop counts only if titles (≥ 0.08) or leaf categories (≥ 0.2) overlap.
4. **Revenue estimate (monthly).** Orders/month × average order price. Orders/month come from counter growth between two visits 20 h–8 days apart; until then, lifetime orders ÷ months since registration. This is an estimate from public counters, not verified revenue.
5. **Main competitor.** Highest threat = similarity² × √(revenue ÷ largest candidate revenue).
6. **Tips.** Rule checks against the main competitor and the top-5 group: price gap, rating gap with the weakest products, reviews per order, assortment, categories competitors sell and you don't, discounts, FBO share, products without reviews, competitor best-sellers you have nothing like, official status.

**Analyse** also queues your store, your products' pages (leaf categories and order counters), the top competitors' best products, and unvisited same-niche stores (store address contains a niche word). These are queued at priorities 1–3, so they run before the general crawl. Accuracy grows with collector coverage, shown under the report.

## CSV files

Examples in docs/ are synthetic and explicitly labeled. UTF-8 with headers. Blank stock means unknown. Money is integer UZS. Orders require line id, order id, SKU, store, date, units and fee fields. Product SKU keys must be globally unique within a business; recommended format shopId:skuId. Product and order SKU values must match. Reimporting the same key replaces it; all rows validate before commit. Do not mix overlapping CSV and API order sources without reconciling IDs.
Observation times need timezone offsets. The source column records provenance. Only import data you are authorized to use.
Invites are shown as a code for the owner to share manually. The recipient registers using the invited email, accepts the code under Jamoa, then changes workspace under Sozlamalar.

## What the tests cover

Tests cover the public-state parser (malicious input, size/complexity limits), shop/product fixtures, JSON-LD fallback, robots rules, URL canonicalisation, redirect/host limits, block/rate-limit/schema-change handling, snapshot preservation, estimate windows, public route permissions and watchlist isolation, plus business isolation, role enforcement, invite identity, secret encryption, atomic CSV validation, date comparisons, missing costs, unknown stocks, estimate windows, pagination, retries and failed-import preservation.

## API references

[Uzum public OpenAPI schema](https://api-seller.uzum.uz/api/seller-openapi/swagger/api-docs) was reviewed for /v1/shops, /v1/product/shop/{shopId}, /v1/finance/orders and /v1/finance/expenses. Connector only sends GET requests. Bounded retries honor Retry-After; no undocumented global quota is assumed.

[shadcn documentation](https://ui.shadcn.com/docs/components) describes the real component sources copied from the existing app. Branding assets belong to the existing Falaq project.

## Production preparation

Keep this separate from FalaqSync's service, database, domains and environment. BIRLA_ENV=production requires BIRLA_ENCRYPTION_KEY (Fernet). Persist/back up both the database and encryption key privately. Losing the key prevents decrypting connections. Set BIRLA_ORIGIN to the exact HTTPS origin. Run one worker only until the scheduler is moved to a durable worker. Expose through an HTTPS proxy; do not expose the development port publicly. See the limits above before a multi-business public launch.

The Uzum News page was removed in 0.10.1. The disabled `uzumNews` feature keeps the feed and monitor inactive while existing articles stay in storage.
