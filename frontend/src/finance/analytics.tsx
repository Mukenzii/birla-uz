import { getLocale } from "./locale";
import { WeekdayChart } from "./ui/weekday-chart";
import { analyticsReport } from "./analytics-report";
import { downloadXlsx, tableSheet } from "./xlsx";
import { BirlaChart, Tooltip } from "./ui/charts";
import { formatMessage } from "./i18n";
import { useSelectedShop } from "./store-scope";
import { t as translate, useLanguage } from "./i18n";
import { useMemo, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { ArrowDown, ArrowUp, Calculator, ChartNoAxesCombined, Download, KeyRound, Package, Search, ShoppingBag, Store, Tag, Undo2, Wallet } from "@/icons";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading, Input } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import { StoreSelect } from "./controls";
import { DataStatus, SyncBanner, useSession } from "./session";
import { PublicStoreStatus, StorePicker, usePublicStore, type PublicProduct, type PublicStore } from "./public-store";
import { goTo } from "./routes";
import { addDays, money, shortDate, type Range } from "./data";
import {
  AS_OF, LIVE,
  VARIANTS,
  compact,
  daysBetween,
  delta,
  effectiveCost,
  percent,
  previousRange,
  selectOrders,
  summary,
  type Costs,
  type Order,
  type Variant,
} from "./buyouts-data";
import HoursCard from "./hours-card";
import "./analytics.css";

/* ------------------------------------------------------------------ shared helpers (also used by Обзор) */
export type Granularity = "day" | "week" | "month";
export type Bucket = {
  key: string;
  label: string;
  from: string;
  to: string;
  revenue: number;
  orders: number;
  units: number;
  returned: number;
  cancelled: number;
  transit: number;
  buyout: number | null;
};
export const COSTS_KEY = "birla.buyouts.costs";
export function readCosts(): Costs {
  try {
    const raw = JSON.parse(localStorage.getItem(COSTS_KEY) || "{}");
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([, v]) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0),
      ),
    ) as Costs;
  } catch {
    return {};
  }
}
export function rangeLast(days: number): Range {
  return { from: addDays(AS_OF, -(days - 1)), to: AS_OF };
}
/** Orders by order date, optional store filter. */
export function ordersIn(range: Range, shop = "all"): Order[] {
  return selectOrders(
    { range, shop, search: "", sku: "all", category: "all", variant: "all", basis: "ordered" },
    range,
  );
}
export function totals(rows: Order[]) {
  const qty = (s: Order["status"]) => rows.filter((r) => r.status === s).reduce((a, r) => a + r.qty, 0);
  const units = qty("bought"),
    returned = qty("returned"),
    cancelled = qty("cancelled"),
    transit = qty("transit");
  const done = units + returned + cancelled;
  return {
    revenue: rows.filter((r) => r.status === "bought").reduce((a, r) => a + r.qty * r.price, 0),
    orders: rows.length,
    units,
    returned,
    cancelled,
    transit,
    buyout: done ? (units / done) * 100 : null,
    returnRate: units + returned ? (returned / (units + returned)) * 100 : null,
    cancelRate: rows.length ? (rows.filter((r) => r.status === "cancelled").length / rows.length) * 100 : null,
  };
}
const weekStart = (d: string) => addDays(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
function bucketKey(d: string, g: Granularity) {
  return g === "day" ? d : g === "week" ? weekStart(d) : d.slice(0, 7);
}
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
function bucketLabel(key: string, g: Granularity) {
  if (g === "month") return translate(MONTHS[Number(key.slice(5, 7)) - 1]) + " " + key.slice(2, 4);
  return key.slice(8, 10) + "." + key.slice(5, 7);
}
export function buckets(rows: Order[], range: Range, g: Granularity): Bucket[] {
  const out = new Map<string, Bucket>();
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
    const key = bucketKey(d, g);
    const b = out.get(key);
    if (b) b.to = d;
    else
      out.set(key, {
        key,
        label: bucketLabel(key, g),
        from: d,
        to: d,
        revenue: 0,
        orders: 0,
        units: 0,
        returned: 0,
        cancelled: 0,
        transit: 0,
        buyout: null,
      });
  }
  for (const r of rows) {
    const b = out.get(bucketKey(r.ordered, g));
    if (!b) continue;
    b.orders += 1;
    if (r.status === "bought") {
      b.units += r.qty;
      b.revenue += r.qty * r.price;
    } else if (r.status === "returned") b.returned += r.qty;
    else if (r.status === "cancelled") b.cancelled += r.qty;
    else b.transit += r.qty;
  }
  for (const b of out.values()) {
    const done = b.units + b.returned + b.cancelled;
    b.buyout = done ? Math.round((b.units / done) * 1000) / 10 : null;
  }
  return [...out.values()];
}
export const variantName = (v: Variant | undefined, sku: string) =>
  v ? (v.variant ? `${v.title} · ${LIVE ? v.variant : translate(v.variant)}` : v.title) : sku;
export function periodLabel(r: Range) {
  return `${shortDate(r.from)} — ${shortDate(r.to)} ${r.to.slice(0, 4)}`;
}

/* ------------------------------------------------------------------ product rows with ABC */
type ProductRow = {
  sku: string;
  name: string;
  shop: string;
  category: string;
  revenue: number;
  units: number;
  orders: number;
  returned: number;
  cancelled: number;
  buyout: number | null;
  share: number;
  abc: "A" | "B" | "C";
  previous: number;
  profit: number | null;
};
function productTable(rows: Order[], prev: Order[], costs: Costs): ProductRow[] {
  const bySku = new Map(VARIANTS.map((v) => [v.id, v]));
  const prevRevenue = new Map<string, number>();
  for (const r of prev)
    if (r.status === "bought") prevRevenue.set(r.sku, (prevRevenue.get(r.sku) || 0) + r.qty * r.price);
  const groups = new Map<string, Order[]>();
  for (const r of rows) groups.set(r.sku, [...(groups.get(r.sku) || []), r]);
  const list = [...groups.entries()].map(([sku, list]) => {
    const t = totals(list);
    const v = bySku.get(sku);
    const s = summary(list, costs);
    return {
      sku,
      name: variantName(v, sku),
      shop: v?.shop || "—",
      category: v?.category || "—",
      revenue: t.revenue,
      units: t.units,
      orders: t.orders,
      returned: t.returned,
      cancelled: t.cancelled,
      buyout: t.buyout,
      share: 0,
      abc: "C" as const,
      previous: prevRevenue.get(sku) || 0,
      profit: effectiveCost(sku, costs) === null ? null : s.profit,
    };
  });
  const total = list.reduce((a, r) => a + r.revenue, 0);
  let running = 0;
  return list
    .sort((a, b) => b.revenue - a.revenue)
    .map((r) => {
      running += r.revenue;
      const cumulative = total ? running / total : 1;
      return {
        ...r,
        share: total ? r.revenue / total : 0,
        abc: r.revenue <= 0 ? "C" : cumulative - r.revenue / (total || 1) < 0.8 ? "A" : cumulative - r.revenue / (total || 1) < 0.95 ? "B" : "C",
      };
    });
}

/* ------------------------------------------------------------------ page */
const PERIODS = [
  ["7", "7 дней"],
  ["30", "30 дней"],
  ["90", "90 дней"],
  ["month", "Этот месяц"],
  ["last-month", "Прошлый месяц"],
] as const;
type PeriodKey = (typeof PERIODS)[number][0];
function rangeFor(key: PeriodKey): Range {
  if (key === "month") return { from: AS_OF.slice(0, 8) + "01", to: AS_OF };
  if (key === "last-month") {
    const last = addDays(AS_OF.slice(0, 8) + "01", -1);
    return { from: last.slice(0, 8) + "01", to: last };
  }
  return rangeLast(Number(key));
}
const METRICS = [
  ["revenue", "Выручка"],
  ["orders", "Заказы"],
  ["units", "Продано, шт."],
  ["returned", "Возвраты, шт."],
] as const;
type Metric = (typeof METRICS)[number][0];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const fmtMetric = (m: Metric, v: number) => (m === "revenue" ? `${money(v)} ${translate("сум")}` : money(v));
type SortKey = "name" | "revenue" | "units" | "orders" | "buyout" | "share" | "previous" | "profit";
const PAGE = 15;

export default function AnalyticsPage() {
  const session = useSession();
  const [period, setPeriod] = useState<PeriodKey>("30");
  const [shop, setShop] = useSelectedShop();
  const language = useLanguage();
  const [gran, setGran] = useState<Granularity>("day");
  const [metric, setMetric] = useState<Metric>("revenue");
  const [compare, setCompare] = useState(true);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [abc, setAbc] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "revenue", dir: -1 });
  const [page, setPage] = useState(0);
  const costs = useMemo(readCosts, []);
  const store = usePublicStore();

  const range = rangeFor(period);
  const prevRange = previousRange(range);
  const effectiveGran: Granularity = gran === "day" && daysBetween(range.from, range.to) > 120 ? "week" : gran;
  const data = useMemo(() => {
    const rows = ordersIn(range, shop);
    const prev = ordersIn(prevRange, shop);
    const cur = buckets(rows, range, effectiveGran);
    const before = buckets(prev, prevRange, effectiveGran);
    const trend = cur.map((b, i) => ({ ...b, previous: before[i]?.[metric] ?? null, previousLabel: before[i]?.label }));
    const t = totals(rows),
      p = totals(prev);
    const products = productTable(rows, prev, costs);
    const cats = new Map<string, { name: string; revenue: number; units: number; returned: number }>();
    for (const r of products) {
      const c = cats.get(r.category) || { name: r.category, revenue: 0, units: 0, returned: 0 };
      c.revenue += r.revenue;
      c.units += r.units;
      c.returned += r.returned;
      cats.set(r.category, c);
    }
    // Weekday × week heatmap of revenue (by order date).
    const weeks = buckets(rows, range, "week");
    const heat = weeks.map((w) => ({
      week: w.label,
      days: WEEKDAYS.map((_, wd) => {
        const date = addDays(w.key, wd);
        const inRange = date >= range.from && date <= range.to;
        const value = inRange
          ? rows.filter((r) => r.ordered === date && r.status === "bought").reduce((a, r) => a + r.qty * r.price, 0)
          : null;
        return { date, value };
      }),
    }));
    const heatMax = Math.max(1, ...heat.flatMap((w) => w.days.map((d) => d.value || 0)));
    return { rows, trend, t, p, products, cats: [...cats.values()].sort((a, b) => b.revenue - a.revenue), heat, heatMax };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, shop, effectiveGran, metric, costs, session.generatedAt, language]);

  if (session.mode === "live" && !session.hasData)
    return (
      <div className="ui-page an-page">
        <Card as="section" className="page-heading">
          <div className="heading-row">
            <div>
              <Heading level={1}>{translate("Аналитика")}</Heading>
              <p>{translate(SOURCE)}</p>
            </div>
            <div className="an-inline">
              <DataStatus banner />
              <Button variant="ghost" onClick={() => goTo("stores")}>
                <KeyRound />{translate("Подключить API-ключ")}</Button>
            </div>
          </div>
          <SyncBanner />
        </Card>
        <PublicFrame store={store} title={translate("Магазин на Uzum")}>
          {(d) => <PublicAnalytics d={d} />}
        </PublicFrame>
      </div>
    );

  const filtered = data.products
    .filter((r) => (abc === "all" || r.abc === abc) && r.name.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()))
    .sort((a, b) => {
      const x = a[sort.key],
        y = b[sort.key];
      if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y)) * sort.dir;
      return ((x ?? -Infinity) - (y ?? -Infinity)) * sort.dir;
    });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const abcCount = (k: string) => data.products.filter((r) => r.abc === k).length;

  function sortBy(key: SortKey) {
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "name" ? 1 : -1 }));
    setPage(0);
  }
  function download() {
    const bySku = new Map(VARIANTS.map((v) => [v.id, v]));
    downloadXlsx(
      analyticsReport({
        period: periodLabel(range),
        shop: shop === "all" ? translate("Все магазины") : shop,
        generated: new Date().toLocaleString(getLocale(), { dateStyle: "short", timeStyle: "short" }),
        granularity: effectiveGran,
        totals: data.t,
        previous: data.p,
        trend: data.trend,
        products: filtered.map((r) => {
          const v = bySku.get(r.sku);
          return { ...r, group: v?.bookId ?? r.sku, title: v?.title ?? r.name, variant: LIVE ? v?.variant ?? "" : translate(v?.variant ?? "") };
        }),
        categories: data.cats,
        filtered: filtered.length !== data.products.length,
      }),
      `birla-analytics-${range.from}-${range.to}.xlsx`,
    );
  }
  const toggle = (key: string) => setHidden((h) => ({ ...h, [key]: !h[key] }));
  const legendClick = (e: { dataKey?: unknown }) => toggle(String(e.dataKey));
  const SortHead = ({ k, children }: { k: SortKey; children: string }) => (
    <th aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <Button variant="text" className="an-sort" onClick={() => sortBy(k)}>
        {translate(children)}
        {sort.key === k && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
      </Button>
    </th>
  );

  return (
    <div className="ui-page an-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Аналитика")}</Heading>
            <p>{translate(periodLabel(range))}{translate(" · по дате заказа")}</p>
          </div>
          <div className="an-inline">
            <DataStatus banner />
            <Button className="primary" onClick={download} disabled={!data.rows.length}>
              <Download />
              Excel
            </Button>
          </div>
        </div>
        <SyncBanner />
      </Card>
      <Card as="section" className="toolbar an-toolbar ui-page-filters">
          <Segments<PeriodKey> label={translate("Период")} value={period} items={PERIODS} onChange={(v) => { setPeriod(v); setPage(0); }} />
          <StoreSelect value={shop} onChange={(v) => { setShop(v); setPage(0); }} />
          <Segments<Granularity>
            label={translate("Группировка")}
            value={gran}
            items={[
              ["day", "Дни"],
              ["week", "Недели"],
              ["month", "Месяцы"],
            ]}
            onChange={setGran}
          />
      </Card>

      <section className="ui-metric-grid ui-metric-grid--three an-metrics" aria-label={translate("Итоги периода")}>
        <MetricCard icon={<Wallet />} name={translate("Выручка")} value={compact(data.t.revenue)} unit={translate("сум")} note={translate("Выкупленные товары")} change={delta(data.t.revenue, data.p.revenue)} />
        <MetricCard icon={<ShoppingBag />} name={translate("Заказы")} value={money(data.t.orders)} note={translate(formatMessage("Продано {0} шт.", money(data.t.units)))} change={delta(data.t.orders, data.p.orders)} />
        <MetricCard icon={<ChartNoAxesCombined />} name={translate("Процент выкупа")} value={percent(data.t.buyout)} note={translate("От завершённых")} change={delta(data.t.buyout, data.p.buyout, true)} />
        <MetricCard icon={<Undo2 />} name={translate("Возвраты")} value={money(data.t.returned)} unit={translate("шт.")} note={translate(formatMessage("Доля {0}", percent(data.t.returnRate)))} change={delta(data.t.returned, data.p.returned)} />
        <MetricCard icon={<Calculator />} name={translate("Средний чек")} value={data.t.units ? money(Math.round(data.t.revenue / data.t.units)) : "—"} unit={translate(data.t.units ? "сум" : "")} note={translate("Выручка / шт.")} change={delta(data.t.units ? data.t.revenue / data.t.units : null, data.p.units ? data.p.revenue / data.p.units : null)} />
      </section>

      <Card as="section" className="an-card">
        <div className="an-card-head">
          <Heading level={2}>{translate("Динамика")}</Heading>
          <div className="an-inline">
            <Segments<Metric> label={translate("Показатель")} value={metric} items={METRICS} onChange={setMetric} />
            <Segments
              label={translate("Сравнение")}
              value={compare ? "on" : "off"}
              items={[
                ["on", "С прошлым периодом"],
                ["off", "Без сравнения"],
              ]}
              onChange={(v) => setCompare(v === "on")}
            />
          </div>
        </div>
        <BirlaChart variant="area-gradient" width="100%" height={320} config={{
          [metric]: { label: translate("Текущий период"), color: "var(--color-brand)" },
          previous: { label: translate("Прошлый период"), color: "var(--color-chart-previous)" },
        }}>
          <AreaChart data={data.trend} margin={{ top: 16, right: 16, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} minTickGap={12} />
            <YAxis tickFormatter={(v) => compact(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={56} />
            <Tooltip
              cursor={{ fill: "var(--color-surface-hover)" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const b = payload[0].payload as Bucket & { previous: number | null; previousLabel?: string };
                return (
                  <ChartTooltip>
                    <strong>{translate(b.from === b.to ? shortDate(b.from) : `${shortDate(b.from)} — ${shortDate(b.to)}`)}</strong>
                    <span>
                      {translate(METRICS.find((m) => m[0] === metric)![1])} <b>{translate(fmtMetric(metric, b[metric]))}</b>
                    </span>
                    {compare && b.previous !== null && (
                      <span>{translate("Прошлый период (")}{translate(b.previousLabel)}) <b>{translate(fmtMetric(metric, b.previous))}</b>
                      </span>
                    )}
                    <span>{translate("Заказы ")}<b>{translate(money(b.orders))}</b>{translate(" · выкуп ")}<b>{translate(percent(b.buyout))}</b>
                    </span>
                  </ChartTooltip>
                );
              }}
            />
            <Legend onClick={legendClick} wrapperStyle={{ cursor: "pointer" }} />
            {compare && (
              <Area type="monotone" dataKey="previous" name={translate("Прошлый период")} stroke="var(--color-chart-previous)" strokeDasharray="5 4" hide={hidden.previous} connectNulls={false} />
            )}
            <Area type="monotone" dataKey={metric} name={translate("Текущий период")} stroke="var(--color-brand)" hide={hidden[metric]} connectNulls={false} />
          </AreaChart>
        </BirlaChart>
      </Card>

      <div className="ui-card-grid an-grid">
        <Card as="section" className="an-card">
          <Heading level={2}>{translate("Возвраты и отмены")}</Heading>
          <BirlaChart variant="line-multiple" width="100%" height={280}>
            <LineChart data={data.trend} margin={{ top: 8, right: 8, left: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} minTickGap={12} />
              <YAxis yAxisId="u" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={40} />
              <YAxis yAxisId="p" orientation="right" domain={[0, 100]} unit="%" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={44} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const b = payload[0].payload as Bucket;
                  return (
                    <ChartTooltip>
                      <strong>{translate(b.from === b.to ? shortDate(b.from) : `${shortDate(b.from)} — ${shortDate(b.to)}`)}</strong>
                      <span>{translate("Возвраты ")}<b>{translate(money(b.returned))}{translate(" шт.")}</b></span>
                      <span>{translate("Отмены ")}<b>{translate(money(b.cancelled))}{translate(" шт.")}</b></span>
                      <span>{translate("Выкуп ")}<b>{translate(percent(b.buyout))}</b></span>
                    </ChartTooltip>
                  );
                }}
              />
              <Legend onClick={legendClick} wrapperStyle={{ cursor: "pointer" }} />
              <Line yAxisId="u" dataKey="returned" name={translate("Возвраты, шт.")} stroke="var(--color-danger)" strokeWidth={2} dot={false} hide={hidden.returned} />
              <Line yAxisId="u" dataKey="cancelled" name={translate("Отмены, шт.")} stroke="var(--color-warning)" strokeWidth={2} dot={false} hide={hidden.cancelled} />
              <Line yAxisId="p" dataKey="buyout" name={translate("Выкуп, %")} stroke="var(--color-chart-1)" strokeWidth={2} dot={false} connectNulls hide={hidden.buyout} />
            </LineChart>
          </BirlaChart>
        </Card>
        <Card as="section" className="an-card">
          <Heading level={2}>{translate("Категории")}</Heading>
          {data.cats.length === 0 ? (
            <p className="an-muted">{translate("Нет продаж")}</p>
          ) : (
            <BirlaChart variant="bar-horizontal" width="100%" height={Math.max(220, data.cats.length * 44)}>
              <BarChart data={data.cats} layout="vertical" margin={{ left: 8, right: 24 }}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis type="number" tickFormatter={(v) => compact(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={170} tick={{ fill: "var(--color-ink)" }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "var(--color-surface-hover)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const c = payload[0].payload as { name: string; revenue: number; units: number; returned: number };
                    return (
                      <ChartTooltip>
                        <strong>{translate(c.name)}</strong>
                        <span>{translate("Выручка ")}<b>{translate(money(c.revenue))}{translate(" сум")}</b> · {translate(percent(data.t.revenue ? (c.revenue / data.t.revenue) * 100 : null))}</span>
                        <span>{translate("Продано ")}<b>{translate(money(c.units))}{translate(" шт.")}</b>{translate(" · возвраты ")}<b>{translate(money(c.returned))}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Bar dataKey="revenue" name={translate("Выручка")} fill="var(--color-chart-2)" radius={[0, 6, 6, 0]} barSize={20} />
              </BarChart>
            </BirlaChart>
          )}
        </Card>
      </div>

      <WeekdayChart weeks={data.heat} weekdays={WEEKDAYS} />

      {session.mode === "live" && <HoursCard />}

      <Card as="section" className="an-card">
        <div className="an-card-head">
          <Heading level={2}>{translate("Товары · ABC")}</Heading>
          <div className="an-inline">
            <div className="an-search">
              <Search aria-hidden="true" />
              <Input
                aria-label={translate("Поиск товара")}
                placeholder={translate("Поиск товара")}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </div>
            <Select
              label="ABC"
              value={abc}
              icon={<Tag />}
              onChange={(v) => {
                setAbc(v);
                setPage(0);
              }}
              options={[
                { value: "all", label: formatMessage("Все группы ({0})", data.products.length) },
                { value: "A", label: formatMessage("A — 80% выручки ({0})", abcCount("A")) },
                { value: "B", label: formatMessage("B — следующие 15% ({0})", abcCount("B")) },
                { value: "C", label: formatMessage("C — остальные ({0})", abcCount("C")) },
              ]}
            />
          </div>
        </div>
        <div className="table-wrap">
          <table className="an-table">
            <thead>
              <tr>
                <SortHead k="name">{translate("Товар")}</SortHead>
                <th>ABC</th>
                <SortHead k="revenue">{translate("Выручка, сум")}</SortHead>
                <SortHead k="share">{translate("Доля")}</SortHead>
                <SortHead k="units">{translate("Продано")}</SortHead>
                <SortHead k="orders">{translate("Заказы")}</SortHead>
                <SortHead k="buyout">{translate("Выкуп")}</SortHead>
                <SortHead k="previous">{translate("Прошлый период")}</SortHead>
                <SortHead k="profit">{translate("Прибыль, сум")}</SortHead>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={9} className="an-muted">{translate("Нет товаров")}</td>
                </tr>
              ) : (
                shown.map((r) => (
                  <tr key={r.sku}>
                    <td>
                      <div className="an-name">
                        <span>{translate(r.name)}</span>
                        <small>{translate(r.shop)} · {translate(r.category)}</small>
                      </div>
                    </td>
                    <td>
                      <Badge tone={r.abc === "A" ? "success" : r.abc === "B" ? "warning" : "neutral"}>{translate(r.abc)}</Badge>
                    </td>
                    <td>{translate(money(r.revenue))}</td>
                    <td>{translate(percent(r.share * 100))}</td>
                    <td>{translate(money(r.units))}</td>
                    <td>{translate(money(r.orders))}</td>
                    <td>{translate(percent(r.buyout))}</td>
                    <td>
                      {translate(money(r.previous))} <small className="an-delta">{translate(delta(r.revenue, r.previous))}</small>
                    </td>
                    <td>{translate(r.profit === null ? "—" : money(r.profit))}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="an-pager">
          <span>
            {translate(filtered.length ? formatMessage("{0}–{1} из {2}", current * PAGE + 1, Math.min(filtered.length, current * PAGE + PAGE), filtered.length) : "0")}
          </span>
          <Button className="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>{translate("Назад")}</Button>
          <Button className="outline" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>{translate("Вперёд")}</Button>
        </div>
      </Card>

      <PublicFrame store={store} title={translate("Магазин на Uzum")}>
        {(d) => <PublicAnalytics d={d} />}
      </PublicFrame>
    </div>
  );
}

/* ------------------------------------------------------------------ public Uzum store profile (no API key needed) */
export type StoreHook = ReturnType<typeof usePublicStore>;
export const SOURCE = "Публичные данные Uzum";
export const sumOrDash = (v: number | null | undefined, unit = "сум") => (v == null ? "—" : `${compact(v)} ${unit}`);
export const basisNote = (b: PublicStore["shop"]["revenue"]["basis"]) =>
  b === "growth" ? "оценка · по росту заказов" : b === "lifetime" ? "оценка · за всё время" : "оценка";
export const rating = (v: number | null) => (v == null ? "—" : v.toFixed(1).replace(".", ","));
export const days = (v: number | null) => (v == null ? "—" : formatMessage("{0} дн.", money(Math.round(v))));
const shortTitle = (t: string, n = 34) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
export function obsDate(iso: string) {
  return shortDate(iso.slice(0, 10));
}

/** Store card with picker/status; renders children only when the public profile is ready. */
export function PublicFrame({
  store,
  title,
  children,
}: {
  store: StoreHook;
  title: string;
  children: (d: PublicStore) => ReactNode;
}) {
  const { state, slug, setSlug } = store;
  const [editing, setEditing] = useState(false);
  return (
    <section className="ui-page an-public" aria-label={translate(title)}>
      <Card as="div" className="an-card an-public-head">
        <div className="an-card-head">
          <div className="an-title">
            <Heading level={2}>{translate(title)}</Heading>
            <small>
              {translate(state.kind === "ok" ? `${state.data.shop.title} · ` : "")}
              {translate(SOURCE)}
            </small>
          </div>
          <div className="an-inline">
            <PublicStoreStatus state={state} />
            {state.kind === "ok" && <Badge tone="warning">{translate("Оценка")}</Badge>}
            {slug && !editing && (
              <Button variant="ghost" onClick={() => setEditing(true)}>
                <Store />{translate("Сменить магазин")}</Button>
            )}
          </div>
        </div>
        {(!slug || editing) && (
          <StorePicker
            initial={slug}
            onPick={(s) => {
              setEditing(false);
              void setSlug(s);
            }}
          />
        )}
      </Card>
      {translate(state.kind === "ok" && children(state.data))}
    </section>
  );
}

type PubRow = PublicProduct & { share: number; abc: "A" | "B" | "C" };
export function pubRows(d: PublicStore): PubRow[] {
  const total = d.products.reduce((a, p) => a + (p.est_monthly_revenue || 0), 0);
  let acc = 0;
  return [...d.products]
    .sort((a, b) => (b.est_monthly_revenue || 0) - (a.est_monthly_revenue || 0))
    .map((p) => {
      const share = total ? (p.est_monthly_revenue || 0) / total : 0;
      const before = acc;
      acc += share;
      return { ...p, share, abc: before < 0.8 ? "A" : before < 0.95 ? "B" : "C" };
    });
}

const CAT_METRICS = [
  ["monthly_revenue", "Выручка/мес"],
  ["stock_value", "Остаток, сум"],
  ["products", "Товары"],
] as const;
type CatMetric = (typeof CAT_METRICS)[number][0];
type PubSort = "title" | "price" | "discount" | "rating" | "reviews" | "orders_counter" | "est_monthly_revenue" | "share" | "stock" | "days_of_stock";
const axis = { fill: "var(--color-muted)" };

export function PublicAnalytics({ d }: { d: PublicStore }) {
  const [catMetric, setCatMetric] = useState<CatMetric>("monthly_revenue");
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [abc, setAbc] = useState("all");
  const [cat, setCat] = useState("all");
  const [sort, setSort] = useState<{ key: PubSort; dir: 1 | -1 }>({ key: "est_monthly_revenue", dir: -1 });
  const [page, setPage] = useState(0);
  const rows = useMemo(() => pubRows(d), [d]);
  const toggle = (e: { dataKey?: unknown }) => setHidden((h) => ({ ...h, [String(e.dataKey)]: !h[String(e.dataKey)] }));
  const r = d.shop.revenue;
  const scatter = rows.filter((p) => p.price && p.reviews != null).map((p) => ({ ...p, x: p.price, y: p.reviews, z: p.est_monthly_revenue || 1 }));
  const stock = rows
    .filter((p) => p.days_of_stock != null)
    .sort((a, b) => (a.days_of_stock ?? 0) - (b.days_of_stock ?? 0))
    .slice(0, 12)
    .map((p) => ({ name: shortTitle(p.title, 26), title: p.title, days: Math.min(p.days_of_stock ?? 0, 365), real: p.days_of_stock, stock: p.stock }));
  const history = d.history
    .filter((h) => h.orders != null || h.reviews != null)
    .map((h) => ({ ...h, label: obsDate(h.observed_at) }));
  const cats = d.categories.map((c) => ({ ...c, name: shortTitle(c.title, 28) }));
  const catList = [...new Set(rows.map((p) => p.category || "Без категории"))].sort();

  const filtered = rows
    .filter(
      (p) =>
        (abc === "all" || p.abc === abc) &&
        (cat === "all" || (p.category || "Без категории") === cat) &&
        p.title.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
    )
    .sort((a, b) => {
      const x = a[sort.key],
        y = b[sort.key];
      if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y)) * sort.dir;
      return ((x ?? -Infinity) - (y ?? -Infinity)) * sort.dir;
    });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * PAGE, current * PAGE + PAGE);
  function sortBy(key: PubSort) {
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "title" ? 1 : -1 }));
    setPage(0);
  }
  function download() {
    const rows = filtered.map((p) => [
      p.title,
      p.category ?? "",
      p.abc,
      p.price ?? null,
      p.full_price ?? null,
      p.discount,
      p.rating ?? null,
      p.reviews ?? null,
      p.orders_counter ?? null,
      p.est_monthly_orders ?? null,
      p.est_monthly_revenue ?? null,
      p.share,
      p.stock ?? null,
      p.days_of_stock ?? null,
    ]);
    const sum = (i: number) => rows.reduce((a, r) => a + (typeof r[i] === "number" ? (r[i] as number) : 0), 0);
    downloadXlsx(
      [
        tableSheet({
          name: translate("Товары"),
          title: formatMessage("Birla · Витрина Uzum · {0}", d.shop.title),
          meta: [[translate("Источник"), SOURCE], [translate("Дата"), d.generated_at.slice(0, 10)], [translate("Товаров"), rows.length]],
          head: [translate("Товар"), translate("Категория"), "ABC", translate("Цена, сум"), translate("Старая цена, сум"), translate("Скидка"), translate("Рейтинг"), translate("Отзывы"), translate("Заказы (счётчик)"), translate("Заказов/мес (оценка)"), translate("Выручка/мес (оценка), сум"), translate("Доля"), translate("Остаток, шт."), translate("Дней запаса")],
          rows,
          money: [3, 4, 10],
          percent: [5, 11],
          totals: [translate("Итого"), "", "", null, null, null, null, sum(7), sum(8), sum(9), sum(10), sum(11), sum(12), null],
        }),
      ],
      `birla-uzum-${d.shop.slug}-${d.generated_at.slice(0, 10)}.xlsx`,
    );
  }
  const Head = ({ k, children }: { k: PubSort; children: string }) => (
    <th aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <Button variant="text" className="an-sort" onClick={() => sortBy(k)}>
        {translate(children)}
        {sort.key === k && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
      </Button>
    </th>
  );

  return (
    <>
      <section className="ui-metric-grid ui-metric-grid--three an-metrics" aria-label={translate("Магазин на Uzum")}>
        <MetricCard icon={<Wallet />} name={translate("Выручка в месяц")} value={r.monthly_revenue == null ? "—" : compact(r.monthly_revenue)} unit={translate(r.monthly_revenue == null ? "" : "сум")} note={translate(basisNote(r.basis))} />
        <MetricCard icon={<ShoppingBag />} name={translate("Заказов в месяц")} value={r.monthly_orders == null ? "—" : money(Math.round(r.monthly_orders))} note={translate(basisNote(r.basis))} />
        <MetricCard icon={<Calculator />} name={translate("Средняя цена")} value={d.shop.avg_price == null ? "—" : compact(d.shop.avg_price)} unit={translate(d.shop.avg_price == null ? "" : "сум")} note={translate(formatMessage("Товаров: {0}{1}", money(d.totals.products_observed), d.totals.products_total ? formatMessage(" из {0}", money(d.totals.products_total)) : ""))} />
        <MetricCard icon={<Tag />} name={translate("Средняя скидка")} value={percent(Math.round(d.totals.avg_discount * 1000) / 10)} note={translate(formatMessage("Со скидкой: {0} товаров", percent(Math.round(d.totals.discount_share * 1000) / 10)))} />
        <MetricCard icon={<Package />} name={translate("Остаток")} value={d.totals.stock_value == null ? "—" : compact(d.totals.stock_value)} unit={translate(d.totals.stock_value == null ? "" : "сум")} note={translate(d.totals.stock_units == null ? "Нет данных об остатках" : formatMessage("{0} шт.", money(d.totals.stock_units)))} />
      </section>

      <div className="ui-card-grid an-grid">
        <Card as="section" className="an-card">
          <div className="an-card-head">
            <Heading level={2}>{translate("Категории")}</Heading>
            <Segments<CatMetric> label={translate("Показатель категорий")} value={catMetric} items={CAT_METRICS} onChange={setCatMetric} />
          </div>
          {cats.length === 0 ? (
            <p className="an-muted">{translate("Нет данных")}</p>
          ) : (
            <BirlaChart variant="bar-horizontal" width="100%" height={Math.max(220, cats.slice(0, 10).length * 36)}>
              <BarChart data={cats.slice(0, 10)} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis type="number" tickFormatter={(v) => compact(v)} tick={axis} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={150} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "var(--color-surface-hover)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const c = payload[0].payload as PublicStore["categories"][number];
                    return (
                      <ChartTooltip>
                        <strong>{translate(c.title)}</strong>
                        <span>{translate("Выручка/мес ")}<b>{translate(money(c.monthly_revenue))}{translate(" сум")}</b>{translate(" · оценка")}</span>
                        <span>{translate("Остаток ")}<b>{translate(money(c.stock))}{translate(" шт. · ")}{translate(money(c.stock_value))}{translate(" сум")}</b></span>
                        <span>{translate("Товары ")}<b>{translate(money(c.products))}</b>{translate(" · отзывы ")}<b>{translate(money(c.reviews))}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Bar dataKey={catMetric} fill="var(--color-chart-2)" radius={[0, 6, 6, 0]} maxBarSize={22} />
              </BarChart>
            </BirlaChart>
          )}
        </Card>

        <Card as="section" className="an-card">
          <Heading level={2}>{translate("Цена и отзывы")}</Heading>
          {scatter.length === 0 ? (
            <p className="an-muted">{translate("Нет данных")}</p>
          ) : (
            <BirlaChart variant="scatter" width="100%" height={300}>
              <ScatterChart margin={{ top: 8, right: 16, left: 8 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis type="number" dataKey="x" name={translate("Цена")} tickFormatter={(v) => compact(v)} tick={axis} axisLine={false} tickLine={false} />
                <YAxis type="number" dataKey="y" name={translate("Отзывы")} tick={axis} axisLine={false} tickLine={false} width={44} />
                <ZAxis type="number" dataKey="z" range={[40, 400]} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as PubRow;
                    return (
                      <ChartTooltip>
                        <strong>{translate(shortTitle(p.title, 48))}</strong>
                        <span>{translate("Цена ")}<b>{translate(money(p.price ?? 0))}{translate(" сум")}</b>{translate(p.discount ? ` · −${percent(Math.round(p.discount * 100))}` : "")}</span>
                        <span>{translate("Отзывы ")}<b>{translate(money(p.reviews ?? 0))}</b>{translate(" · рейтинг ")}<b>{translate(rating(p.rating))}</b></span>
                        <span>{translate("Выручка/мес ")}<b>{translate(sumOrDash(p.est_monthly_revenue))}</b>{translate(" · оценка")}</span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend onClick={toggle} wrapperStyle={{ cursor: "pointer" }} />
                <Scatter dataKey="A" name={translate("Группа A")} data={scatter.filter((p) => p.abc === "A")} fill="var(--color-chart-1)" hide={hidden.A} />
                <Scatter dataKey="B" name={translate("Группа B")} data={scatter.filter((p) => p.abc === "B")} fill="var(--color-chart-3)" hide={hidden.B} />
                <Scatter dataKey="C" name={translate("Группа C")} data={scatter.filter((p) => p.abc === "C")} fill="var(--color-chart-previous)" hide={hidden.C} />
              </ScatterChart>
            </BirlaChart>
          )}
        </Card>
      </div>

      <div className="ui-card-grid an-grid">
        <Card as="section" className="an-card">
          <Heading level={2}>{translate("Запас в днях")}</Heading>
          {stock.length === 0 ? (
            <p className="an-muted">{translate("Нет данных об остатках")}</p>
          ) : (
            <BirlaChart variant="bar-horizontal" width="100%" height={Math.max(220, stock.length * 30)}>
              <BarChart data={stock} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis type="number" tick={axis} axisLine={false} tickLine={false} unit={translate(" дн.")} />
                <YAxis type="category" dataKey="name" width={170} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "var(--color-surface-hover)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as (typeof stock)[number];
                    return (
                      <ChartTooltip>
                        <strong>{translate(shortTitle(p.title, 48))}</strong>
                        <span>{translate("Хватит на ")}<b>{translate(days(p.real))}</b>{translate(" · оценка")}</span>
                        <span>{translate("Остаток ")}<b>{translate(money(p.stock ?? 0))}{translate(" шт.")}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Bar dataKey="days" radius={[0, 6, 6, 0]} maxBarSize={20}>
                  {stock.map((p) => (
                    <Cell key={p.title} fill={(p.real ?? 0) < 14 ? "var(--color-danger)" : (p.real ?? 0) < 30 ? "var(--color-warning)" : "var(--color-chart-1)"} />
                  ))}
                </Bar>
              </BarChart>
            </BirlaChart>
          )}
        </Card>

        <Card as="section" className="an-card">
          <Heading level={2}>{translate("История магазина")}</Heading>
          {history.length < 2 ? (
            <p className="an-muted">{translate("Накапливается: ")}{translate(money(history.length))}{translate(" из 2 наблюдений")}</p>
          ) : (
            <BirlaChart variant="line-multiple" width="100%" height={300}>
              <LineChart data={history} margin={{ top: 8, right: 8, left: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={12} />
                <YAxis yAxisId="o" tickFormatter={(v) => compact(v)} tick={axis} axisLine={false} tickLine={false} width={56} domain={["auto", "auto"]} />
                <YAxis yAxisId="r" orientation="right" tick={axis} axisLine={false} tickLine={false} width={44} domain={["auto", "auto"]} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const h = payload[0].payload as (typeof history)[number];
                    return (
                      <ChartTooltip>
                        <strong>{translate(h.label)}</strong>
                        <span>{translate("Заказы всего ")}<b>{translate(h.orders == null ? "—" : money(h.orders))}</b></span>
                        <span>{translate("Отзывы ")}<b>{translate(h.reviews == null ? "—" : money(h.reviews))}</b>{translate(" · рейтинг ")}<b>{translate(rating(h.rating))}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend onClick={toggle} wrapperStyle={{ cursor: "pointer" }} />
                <Line yAxisId="o" dataKey="orders" name={translate("Заказы")} stroke="var(--color-chart-1)" strokeWidth={2} dot={false} hide={hidden.orders} connectNulls />
                <Line yAxisId="r" dataKey="reviews" name={translate("Отзывы")} stroke="var(--color-chart-3)" strokeWidth={2} dot={false} hide={hidden.reviews} connectNulls />
              </LineChart>
            </BirlaChart>
          )}
        </Card>
      </div>

      <Card as="section" className="an-card">
        <div className="an-card-head">
          <Heading level={2}>{translate("Товары на Uzum · ABC")}</Heading>
          <Button className="primary" onClick={download} disabled={!filtered.length}>
            <Download />
            Excel
          </Button>
        </div>
        <div className="toolbar an-toolbar">
          <div className="an-search">
            <Search aria-hidden="true" />
            <Input aria-label={translate("Поиск товара")} placeholder={translate("Поиск товара")} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
          </div>
          <Select
            label="ABC"
            value={abc}
            onChange={(v) => { setAbc(v); setPage(0); }}
            icon={<Tag />}
            options={[
              { value: "all", label: "Все группы" },
              ...(["A", "B", "C"] as const).map((k) => ({ value: k, label: formatMessage("Группа {0} · {1}", k, rows.filter((p) => p.abc === k).length) })),
            ]}
          />
          <Select
            label={translate("Категория")}
            value={cat}
            onChange={(v) => { setCat(v); setPage(0); }}
            options={[{ value: "all", label: "Все категории" }, ...catList.map((c) => ({ value: c, label: translate(c) }))]}
          />
        </div>
        <div className="table-wrap">
          <table className="an-table">
            <thead>
              <tr>
                <Head k="title">{translate("Товар")}</Head>
                <th>ABC</th>
                <Head k="price">{translate("Цена")}</Head>
                <Head k="discount">{translate("Скидка")}</Head>
                <Head k="rating">{translate("Рейтинг")}</Head>
                <Head k="reviews">{translate("Отзывы")}</Head>
                <Head k="orders_counter">{translate("Заказы")}</Head>
                <Head k="est_monthly_revenue">{translate("Выручка/мес")}</Head>
                <Head k="share">{translate("Доля")}</Head>
                <Head k="stock">{translate("Остаток")}</Head>
                <Head k="days_of_stock">{translate("Запас")}</Head>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={11} className="an-muted">{translate("Ничего не найдено")}</td>
                </tr>
              ) : (
                shown.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="an-name">
                        <span title={translate(p.title)}>{translate(shortTitle(p.title, 56))}</span>
                        <small>{translate(p.category || "Без категории")}</small>
                      </div>
                    </td>
                    <td>
                      <Badge tone={p.abc === "A" ? "success" : p.abc === "B" ? "warning" : "neutral"}>{translate(p.abc)}</Badge>
                    </td>
                    <td>{translate(p.price == null ? "—" : money(p.price))}</td>
                    <td>{translate(p.discount ? percent(Math.round(p.discount * 1000) / 10) : "—")}</td>
                    <td>{translate(rating(p.rating))}</td>
                    <td>{translate(p.reviews == null ? "—" : money(p.reviews))}</td>
                    <td>{translate(p.orders_counter == null ? "—" : money(p.orders_counter))}</td>
                    <td>{translate(p.est_monthly_revenue == null ? "—" : money(p.est_monthly_revenue))}</td>
                    <td>{translate(percent(Math.round(p.share * 1000) / 10))}</td>
                    <td>{translate(p.stock == null ? "—" : money(p.stock))}</td>
                    <td>
                      {translate(p.days_of_stock == null ? "—" : <Badge tone={p.days_of_stock < 14 ? "danger" : p.days_of_stock < 30 ? "warning" : "neutral"}>{translate(days(p.days_of_stock))}</Badge>)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="an-pager">
          <span>{translate(filtered.length ? formatMessage("{0}–{1} из {2}", current * PAGE + 1, Math.min(filtered.length, current * PAGE + PAGE), filtered.length) : "0")}</span>
          <Button className="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>{translate("Назад")}</Button>
          <Button className="outline" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>{translate("Вперёд")}</Button>
        </div>
      </Card>
    </>
  );
}
