# Birla UI system

Scope: the standalone Finance/Buyouts prototype. This is not the Falaqsync marketplace app.

Open `#/ui-kit` (or `finance.html#/ui-kit` in the full frontend). The live catalogue uses the same components as the real pages, not a separate set of mock examples.

## Sources of truth

- `tokens.css`: semantic colors, spacing scale, typography sizes/weights/leading/tracking, display versus table numerals, radii, control/icon sizes, border/focus, shadows, motion, layers and disabled opacity.
- `fonts.css`: local Onest variable font subsets and license files under `public/fonts/onest`.
- `surface.tsx` contains the presentational primitives shared with the landing build. Import through `primitives.tsx` inside Finance for automatic translation. The landing supplies its own localized content.
- `primitives.tsx`: Button, Input, Field, Textarea, TextareaField, Card, Heading, Text, NumberValue, Badge and ChartTooltip.
- `select.tsx`, `segments.tsx`, `controls.tsx`, `dialog.tsx`: shared custom selection, calendar, checkbox, segmented controls/tabs and modal.
- `metric-card.tsx`: equal-zone KPI card used by all six Buyouts metrics.
- `src/icons/index.ts`: shared Jiggicons vocabulary for every app page and control. Source components are in `src/components/jiggicons`; use the `@/icons` imports. All icons default to Filled (`solid`) through `src/icons/filled.ts`, inherit their existing size/color, and keep sound off. The UI Kit includes the complete used set. Add licensed icons with `npx jiggicons add <id> --format react --dir src/components/jiggicons --variants outline,solid`. Keep the licence key in the CLI configuration, never in source or browser environment variables.
- `components.css`: component variants and contracts. `style.css` retains shared legacy class styling plus Finance layout, and `buyouts.css` retains Buyouts layout; both consume tokens. Compatibility aliases (`--brand`, `--text`, etc.) resolve to semantic tokens, never separate values.
- `layout.css`: shared page stacks and card/metric grids, based on Buyouts. Use `ui-page` for vertical sections, `ui-card-grid` for columns and `ui-metric-grid` for KPI cards. Their 12px gap owns the space between cards; do not add card margins or a top margin to a standalone toolbar card. Card padding belongs to the shared Card styles, including responsive and compact modes.
- `charts.tsx` / `charts.css`: the Birla adapter for the existing shadcn `components/ui/chart.tsx`. All app charts use its ChartContainer, tooltip surface and legend. The page explicitly chooses an area-gradient, line-multiple, bar-horizontal, bar-stacked, bar, donut or scatter recipe. These adapt shadcn registry compositions (area-gradient, bar-horizontal, line-multiple and pie-donut) to Birla. Scatter is a Recharts extension using the same shadcn container. Direct Recharts series remain inside the container; data, dual axes, null gaps, stacking and custom financial tooltip rows are preserved. Area gradients have instance-unique IDs. Typography, surfaces and colors come from Birla tokens, without loading the legacy app's Tailwind theme or monospace numbers.
- `chart-catalog.tsx`: interactive examples in the UI kit (area, stacked bar, comparison, donut, horizontal bar and scatter). `weekday-chart.tsx` replaces the custom revenue heatmap with a shadcn bar chart: total revenue by weekday, with a selector for an individual calendar week.

## Rules

1. Add or change visual values in `tokens.css`. Use `var(--color-...)` and `var(--space-...)`; do not introduce per-page hex colors or numeric spacing/typography overrides.
2. Use shared primitives. Domain wrappers may pass content/options (e.g. StoreSelect), but must not recreate dropdown or focus behavior.
3. Blue is the action/data accent. Selected sidebar rows and segments are white with dark text, without a shadow. Status colors express a named status and are not the sole indicator.
4. Keyboard focus: 2px blue outline, 3px gap. Mouse focus on a chart does not create a frame, including internal SVG layers, axes, labels and bars. Recharts z-index groups with tabindex=-1 are decorative and must never receive a visible outline; the chart root retains its keyboard focus ring. A search wrapper owns the single ring. Error borders are red; focus remains blue.
5. Body 16px, labels 14px, secondary metadata 12px. H1 28/500, H2 20/550, H3 16/500. Onest everywhere. Proportional numerals for both headline amounts and financial columns. Tables use normal tracking: do not enable tabular digits, which create visibly loose spacing in Onest. Monospace is reserved for SKU and IDs. Thousands use narrow nonbreaking spaces.
6. Main spacing uses 4px increments; half steps are available for compact controls. Card padding is normally 24px, reducing to 16px where necessary. Layout geometry (chart bounds, table minimum widths, breakpoints and data-driven percentages) is not a spacing token and may remain local.
7. KPI comparison text has a dedicated row; descriptions wrap without shifting neighbouring comparison values. The expense legend remains compact text, and chart details use the shared tooltip rather than a permanent extra panel.
8. Dropdown/calendar navigation supports the keyboard; dialogs close on Escape and return focus. Reduced-motion preferences are respected.
9. Chart axis labels and legends use the 12px caption style. Use the `text` button variant for neutral clickable content (product names, table sorting, FAQ), and `ghost` for blue action links.

## Extending

Add a component variant to the shared component and its token-based CSS; demonstrate it in `catalog.tsx`. Do not append page-specific overrides to fix a shared control. Keep semantic financial calculations outside UI components.

## Validation

From `frontend` (or the public Site checkout):

```sh
node src/finance/ui/audit.mjs
node src/finance/ui/charts.test.cjs
node src/finance/buyouts-data.test.cjs
npm run build
```

The audit rejects raw colors, raw spacing/typographic dimensions, undefined CSS tokens and direct native button/input/heading use outside the UI package. It does not replace visual/accessibility testing. Check Finance, Buyouts and the catalogue at 320/768/1024/1440px, plus the six-column KPI layout on a wide screen.

Chart updates use the UI motion token (200 ms) with reduced-motion support. Horizontal rankings use one-line ellipsis labels and end values; all-null series render an empty state, while zero and negative values remain data. The Overview attention card shows three priority items without an inner scrollbar; all items and full product names are available in the shared dialog. Tooltip labels and values use regular weight. Filter-button icons use `--color-icon-secondary`.

### Rich text

`RichTextField` wraps Tiptap with the same field, border, surface, focus and button tokens. It stores HTML, limits visible characters, provides accessible labeling and uses the shared Select for paragraph styles. Its optional image control lets a caller apply marketplace upload rules. Keep its controlled example in `catalog.tsx`; use it for formatted marketplace descriptions instead of a raw textarea.

### Switches

Use `Switch` for immediate on/off settings. It uses the shared Button focus and disabled behavior with `role="switch"`, a stable accessible label and `aria-checked`. Keep its interactive example in the catalogue. Hidden notification options are removed from keyboard navigation when the master switch is off.

### Product-card controls

Use `Button` variants `row`/`picker` for category rows and dialog triggers, and `size="icon"` for compact labelled photo actions. `FilePicker` owns the hidden shared Input, file-dialog trigger, file reset, and disabled-aware drop handling; the caller owns validation and uploading. `StepNavigation` owns wizard button layout and current-step semantics. These controls inherit shared focus and disabled behavior. Interactive and disabled examples are under `kit-product-controls`.

The `kit-marketplace-sync` catalog section uses the production marketplace banner with fixed running, paused, retrying, error and completed states for WB/Ozon, without querying accounts. Completion renders no banner; reduced-motion follows the shared sync CSS.

`CompletionMeter` presents a bounded, labelled percentage and explanatory note. Its catalog examples cover empty, partial and complete states. Completion is separate from marketplace validation.

### Card assistant presentation

Keep the product-card form primary. Show one CompletionMeter, compact advice rows with shared Jiggicons, and open competitor search/results in the existing Modal. Use Disclosure for optional checklist/methodology text, ActionLink for navigation (including visited state), and the token-based ui-comparison-table for aligned score columns. Preserve calculation rules and data fetching. The kit-card-assistant catalog example exercises the production result component with missing competitor data.

Layout regression gate: open a populated comparison dialog at 320/768/1024/1440 px. The table must fit its wrapper (`scrollWidth <= clientWidth`), each score cell must fit, and `100/100` must stay on one line. Do not inherit the legacy global table minimum width. Verify the method disclosure with Enter and Escape returning focus to the comparison trigger. Check labels in RU/EN/UZ.
