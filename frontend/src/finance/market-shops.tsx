import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { MarketEmpty } from "./store-empty";
import { t as translate } from "./i18n";
import { formatMessage } from "./i18n";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Layers, Search, SlidersHorizontal } from "@/icons";
import { api } from "./api";
import { compact } from "./buyouts-data";
import { money } from "./data";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, Heading, Input } from "./ui/primitives";
import { Select } from "./ui/select";
import "./market-shops.css";

type Sort = "revenue" | "orders" | "rating" | "products" | "reviews";
type Row = {
  slug: string; title: string; rating: number | null; reviews: number | null; orders: number | null;
  products: number | null; official: boolean; registered_at: string | null; median_price: number | null;
  monthly_orders: number | null; monthly_revenue: number | null; basis: "growth" | "lifetime" | null;
  category: string | null; url: string;
};
type Shops = {
  total: number; page: number; size: number;
  totals: { shops: number; monthly_revenue: number; with_estimate: number; avg_revenue: number | null; monthly_orders: number; official: number };
  categories: string[];
  rows: Row[];
};

const SORTS: { value: Sort; label: string }[] = [
  { value: "revenue", label: "По обороту" },
  { value: "orders", label: "По заказам" },
  { value: "reviews", label: "По отзывам" },
  { value: "rating", label: "По рейтингу" },
  { value: "products", label: "По товарам" },
];
const BASIS = { growth: "по росту заказов", lifetime: "за всё время" } as const;
const num = (v: number | null | undefined) => (v == null ? "—" : money(Math.round(v)));
const approx = (v: number | null | undefined) => (v == null ? "—" : `≈ ${compact(v)}`);

export default function MarketShopsPage() {
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<Sort>("revenue");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Shops | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const id = window.setTimeout(() => { setQ(query.trim()); setPage(0); }, 300);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    const params = `q=${encodeURIComponent(q)}&sort=${sort}&category=${encodeURIComponent(category)}&page=${page}`;
    api<Shops>(`/api/birla/market/shops?${params}`)
      .then((d) => live && setData(d), (e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [q, sort, category, page]);

  const filtered = !!(q || category);
  const empty = data?.total === 0 && !filtered;
  function resetFilters() {
    setQuery("");
    setQ("");
    setCategory("");
    setPage(0);
  }
  const t = data?.totals;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const categories = [{ value: "", label: "Все категории" }, ...(data?.categories ?? []).map((c) => ({ value: c, label: c }))];

  return (
    <div className="ui-page ms-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Магазины рынка")}</Heading>
            <p>{translate("Uzum · оценка оборота по публичным данным")}</p>
          </div>
          {data && data.total > 0 && <Badge>{num(data.total)} {translate(" магазинов")}</Badge>}
        </div>
      </Card>

      {t && !!data?.total && (
        <section className="ui-metric-grid" aria-label={translate("Итоги по магазинам")}>
          <MetricCard name={translate("Магазинов")} value={num(t.shops)} note={formatMessage("{0} официальных", num(t.official))} />
          <MetricCard name={translate("Оборот рынка ≈/мес")} value={compact(t.monthly_revenue)} unit={translate("сум")} note={formatMessage("оценка по {0} магазинам", num(t.with_estimate))} />
          <MetricCard name={translate("Средний оборот ≈")} value={t.avg_revenue == null ? "—" : compact(t.avg_revenue)} unit={translate("сум")} note={translate("в месяц на магазин")} />
          <MetricCard name={translate("Заказов ≈/мес")} value={compact(t.monthly_orders)} note={translate("все магазины выборки")} />
        </section>
      )}

      <Card as="section">
        {(!empty || query) && <div className="ms-toolbar">
          <label className="search-input">
            <Search />
            <Input type="search" aria-label={translate("Поиск магазина")} placeholder={translate("Название или адрес магазина")} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <Select label={translate("Категория")} value={category} options={categories} icon={<Layers />} onChange={(v) => { setCategory(v); setPage(0); }} />
          <Select label={translate("Сортировка")} value={sort} options={SORTS} icon={<SlidersHorizontal />} onChange={(v) => { setSort(v as Sort); setPage(0); }} />
        </div>}

        {error && <p className="ms-error" role="alert">{diagnosticText(error)}</p>}
        {!data?.rows.length && loading && <Skeleton />}

        {data && !data.rows.length && !loading && !error && <MarketEmpty reset={filtered ? resetFilters : undefined} />}
        {data && data.rows.length > 0 && (
          <div className={`table-wrap ${loading ? "ms-loading" : ""}`} aria-busy={loading}>
            <table className="ms-table">
              <thead>
                <tr>
                  <th>#</th><th>{translate("Магазин")}</th><th>{translate("Категория")}</th><th>{translate("Рейтинг")}</th><th>{translate("Отзывы")}</th><th>{translate("Заказы, всего")}</th>
                  <th>{translate("Товары")}</th><th>{translate("Заказов ≈/мес")}</th><th>{translate("Оборот ≈/мес, сум")}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={r.slug}>
                    <td>{data.page * data.size + i + 1}</td>
                    <td>
                      <div className="ms-shop">
                        <a className="ms-link" href={r.url} target="_blank" rel="noreferrer">{r.title} <ExternalLink /></a>
                        {r.official && <Badge tone="success">{translate("Официальный")}</Badge>}
                      </div>
                    </td>
                    <td className="ms-wrap">{r.category ?? "—"}</td>
                    <td>{r.rating ?? "—"}</td>
                    <td>{num(r.reviews)}</td>
                    <td>{num(r.orders)}</td>
                    <td>{num(r.products)}</td>
                    <td>{approx(r.monthly_orders)}</td>
                    <td>
                      {approx(r.monthly_revenue)}
                      {r.basis && r.monthly_revenue != null && <small className="ms-basis">{translate(BASIS[r.basis])}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > data.size && (
          <div className="ms-pager">
            <Button variant="outline" size="sm" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft /> {translate(" Назад")}</Button>
            <span>{translate("стр. ")}{page + 1} {translate(" из ")}{pages}</span>
            <Button variant="outline" size="sm" disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)}>
              {translate("Вперёд ")}<ChevronRight />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
