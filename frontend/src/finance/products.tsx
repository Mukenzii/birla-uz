import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Package,
  Pencil,
  Search,
  Store,
} from "@/icons";
import { api } from "./api";
import { DataStatus, useSession } from "./session";
import { PublicStoreStatus, StorePicker, usePublicStore, type PublicProduct, type PublicStore } from "./public-store";
import { sales as demoSales, TODAY, addDays } from "./data";
import { Modal } from "./ui/dialog";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading, Input } from "./ui/primitives";
import { Select } from "./ui/select";
import { Segments } from "./ui/segments";
import "./products.css";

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

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
const pct = (v: number | null | undefined) => (v == null ? "—" : (v * 100).toFixed(0) + "%");
function compact(v: number) {
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(1).replace(".", ",") + " млрд";
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace(".", ",") + " млн";
  if (Math.abs(v) >= 1e4) return Math.round(v / 1e3) + " тыс.";
  return num(v);
}
const stockState = (r: ProductRow): StockFilter | "unknown" =>
  r.stock == null ? "unknown" : r.stock <= 0 ? "out" : r.days_left != null && r.days_left < LOW_DAYS ? "low" : "in";

/** Demo rows come only from the demo dataset; stock is unknown there. */
function demoRows(): ProductRow[] {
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
  const head = ["SKU", "Товар", "Магазин", "Категория", "Штрихкод", "Цена", "Себестоимость", "Остаток FBS", "Остаток FBO",
    "Хватит, дн.", "Продано 30 дн.", "Выручка 30 дн.", "Продано 90 дн.", "Возвраты 90 дн.", "Выручка 90 дн.", "Выкуп", "Маржа"];
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[;"\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [r.sku, r.title, r.store, r.category, r.barcode, r.price, r.cost, r.stock_fbs, r.stock_fbo, r.days_left, r.sold_30,
      r.revenue_30, r.sold_90, r.returned_90, r.revenue_90, r.buyout == null ? "" : r.buyout.toFixed(3),
      r.margin == null ? "" : r.margin.toFixed(3)].map(cell).join(";"),
  );
  const url = URL.createObjectURL(new Blob(["﻿" + [head.join(";"), ...lines].join("\n")], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `birla-products-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
          <Heading level={1}>Товары</Heading>
          <div className="prd-inline">
            {view === "own" ? (
              <DataStatus />
            ) : (
              <>
                <Badge>Публичные данные Uzum</Badge>
                <PublicStoreStatus state={pub.state} />
              </>
            )}
          </div>
        </div>
        {hasOwn && (
          <Segments<"own" | "public">
            label="Источник"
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
  const [store, setStore] = useState("all");
  const [category, setCategory] = useState("all");
  const [stock, setStock] = useState<StockFilter>("all");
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
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = rows.filter(
      (r) =>
        (store === "all" || (r.store || "—") === store) &&
        (category === "all" || r.category === category) &&
        (stock === "all" || stockState(r) === stock) &&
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
  }, [rows, query, store, category, stock, sort]);
  useEffect(() => setPage(0), [query, store, category, stock, sort]);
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
    <Card as="section" className="toolbar prd-filters">
      <label className="search-input prd-search">
        <Search />
        <Input
          type="search"
          aria-label="Поиск товаров"
          placeholder="Название, SKU или штрихкод"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <Select
        label="Магазин"
        value={store}
        onChange={setStore}
        options={[{ value: "all", label: "Все магазины" }, ...stores.map((s) => ({ value: s, label: s }))]}
      />
      <Select
        label="Категория"
        value={category}
        onChange={setCategory}
        options={[{ value: "all", label: "Все категории" }, ...categories.map((c) => ({ value: c, label: c }))]}
      />
      <Segments<StockFilter>
        label="Остаток"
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
        CSV
      </Button>
    </Card>
  );

  const th = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <Button
        className="sort-button"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : key === "title" ? 1 : -1 }))}
      >
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
      </Button>
    </th>
  );

  return (
    <>
      {head}
      <section className="ui-metric-grid prd-metrics" aria-label="Итоги по товарам">
        <MetricCard name="Товаров" value={num(filtered.length)} note={`из ${num(rows.length)}`} />
        <MetricCard name="Выручка за 30 дней" value={compact(totals.revenue30)} unit="сум" note={`${num(totals.sold30)} шт. продано`} />
        <MetricCard name="Выкуп за 90 дней" value={pct(totals.buyout)} note="Продано / завершённые" />
        <MetricCard
          name="Остатки"
          value={live ? num(totals.out) : "—"}
          note={live ? `нет в наличии · заканчиваются: ${num(totals.low)}` : "Нет данных в демо"}
        />
      </section>
      <Card as="section" className="prd-table">
        {error && <p className="form-error">{error}</p>}
        {totals.noCost > 0 && <Badge tone="warning">Без себестоимости: {num(totals.noCost)}</Badge>}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {th("title", "Товар")}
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
                      <strong>{r.title}</strong>
                    </Button>
                    <small>
                      {r.store} · {r.category}
                    </small>
                  </td>
                  <td>{num(r.price)}</td>
                  <td>
                    <CostCell row={r} onSave={saveCost} />
                  </td>
                  <td>
                    <StockCell row={r} />
                  </td>
                  <td className="muted-cell">{r.days_left == null ? "—" : `${num(r.days_left)} дн.`}</td>
                  <td>{num(r.sold_30)}</td>
                  <td>{num(r.revenue_30)}</td>
                  <td>{num(r.revenue_90)}</td>
                  <td>{pct(r.buyout)}</td>
                  <td className={r.margin != null && r.margin < 0 ? "prd-negative" : ""}>{pct(r.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <div className="empty-state">
              <Package />
              <Heading level={3}>{loading ? "Загрузка…" : "Товары не найдены"}</Heading>
            </div>
          )}
        </div>
        <div className="table-bottom">
          <span>
            {num(filtered.length)} SKU · суммы в UZS
          </span>
          <nav className="pagination" aria-label="Страницы таблицы">
            <Button aria-label="Предыдущая страница" disabled={safe === 0} onClick={() => setPage(safe - 1)}>
              <ChevronLeft />
            </Button>
            <span className="prd-page-label">
              {safe + 1} / {pages}
            </span>
            <Button aria-label="Следующая страница" disabled={safe >= pages - 1} onClick={() => setPage(safe + 1)}>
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
      <Badge tone={s === "out" ? "danger" : s === "low" ? "warning" : "success"}>{num(row.stock)} шт.</Badge>
      <small>
        FBS {num(row.stock_fbs)} · FBO {num(row.stock_fbo)}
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
      <Button className="prd-cost" variant="text" aria-label={`Себестоимость: ${row.title}`} onClick={() => setEdit(true)}>
        {row.cost == null ? <span className="muted-cell">Указать</span> : num(row.cost)}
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
        aria-label="Себестоимость, сум"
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
    <Modal open onClose={onClose} title={row.title} className="prd-modal">
      {error && <p className="form-error">{error}</p>}
      <div className="prd-facts">
        {(
          [
            ["Цена", `${num(d.price)} сум`],
            ["Себестоимость", d.cost == null ? "—" : `${num(d.cost)} сум`],
            ["Остаток", d.stock == null ? "—" : `${num(d.stock)} шт.`],
            ["Хватит", d.days_left == null ? "—" : `${num(d.days_left)} дн.`],
            ["Продано 90 дн.", `${num(d.sold_90)} шт.`],
            ["Выручка 90 дн.", `${num(d.revenue_90)} сум`],
            ["Выкуп", pct(d.buyout)],
            ["Прибыль 90 дн.", d.profit_90 == null ? "—" : `${num(d.profit_90)} сум`],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="prd-chart-head">
        <Heading level={3}>Продажи за 90 дней</Heading>
        <Segments<"revenue" | "sold">
          label="Показатель"
          value={metric}
          onChange={setMetric}
          items={[
            ["revenue", "Выручка"],
            ["sold", "Штуки"],
          ] as const}
        />
      </div>
      {detail ? (
        <ResponsiveContainer width="100%" height={220}>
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
                    <strong>{label}</strong>
                    <span>
                      Заказано <b>{num(payload[0].payload.ordered)} шт.</b>
                    </span>
                    <span>
                      Продано <b>{num(payload[0].payload.sold)} шт.</b>
                    </span>
                    <span>
                      Выручка <b>{num(payload[0].payload.revenue)} сум</b>
                    </span>
                  </ChartTooltip>
                ) : null
              }
            />
            <Area type="monotone" dataKey={metric} stroke="var(--color-chart-1)" fill="var(--color-brand-chart-soft)" strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      ) : (
        <p className="muted-cell">Загрузка…</p>
      )}
      <Heading level={3} className="prd-sub">
        SKU
      </Heading>
      <dl className="prd-sku">
        <dt>SKU</dt>
        <dd className="mono">{d.sku}</dd>
        <dt>Штрихкод</dt>
        <dd className="mono">{d.barcode || "—"}</dd>
        <dt>Магазин</dt>
        <dd>{d.store || "—"}</dd>
        <dt>Категория</dt>
        <dd>{d.category}</dd>
        <dt>Остаток FBS / FBO</dt>
        <dd>
          {num(d.stock_fbs)} / {num(d.stock_fbo)}
        </dd>
        <dt>Комиссия / логистика 90 дн.</dt>
        <dd>
          {num(d.commission_90)} / {num(d.logistics_90)} сум
        </dd>
        <dt>Возвраты / отмены 90 дн.</dt>
        <dd>
          {num(d.returned_90)} / {num(d.cancelled_90)}
        </dd>
        {d.public && (
          <>
            <dt>Витрина Uzum</dt>
            <dd>
              <a className="prd-link" href={d.public.url} target="_blank" rel="noreferrer">
                ★ {d.public.rating ?? "—"} · {num(d.public.reviews)} отзывов
                {d.public.orders != null ? ` · ${num(d.public.orders)} заказов` : ""} <ExternalLink />
              </a>
            </dd>
          </>
        )}
      </dl>
      {d.orders.length > 0 && (
        <>
          <Heading level={3} className="prd-sub">
            Последние заказы
          </Heading>
          <div className="table-scroll">
            <table className="prd-orders">
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Заказ</th>
                  <th>Шт.</th>
                  <th>Продано</th>
                  <th>Сумма</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {d.orders.map((o, i) => (
                  <tr key={o.order_id + i}>
                    <td>{o.day}</td>
                    <td className="mono">{o.order_id}</td>
                    <td>{num(o.ordered)}</td>
                    <td>{num(o.sold)}</td>
                    <td>{num(o.revenue)}</td>
                    <td>
                      <Badge tone={o.returned || o.cancelled ? "danger" : o.sold ? "success" : "neutral"}>
                        {o.returned ? "Возврат" : o.cancelled ? "Отмена" : o.sold ? "Выкуплен" : "В пути"}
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
  const head = ["ID", "Товар", "Категория", "Цена", "Цена без скидки", "Скидка", "Рейтинг", "Отзывы", "Заказы (счётчик Uzum)",
    "Остаток", "Стоимость остатка", "Заказов в месяц (оценка)", "Выручка в месяц (оценка)", "Хватит, дн. (оценка)", "Ссылка"];
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[;"\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [r.id, r.title, r.category, r.price, r.full_price, r.discount ? r.discount.toFixed(3) : "", r.rating, r.reviews,
      r.orders_counter, r.stock, r.stock_value, r.est_monthly_orders, r.est_monthly_revenue, r.days_of_stock, pubUrl(r.id)]
      .map(cell).join(";"),
  );
  const url = URL.createObjectURL(new Blob(["\ufeff" + [head.join(";"), ...lines].join("\n")], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `birla-uzum-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PublicCatalog({ pub }: { pub: ReturnType<typeof usePublicStore> }) {
  const [changing, setChanging] = useState(false);
  const st = pub.state;
  if (st.kind !== "ok" || changing)
    return (
      <Card as="section" className="prd-picker">
        <Heading level={2}>{st.kind === "ok" ? "Сменить магазин" : "Ваш магазин на Uzum"}</Heading>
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
            <Heading level={3}>Магазин {st.slug} изучается</Heading>
          </div>
        )}
        {st.kind === "loading" && <p className="muted-cell">Загрузка…</p>}
        {st.kind === "error" && <p className="form-error">{st.message}</p>}
        {changing && (
          <Button className="outline" onClick={() => setChanging(false)}>
            Отмена
          </Button>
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
        {label}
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
            {data.shop.title} <ExternalLink />
          </a>
          {data.shop.rating != null && <Badge>★ {data.shop.rating}</Badge>}
          <small className="muted-cell">
            обновлено {data.shop.observed_at ? new Date(data.shop.observed_at).toLocaleString("ru-RU") : "—"}
          </small>
        </div>
        <Button className="outline" onClick={onChange}>
          Сменить магазин
        </Button>
      </Card>
      <section className="ui-metric-grid prd-metrics" aria-label="Итоги витрины">
        <MetricCard
          name="Товаров изучено"
          value={num(t.products_observed)}
          note={t.products_total != null ? `из ${num(t.products_total)} на витрине` : "на витрине"}
        />
        <MetricCard
          name="Остаток"
          value={t.stock_units == null ? "—" : num(t.stock_units)}
          unit={t.stock_units == null ? undefined : "шт."}
          note={t.stock_value == null ? `нет данных · без остатка: ${num(t.out_of_stock)}` : `${compact(t.stock_value)} сум · без остатка: ${num(t.out_of_stock)}`}
        />
        <MetricCard name="Средняя скидка" value={pct(t.avg_discount)} note={`со скидкой ${pct(t.discount_share)} товаров`} />
        <MetricCard name="Без отзывов" value={num(t.zero_reviews)} note={`из ${num(t.products_observed)} товаров`} />
      </section>
      <Card as="section" className="toolbar prd-filters">
        <label className="search-input prd-search">
          <Search />
          <Input
            type="search"
            aria-label="Поиск по витрине"
            placeholder="Название или ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Select
          label="Категория"
          value={category}
          onChange={setCategory}
          options={[{ value: "all", label: "Все категории" }, ...cats.map((c) => ({ value: c, label: c }))]}
        />
        <Segments<PubStock>
          label="Остаток"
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
          label="Скидка"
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
          CSV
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
                  <td className="product-cell prd-product">
                    <div className="prd-photo-cell">
                      {r.photo ? <img src={r.photo} alt="" loading="lazy" className="prd-photo" /> : <span className="prd-photo" />}
                      <span>
                        <Button className="prd-title" variant="text" title={r.title} onClick={() => setOpen(r)}>
                          <strong>{r.title}</strong>
                        </Button>
                        <small>
                          <span className="prd-category">{r.category ?? "—"}</span>
                          <a className="prd-link" href={pubUrl(r.id)} target="_blank" rel="noreferrer">
                            uzum.uz <ExternalLink />
                          </a>
                        </small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="prd-price">
                      {num(r.price)}
                      {r.full_price != null && r.price != null && r.full_price > r.price && <s>{num(r.full_price)}</s>}
                    </span>
                  </td>
                  <td>{r.discount ? <Badge tone="warning">−{pct(r.discount)}</Badge> : <span className="muted-cell">—</span>}</td>
                  <td>{r.rating ?? "—"}</td>
                  <td className={!r.reviews ? "muted-cell" : ""}>{num(r.reviews ?? 0)}</td>
                  <td>{num(r.orders_counter)}</td>
                  <td>
                    {r.stock == null ? (
                      <span className="muted-cell">—</span>
                    ) : (
                      <Badge tone={r.stock === 0 ? "danger" : r.days_of_stock != null && r.days_of_stock < LOW_DAYS ? "warning" : "success"}>
                        {num(r.stock)} шт.
                      </Badge>
                    )}
                  </td>
                  <td>{num(r.stock_value)}</td>
                  <td>{num(r.est_monthly_revenue)}</td>
                  <td className="muted-cell">{r.days_of_stock == null ? "—" : `${num(r.days_of_stock)} дн.`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <div className="empty-state">
              <Package />
              <Heading level={3}>Товары не найдены</Heading>
            </div>
          )}
        </div>
        <div className="table-bottom">
          <span>{num(filtered.length)} товаров · суммы в UZS · Публичные данные Uzum</span>
          <nav className="pagination" aria-label="Страницы таблицы">
            <Button aria-label="Предыдущая страница" disabled={safe === 0} onClick={() => setPage(safe - 1)}>
              <ChevronLeft />
            </Button>
            <span className="prd-page-label">
              {safe + 1} / {pages}
            </span>
            <Button aria-label="Следующая страница" disabled={safe >= pages - 1} onClick={() => setPage(safe + 1)}>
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
    .map((h) => ({ ...h, label: new Date(h.observed_at).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }) }));
  const unit = metric === "sell_price" ? "сум" : metric === "available" ? "шт." : "";
  return (
    <Modal open onClose={onClose} title={row.title} className="prd-modal prd-drawer">
      <div className="prd-drawer-top">
        {row.photo && <img src={row.photo} alt="" className="prd-drawer-photo" />}
        <div className="prd-facts">
          {(
            [
              ["Цена", `${num(row.price)} сум`],
              ["Без скидки", row.full_price == null ? "—" : `${num(row.full_price)} сум`],
              ["Скидка", row.discount ? pct(row.discount) : "—"],
              ["Рейтинг", row.rating == null ? "—" : `★ ${row.rating}`],
              ["Отзывы", num(row.reviews ?? 0)],
              ["Заказы", num(row.orders_counter)],
              ["Остаток", row.stock == null ? "—" : `${num(row.stock)} шт.`],
              ["Выручка/мес · оценка", row.est_monthly_revenue == null ? "—" : `${num(row.est_monthly_revenue)} сум`],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
        </div>
      </div>
      <a className="prd-link" href={pubUrl(row.id)} target="_blank" rel="noreferrer">
        Открыть на uzum.uz <ExternalLink />
      </a>
      <div className="prd-chart-head">
        <Heading level={3}>История</Heading>
        <Segments<"sell_price" | "available" | "reviews">
          label="Показатель"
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
        <ResponsiveContainer width="100%" height={220}>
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
                    <strong>{label}</strong>
                    <span>
                      <b>
                        {num(payload[0].value as number)} {unit}
                      </b>
                    </span>
                  </ChartTooltip>
                ) : null
              }
            />
            <Line type="monotone" dataKey={metric} stroke="var(--color-chart-1)" strokeWidth={2} dot={series.length < 20} />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <p className="muted-cell">{series.length === 1 ? "Одно наблюдение" : "Нет истории"}</p>
      )}
      <dl className="prd-sku">
        <dt>ID</dt>
        <dd className="mono">{row.id}</dd>
        <dt>Категория</dt>
        <dd>{row.category_path ?? row.category ?? "—"}</dd>
        <dt>Тип остатка</dt>
        <dd>{row.stock_type ?? "—"}</dd>
        <dt>Хватит · оценка</dt>
        <dd>{row.days_of_stock == null ? "—" : `${num(row.days_of_stock)} дн.`}</dd>
        <dt>Наблюдение</dt>
        <dd>{row.observed_at ? new Date(row.observed_at).toLocaleString("ru-RU") : "—"}</dd>
        <dt>Источник</dt>
        <dd>Публичные данные Uzum</dd>
      </dl>
    </Modal>
  );
}
