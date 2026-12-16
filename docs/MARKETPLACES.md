# Ozon and Wildberries analytics

Open **Settings → Stores → Ozon and Wildberries**, or `/marketplaces`.
Only the workspace owner can add/replace a connection. Editors can sync and enter product costs; analysts can read reports.

- WB: personal API token with read access to Content, Statistics, Analytics and Finance.
- Ozon: Client ID plus API key with read access to products, postings, stocks, returns and finance.
- Credentials reuse the encrypted marketplace publishing connection. One account per marketplace per workspace is supported. Replacing it creates a new account identity; old account data is not mixed into the replacement.
- The background importer reads up to 90 days, then refreshes 30 minutes after a completed run. Each dataset has its own permission/error status and timestamp. Throttled requests resume from saved cursors. Previous complete snapshots remain visible during retries.

## Report interpretation

Uzum accounting is unchanged. WB/Ozon amounts are grouped by currency; Birla does not perform currency conversion.
WB sales use sale dates, net of returns. Ozon delivered sales use the creation date of their original posting; the order period is not a settlement period. Ozon return quantities are shown separately.
Product profit is preliminary: product payout minus entered cost, before taxes and other service charges. Missing cost or payout is unknown, not zero. Ozon products with returns have unknown preliminary profit until reconciliation.
Stocks are current snapshots; Ozon present and reserved quantities are shown separately. ABC uses positive product revenue, with 80%/15%/5% bands.
WB Finance displays original daily report totals, including the marketplace bankPaymentSum, rather than deriving it from overlapping fee columns. Ozon Finance displays signed accrual components without combining alternative prices or adding subtotal amounts to their components.

Review automation, Telegram reports, AI forecasting and public market research currently remain Uzum-only. WB/Ozon customer-facing actions are not executed by this importer.

## Contracts checked 2026-12-16

- [WB statistics reports](https://dev.wildberries.ru/en/docs/openapi/reports): orders/sales via lastChangeDate pagination.
- [WB inventory](https://dev.wildberries.ru/en/docs/openapi/analytics): current WB/seller warehouse reports, not the retired supplier/stocks method.
- [WB accounting](https://dev.wildberries.ru/en/docs/openapi/documents-and-accounting): daily finance sales-reports/list. Keep report IDs as strings in browser responses.
- [Ozon Seller API](https://docs.ozon.ru/api/seller/en/): v3 product list/info, v4 stock cursors, FBO/FBS postings, v1 returns and daily accruals.
- [Ozon retired transaction endpoints](https://dev.ozon.ru/news/783-Izmeneniia-v-metodakh-dlia-raboty-s-finansovymi-otchetami-v-Seller-API/): use accrual/by-day, not v3 finance/transaction/list.

## Verification

`pytest tests/test_marketplaces.py tests/test_birla_listings.py tests/test_mvp_features.py`

Fixtures cover account isolation, encrypted credentials, role permissions, failed replacement, interrupted/rate-limited pagination, atomic snapshots, idempotence, currency separation, decimals, returns, missing costs/payouts, SKU aliases, stock/reserve values and 64-bit report IDs.

Live WB/Ozon reconciliation has not yet been performed: no keys were connected in the user's workspace at release time. Browser checks verified onboarding and localized validation without sending a test key or inserting sample seller data.
