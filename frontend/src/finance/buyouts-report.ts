import { formatMessage, t as translate } from "./i18n";
/* «Выкупы и прибыль» downloads: a summary sheet (headline numbers and where the money went) and
   a product sheet with each book's editions indented under it. Pure data → sheets. */
import type { Cell, Row, Sheet, Style } from "./xlsx";

/** The fields of buyouts-data `summary()` the report reads; buyout and margin are percents (0–100). */
export type Money = {
  revenue: number;
  units: number;
  orders: number;
  delivered: number;
  returned: number;
  cancelled: number;
  transit: number;
  buyout: number | null;
  commission: number;
  logistics: number;
  promotion: number;
  storage: number;
  other: number;
  withholding: number;
  payout: number;
  cost: number;
  tax: number;
  profit: number;
  missing: number;
  margin: number | null;
};
export type BookRow = Money & { id: string; title: string; shop: string; variants: (Money & { id: string; variant: string })[] };

const pct = (v: number | null) => (v === null ? null : v / 100);
const skuLabel = (sku: string) => sku.split(":").pop() || sku;
const edition = (v: string) => v.replace(/^SKU\s+/i, "");
const named = (title: string, variant: string) => (!variant || /^SKU\s/i.test(variant) ? title : `${title} · ${variant}`);

export function buyoutsSummary(t: Money, meta: { period: string; basis: string; shop: string; filters: string; demo: boolean }): Sheet {
  const missing = t.missing > 0;
  const rows: Row[] = [
    [],
    { cells: [null, { v: translate("Birla · Выкупы и прибыль"), s: "title" }], height: 30 },
    [null, { v: formatMessage("{0} · по {1}", meta.period, meta.basis), s: "subtitle" }],
    [null, { v: [meta.shop, meta.demo ? translate("Демо-данные") : ""].filter(Boolean).join("  ·  "), s: "subtitle" }],
  ];
  if (meta.filters) rows.push([null, { v: meta.filters, s: "subtitle" }]);
  rows.push([]);
  const kpi = (items: [string, number | string | null, Style][]) => {
    rows.push([null, ...items.map(([label]) => ({ v: label, s: "caption" as Style }))]);
    rows.push({ cells: [null, ...items.map(([, v, s]) => ({ v: v ?? "—", s }))], height: 26 });
    rows.push([]);
  };
  kpi([
    [translate("ВЫРУЧКА ПО ВЫКУПАМ"), t.revenue, "kpiMoney"],
    [translate("ВЫКУПЛЕНО, ШТ."), t.units, "kpi"],
    [translate("ПРОЦЕНТ ВЫКУПА"), pct(t.buyout), "kpiPct"],
  ]);
  kpi([
    [translate("ВЫПЛАТА UZUM"), t.payout, "kpiMoney"],
    [translate("ЧИСТАЯ ПРИБЫЛЬ"), missing ? translate("Нет себестоимости") : t.profit, missing ? "subtitle" : "kpiBrand"],
    [translate("МАРЖА"), missing ? "—" : pct(t.margin), missing ? "subtitle" : t.margin !== null && t.margin < 0 ? "kpiBad" : "kpiGood"],
  ]);

  // Money flow: each deduction with its share of revenue, like a bank statement.
  rows.push([], [null, { v: translate("ДВИЖЕНИЕ ДЕНЕГ"), s: "section" }]);
  const share = (v: number) => (t.revenue ? Math.abs(v) / t.revenue : 0);
  const line = (label: string, v: number, kind: "head" | "item" | "sum"): Row => [
    null,
    { v: kind === "item" ? `    ${label}` : label, s: kind === "item" ? "text" : "textBold" },
    { v, s: kind === "item" ? "money" : "groupMoney" },
    kind === "item" ? { v: share(v), s: "pct" } : { v: "", s: "text" },
  ];
  rows.push(line(translate("Выручка по выкупам"), t.revenue, "head"));
  rows.push(line(translate("Комиссия Uzum"), -t.commission, "item"));
  rows.push(line(translate("Логистика"), -t.logistics, "item"));
  rows.push(line(translate("Продвижение"), -t.promotion, "item"));
  rows.push(line(translate("Платное хранение"), -t.storage, "item"));
  rows.push(line(translate("Прочие услуги Uzum"), -t.other, "item"));
  rows.push([null, { v: translate("Удержания Uzum всего"), s: "textBold" }, { v: -t.withholding, s: "groupMoney" }, { v: share(t.withholding), s: "groupPct" }]);
  rows.push([null, { v: translate("Выплата Uzum"), s: "total" }, { v: t.payout, s: "totalMoney" }, { v: "", s: "total" }]);
  rows.push(line(translate("Себестоимость"), -t.cost, "item"));
  rows.push(line(translate("Налог"), -t.tax, "item"));
  rows.push([
    null,
    { v: translate("Чистая прибыль"), s: "total" },
    missing ? { v: translate("Нет себестоимости"), s: "total" } : { v: t.profit, s: "totalMoney" },
    missing ? { v: "", s: "total" } : { v: pct(t.margin), s: "totalPct" },
  ]);
  if (missing) rows.push([null, { v: formatMessage("Без себестоимости: {0} шт.", t.missing), s: "subtitle" }]);

  rows.push([], [null, { v: translate("ЗАКАЗЫ"), s: "section" }]);
  for (const [label, v] of [
    [translate("Выкуплено, заказов"), t.orders],
    [translate("Выдано покупателям, шт."), t.delivered],
    [translate("Отменено, шт."), t.cancelled],
    [translate("Возвращено, шт."), t.returned],
    [translate("В пути, шт."), t.transit],
  ] as const)
    rows.push([null, { v: label, s: "text" }, { v, s: "num" }, { v: "", s: "text" }]);
  return { name: translate("Итог"), cols: [3, 34, 22, 22], rows };
}

const HEAD = [
  "Товар", "ID / SKU", "Магазин", "Выдано, шт.", "Выкуплено, шт.", "Выкуп", "Выручка, сум", "Комиссия", "Логистика",
  "Продвижение", "Хранение", "Прочее Uzum", "Себестоимость", "Налог", "Удержания всего", "Чистая прибыль", "Маржа",
];
function cells(name: string, id: string, shop: string, m: Money, kind: "group" | "sub" | "row" | "total"): Cell[] {
  const missing = m.missing > 0;
  const st = (base: "Num" | "Money" | "Pct"): Style =>
    kind === "row" ? (base === "Num" ? "num" : base === "Money" ? "money" : "pct") : (`${kind}${base}` as Style);
  const text: Style = kind === "row" ? "text" : kind;
  const profitStyle: Style = kind === "row" ? (m.profit < 0 ? "bad" : "good") : st("Money");
  return [
    { v: name, s: kind === "row" ? "textBold" : text },
    { v: id, s: kind === "row" || kind === "group" ? "muted" : kind === "sub" ? "subMuted" : text },
    { v: shop, s: kind === "row" || kind === "group" ? "muted" : kind === "sub" ? "subMuted" : text },
    { v: m.delivered, s: st("Num") },
    { v: m.units, s: st("Num") },
    { v: pct(m.buyout), s: st("Pct") },
    { v: m.revenue, s: st("Money") },
    { v: m.commission, s: st("Money") },
    { v: m.logistics, s: st("Money") },
    { v: m.promotion, s: st("Money") },
    { v: m.storage, s: st("Money") },
    { v: m.other, s: st("Money") },
    missing ? { v: "—", s: text } : { v: m.cost, s: st("Money") },
    { v: m.tax, s: st("Money") },
    { v: m.withholding + m.tax, s: st("Money") },
    missing ? { v: "—", s: text } : { v: m.profit, s: profitStyle },
    missing || m.margin === null ? { v: "—", s: text } : { v: m.margin / 100, s: st("Pct") },
  ];
}
export function buyoutsProducts(books: BookRow[], total: Money): Sheet {
  const rows: Row[] = [{ cells: HEAD.map((h) => ({ v: translate(h), s: "head" as Style })), height: 34 }];
  for (const b of books) {
    if (b.variants.length === 1) {
      const v = b.variants[0];
      rows.push({ cells: cells(named(b.title, v.variant), skuLabel(v.id), b.shop, v, "row"), height: 34 });
      continue;
    }
    rows.push({ cells: cells(b.title, formatMessage("{0} вар.", b.variants.length), b.shop, b, "group"), height: 34 });
    for (const v of b.variants) rows.push({ cells: cells(`↳ ${edition(v.variant) || skuLabel(v.id)}`, skuLabel(v.id), "", v, "sub"), height: 20 });
  }
  rows.push({ cells: cells(formatMessage("Итого · {0} товаров", books.length), "", "", total, "total"), height: 22 });
  return {
    name: translate("Товары"),
    cols: [46, 30, 13, 11, 12, 9, 14, 12, 12, 12, 11, 12, 14, 11, 14, 14, 9],
    freeze: { rows: 1, cols: 1 },
    filterRow: 1,
    landscape: true,
    rows,
  };
}
