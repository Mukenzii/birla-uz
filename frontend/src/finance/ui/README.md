# Birla UI system

Scope: the standalone Finance/Buyouts prototype. This is not the Falaqsync marketplace app.

Open `#/ui-kit` (or `finance.html#/ui-kit` in the full frontend). The live catalogue uses the same components as the real pages, not a separate set of mock examples.

## Sources of truth

- `tokens.css`: semantic colors, spacing scale, typography sizes/weights/leading/tracking, display versus table numerals, radii, control/icon sizes, border/focus, shadows, motion, layers and disabled opacity.
- `fonts.css`: local Onest variable font subsets and license files under `public/fonts/onest`.
- `primitives.tsx`: Button, Input, Field, Card, Heading, Text, NumberValue, Badge and ChartTooltip.
- `select.tsx`, `segments.tsx`, `controls.tsx`, `dialog.tsx`: shared custom selection, calendar, checkbox, segmented controls/tabs and modal.
- `metric-card.tsx`: equal-zone KPI card used by all six Buyouts metrics.
- `src/icons/index.ts`: shared Jiggicons vocabulary for every app page and control. Source components are in `src/components/jiggicons`; use the `@/icons` imports. All icons default to Filled (`solid`) through `src/icons/filled.ts`, inherit their existing size/color, and keep sound off. The UI Kit includes the complete used set. Add licensed icons with `npx jiggicons add <id> --format react --dir src/components/jiggicons --variants outline,solid`. Keep the licence key in the CLI configuration, never in source or browser environment variables.
- `components.css`: component variants and contracts. `style.css` retains shared legacy class styling plus Finance layout, and `buyouts.css` retains Buyouts layout; both consume tokens. Compatibility aliases (`--brand`, `--text`, etc.) resolve to semantic tokens, never separate values.
- `layout.css`: shared page stacks and card/metric grids, based on Buyouts. Use `ui-page` for vertical sections, `ui-card-grid` for columns and `ui-metric-grid` for KPI cards. Their 12px gap owns the space between cards; do not add card margins or a top margin to a standalone toolbar card. Card padding belongs to the shared Card styles, including responsive and compact modes.

## Rules

1. Add or change visual values in `tokens.css`. Use `var(--color-...)` and `var(--space-...)`; do not introduce per-page hex colors or numeric spacing/typography overrides.
2. Use shared primitives. Domain wrappers may pass content/options (e.g. StoreSelect), but must not recreate dropdown or focus behavior.
3. Blue is the action/data accent. Selected sidebar rows and segments are white with dark text, without a shadow. Status colors express a named status and are not the sole indicator.
4. Keyboard focus: 2px blue outline, 3px gap. Mouse focus on a chart does not create a frame. A search wrapper owns the single ring. Error borders are red; focus remains blue.
5. Body 16px, labels 14px, secondary metadata 12px. H1 28/600, H2 20/550, H3 16/500. Onest everywhere. Proportional numerals for headline amounts; tabular numerals for financial columns. Thousands use narrow nonbreaking spaces.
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
node src/finance/buyouts-data.test.cjs
npm run build
```

The audit rejects raw colors, raw spacing/typographic dimensions, undefined CSS tokens and direct native button/input/heading use outside the UI package. It does not replace visual/accessibility testing. Check Finance, Buyouts and the catalogue at 320/768/1024/1440px, plus the six-column KPI layout on a wide screen.
