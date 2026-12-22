# Changelog

## 0.23.1 — 2026-12-22

- Use the responsive split landing as the public home alongside on-demand Telegram QR sign-in. Keep the standard local development ports 5179 and 8877.

## 0.23.0 — 2026-12-22

- Add on-demand desktop QR sign-in using the existing Telegram approval flow. Keep direct sign-in on phones. Render rounded codes locally with a Telegram logo, light Ocean background and a blue ripple that respects reduced motion.
- Reuse unscanned links in the same browser and invitation or referral context without extending expiry. Show the remaining cooldown, then re-enable sign-in without an automatic request.

## 0.22.1 — 2026-12-22

- Enlarge the mobile split hero title and keep the three localized lines.
- Hide the pinned store form at widths up to 900px in the split landing preview.
- Share desktop navigation links with the burger menu and include sign-in and free analysis.
- Share the floating header glass background and blur with the mobile navigation menu.
- Keep the gray sign-in background in the white header.
- Add a lighter version of the pricing particles behind the hero.
- Preview a responsive split landing hero with aligned 24px side margins (12px on phones), a globe menu with independent background blur and an 8px gap below the floating header, top-aligned desktop copy, an inline store check and a tilted dashboard preview without playback controls.

## 0.22.0 — 2026-12-22

- Grant seven free days on new Telegram signups and fresh admin trials. Keep existing end dates and the independent three-store analysis allowance. Update Russian, Uzbek and English copy.
- Show remaining trial days, a reminder in the last three days, and an expiry overview with plan benefits. Only owners can renew. Retain production enforcement and automatic access checks. Pause automatic review replies while locked.
- Refresh pending orders and reject stale purchase forms. No sales contact is bundled.
- Add reduced-motion-aware particles on sign-in and pricing, plus the animated diamond on pricing and renewal. Use the Island surface for dark-mode renewal.

## 0.21.0 — 2026-12-22

- Added side-by-side profiles of the seller and each rival on the landing report. Switch rivals for free to inspect public price distributions, discounts, fulfilment, review trends, and linked products. Previous reports can upgrade in place.

- Removed the OpenAI badge and provider name from the public seven-day plan and its loading message in all three languages. Recommendations and fallback behavior are unchanged.

## 0.20.0 — 2026-12-22

- Added title-level price comparisons to the free Uzum analysis, with direct links, observed prices, review counts and the largest price differences. Titles alone cannot confirm identical variants.
- Added review concentration, competitor benchmarks, listings without reviews and a seven-day experiment linked to a specific offer. The sign-up prompt explains how to check profit using connected data.
- Earlier reports can be upgraded once without consuming a new store allowance. The public analysis continues to work without OpenAI.

## 0.19.0 — 2026-12-22

- Added a public, multilingual Uzum store report on `/store-analysis` with Birla UI kit cards, rival comparisons, product review signals and a sign-in call to action. Only public observations are used. Coverage varies by store.
- Allowed three distinct successful store reports per browser. Saved reports, language changes, unsuccessful lookups and AI retries do not consume additional reports. Account access and trial durations are unchanged.
- Added a seven-day OpenAI plan in three languages, cached per public snapshot, with a bounded request budget and local advice when the provider is unavailable.

## 0.18.1 — 2026-12-22

- Made English, Russian and Uzbek directly selectable in the landing header at all screen sizes. Sign-in stays visible on phones.
- Matched the dashboard preview, navigation labels, page description and price formatting to the selected language. The preview uses the same sample screens as sign-in.
- Fixed language selection after reload on translated links and when English is the browser’s first supported language. The switch keeps referral codes and section anchors intact.

## 0.18.0 — 2026-12-22

- Added admin presets for 1, 3, 6 and 12 calendar months on new Standard and Business grants, inactive accounts and extensions. Custom day and month extensions remain available. Existing terms, trial rules, prices and payment records are unchanged.
- Integrated the multilingual landing page into the Docker and native server builds. Guests see it before signing in. The Telegram login link preserves language and referral codes. Direct invitations and authenticated sessions keep their existing destinations.
- Corrected the landing trial text to three days. The store form prefills the signed-in competitor search for confirmation. The seller guide defaults to the getting-started section.

## 0.17.1 — 2026-12-21

- Updated Telegram sign-in and confirmation with language and theme controls, a responsive layout and four localized static product previews on desktop. The Telegram API and account access rules are unchanged.

## 0.17.0 — 2026-12-21

- New Telegram registrations and new admin trial assignments receive 72 hours. Existing terms and manual extensions keep their dates. Updated the Russian, English and Uzbek interface.
- Production sends a private Telegram renewal prompt for an expired trial, including missed expirations. Successful sends are recorded per trial. Local access remains unrestricted and automatic expiry prompts stay off.
- Added a separate live Mac Docker profile for the existing database, Telegram bot and LAN app. Scheduled report delivery remains off in this profile. Verified local health and one labeled private test. Production enforcement and scheduled delivery were tested with disposable accounts and mocked Telegram.

## 0.16.0 — 2026-12-21

- Added a multi-stage Docker build, one non-root API worker serving the built frontend, a health check and separate data and backup volumes.
- Added an isolated local preview on port 8878 and an optional production Compose overlay with Caddy HTTPS. External jobs default to off. Production requires private configuration and an explicit Telegram cutover.
- Verified the ARM64 preview, backup persistence across recreation and VM restart, report rendering in three languages and HTTPS routing with an isolated local certificate. No public deployment, live Telegram login or seller data migration was performed.

## 0.15.0 — 2026-12-21

- In production, expiry and cancellation restrict seller access to Subscriptions. The API enforces coverage on every protected request and the UI checks open tabs every 10 seconds and on focus. Confirmed renewals and active admin assignments restore access without another login.
- Store owners cover their team. Standard includes two coworkers and Business includes five. Trials and existing stores without a plan get two. Pending invitations reserve places. Downgrades preserve members. The Team and Subscriptions pages show the allowances in all three languages.
- Local access and invitations remain unrestricted. Existing stores without subscription history keep access until their first term ends. Allowlisted admins retain access. No accounts or terms are migrated.
- Production Telegram reports, store alerts, data commands and review actions respect access. Marketplace sync and configured automations continue. Payment confirmation remains manual and store quotas are not enforced.
- Tested with disposable accounts. No real purchases, invitations or Telegram messages were used for verification.

## 0.14.1 — 2026-12-21

- Product comparison now localizes metric labels and the out-of-stock state while preserving marketplace product names.
- Score badges, chart currency and recommendations follow the selected language.

## 0.14.0 — 2026-12-21

- Platform admins can change the current plan, extend coverage by days or calendar months, cancel current and scheduled coverage with confirmation, and assign a new plan to an inactive seller.
- Seller and admin views now reflect manual edits. Confirmed payments, referral rewards and account data remain unchanged. Cancellation does not refund payments or block software access.
- Added audit records and stale-edit protection. Verified the workflows with disposable accounts in English, Russian and Uzbek.

## 0.13.0 — 2026-12-21

- Platform admins can add a seller from Users with a Telegram phone number, optional workspace name and an initial plan. Trial runs for five days. Standard or Business starts immediately for one calendar month.
- The directory and seller page show assigned coverage. Renewals preserve remaining time. Manual assignments are audited separately from payments and do not earn referral discounts.
- Verified account creation and sign-in with disposable accounts and a simulated Telegram bot. Existing access policies and payment processing are unchanged.

## 0.12.0 — 2026-12-21

- Added a trilingual Subscriptions page with monthly Standard and Business plans, extra stores, live totals and a Telegram purchase draft. A seller sends the message and an admin verifies payment separately. No recurring charge or plan lockout.
- Added personal referral links in the seller interface and bot. The referrer earns one 10% discount per new customer's first verified payment. The discount applies to a single future purchase.
- Added Telegram sign-in for the owner panel, a searchable user directory, payment review, audit events and private referral receipts with retries. Access requires an explicit admin allowlist.
- Checked payment, notification and draft flows with isolated test data. No live payment or test message was sent.

## 0.11.2 — 2026-12-18

- Replies to older reviews are now spaced out: Birla waits a random 5–10 seconds before each one, so a batch of 20 takes about 2.5 minutes instead of going out at once. Replies to new reviews are unchanged.
- The wait does not block the Auto-replies settings, manual replies or the pause switch. Rules are checked again before each reply, so pressing **Stop answering older reviews** or pausing auto-replies stops the run before the next reply. Tested with a simulated Uzum seller API only.

## 0.11.1 — 2026-12-18

- Added daily backups. Once a day, at or after 04:00 Tashkent time, the backend writes `backups/birla-<time>.tar.gz` with a consistent snapshot of the live database, the encryption key, the Telegram bot token and listing media. Archives are private (0600) and gitignored. It keeps 5 daily and 4 weekly archives, about a month in under 2 GB.
- A run is skipped instead of attempted when it would leave less than 1 GB of free disk space. The result of the last run is in `backups/status.json`. `python -m backend.backup` backs up on demand, `--list` lists archives and `--restore` restores one with the server stopped, keeping the replaced files.
- Verified on the live 1.2 GB database: a 186 MB archive in 44 seconds that passes SQLite's integrity check and matches the live workspace, connection, review and Telegram counts, key and token. Restore was tested on disposable copies only. Archives sit on the same disk as the data until `BIRLA_BACKUP_DIR` points elsewhere.

## 0.11.0 — 2026-12-18

- Added **Answer older reviews too** under Reviews and replies → Automation. Automatic replies still cover only reviews left after they were turned on, until the owner presses the button and confirms. Birla then also answers older unanswered reviews in the selected shops and ratings, using the same templates and safety checks as new ones: an existing reply is never overwritten, each review is claimed before sending, every reply is verified, and an unconfirmed send is never repeated.
- Older reviews go out with new ones, up to 20 per 10-minute check, new reviews first and then older ones from the most recent. The first check starts within a minute. The card shows how many older reviews are left, and the owner can stop it at any time. Pausing auto-replies or saving changed rules turns it off again. Reviews with an unknown date are never answered automatically. Only reviews Uzum still lists in its latest 1,000 are reached.
- The automatic batch now filters before taking 20 reviews, so reviews Uzum no longer lists cannot hold up the rest. Tested with a simulated Uzum seller API only; not run against live reviews.

## 0.10.6 — 2026-12-18

- The Telegram “Uzum sync failed” alert now waits until sync has kept failing for 2 hours (about four 30-minute attempts) and is sent once per outage. Brief network drops and server restarts no longer reach users. A successful sync resets the clock silently. The delay is set by `BIRLA_SYNC_ALERT_MINUTES` (default 120).
- Each store connection is tracked separately. The alert text is unchanged in all three languages. The error detail inside it can still be the generic Uzbek import message.
- Also ships the Telegram translation fixes committed after 0.10.5 (QA-014 to QA-019): order status labels and the logistics fee line in English and Uzbek alerts, product-alert details translated apart from the SKU, and store and workspace names kept as written.

## 0.10.5 — 2026-12-18

- Telegram no longer sends “Uzum synchronization is working again” after a sync recovers. The failure alert is unchanged and is still sent once when a working sync starts failing. Recovery is silent in all three languages.

## 0.10.4 — 2026-12-17

- The Uzum review inbox under Reviews and replies → Automation now shows 4 reviews per page with Back/Next buttons instead of one long list. Switching between “Needs a reply” and “All reviews” returns to the first page. The 30-second refresh reloads only the current page.
- The review list is now filtered and paged on the server with a total count, so reviews older than the previous 300-item limit can be reached. Requests without a page number keep the old list format. Other paged tools still show 20 rows per page.
- Backend tests cover paging, the filter, totals and the page-size cap. Not checked in a signed-in browser session with live Uzum reviews.

## 0.10.3 — 2026-12-17

- Switched all 55 Telegram icons to the BirlaBlueMotion video pack for reports, alerts, bot replies and keyboard buttons in all three languages. Report timing and the single photo with caption are unchanged.
- Verified the pack against Telegram metadata and thumbnails. Delivery tests used a simulated Bot API. Live playback depends on Telegram and the recipient’s settings.

## 0.10.2 — 2026-12-17

- Telegram now uses BirlaBlue custom icons in report captions, alerts, bot replies and keyboard buttons in Russian, English and Uzbek. Reports keep the image and formatted caption together. Customer review text is preserved.
- If Telegram explicitly rejects custom icons, Birla retries without them. Rendering depends on Telegram bot eligibility. Verified the pack IDs and tested delivery with a simulated Bot API only. Scheduling settings are unchanged.

## 0.10.1 — 2026-12-17

- Removed Uzum News from the sidebar and router in all three languages. Old page links now fall back to Overview. Market Research opens the existing Uzum Market section.
- Disabled the news feed and background checks without deleting stored articles. The marketplace reporting fixes from 0.10.0 remain in place.

## 0.10.0 — 2026-12-16

- Uzum News is a read-only seller feed. The six-hour monitor automatically publishes new articles in English, Russian and Latin-script Uzbek together after validation. The reviewer allowlist, editing API and approval interface have been removed. Previously unpublished material remains hidden. Summaries link to Uzum and can contain errors.
- The monitor retains nested article paragraphs, ignores hidden build data and saves successful news changes even if a different article fails. Failed items retry independently with their last successful evidence intact.
- Ozon reporting and import dates use UTC. Wildberries keeps Moscow time. Missing sale prices now leave revenue, fees and margins unknown, preserving real zeroes and independently known payouts. Ozon product costs fall back to unambiguous prior SKU costs in the same currency, with explicit product costs taking precedence.
- Verified in disposable storage and an isolated browser. All 458 repository backend tests, 70 frontend tests, the UI audit and production build passed. The QA run did not restart or deploy the existing service, publish live news or send Telegram messages.

## 0.9.0 — 2026-12-16

- Replaced manual announcements and built-in posts with a read-only Uzum News feed. Only explicitly configured news reviewers can see unpublished articles, compare source text, edit translations, approve, dismiss or withdraw. Workspace ownership no longer grants editorial access.
- Added six-hour checks of public seller news, the seller agreement and two personal data policies. The first scan records policy baselines and queues the newest announcement. The scheduler persists source changes and retries failures. Monitoring covers the public carousel and policy text, excluding private notices and linked files.
- Added automatic English, Russian and Latin-script Uzbek drafts using Birla’s configured OpenAI model. The scheduler requires Chrome or Playwright Chromium for the news carousel. No auto-publication or Telegram broadcasts.
- Verified all four live sources, one real unpublished trilingual draft and repeat checks without duplicates. Approval, withdrawal and dismissal were exercised only in an isolated browser database. The production build, UI audit, 70 frontend and 18 targeted backend tests passed.

## 0.8.0 — 2026-12-16

- Added Uzum News at /uzum-news, first under Uzum Market. The page includes dated summaries of the December seller agreement and the October commission and FBO changes, with links to the official sources.
- Workspace owners can save drafts, publish to their own team, edit posts and withdraw them. Only configured platform admins can publish across workspaces. Updates are entered manually. There is no automatic policy monitoring or Telegram broadcast.
- The UI and initial articles support English, Russian and Uzbek. Authors can supply translations or retain the original language. Drafts are restricted by audience and editing permissions.
- Verified the production build, UI audit, 70 frontend tests, 15 targeted backend tests and the isolated browser flow for editing and publishing. Checked all three languages and widths from 320 to 1440 px.

## 0.7.1 — 2026-12-16

- Aligned product-card guidance with the Birla UI kit: shared disclosure buttons, Jiggicons navigation arrows, consistent action links and aligned comparison columns. Removed the duplicate sidebar progress bar.
- Moved competitor search and results into the existing shared dialog to keep the editor compact. Completion calculations, suggestions and competitor data remain unchanged.
- Added the actual comparison result and disclosure controls to the UI-kit catalog; retained English, Russian and Uzbek copy.
- Fixed the comparison table's inherited desktop minimum width and kept numeric scores on one line at 320 px. Used the shared compact badge for the basic-field count.
- Validation: unchanged UI audit, 70 frontend tests and production build pass. Isolated browser checks covered RU/EN/UZ, keyboard disclosure and dialog focus return, plus comparison containment at 320/768/1024/1440 px. No marketplace or Telegram writes were performed during verification.

## 0.7.0 — 2026-12-16

- Added live Uzum product-card completion across 11 basic fields, including bilingual content, photos, brand, SKU, price, package dimensions and IKPU. All generated variants must be filled; optional media do not inflate completion. Category validation remains separate.
- Added focused, clickable content advice while editing. The existing UI kit and Russian, English and Uzbek translations are preserved.
- Added competitor lookup by product link/ID or collected product name. Public content is read without Seller credentials or publishing the draft; blocked or missing pages fall back to dated saved observations with unknown content explicitly marked.
- Compares title detail, description coverage and photo count using disclosed editorial rules. A verdict requires the same category and at least two known indicators. This measures content completeness, not photo quality, sales performance or search rank.
- Includes the pending 0.6.2 UI-kit repairs below. No product publication or Telegram test messages are part of this change.
- Validation: 70 frontend tests, 71 targeted backend tests, unchanged UI audit and production build passed. Synthetic browser checks covered live completion, advice links, comparison states and three languages at 320 px. Local health reports 0.7.0. A read-only live public-card check returned category, description and three photos; no listing was created or changed.

## 0.6.2 — 2026-12-16 (local QA candidate)

- Replaced product-card category, wizard, gallery and file-upload controls with shared UI-kit primitives and token-based spacing. Preserved category navigation, cover ordering, file limits and disabled states.
- Added reusable file-picker and step-navigation components, documented button variants and deterministic marketplace first-sync examples for running, paused, retrying, error and completed states. Completed imports hide the banner.
- Kept rich-text Bold/Italic glyphs as stable B/I symbols across locales, with translated accessible labels and preserved formatting toggles.
- Fixed complete file-selection labels and media-format hints in English and Uzbek; Russian remains supported. Updated the navigation regression expectation to include Marketplaces.
- This candidate is not deployed or pushed. Verification uses isolated synthetic data; live uploads, marketplace writes and Telegram delivery are outside this repair. Existing untranslated category taxonomy and separately reported financial-test failures remain outside this change.

## 0.6.1 — 2026-12-16

- Reused the existing Uzum sync animation for the first Wildberries and Ozon imports, visible in the marketplace workspace and Settings → Stores. Progress shows completed import sections and received pages, using saved job state instead of simulated timers.
- First-import progress survives reloads and restarts; incomplete or failed sections never count as finished. Paused, retrying and blocked imports show their status without a spinning animation. Routine refreshes do not replay the first-import banner; replacement accounts start their own progress.
- Preserved Birla UI-kit styling, added English/Russian/Uzbek copy and retained reduced-motion support.
- Fixed WB warehouse stock parsing to read the documented `data.items` response. Retried only the failed seller-stock job in the connected account: nine stock records imported and all six first-import sections completed. No credentials or completed imports were reset; no Telegram test messages were sent.
- Validation: 24 marketplace tests, 16 localization tests and production build passed. Verified the banner in Dia in Russian, English and Uzbek and under Settings. Ozon first-import behavior is covered by isolated integration tests; no Ozon account is connected for live verification.

## 0.6.0 — 2026-12-16

- Added a Marketplaces workspace and Ozon/Wildberries API-key forms under Settings → Stores. Reuses encrypted publishing credentials; connection changes require an owner. Existing Uzum views and UZS accounting stay separate.
- Added read-only, resumable imports for products, orders, sales/returns, stock and financial reports. First load covers 90 days; refreshes run after 30 minutes. Per-dataset status exposes permission/subscription failures, rate limits and the last successful update. Incomplete imports preserve the previous snapshot; progress survives backend restarts.
- Uses current WB warehouse reports and daily financial reports, and Ozon v4 stocks and daily accruals, avoiding retired stock/transaction endpoints. Reports retain exact int64 identifiers and source currencies; different currencies are never summed.
- Added sales trends, order/return tables, product search, ABC/low-stock filters, currency-specific costs and preliminary product profit. Missing costs/payouts remain unknown. Profit is before taxes and other marketplace services; official reports/accruals appear separately under Finance.
- Added Russian, English and Uzbek labels and errors with the existing Birla UI kit. No sample records or Telegram development messages are added to the user's workspace.
- Live verification limitation: this workspace has no WB/Ozon API keys yet. Provider contracts, pagination, monetary calculations and tenant/role isolation are tested with isolated fixtures; real seller reconciliation still requires connecting each account. Uzum-only review automation, AI forecasting and market research have not been enabled for WB/Ozon.
- Archived the existing labelled Uzum test card 3823199 in Dia and verified its archived status; no other product was changed.
- Validation: 52 backend tests, 16 localization tests, TypeScript and production build passed. Verified connection forms, empty-field validation and Settings entry in Dia across Russian, English and Uzbek. Prevented unrelated saved-password autofill in API-key fields.

## 0.5.0 — 2026-12-16

- Extended Birla's Uzum Seller submission to send SKU identifiers, prices and discounts, IKPU, barcodes, package dimensions, weight and category properties. Required properties and choices are loaded from the connected account's live Uzum category schema.
- Added mappings for variant characteristics and individual SKU values, composition/care/size information, certificates, video and 360-degree media. Owned Birla images, including images inside descriptions, are transferred to Uzum; arbitrary URLs and another workspace's private files are rejected.
- Existing submitted cards remain editable in Birla. Updates reuse the product and SKU IDs, preserve server-assigned barcodes, cache uploaded media and verify the saved content, SKU values and properties before showing success. Ambiguous creation responses cannot be replayed automatically.
- Preserved the UI kit and added Russian, English and Uzbek labels, errors and submission status. Store SKU prefixes come from Uzum automatically.
- Live test in Dia: completed the existing labelled test card 3823199 from Birla with its photo, SKU FALAQ1-BIRLATEST261216, 10,000 UZS price, 1,000 UZS discount, 9,000 UZS selling price, IKPU, dimensions and required book properties. A second Birla submission updated its seller identifier on the same card. FBO/FBS stock remained zero; no moderation or inventory activation was requested.
- Limits: optional video, 360-degree media, certificates and color/multi-SKU variants have integration mappings but were not exercised against the live account. Availability to buyers still depends on Uzum moderation and stock.
- Validation: 47 publishing, payload, media and listing tests; 16 localization tests; TypeScript and production build passed. No Telegram test or development messages were sent.

## 0.4.0 — 2026-12-16

- Added explicit Uzum Seller card creation from Birla using the already connected Seller account, a named shop selector and product-create/read permission checks. Transfers bilingual titles and descriptions, category, main photos, brand/country/model selections, VAT and warranty.
- Saves the returned Uzum ID, verifies the created card and provides a direct Seller link. Revision checks, tenant isolation and blocked retries after ambiguous responses protect against duplicate creation. Private photos are uploaded from the tenant’s own media folder.
- This release creates the content step in Seller. SKU, pricing, variants, additional attributes, supplementary media and moderation still need completion in Uzum Seller; no stock is sent. The confirmation explains this scope in Russian, English and Uzbek.
- Live verification: submitted one labelled test card from Birla through Dia and confirmed it in the real Seller product list with no SKU, no moderation and zero FBO/FBS stock. No test Telegram messages were sent.
- Validation: 32 publishing/listing tests, 16 localization tests, TypeScript and production build passed.

## 0.3.1 — 2026-12-16

- Audited the 28 seller routes in Russian, English and Uzbek, including page content, empty states and disabled-section notices. Fixed dynamic product-field hints, rich-text controls, API authentication/permission errors, and product-card export labels.
- Fixed multiline Telegram translation: placeholders no longer consume other report lines. Daily, morning, hourly, evening and weekly report text, task details, anonymous-buyer labels, image footers and grouped-product rows follow each chat's language.
- Removed decorative emoji from Telegram text, captions and buttons. Settings show explicit enabled/disabled states, task priority uses words, and review ratings use numbers out of five. Existing emoji keyboard buttons remain supported.
- Kept report photos and captions together and preserved financial calculations. Added regressions for complete report translation, clean keyboards, legacy errors, review ratings and export headings.
- Preserved the administrator preview when changing interface language. No marketplace replies or invitations are sent by the audit.

## 0.3.0 — 2026-12-16

- Merged GitHub v0.2.3, retaining its seller interface, store-aware empty states and UI-kit loading skeletons.

- Added Uzbek (Latin script) alongside Russian and English throughout the interface, with a persistent three-language switcher and locale-aware dates and numbers.
- Filled missing translations in product cards, ABC analytics, workspace forms, validation and server messages. Added catalog parity and placeholder checks for all 3,460 English/Uzbek entries.
- AI forecast advice now prepares all three languages in one request. Older two-language advice caches are refreshed automatically.
- Added a per-chat Telegram language selector for notification labels, buttons, sales-report captions and images. Report images are cached separately per language and still arrive together with their caption.
- Review receipts translate interface labels while preserving customer names, product titles, review text and the saved seller reply.
- Preserved the Birla UI kit and existing financial calculations. Added regression tests for language persistence, Telegram language isolation and review-content preservation. Telegram checks use mocked delivery; no test message is sent to customers.

## 0.2.3 — 2026-12-16

- Integrated seller interface updates from 0.1.1 through 0.1.9 with the latest team and forecasting changes. Added Uzbek translations for forecast validation and connected remaining Russian form labels and report controls to the translation dictionaries.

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

## 0.1.9 — 2026-12-16

- Use Birla UI kit canvas and surface colors for loading placeholders in light and dark themes.

## 0.1.8 — 2026-12-16

- Added responsive skeletons for startup, navigation and data loading with reduced motion support. Refreshes of the same workspace query retain previous results.
- Require a store connection in the live reviews interface and hide product creation in the disconnected state. Uzum Seller authorization for automated replies remains separate.

## 0.1.7 — 2026-12-16

- Removed the drop shadow from shared empty-state illustrations.

## 0.1.6 — 2026-12-16

- Keep the illustration, title, description and action centered together in empty workspace reports regardless of stylesheet load order.

## 0.1.5 — 2026-12-16

- Added localized, role-aware starting screens for empty seller reports. Kept independent tools, existing public reports and initial sync flows available.
- Separated empty market data from searches with no results and added a filter reset.

## 0.1.4 — 2026-12-16

- Use the shared Birla dropdown for research categories, workspace status filters and editors, and Telegram report language. Aligned toolbar controls and protected chevron spacing on narrow screens.

## 0.1.3 — 2026-12-16

- Replaced the download arrow with a shopping cart for Purchasing and supplies in the navigation.

## 0.1.2 — 2026-12-16

- Removed the public Uzum store search and switch forms from Overview, Analytics, Products, Stores, Finance and Buyouts. Existing public reports and API connections remain available.

## 0.1.1 — 2026-12-16

- Completed English and Uzbek interface translations for purchasing, delivery plans, market research, product cards and seller tools. Added checks for missing keys, placeholders and unexpected Cyrillic text.
- Localized generated stock recommendations, validation messages and the text of downloadable partnership proposals and claims. Seller content, reply templates and marketplace values retain their original language when no localized data is available.
- Verified locally with demo and test store data. No marketplace publication or outbound notification delivery was tested.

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
