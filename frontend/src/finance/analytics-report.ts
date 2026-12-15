import { formatMessage, t as translate } from "./i18n";
/* The «Аналитика» download as a three-sheet workbook laid out like a finished report:
   «Итог» (headline numbers, ABC, categories), the period trend, and products grouped by book
   with their variants indented underneath. Pure data → sheets, so it is testable without a browser. */
import type { Cell, Row, Sheet, Style } from "./xlsx";

export type ReportTotals = {
  revenue: number;
  orders: number;
  units: number;
  returned: number;
  cancelled: number;
  transit: number;
  buyout: number | null; // percent, 0–100
};
export type ReportBucket = ReportTotals & { label: string; from: string; to: string };
export type ReportProduct = {
  sku: string;
  group: string;
  title: string;
  variant: string;
  shop: string;
  category: string;
  abc: "A" | "B" | "C";
  revenue: number;
  share: number; // fraction of the period revenue
  units: number;
  orders: number;
  returned: number;
  cancelled: number;
  previous: number;
  profit: number | null;
};
export type ReportInput = {
  period: string;
  shop: string;
  generated: string;
  granularity: "day" | "week" | "month";
  totals: ReportTotals;
  previous: ReportTotals;
  trend: ReportBucket[];
  products: ReportProduct[];
  categories: { name: string; revenue: number; units: number }[];
  /** True when the product list was narrowed by a search or ABC filter. */
  filtered: boolean;
};

const ruDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const shortDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const pct = (v: number | null) => (v === null ? null : v / 100);
const change = (now: number, before: number) => (before > 0 ? now / before - 1 : null);
const buyoutOf = (r: { units: number; returned: number; cancelled: number }) => {
  const done = r.units + r.returned + r.cancelled;
  return done ? r.units / done : null;
};
/** Last part of an internal SKU key: "129279:unmapped:3196946:FALAQ1-X" → "FALAQ1-X". */
export const skuLabel = (sku: string) => sku.split(":").pop() || sku;
/** Live variants are often just "SKU 123"; that adds nothing next to the SKU column. */
const edition = (v: string) => v.replace(/^SKU\s+/i, "");
/** Long seller SKUs keep only their last part ("…-toplam2"); the full SKU is on «Товары». */
const shortSku = (sku: string) => (sku.length > 22 && sku.includes("-") ? "…" + sku.slice(sku.lastIndexOf("-")) : sku);
const named = (title: string, variant: string) => (!variant || /^SKU\s/i.test(variant) ? title : `${title} · ${variant}`);

/* ------------------------------------------------------------------ «Итог» */
function summarySheet(d: ReportInput): Sheet {
  const t = d.totals;
  const delta = change(t.revenue, d.previous.revenue);
  const kpis: [string, number | null, Style][][] = [
    [
      [translate("ВЫРУЧКА, СУМ"), t.revenue, "kpiBrand"],
      [translate("ЗАКАЗЫ"), t.orders, "kpi"],
      [translate("ПРОДАНО, ШТ."), t.units, "kpi"],
    ],
    [
      [translate("ПРОЦЕНТ ВЫКУПА"), pct(t.buyout), "kpiPct"],
      [translate("ВОЗВРАТЫ, ШТ."), t.returned, "kpi"],
      [translate("ОТМЕНЫ, ШТ."), t.cancelled, "kpi"],
    ],
    [
      [translate("В ПУТИ, ШТ."), t.transit, "kpi"],
      [translate("ПРОШЛЫЙ ПЕРИОД, СУМ"), d.previous.revenue, "kpiMoney"],
      [translate("ИЗМЕНЕНИЕ ВЫРУЧКИ"), delta, delta !== null && delta < 0 ? "kpiBad" : "kpiGood"],
    ],
  ];
  const rows: Row[] = [
    [],
    { cells: [null, { v: translate("Birla · Аналитика"), s: "title" }], height: 30 },
    [null, { v: formatMessage("{0} · по дате заказа", d.period), s: "subtitle" }],
    [null, { v: formatMessage("Магазин: {0}  ·  Выгружено: {1}", d.shop, d.generated), s: "subtitle" }],
    [],
  ];
  for (const group of kpis) {
    rows.push([null, ...group.map(([label]) => ({ v: label, s: "caption" as Style }))]);
    rows.push({ cells: [null, ...group.map(([, v, s]) => ({ v: v ?? "—", s }))], height: 26 });
    rows.push([]);
  }

  // Categories: top 10, the rest folded into one line.
  if (d.categories.length) {
    rows.push([], [null, { v: translate("КАТЕГОРИИ"), s: "section" }]);
    rows.push([null, { v: translate("Категория"), s: "caption" }, { v: translate("Продано, шт."), s: "caption" }, { v: translate("Выручка, сум"), s: "caption" }, { v: translate("Доля"), s: "caption" }]);
    const catTotal = d.categories.reduce((a, x) => a + x.revenue, 0);
    const top = d.categories.slice(0, 10);
    const rest = d.categories.slice(10);
    const line = (name: string, units: number, revenue: number, bold = false): Row => [
      null,
      { v: name, s: bold ? "textBold" : "text" },
      { v: units, s: "num" },
      { v: revenue, s: "money" },
      { v: catTotal ? revenue / catTotal : 0, s: "pct" },
    ];
    for (const x of top) rows.push(line(x.name, x.units, x.revenue));
    if (rest.length)
      rows.push(line(formatMessage("Прочие · {0}", rest.length), rest.reduce((a, x) => a + x.units, 0), rest.reduce((a, x) => a + x.revenue, 0)));
    rows.push([
      null,
      { v: translate("Всего"), s: "total" },
      { v: d.categories.reduce((a, x) => a + x.units, 0), s: "totalNum" },
      { v: catTotal, s: "totalMoney" },
      { v: catTotal ? 1 : 0, s: "totalPct" },
    ]);
  }
  // ABC: each group's share, then its SKUs from best-selling down.
  rows.push([], [null, { v: translate("ABC-АНАЛИЗ"), s: "section" }]);
  rows.push([null, { v: translate("Группа / товар"), s: "caption" }, { v: "SKU", s: "caption" }, { v: translate("Выручка, сум"), s: "caption" }, { v: translate("Доля"), s: "caption" }]);
  const total = d.products.reduce((a, p) => a + p.revenue, 0);
  const abcLabel = { A: translate("A — 80% выручки"), B: translate("B — следующие 15%"), C: translate("C — остальные") } as const;
  for (const k of ["A", "B", "C"] as const) {
    const list = d.products.filter((p) => p.abc === k).sort((a, b) => b.revenue - a.revenue);
    const revenue = list.reduce((a, p) => a + p.revenue, 0);
    rows.push({
      cells: [null, { v: abcLabel[k], s: "group" }, { v: `${list.length} SKU`, s: "group" }, { v: revenue, s: "groupMoney" }, { v: total ? revenue / total : 0, s: "groupPct" }],
      height: 24,
    });
    for (const p of list) {
      const name = named(p.title, p.variant);
      rows.push({
        cells: [null, { v: name, s: "sub" }, { v: shortSku(skuLabel(p.sku)), s: "subMuted" }, { v: p.revenue, s: "subMoney" }, { v: total ? p.revenue / total : 0, s: "subPct" }],
        height: name.length > 62 ? 28 : 18,
      });
    }
  }
  if (d.filtered) rows.push([], [null, { v: translate("Товары и ABC выгружены с фильтром страницы"), s: "subtitle" }]);
  return { name: translate("Итог"), cols: [3, 42, 20, 18, 10], rows };
}

/* ------------------------------------------------------------------ trend */
function trendSheet(d: ReportInput): Sheet {
  const name = d.granularity === "day" ? translate("По дням") : d.granularity === "week" ? translate("По неделям") : translate("По месяцам");
  const head = [translate("Дата"), translate("Выручка, сум"), translate("Заказы"), translate("Продано, шт."), translate("Возвраты, шт."), translate("Отмены, шт."), translate("В пути, шт."), translate("Выкуп")];
  const label = (b: ReportBucket) =>
    d.granularity === "day" ? ruDate(b.from) : d.granularity === "week" ? `${shortDate(b.from)} — ${shortDate(b.to)}` : b.label;
  const first = 2, last = d.trend.length + 1;
  const sum = (col: string, v: number) => ({ v, f: `SUM(${col}${first}:${col}${last})` });
  const t = d.totals;
  return {
    name,
    cols: [16, 16, 11, 13, 13, 12, 12, 10],
    freeze: { rows: 1, cols: 1 },
    landscape: true,
    rows: [
      { cells: head.map((h) => ({ v: h, s: "head" as Style })), height: 32 },
      ...d.trend.map((b) => ({
        cells: [
          { v: label(b), s: "text" as Style },
          { v: b.revenue, s: "money" as Style },
          { v: b.orders, s: "num" as Style },
          { v: b.units, s: "num" as Style },
          { v: b.returned, s: "num" as Style },
          { v: b.cancelled, s: "num" as Style },
          { v: b.transit, s: "num" as Style },
          { v: pct(b.buyout), s: "pct" as Style },
        ],
        height: 20,
      })),
      {
        cells: [
          { v: translate("Итого"), s: "total" },
          { ...sum("B", t.revenue), s: "totalMoney" },
          { ...sum("C", t.orders), s: "totalNum" },
          { ...sum("D", t.units), s: "totalNum" },
          { ...sum("E", t.returned), s: "totalNum" },
          { ...sum("F", t.cancelled), s: "totalNum" },
          { ...sum("G", t.transit), s: "totalNum" },
          { v: pct(t.buyout), s: "totalPct" },
        ],
        height: 22,
      },
    ],
  };
}

/* ------------------------------------------------------------------ products */
type Line = Omit<ReportProduct, "sku" | "group" | "variant" | "abc" | "share"> & { share: number; abc: string };
function productCells(name: string, sku: string, r: Line, kind: "row" | "group" | "sub" | "total"): Cell[] {
  const s = (base: "text" | "num" | "money" | "pct" | "delta"): Style => {
    if (kind === "row") return base === "text" ? "text" : base;
    const cap = (base[0].toUpperCase() + base.slice(1)) as "Num" | "Money" | "Pct" | "Delta" | "Text";
    if (base === "text") return kind;
    return `${kind}${cap}` as Style;
  };
  const abcStyle: Style = kind === "total" ? "total" : r.abc === "A" ? "abcA" : r.abc === "B" ? "abcB" : r.abc === "C" ? "abcC" : "text";
  return [
    { v: name, s: kind === "row" ? "textBold" : s("text") },
    { v: sku, s: kind === "row" || kind === "group" ? "muted" : kind === "sub" ? "subMuted" : "total" },
    { v: r.shop, s: kind === "row" || kind === "group" ? "muted" : kind === "sub" ? "subMuted" : "total" },
    { v: r.category, s: kind === "row" || kind === "group" ? "muted" : kind === "sub" ? "subMuted" : "total" },
    { v: r.abc, s: kind === "sub" ? "subNum" : abcStyle },
    { v: r.revenue, s: s("money") },
    { v: r.share, s: s("pct") },
    { v: r.units, s: s("num") },
    { v: r.orders, s: s("num") },
    { v: r.returned, s: s("num") },
    { v: r.cancelled, s: s("num") },
    { v: buyoutOf(r), s: s("pct") },
    { v: r.previous, s: s("money") },
    { v: change(r.revenue, r.previous), s: s("delta") },
    { v: r.profit ?? "—", s: r.profit === null ? s("text") : s("money") },
  ];
}
function add(list: ReportProduct[]): Omit<Line, "title" | "shop" | "category" | "abc"> {
  return {
    revenue: list.reduce((a, p) => a + p.revenue, 0),
    share: list.reduce((a, p) => a + p.share, 0),
    units: list.reduce((a, p) => a + p.units, 0),
    orders: list.reduce((a, p) => a + p.orders, 0),
    returned: list.reduce((a, p) => a + p.returned, 0),
    cancelled: list.reduce((a, p) => a + p.cancelled, 0),
    previous: list.reduce((a, p) => a + p.previous, 0),
    profit: list.every((p) => p.profit !== null) ? list.reduce((a, p) => a + (p.profit as number), 0) : null,
  };
}
function productSheet(d: ReportInput): Sheet {
  const head = [
    translate("Товар"), translate("Артикул / SKU"), translate("Магазин"), translate("Категория"), "ABC", translate("Выручка, сум"), translate("Доля"), translate("Продано, шт."), translate("Заказы"),
    translate("Возвраты"), translate("Отмены"), translate("Выкуп"), translate("Прошлый период, сум"), translate("Изменение"), translate("Прибыль, сум"),
  ];
  const groups = new Map<string, ReportProduct[]>();
  for (const p of d.products) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  const ordered = [...groups.values()]
    .map((list) => [...list].sort((a, b) => b.revenue - a.revenue))
    .sort((a, b) => b.reduce((x, p) => x + p.revenue, 0) - a.reduce((x, p) => x + p.revenue, 0));
  const rows: Row[] = [{ cells: head.map((h) => ({ v: h, s: "head" as Style })), height: 34 }];
  for (const list of ordered) {
    const one = list[0];
    if (list.length === 1) {
      rows.push({ cells: productCells(named(one.title, one.variant), skuLabel(one.sku), one, "row"), height: 34 });
      continue;
    }
    const best = (["A", "B", "C"] as const).find((k) => list.some((p) => p.abc === k)) ?? "C";
    const shops = [...new Set(list.map((p) => p.shop))];
    rows.push({
      cells: productCells(one.title, formatMessage("{0} вар.", list.length), { ...add(list), title: one.title, shop: shops.join(", "), category: one.category, abc: best }, "group"),
      height: 34,
    });
    for (const p of list) rows.push({ cells: productCells(`↳ ${edition(p.variant) || skuLabel(p.sku)}`, skuLabel(p.sku), p, "sub"), height: 20 });
  }
  const all = add(d.products);
  rows.push({
    cells: productCells(formatMessage("Итого · {0} SKU", d.products.length), "", { ...all, title: "", shop: "", category: "", abc: "" }, "total"),
    height: 22,
  });
  return {
    name: translate("Товары"),
    cols: [46, 30, 13, 22, 6, 14, 8, 11, 9, 10, 9, 9, 15, 11, 14],
    freeze: { rows: 1, cols: 1 },
    filterRow: 1,
    landscape: true,
    rows,
  };
}

export function analyticsReport(d: ReportInput): Sheet[] {
  return [summarySheet(d), trendSheet(d), productSheet(d)];
}
