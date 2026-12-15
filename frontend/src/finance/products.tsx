import { abcGroups } from "./product-abc";
import { Rating } from "./ui/rating";
import { goTo } from "./routes";
import { BirlaChart, Tooltip } from "./ui/charts";
import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { compact as compactNumber } from "./buyouts-data";
import { useSelectedShop } from "./store-scope";
import { t as translate } from "./i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDown, ArrowUp, Blocks, ChartNoAxesCombined, ChevronLeft, ChevronRight, Download, ExternalLink, MessageSquare, Package, Pencil, Search, Store, Tag, Wallet } from "@/icons";
import { api } from "./api";
import { DataStatus, SyncBanner, useSession } from "./session";
import { PublicStoreStatus, StorePicker, usePublicStore, type PublicProduct, type PublicStore } from "./public-store";
import { sales as demoSales, TODAY, addDays } from "./data";
import { Modal } from "./ui/dialog";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading, Input } from "./ui/primitives";
import { Select } from "./ui/select";
import { Segments } from "./ui/segments";
import "./products.css";
import { downloadXlsx, tableSheet } from "./xlsx";

type PublicInfo = { id: string; rating: number | null; reviews: number | null; orders: number | null; url: string } | null;
export type ProductRow = {
  sku: string;
  store_id: string | null;
  store: string | null;
  title: string;
  category: string;
  barcode: string | null;
  price: number | null;
  stock_fbs: number | null;
  stock_fbo: number | null;
  stock: number | null;
  cost: number | null;
  ordered_30: number;
  sold_30: number;
  revenue_30: number;
  ordered_90: number;
  sold_90: number;
  returned_90: number;
  cancelled_90: number;
  revenue_90: number;
  commission_90: number;
  logistics_90: number;
  buyout: number | null;
  profit_90: number | null;
  margin: number | null;
  days_left: number | null;
  public: PublicInfo;
};
type Day = { day: string; ordered: number; sold: number; returned: number; cancelled: number; revenue: number };
type OrderLine = {
  order_id: string;
  day: string;
  ordered: number;
  sold: number;
  returned: number;
  cancelled: number;
  price: number;
  revenue: number;
  status: string;
};
type Detail = ProductRow & { daily: Day[]; orders: OrderLine[] };
type Catalog = { today: string; stores: { id: string; name: string }[]; rows: ProductRow[] };

type SortKey = "title" | "price" | "cost" | "stock" | "days_left" | "sold_30" | "revenue_30" | "revenue_90" | "buyout" | "margin";
type StockFilter = "all" | "in" | "low" | "out";
const PAGE = 25;
const LOW_DAYS = 14;

const nf = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
const pct = (v: number | null | undefined) => (v == null ? "—" : (v * 100).toFixed(0) + "%");
const compact = (v: number) => (Math.abs(v) >= 1e4 ? compactNumber(v) : num(v));
const stockState = (r: ProductRow): StockFilter | "unknown" =>
  r.stock == null ? "unknown" : r.stock <= 0 ? "out" : r.days_left != null && r.days_left < LOW_DAYS ? "low" : "in";

/** Demo rows come only from the demo dataset; stock is unknown there. */
export function demoRows(): ProductRow[] {
  const since30 = addDays(TODAY, -29);
  const by = new Map<string, ProductRow>();
  for (const s of demoSales) {
    const r =
      by.get(s.sku) ??
      ({
        sku: s.sku, store_id: s.shop, store: s.shop, title: s.title, category: "Книги", barcode: null,
        price: s.price, stock_fbs: null, stock_fbo: null, stock: null, cost: s.cost, ordered_30: 0, sold_30: 0,
        revenue_30: 0, ordered_90: 0, sold_90: 0, returned_90: 0, cancelled_90: 0, revenue_90: 0,
        commission_90: 0, logistics_90: 0, buyout: null, profit_90: null, margin: null, days_left: null, public: null,
      } as ProductRow);
    const sold = s.returned ? 0 : s.qty;
    r.ordered_90 += s.qty;
    r.sold_90 += sold;
    r.returned_90 += s.returned ? s.qty : 0;
    r.revenue_90 += sold * s.price;
    r.commission_90 += sold ? s.commission : 0;
    r.logistics_90 += sold ? s.logistics : 0;
    if (s.created >= since30) {
      r.ordered_30 += s.qty;
      r.sold_30 += sold;
      r.revenue_30 += sold * s.price;
    }
    by.set(s.sku, r);
  }
  return [...by.values()].map((r) => {
    const finished = r.sold_90 + r.returned_90;
    const profit = r.cost == null ? null : r.revenue_90 - r.commission_90 - r.logistics_90 - r.cost * r.sold_90;
    return {
      ...r,
      buyout: finished ? r.sold_90 / finished : null,
      profit_90: profit,
      margin: profit != null && r.revenue_90 ? profit / r.revenue_90 : null,
    };
  });
}
function demoDetail(row: ProductRow): Detail {
  const daily: Day[] = Array.from({ length: 90 }, (_, i) => ({
    day: addDays(TODAY, i - 89), ordered: 0, sold: 0, returned: 0, cancelled: 0, revenue: 0,
  }));
  const index = new Map(daily.map((d, i) => [d.day, i]));
  const orders: OrderLine[] = [];
  for (const s of demoSales.filter((x) => x.sku === row.sku)) {
    const d = daily[index.get(s.created) ?? -1];
    const sold = s.returned ? 0 : s.qty;
    if (d) {
      d.ordered += s.qty;
      d.sold += sold;
      d.returned += s.returned ? s.qty : 0;
      d.revenue += sold * s.price;
    }
    orders.push({ order_id: s.id, day: s.created, ordered: s.qty, sold, returned: s.returned ? s.qty : 0,
      cancelled: 0, price: s.price, revenue: sold * s.price, status: s.returned ? "RETURNED" : "COMPLETED" });
  }
  return { ...row, daily, orders: orders.sort((a, b) => b.day.localeCompare(a.day)).slice(0, 30) };
}

function exportCsv(rows: ProductRow[]) {
  const today = new Date().toISOString().slice(0, 10);
  const data = rows.map((r) => [
    r.title, r.sku, r.store, r.category, r.barcode, r.price, r.cost, r.stock_fbs, r.stock_fbo, r.days_left, r.sold_30,
    r.revenue_30, r.sold_90, r.returned_90, r.revenue_90, r.buyout, r.margin,
  ] as (string | number | null)[]);
  const sum = (i: number) => data.reduce((a, r) => a + (typeof r[i] === "number" ? (r[i] as number) : 0), 0);
  downloadXlsx(
    [
      tableSheet({
        name: translate("Товары и остатки"),
        title: translate("Birla · Мои товары"),
        meta: [[translate("Дата"), today], [translate("Товаров"), rows.length]],
        head: [translate("Товар"), "SKU", translate("Магазин"), translate("Категория"), translate("Штрихкод"), translate("Цена, сум"), translate("Себестоимость, сум"), translate("Остаток FBS"), translate("Остаток FBO"),
          translate("Хватит, дн."), translate("Продано 30 дн."), translate("Выручка 30 дн., сум"), translate("Продано 90 дн."), translate("Возвраты 90 дн."), translate("Выручка 90 дн., сум"), translate("Выкуп"), translate("Маржа")],
        rows: data,
        money: [5, 6, 11, 14],
        percent: [15, 16],
        totals: [translate("Итого"), "", "", "", "", null, null, sum(7), sum(8), null, sum(10), sum(11), sum(12), sum(13), sum(14), null, null],
      }),
    ],
    `birla-products-${today}.xlsx`,
  );
}

export default function ProductsPage() {
  const session = useSession();
  const pub = usePublicStore();
  const hasOwn = session.mode === "demo" || session.hasData;
  const [tab, setTab] = useState<"own" | "public" | null>(null);
  const view = hasOwn ? (tab ?? "own") : "public";
  return (
    <div className="ui-page prd-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <Heading level={1}>{translate("Товары и остатки")}</Heading>
          <div className="prd-inline">
            <Button variant="primary" onClick={() => goTo("product-create")}>{translate("Создать карточку товара")}</Button>
            {view === "own" ? (
              <DataStatus banner />
            ) : (
              <>
                <Badge>{translate("Публичные данные Uzum")}</Badge>
                <PublicStoreStatus state={pub.state} />
              </>
            )}
          </div>
        </div>
        <SyncBanner />
        {hasOwn && (
          <Segments<"own" | "public">
            label={translate("Источник")}
            value={view}
            onChange={setTab}
            items={[
              ["own", session.mode === "demo" ? "Мои товары · демо" : "Мои товары"],
              ["public", "Витрина на Uzum"],
            ] as const}
          />
        )}
      </Card>
      {view === "own" ? <OwnProducts /> : <PublicCatalog pub={pub} />}
    </div>
  );
}

function OwnProducts() {
  const session = useSession();
  const live = session.mode === "live";
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [store, setStore] = useSelectedShop();
  const [category, setCategory] = useState("all");
  const [stock, setStock] = useState<StockFilter>("all");
  const [abc, setAbc] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "revenue_90", dir: -1 });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<ProductRow | null>(null);

  const load = useCallback(async () => {
    if (!live) {
      setData({ today: TODAY, stores: [], rows: demoRows() });
      return;
    }
    setLoading(true);
    try {
      setData(await api<Catalog>("/api/birla/catalog/products"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setLoading(false);
    }
  }, [live]);
  useEffect(() => {
    load();
  }, [load, session.generatedAt]);

  const rows = data?.rows ?? [];
  const stores = useMemo(() => [...new Set(rows.map((r) => r.store || "—"))].sort(), [rows]);
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category))].sort(), [rows]);
  const groups = useMemo(() => abcGroups(rows.filter(r => store === "all" || (r.store || "—") === store)), [rows, store]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = rows.filter(
      (r) =>
        (store === "all" || (r.store || "—") === store) &&
        (category === "all" || r.category === category) &&
        (stock === "all" || stockState(r) === stock) &&
        (abc === "all" || groups.get(r.sku) === abc) &&
        (!q || r.title.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q) || (r.barcode || "").includes(q)),
    );
    const val = (r: ProductRow) => (sort.key === "title" ? r.title : r[sort.key]);
    return out.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y as string, "ru") : (x as number) - (y as number)) * sort.dir;
    });
  }, [rows, query, store, category, stock, sort, abc, groups]);
  useEffect(() => setPage(0), [query, store, category, stock, sort, abc]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const safe = Math.min(page, pages - 1);
  const visible = filtered.slice(safe * PAGE, safe * PAGE + PAGE);

  const totals = useMemo(() => {
    const sold = filtered.reduce((s, r) => s + r.sold_90, 0);
    const finished = filtered.reduce((s, r) => s + r.sold_90 + r.returned_90 + r.cancelled_90, 0);
    return {
      revenue30: filtered.reduce((s, r) => s + r.revenue_30, 0),
      sold30: filtered.reduce((s, r) => s + r.sold_30, 0),
      buyout: finished ? sold / finished : null,
      out: filtered.filter((r) => stockState(r) === "out").length,
      low: filtered.filter((r) => stockState(r) === "low").length,
      noCost: filtered.filter((r) => r.cost == null).length,
    };
  }, [filtered]);

  async function saveCost(sku: string, cost: number) {
    if (live) await api("/api/costs", { method: "POST", body: { sku, cost } });
    setData((d) =>
      d && {
        ...d,
        rows: d.rows.map((r) => {
          if (r.sku !== sku) return r;
          const profit = r.revenue_90 - r.commission_90 - r.logistics_90 - cost * r.sold_90;
          return { ...r, cost, profit_90: profit, margin: r.revenue_90 ? profit / r.revenue_90 : null };
        }),
      },
    );
  }

  const head = (
    <Card as="section" className="toolbar prd-filters ui-page-filters">
      <label className="search-input prd-search">
        <Search />
        <Input
          type="search"
          aria-label={translate("Поиск товаров")}
          placeholder={translate("Название, SKU или штрихкод")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <Select
        label={translate("Магазин")}
        value={store}
        onChange={setStore}
        options={[{ value: "all", label: "Все магазины" }, ...stores.map((s) => ({ value: s, label: s }))]}
      />
      <Select
        label={translate("Категория")}
        value={category}
        onChange={setCategory}
        options={[{ value: "all", label: "Все категории" }, ...categories.map((c) => ({ value: c, label: c }))]}
      />
      <Select label={translate("ABC · выручка за 30 дней")} value={abc} onChange={setAbc}
        options={[["all", "ABC: все товары"], ["A", "A · основная выручка"], ["B", "B · средняя выручка"], ["C", "C · малая выручка"]].map(([value, label]) => ({ value, label }))} />
      <Segments<StockFilter>
        label={translate("Остаток")}
        value={stock}
        onChange={setStock}
        items={[
          ["all", "Все"],
          ["in", "В наличии"],
          ["low", "Заканчиваются"],
          ["out", "Нет в наличии"],
        ] as const}
      />
      <Button className="outline prd-export" onClick={() => exportCsv(filtered)} disabled={!filtered.length}>
        <Download />
        Excel
      </Button>
    </Card>
  );

  const th = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <Button
        className="sort-button"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : key === "title" ? 1 : -1 }))}
      >
        {translate(label)}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
      </Button>
    </th>
  );

  return (
    <>
      {head}
      <p className="calc-note">{translate("ABC по выручке выбранного магазина за 30 дней: A — первые 80%, B — следующие 15%, C — остальные товары. Поиск и другие фильтры не меняют группы.")}</p>
      <section className="ui-metric-grid prd-metrics" aria-label={translate("Итоги по товарам")}>
        <MetricCard icon={<Blocks />} name={translate("Товаров")} value={num(filtered.length)} note={translate(formatMessage("из {0}", num(rows.length)))} />
        <MetricCard icon={<Wallet />} name={translate("Выручка за 30 дней")} value={compact(totals.revenue30)} unit={translate("сум")} note={translate(formatMessage("{0} шт. продано", num(totals.sold30)))} />
        <MetricCard icon={<ChartNoAxesCombined />} name={translate("Выкуп за 90 дней")} value={pct(totals.buyout)} note={translate("Продано / завершённые")} />
        <MetricCard icon={<Package />}
          name={translate("Остатки")}
          value={live ? num(totals.out) : "—"}
          note={translate(live ? formatMessage("нет в наличии · заканчиваются: {0}", num(totals.low)) : "Нет данных в демо")}
        />
      </section>
      <Card as="section" className="prd-table">
        {error && <p className="form-error">{translate(error)}</p>}
        {totals.noCost > 0 && <Badge tone="warning">{translate("Без себестоимости: ")}{translate(num(totals.noCost))}</Badge>}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {th("title", "Товар")}
                <th>ABC</th>
                {th("price", "Цена")}
                {th("cost", "Себестоимость")}
                {th("stock", "Остаток")}
                {th("days_left", "Хватит")}
                {th("sold_30", "Продано 30 дн.")}
                {th("revenue_30", "Выручка 30 дн.")}
                {th("revenue_90", "Выручка 90 дн.")}
                {th("buyout", "Выкуп")}
                {th("margin", "Маржа")}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.sku}>
                  <td className="product-cell">
                    <Button className="prd-title" variant="text" onClick={() => setOpen(r)}>
                      <strong>{translate(r.title)}</strong>
                    </Button>
                    <small>
                      {translate(r.store)} · {translate(r.category)}
                    </small>
                  </td>
                  <td><Badge>{groups.get(r.sku)}</Badge></td>
                  <td>{translate(num(r.price))}</td>
                  <td>
                    <CostCell row={r} onSave={saveCost} />
                  </td>
                  <td>
                    <StockCell row={r} />
                  </td>
                  <td className="muted-cell">{translate(r.days_left == null ? "—" : formatMessage("{0} дн.", num(r.days_left)))}</td>
                  <td>{translate(num(r.sold_30))}</td>
                  <td>{translate(num(r.revenue_30))}</td>
                  <td>{translate(num(r.revenue_90))}</td>
                  <td>{translate(pct(r.buyout))}</td>
                  <td className={r.margin != null && r.margin < 0 ? "prd-negative" : ""}>{translate(pct(r.margin))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <div className="empty-state">
              <Package />
              <Heading level={3}>{translate(loading ? "Загрузка…" : "Товары не найдены")}</Heading>
            </div>
          )}
        </div>
        <div className="table-bottom">
          <span>
            {translate(num(filtered.length))}{translate(" SKU · суммы в сум")}</span>
          <nav className="pagination" aria-label={translate("Страницы таблицы")}>
            <Button aria-label={translate("Предыдущая страница")} disabled={safe === 0} onClick={() => setPage(safe - 1)}>
              <ChevronLeft />
            </Button>
            <span className="prd-page-label">
              {safe + 1} / {pages}
            </span>
            <Button aria-label={translate("Следующая страница")} disabled={safe >= pages - 1} onClick={() => setPage(safe + 1)}>
              <ChevronRight />
            </Button>
          </nav>
        </div>
      </Card>
      {open && <ProductModal row={open} live={live} onClose={() => setOpen(null)} />}
    </>
  );
}

function StockCell({ row }: { row: ProductRow }) {
  const s = stockState(row);
  if (s === "unknown") return <span className="muted-cell">—</span>;
  return (
    <span className="prd-stock">
      <Badge tone={s === "out" ? "danger" : s === "low" ? "warning" : "success"}>{translate(num(row.stock))}{translate(" шт.")}</Badge>
      <small>
        FBS {translate(num(row.stock_fbs))} · FBO {translate(num(row.stock_fbo))}
      </small>
    </span>
  );
}

function CostCell({ row, onSave }: { row: ProductRow; onSave: (sku: string, cost: number) => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(row.cost?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!edit)
    return (
      <Button className="prd-cost" variant="text" aria-label={translate(formatMessage("Себестоимость: {0}", row.title))} onClick={() => setEdit(true)}>
        {translate(row.cost == null ? <span className="muted-cell">{translate("Указать")}</span> : num(row.cost))}
        <Pencil />
      </Button>
    );
  return (
    <form
      className="prd-cost-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(value.replace(/\s/g, ""));
        if (!Number.isFinite(n) || n < 0) return setError(true);
        setBusy(true);
        try {
          await onSave(row.sku, Math.round(n));
          setEdit(false);
          setError(false);
        } catch {
          setError(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Input
        autoFocus
        inputMode="numeric"
        aria-label={translate("Себестоимость, сум")}
        aria-invalid={error || undefined}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEdit(false)}
      />
      <Button type="submit" className="primary" loading={busy}>
        OK
      </Button>
    </form>
  );
}

function ProductModal({ row, live, onClose }: { row: ProductRow; live: boolean; onClose: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(live ? null : demoDetail(row));
  const [error, setError] = useState("");
  const [metric, setMetric] = useState<"revenue" | "sold">("revenue");
  useEffect(() => {
    if (!live) return;
    api<Detail>(`/api/birla/catalog/product?sku=${encodeURIComponent(row.sku)}`)
      .then(setDetail)
      .catch((e) => setError(e.message));
  }, [live, row.sku]);
  const d = detail ?? ({ ...row, daily: [], orders: [] } as Detail);
  const series = d.daily.map((x) => ({ ...x, label: x.day.slice(8, 10) + "." + x.day.slice(5, 7) }));
  return (
    <Modal open onClose={onClose} title={translate(row.title)} className="prd-modal">
      {error && <p className="form-error">{translate(error)}</p>}
      <div className="prd-facts">
        {(
          [
            ["Цена", formatMessage("{0} сум", num(d.price))],
            ["Себестоимость", d.cost == null ? "—" : formatMessage("{0} сум", num(d.cost))],
            ["Остаток", d.stock == null ? "—" : formatMessage("{0} шт.", num(d.stock))],
            ["Хватит", d.days_left == null ? "—" : formatMessage("{0} дн.", num(d.days_left))],
            ["Продано 90 дн.", formatMessage("{0} шт.", num(d.sold_90))],
            ["Выручка 90 дн.", formatMessage("{0} сум", num(d.revenue_90))],
            ["Выкуп", pct(d.buyout)],
            ["Прибыль 90 дн.", d.profit_90 == null ? "—" : formatMessage("{0} сум", num(d.profit_90))],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <span>{translate(k)}</span>
            <b>{translate(v)}</b>
          </div>
        ))}
      </div>
      <div className="prd-chart-head">
        <Heading level={3}>{translate("Продажи за 90 дней")}</Heading>
        <Segments<"revenue" | "sold">
          label={translate("Показатель")}
          value={metric}
          onChange={setMetric}
          items={[
            ["revenue", "Выручка"],
            ["sold", "Штуки"],
          ] as const}
        />
      </div>
      {detail ? (
        <BirlaChart variant="area-gradient" width="100%" height={220}>
          <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} interval={14} tickLine={false} axisLine={false} />
            <YAxis
              tick={{ fill: "var(--color-muted)" }}
              tickFormatter={(v) => (metric === "revenue" ? compact(v) : String(v))}
              width={64}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <ChartTooltip>
                    <strong>{translate(label)}</strong>
                    <span>{translate("Заказано ")}<b>{translate(num(payload[0].payload.ordered))}{translate(" шт.")}</b>
                    </span>
                    <span>{translate("Продано ")}<b>{translate(num(payload[0].payload.sold))}{translate(" шт.")}</b>
                    </span>
                    <span>{translate("Выручка ")}<b>{translate(num(payload[0].payload.revenue))}{translate(" сум")}</b>
                    </span>
                  </ChartTooltip>
                ) : null
              }
            />
            <Area type="monotone" dataKey={metric} stroke="var(--color-chart-1)" fill="var(--color-brand-chart-soft)" strokeWidth={2} />
          </AreaChart>
        </BirlaChart>
      ) : (
        <p className="muted-cell">{translate("Загрузка…")}</p>
      )}
      <Heading level={3} className="prd-sub">
        SKU
      </Heading>
      <dl className="prd-sku">
        <dt>SKU</dt>
        <dd className="ui-sku">{translate(d.sku)}</dd>
        <dt>{translate("Штрихкод")}</dt>
        <dd className="mono">{translate(d.barcode || "—")}</dd>
        <dt>{translate("Магазин")}</dt>
        <dd>{translate(d.store || "—")}</dd>
        <dt>{translate("Категория")}</dt>
        <dd>{translate(d.category)}</dd>
        <dt>{translate("Остаток FBS / FBO")}</dt>
        <dd>
          {translate(num(d.stock_fbs))} / {translate(num(d.stock_fbo))}
        </dd>
        <dt>{translate("Комиссия / логистика 90 дн.")}</dt>
        <dd>
          {translate(num(d.commission_90))} / {translate(num(d.logistics_90))}{translate(" сум")}</dd>
        <dt>{translate("Возвраты / отмены 90 дн.")}</dt>
        <dd>
          {translate(num(d.returned_90))} / {translate(num(d.cancelled_90))}
        </dd>
        {d.public && (
          <>
            <dt>{translate("Витрина Uzum")}</dt>
            <dd>
              <a className="prd-link" href={d.public.url} target="_blank" rel="noreferrer">
                {d.public.rating == null ? "—" : <Rating value={d.public.rating} />} · {translate(num(d.public.reviews))}{translate(" отзывов")}{translate(d.public.orders != null ? formatMessage(" · {0} заказов", num(d.public.orders)) : "")} <ExternalLink />
              </a>
            </dd>
          </>
        )}
      </dl>
      {d.orders.length > 0 && (
        <>
          <Heading level={3} className="prd-sub">{translate("Последние заказы")}</Heading>
          <div className="table-scroll">
            <table className="prd-orders">
              <thead>
                <tr>
                  <th>{translate("Дата")}</th>
                  <th>{translate("Заказ")}</th>
                  <th>{translate("Шт.")}</th>
                  <th>{translate("Продано")}</th>
                  <th>{translate("Сумма")}</th>
                  <th>{translate("Статус")}</th>
                </tr>
              </thead>
              <tbody>
                {d.orders.map((o, i) => (
                  <tr key={o.order_id + i}>
                    <td>{translate(o.day)}</td>
                    <td className="mono">{translate(o.order_id)}</td>
                    <td>{translate(num(o.ordered))}</td>
                    <td>{translate(num(o.sold))}</td>
                    <td>{translate(num(o.revenue))}</td>
                    <td>
                      <Badge tone={o.returned || o.cancelled ? "danger" : o.sold ? "success" : "neutral"}>
                        {translate(o.returned ? "Возврат" : o.cancelled ? "Отмена" : o.sold ? "Выкуплен" : "В пути")}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ——— Public Uzum showcase (no API key) ——— */

type PubSort = "title" | "price" | "discount" | "rating" | "reviews" | "orders_counter" | "stock" | "stock_value" | "est_monthly_revenue" | "days_of_stock";
type PubStock = "all" | "in" | "out" | "unknown";
const pubUrl = (id: string) => `https://uzum.uz/uz/product/item-${id}`;

function exportPublicCsv(rows: PublicProduct[], slug: string) {
  const today = new Date().toISOString().slice(0, 10);
  const data = rows.map((r) => [
    r.title, r.id, r.category, r.price, r.full_price, r.discount || null, r.rating, r.reviews, r.orders_counter, r.stock,
    r.stock_value, r.est_monthly_orders, r.est_monthly_revenue, r.days_of_stock, pubUrl(r.id),
  ] as (string | number | null)[]);
  const sum = (i: number) => data.reduce((a, r) => a + (typeof r[i] === "number" ? (r[i] as number) : 0), 0);
  downloadXlsx(
    [
      tableSheet({
        name: translate("Витрина"),
        title: formatMessage("Birla · Витрина Uzum · {0}", slug),
        meta: [[translate("Дата"), today], [translate("Товаров"), rows.length]],
        head: [translate("Товар"), "ID", translate("Категория"), translate("Цена, сум"), translate("Цена без скидки, сум"), translate("Скидка"), translate("Рейтинг"), translate("Отзывы"), translate("Заказы (счётчик Uzum)"),
          translate("Остаток"), translate("Стоимость остатка, сум"), translate("Заказов в месяц (оценка)"), translate("Выручка в месяц (оценка), сум"), translate("Хватит, дн. (оценка)"), translate("Ссылка")],
        rows: data,
        money: [3, 4, 10, 12],
        percent: [5],
        totals: [translate("Итого"), "", "", null, null, null, null, sum(7), sum(8), sum(9), sum(10), sum(11), sum(12), null, ""],
      }),
    ],
    `birla-uzum-${slug}-${today}.xlsx`,
  );
}

export function PublicCatalog({ pub }: { pub: ReturnType<typeof usePublicStore> }) {
  const [changing, setChanging] = useState(false);
  const st = pub.state;
  if (st.kind !== "ok" || changing)
    return (
      <Card as="section" className="prd-picker">
        <Heading level={2}>{translate(st.kind === "ok" ? "Сменить магазин" : "Ваш магазин на Uzum")}</Heading>
        <StorePicker
          initial={pub.slug}
          onPick={async (v) => {
            await pub.setSlug(v);
            setChanging(false);
          }}
        />
        {st.kind === "pending" && (
          <div className="empty-state">
            <Store />
            <Heading level={3}>{translate("Магазин ")}{translate(st.slug)}{translate(" изучается")}</Heading>
          </div>
        )}
        {st.kind === "loading" && <p className="muted-cell">{translate("Загрузка…")}</p>}
        {st.kind === "error" && <p className="form-error">{translate(st.message)}</p>}
        {changing && (
          <Button className="outline" onClick={() => setChanging(false)}>{translate("Отмена")}</Button>
        )}
      </Card>
    );
  return <PublicTable data={st.data} onChange={() => setChanging(true)} />;
}

function PublicTable({ data, onChange }: { data: PublicStore; onChange: () => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [stock, setStock] = useState<PubStock>("all");
  const [discount, setDiscount] = useState<"all" | "yes" | "no">("all");
  const [sort, setSort] = useState<{ key: PubSort; dir: 1 | -1 }>({ key: "orders_counter", dir: -1 });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<PublicProduct | null>(null);
  const t = data.totals;
  const cats = data.categories.map((c) => c.title);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = data.products.filter(
      (r) =>
        (category === "all" || r.category === category) &&
        (stock === "all" ||
          (stock === "unknown" ? r.stock == null : stock === "out" ? r.stock === 0 : r.stock != null && r.stock > 0)) &&
        (discount === "all" || (discount === "yes" ? r.discount > 0 : !r.discount)) &&
        (!q || r.title.toLowerCase().includes(q) || r.id.includes(q)),
    );
    return out.sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y as string, "ru") : (x as number) - (y as number)) * sort.dir;
    });
  }, [data.products, query, category, stock, discount, sort]);
  useEffect(() => setPage(0), [query, category, stock, discount, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const safe = Math.min(page, pages - 1);
  const visible = filtered.slice(safe * PAGE, safe * PAGE + PAGE);
  const th = (key: PubSort, label: string) => (
    <th aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <Button
        className="sort-button"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : key === "title" ? 1 : -1 }))}
      >
        {translate(label)}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
      </Button>
    </th>
  );
  return (
    <>
      <Card as="section" className="prd-shop">
        <div className="prd-shop-name">
          <Store />
          <a className="prd-link" href={data.shop.url} target="_blank" rel="noreferrer">
            {translate(data.shop.title)} <ExternalLink />
          </a>
          {data.shop.rating != null && <Badge><Rating value={data.shop.rating} /></Badge>}
          <small className="muted-cell">{translate("обновлено ")}{translate(data.shop.observed_at ? new Date(data.shop.observed_at).toLocaleString(getLocale()) : "—")}
          </small>
        </div>
        <Button className="outline" onClick={onChange}>{translate("Сменить магазин")}</Button>
      </Card>
      <section className="ui-metric-grid prd-metrics" aria-label={translate("Итоги витрины")}>
        <MetricCard icon={<Blocks />}
          name={translate("Товаров изучено")}
          value={num(t.products_observed)}
          note={translate(t.products_total != null ? formatMessage("из {0} на витрине", num(t.products_total)) : "на витрине")}
        />
        <MetricCard icon={<Package />}
          name={translate("Остаток")}
          value={t.stock_units == null ? "—" : num(t.stock_units)}
          unit={translate(t.stock_units == null ? undefined : "шт.")}
          note={translate(t.stock_value == null ? formatMessage("нет данных · без остатка: {0}", num(t.out_of_stock)) : formatMessage("{0} сум · без остатка: {1}", compact(t.stock_value), num(t.out_of_stock)))}
        />
        <MetricCard icon={<Tag />} name={translate("Средняя скидка")} value={pct(t.avg_discount)} note={translate(formatMessage("со скидкой {0} товаров", pct(t.discount_share)))} />
        <MetricCard icon={<MessageSquare />} name={translate("Без отзывов")} value={num(t.zero_reviews)} note={translate(formatMessage("из {0} товаров", num(t.products_observed)))} />
      </section>
      <Card as="section" className="toolbar prd-filters ui-page-filters">
        <label className="search-input prd-search">
          <Search />
          <Input
            type="search"
            aria-label={translate("Поиск по витрине")}
            placeholder={translate("Название или ID")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Select
          label={translate("Категория")}
          value={category}
          onChange={setCategory}
          options={[{ value: "all", label: "Все категории" }, ...cats.map((c) => ({ value: c, label: c }))]}
        />
        <Segments<PubStock>
          label={translate("Остаток")}
          value={stock}
          onChange={setStock}
          items={[
            ["all", "Все"],
            ["in", "В наличии"],
            ["out", "Нет в наличии"],
            ["unknown", "Нет данных"],
          ] as const}
        />
        <Segments<"all" | "yes" | "no">
          label={translate("Скидка")}
          value={discount}
          onChange={setDiscount}
          items={[
            ["all", "Любая цена"],
            ["yes", "Со скидкой"],
            ["no", "Без скидки"],
          ] as const}
        />
        <Button
          className="outline prd-export"
          onClick={() => exportPublicCsv(filtered, data.shop.slug)}
          disabled={!filtered.length}
        >
          <Download />
          Excel
        </Button>
      </Card>
      <Card as="section" className="prd-table">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {th("title", "Товар")}
                {th("price", "Цена")}
                {th("discount", "Скидка")}
                {th("rating", "Рейтинг")}
                {th("reviews", "Отзывы")}
                {th("orders_counter", "Заказы")}
                {th("stock", "Остаток")}
                {th("stock_value", "Стоимость остатка")}
                {th("est_monthly_revenue", "Выручка/мес · оценка")}
                {th("days_of_stock", "Хватит · оценка")}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td className="product-cell prd-photo-cell prd-product">
                    <div className="prd-product-content">
                      {r.photo ? <img src={r.photo} alt="" loading="lazy" className="prd-photo" /> : <span className="prd-photo" />}
                      <span>
                        <Button className="prd-title" variant="text" title={translate(r.title)} onClick={() => setOpen(r)}>
                          <strong>{translate(r.title)}</strong>
                        </Button>
                        <small>
                          <span className="prd-category">{translate(r.category ?? "—")}</span>
                          <a className="prd-link" href={pubUrl(r.id)} target="_blank" rel="noreferrer">
                            uzum.uz <ExternalLink />
                          </a>
                        </small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="prd-price">
                      {translate(num(r.price))}
                      {r.full_price != null && r.price != null && r.full_price > r.price && <s>{translate(num(r.full_price))}</s>}
                    </span>
                  </td>
                  <td>{r.discount ? <Badge tone="warning">−{translate(pct(r.discount))}</Badge> : <span className="muted-cell">—</span>}</td>
                  <td>{translate(r.rating ?? "—")}</td>
                  <td className={!r.reviews ? "muted-cell" : ""}>{translate(num(r.reviews ?? 0))}</td>
                  <td>{translate(num(r.orders_counter))}</td>
                  <td>
                    {r.stock == null ? (
                      <span className="muted-cell">—</span>
                    ) : (
                      <Badge tone={r.stock === 0 ? "danger" : r.days_of_stock != null && r.days_of_stock < LOW_DAYS ? "warning" : "success"}>
                        {translate(num(r.stock))}{translate(" шт.")}</Badge>
                    )}
                  </td>
                  <td>{translate(num(r.stock_value))}</td>
                  <td>{translate(num(r.est_monthly_revenue))}</td>
                  <td className="muted-cell">{translate(r.days_of_stock == null ? "—" : formatMessage("{0} дн.", num(r.days_of_stock)))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <div className="empty-state">
              <Package />
              <Heading level={3}>{translate("Товары не найдены")}</Heading>
            </div>
          )}
        </div>
        <div className="table-bottom">
          <span>{translate(num(filtered.length))}{translate(" товаров · суммы в сум · Публичные данные Uzum")}</span>
          <nav className="pagination" aria-label={translate("Страницы таблицы")}>
            <Button aria-label={translate("Предыдущая страница")} disabled={safe === 0} onClick={() => setPage(safe - 1)}>
              <ChevronLeft />
            </Button>
            <span className="prd-page-label">
              {safe + 1} / {pages}
            </span>
            <Button aria-label={translate("Следующая страница")} disabled={safe >= pages - 1} onClick={() => setPage(safe + 1)}>
              <ChevronRight />
            </Button>
          </nav>
        </div>
      </Card>
      {open && <PublicDrawer row={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PublicDrawer({ row, onClose }: { row: PublicProduct; onClose: () => void }) {
  const [metric, setMetric] = useState<"sell_price" | "available" | "reviews">("sell_price");
  const series = row.history
    .filter((h) => h[metric] != null)
    .map((h) => ({ ...h, label: new Date(h.observed_at).toLocaleDateString(getLocale(), { day: "2-digit", month: "2-digit" }) }));
  const unit = metric === "sell_price" ? "сум" : metric === "available" ? "шт." : "";
  return (
    <Modal open onClose={onClose} title={translate(row.title)} className="prd-modal prd-drawer">
      <div className="prd-drawer-top">
        {row.photo && <img src={row.photo} alt="" className="prd-drawer-photo" />}
        <div className="prd-facts">
          {(
            [
              ["Цена", formatMessage("{0} сум", num(row.price))],
              ["Без скидки", row.full_price == null ? "—" : formatMessage("{0} сум", num(row.full_price))],
              ["Скидка", row.discount ? pct(row.discount) : "—"],
              ["Рейтинг", row.rating == null ? "—" : <Rating value={row.rating} />],
              ["Отзывы", num(row.reviews ?? 0)],
              ["Заказы", num(row.orders_counter)],
              ["Остаток", row.stock == null ? "—" : formatMessage("{0} шт.", num(row.stock))],
              ["Выручка/мес · оценка", row.est_monthly_revenue == null ? "—" : formatMessage("{0} сум", num(row.est_monthly_revenue))],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <span>{translate(k)}</span>
              <b>{translate(v)}</b>
            </div>
          ))}
        </div>
      </div>
      <a className="prd-link" href={pubUrl(row.id)} target="_blank" rel="noreferrer">{translate("Открыть на uzum.uz ")}<ExternalLink />
      </a>
      <div className="prd-chart-head">
        <Heading level={3}>{translate("История")}</Heading>
        <Segments<"sell_price" | "available" | "reviews">
          label={translate("Показатель")}
          value={metric}
          onChange={setMetric}
          items={[
            ["sell_price", "Цена"],
            ["available", "Остаток"],
            ["reviews", "Отзывы"],
          ] as const}
        />
      </div>
      {series.length > 1 ? (
        <BirlaChart variant="line-multiple" width="100%" height={220}>
          <LineChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis
              tick={{ fill: "var(--color-muted)" }}
              tickFormatter={(v) => (metric === "sell_price" ? compact(v) : String(v))}
              width={64}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              domain={["auto", "auto"]}
            />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <ChartTooltip>
                    <strong>{translate(label)}</strong>
                    <span>
                      <b>
                        {translate(num(payload[0].value as number))} {translate(unit)}
                      </b>
                    </span>
                  </ChartTooltip>
                ) : null
              }
            />
            <Line type="monotone" dataKey={metric} stroke="var(--color-chart-1)" strokeWidth={2} dot={series.length < 20} />
          </LineChart>
        </BirlaChart>
      ) : (
        <p className="muted-cell">{translate(series.length === 1 ? "Одно наблюдение" : "Нет истории")}</p>
      )}
      <dl className="prd-sku">
        <dt>ID</dt>
        <dd className="mono">{translate(row.id)}</dd>
        <dt>{translate("Категория")}</dt>
        <dd>{translate(row.category_path ?? row.category ?? "—")}</dd>
        <dt>{translate("Тип остатка")}</dt>
        <dd>{translate(row.stock_type ?? "—")}</dd>
        <dt>{translate("Хватит · оценка")}</dt>
        <dd>{translate(row.days_of_stock == null ? "—" : formatMessage("{0} дн.", num(row.days_of_stock)))}</dd>
        <dt>{translate("Наблюдение")}</dt>
        <dd>{translate(row.observed_at ? new Date(row.observed_at).toLocaleString(getLocale()) : "—")}</dd>
        <dt>{translate("Источник")}</dt>
        <dd>{translate("Публичные данные Uzum")}</dd>
      </dl>
    </Modal>
  );
}
