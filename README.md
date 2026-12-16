# Birla

Current release: **0.3.0**. See [release notes](CHANGELOG.md) and [current feature scope](docs/mvp-scope.md). The sidebar, About page and backend health endpoint use the same version from `frontend/package.json`.

Multi-business Uzum analytics: own-store reporting from the Uzum Seller API, plus a public-market collector that observes Uzum shop and product pages over time. FastAPI + SQLite backend, React + shadcn/Radix + Recharts frontend, Uzbek UI. Separate from FalaqSync: its own code, database and accounts.

## How to run

### Requirements

- Python 3.11 or newer (developed on 3.14)
- Node.js 22 or newer with npm
- macOS or Linux shell (Windows: use WSL)

### First run

```sh
git clone --branch feat/birla-buyouts-prototype https://github.com/Mukenzii/birla-uz.git
cd birla-uz
sh run.sh
```

`run.sh` creates `.venv`, installs `requirements.txt`, installs and builds the frontend (`frontend/dist`), then starts the server on http://127.0.0.1:8877.

Open http://127.0.0.1:8877 and sign in through Telegram. Workspaces, connected stores and permissions are kept separate. Demo mode, when selected, is explicitly labelled and does not use live seller data.

### Later starts

```sh
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8877 --workers 1
```

Rebuild the UI after frontend changes, then restart the server:

```sh
cd frontend && npm run build && cd ..
```

Keep `--workers 1`: the own-store scheduler and the public collector run inside the server process.

### Collect public Uzum market data

1. Sign in as a business owner and open **Bozor tadqiqoti → Bozor holati**.
2. Press **Ishga tushirish**. The collector reads Uzum's sitemaps, then visits shop and product pages one at a time (default: one request every 2 seconds).
3. Watch coverage on the same page; press **To‘xtatish** to pause. Progress is saved in the database and resumes after restart.
4. To check a specific shop or product sooner, paste its `https://uzum.uz/uz/shop/...` or `/uz/product/...` link into **Navbatga qo‘shish**.

Shops get orders-per-day and revenue estimates after a second visit (at least 20 hours later). A full pass over all shops takes about a day; products take weeks.

### Connect your own Uzum store

Open **Ish maydoni → Do‘konlarni ulash**, enter a name and your Uzum Seller API key. The key is encrypted at rest and imports run every two hours while the server is up. CSV imports are available on the product, order and market pages (examples in `docs/`).

### Configuration

Settings come from environment variables and the local `.env` file (existing environment variables take precedence; see `.env.example`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `BIRLA_ENV` | `development` | `production` enables secure cookies and requires `BIRLA_ENCRYPTION_KEY` |
| `BIRLA_ORIGIN` | `http://127.0.0.1:8877` | Exact browser origin allowed to send changes |
| `BIRLA_ENCRYPTION_KEY` | generated into `data/local.key` in development | Fernet key for stored API keys |
| `BIRLA_DATA_DIR` | `./data` | SQLite database and local key location |
| `BIRLA_SCHEDULER` | `1` | Own-store import scheduler on/off |
| `BIRLA_COLLECTOR` | `1` | Public collector worker on/off (it still waits for **Ishga tushirish**) |
| `BIRLA_COLLECT_INTERVAL` | `2` | Seconds between collector requests |
| `BIRLA_SHOP_REVISIT_HOURS` / `BIRLA_PRODUCT_REVISIT_HOURS` | `24` / `72` | Revisit intervals |
| `BIRLA_SHOP_SHARE` | `3` | Shop pages fetched per product page |
| `BIRLA_PLATFORM_ADMINS` | empty | Comma-separated emails allowed to start/pause the collector; empty = any owner in development, nobody in production |

Example:

```sh
BIRLA_COLLECT_INTERVAL=3 .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8877 --workers 1
```

`data/` holds the database and encryption key. It is gitignored; back it up privately and never commit it.

### Fonts

Birla uses the shared UI kit with bundled Onest fonts. Telegram images use a bundled Onest font under the SIL Open Font License; see `backend/assets/reports/OFL.txt`.

### Frontend development

```sh
cd frontend && npm run dev
```

Run the backend with `BIRLA_ORIGIN=http://127.0.0.1:5178` so the dev server's requests are accepted.

### Tests

```sh
.venv/bin/python -m pytest -q
cd frontend && npm run build
```

## Working now

- Telegram sign-in, expiring cookie sessions, tenant-scoped queries and owner/editor/analyst roles. Team management and Telegram invitations are enabled.
- Uzum read-only connector: discover authorized shops, SKU catalog, finance orders and expenses. Queued in-process import every two hours while the server runs. API keys encrypted at rest; not returned to the browser.
- Dashboard and SKU drilldown, daily/weekly/monthly/custom filters, equal elapsed-weekday comparison, sales, returns/cancellations, stock cover, replenishment suggestion, ABC and inactive inventory.
- Expense entry, current SKU costs, contribution calculation, unit economics calculator.
- Atomic CSV imports, CSV exports, import status and audit history.
- Public Uzum market collector (shared dataset, see below): sitemap discovery, shop and product page observations, history, shop orders-counter growth and labelled revenue estimates, product radar, categories, rising shops/products, shop comparison, watchlist, manual URL queue.
- CSV external-market observation import (kept separate from live collector data).
- Connected Uzum reviews, configurable automatic reply templates, Telegram receipts including customer names, and confirmed manual replacements through the bot.
- Localized UI, responsive sidebar, visible active filters, bundled Onest fonts, loading/error/empty states.

## Deliberate limits

This is a runnable first version, not a complete product or a public SaaS launch.
- Public market coverage grows with collection time. At the default pace (1 request / 2 s, one worker) a full pass over ~35.7k shops takes ~20 h and ~1.6M products (49 sitemap shards, ~32k unique products each) takes weeks. There is no purchased historical dataset or third-party data access; history starts when collection starts. Estimates are not verified revenue or profit.
- Own-store Uzum reporting is used with connected seller accounts. Automated tests use isolated databases and mocked marketplace transports; those checks are not proof that every external marketplace operation succeeds in production.
- Uzum card creation prepares drafts and exports for the seller cabinet; it does not claim direct public-API publication. WB/Ozon listing adapters require marketplace credentials and validation; real publication remains subject to account permissions and moderation. See [marketplace scope](docs/marketplace-products.md).
- Review replies require a connected Uzum Seller account with the necessary permissions. Automatic replies check every ten minutes and use saved templates; ambiguous writes are not automatically repeated.
- SEO is phrase-presence checking, not search rank/volume. Seasonality and storage pricing explicitly show missing-data limitations.
- No subscriptions/payment processing, email delivery, email verification, password reset, MFA, tenant deletion workflow or production recovery console yet.
- SQLite and an in-process single-worker scheduler suit local evaluation. Before public SaaS launch, use durable job scheduling, production migrations/backups, monitored HTTPS deployment and a security review.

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

### Uzum News

The scheduler checks the [seller news carousel](https://seller.uzum.uz/#news), [seller agreement](https://seller.uzum.uz/seller/agreement/), [privacy policy](https://legal.uzum.uz/privacy-policy.html) and [personal data policy](https://legal.uzum.uz/personal-data-processing-policy.html) every six hours. Public news is rendered in an isolated browser without any seller login. Install the Python requirements and Google Chrome or run `.venv/bin/python -m playwright install chromium` under the backend account. Run the backend as a non-root user. Set `BIRLA_NEWS=0` or disable the scheduler to stop checks and generation.

The first successful scan stores policy baselines and queues only the newest news item. Subsequent scans check the visible carousel for new and revised cards and re-read the three leading announcements. Older announcements outside that carousel, linked documents and seller-only notices are outside coverage. The monitor compares the main text of each policy, ignoring formatting. Failed checks leave the last successful baseline in place. Failed drafting retries with backoff starting at 15 minutes. Source times and retries appear in the review queue.

Birla sends public news text or changed policy passages to the configured OpenAI model using the existing server key. Generated Russian, English and Latin-script Uzbek copies are drafts. No article appears in the reader feed until explicitly approved. Configure the reviewer with a JSON array of internal Birla user IDs in `data/news-reviewers.json` or comma-separated IDs in `BIRLA_NEWS_REVIEWERS`. An absent or empty list grants nobody access. Workspace and platform roles alone never grant publishing rights. Use **Uzum News → For review** to compare the source, edit the three translations, save, dismiss or approve. Move a published article back to drafts to withdraw it before editing.
