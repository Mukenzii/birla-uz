# Finance UI prototype

Standalone Russian-language financial overview built from the editable Figma design.
Open `/finance.html` on the frontend dev server. No account, API keys or backend required.

## Run
From `frontend`: `npm run dev -- --strictPort`
URL: http://127.0.0.1:5178/finance.html

## Build
`npm run build` builds the existing app and this separate entry point.
Production artifact: `dist/finance.html`.

## Interactive behavior
- Global date range filters both transaction tabs; each tab also has independent filters.
- Store selection filters transactions and scales the demonstrative forecast.
- Forecast is anchored to 6 December 2026, independent of historical transaction dates.
- Calculator uses payouts up to the selected purchase date, persists locally, handles insufficient funds.
- Sales/service tabs, date presets, returns, service source, text search, sorting and pagination.
- Expense details, filtered CSV export, explanation dialogs, mobile navigation.
- Native modal dialogs support Escape, focus containment and return focus.
- Readable chart data is also available as text under the chart.
- No marketplace requests or writes. Data in `data.ts` is synthetic.
- Other platform sections are outside this prototype. Sidebar actions lead to relevant sections or explanatory dialogs.

## Design contract
Pale gray canvas, white rounded surfaces, blue primary actions and charts, white active segmented tabs, blue help links, green success states and single blue input-focus borders.
Reference composition: sidebar, financial header, four forecast metrics, payout graph,
purchase calculator and help, transaction tabs with separate filter states.
Tables scroll inside their container on narrow screens; page itself must not overflow.
Onest Variable (weights 100–900) is self-hosted in public/fonts/onest, including Cyrillic and Latin subsets. Preloaded font files are served from the same origin with no external font requests.

The ordinary app entry point, authentication and marketplace data remain unchanged.

## Persistent local preview
The built prototype runs on this Mac through the user LaunchAgent
`io.falaq.analytics.prototype`, independent of the chat terminal.
It starts at user login and restarts if the process exits.
Address: http://127.0.0.1:5178/finance.html
Configuration: ~/Library/LaunchAgents/io.falaq.analytics.prototype.plist
Logs: ~/Library/Logs/FalaqAnalytics/prototype.log and prototype-error.log
After source changes, run `npm run build` to refresh this preview.
Stop: `launchctl bootout gui/$(id -u)/io.falaq.analytics.prototype`
Start: `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.falaq.analytics.prototype.plist`
This address is local to this Mac and is not an Internet deployment.

Custom controls: store dropdown uses Radix radio-menu; dates use a custom calendar with keyboard navigation, month controls and min/max bounds; returns uses a custom checkbox. No native select/date/checkbox UI. Input focus uses the shared brand-blue outline with a 3px offset. Active transaction tabs are white with dark text and no shadow.

## Shared UI system

The Finance and Buyouts pages now share `ui/`. Open `#/ui-kit` for the live component catalogue; see [UI contracts and tokens](ui/README.md). Run `node src/finance/ui/audit.mjs` to check token usage before building.

## Currency display
User-approved wording: Russian interface uses **сум**, English interface uses **sum** (lowercase), including metrics, tables, charts, tooltips and exports. Do not display the ISO code UZS in the interface; keep machine-readable currency codes unchanged in API/data contracts.
