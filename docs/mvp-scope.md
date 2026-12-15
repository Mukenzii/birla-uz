# Birla MVP scope

The sidebar has seventeen destinations:

- Overview: preserves the established layout and 30-day default, with revenue, orders, profit, 7/14-day payout estimates and urgent issues. Missing cost prices remain visible.
- Analytics: existing sales analytics plus a simple ABC tab with period/store filters, three group counts and a five-column product table. The separate detailed ABC page stays deferred.
- Sales & Profit: Buyouts is the main report; Finance and Returns are views within the same section.
- Products & Stock: existing catalog, editable cost prices, stock warnings and an ABC filter based on 30-day revenue in the selected store. Search and category/stock filters do not reclassify products. The product crossing a revenue boundary stays in the group it started in; zero-sales products are C.
- Reviews & replies: existing templates, automatic replies, Telegram receipts and manual replacement. Review polling stays at 10 minutes.
- Calculator: cost and selling price, with live fees, profit, margin and break-even price. Commission, tax, logistics and other costs are editable under Fees & expenses. Nothing is presented as an official marketplace tariff; zero-fee defaults are explicitly labelled.
- Business Plan: advertising, promotions, payouts and partnerships, with saved entries and calculations.
- AI Forecast: sales projections, advice and saved forecast-versus-actual comparisons. Forecast history capture runs in the background; generated AI advice requires a configured provider key.
- Purchasing & supply: existing supply recommendations, supply plans, cost history and cargo volume tools.
- FBS/DBS: existing order management.
- Market Research: niches, popular products, keywords, prices and partners from collected public data.
- Categories: category and subcategory analysis.
- Market Stores: public seller data with clearly labelled estimates.
- Competitors: competitor monitoring and comparison with connected stores.
- Product Comparison: compare products and save selections.
- Team: Telegram invitations, member roles and access management.
- Settings: account and Telegram, stores/connections and help.

Product-card creation, automatic translation and existing Uzum/WB/Ozon integrations remain accessible from Products. Existing integration prerequisites and marketplace publishing limitations are unchanged.

## Restoring deferred features

`config/features.json` is the single feature definition read by the backend and imported into the frontend build. Set the required flag to `true`, then run `npm run build` in `frontend` and restart the backend. This requires no database migration. No existing data or templates are deleted. The advanced calculator retains its original component and saved values; the simple calculator has separate local storage.

Flags control advanced calculator, standalone ABC, forecasts, market research/competitor tools, growth, business planning, dead stock, claims, warehouse tools and team management. Existing team members retain their permissions and sign-in access. Deferred direct page URLs show an unavailable state. Dedicated deferred APIs return 404; workspace records in deferred categories cannot be changed until re-enabled.

Forecast & advice and Team management are currently enabled. Forecast history jobs resume on backend startup; existing snapshots and invitations are retained. Turning either flag off later pauses its dedicated functionality. Existing Overview/Finance payout estimates remain available from synchronized orders. Market research is currently enabled, including its APIs and saved comparisons. Market-wide discovery respects the existing collector settings, and market Telegram reports respect each user’s notification preferences. Both pause if market research is disabled again. The collector still processes explicitly requested public products/stores for the retained catalog and own-store discovery; those shared APIs remain available. Orders, stock alerts, review notifications and user-configured report times are unaffected.

## Verification

```sh
cd frontend
node src/finance/mvp.test.cjs
npm run build
cd ..
.venv/bin/python -m pytest tests/test_mvp_features.py -q
```

The existing backend suites run with all flags enabled to keep exercising deferred code. `test_mvp_features.py` explicitly loads the shipping configuration to verify the MVP gates and retained workflows.
