import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { MarketEmpty } from "./store-empty";
import { getLocale } from "./locale";
import { t as translate } from "./i18n";
import { formatMessage } from "./i18n";
import { Fragment, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronDown, ChevronRight, ExternalLink } from "@/icons";
import { api } from "./api";
import { compact } from "./buyouts-data";
import { money } from "./data";
import { MY_STORE_KEY } from "./public-store";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading } from "./ui/primitives";
import "./market.css";

type Stats = {
  title: string; path: string; products: number; shops: number; reviews: number; review_share: number;
  median_price: number | null; rating: number | null; with_reviews: number; fbo: number; discounted: number;
};
type Root = Stats & { children: Stats[] };
type Overview = {
  observed_at: string | null;
  totals: { products: number; shops: number; categories: number; subcategories: number; reviews: number };
  categories: Root[];
};
type Item = {
  id: string; title: string; shop: string | null; photo: string | null; price: number | null;
  full_price: number | null; rating: number | null; reviews: number | null; rank: number | null; url: string;
};
type Segment = { from: number; to: number; products: number; reviews: number; reviews_per_product: number; rating: number | null; shops: number };
type Side = {
  median_price: number | null; rating: number | null; median_reviews: number | null; fbo: number;
  discounted: number; discount: number; title_words: number | null; in_stock: number;
};
type Detail = {
  path: string; summary: Stats; children: Stats[]; segments: Segment[];
  formula: { top: Side; rest: Side; keywords: string[] };
  top: Item[]; leaders: { shop: string; reviews: number; products: number; share: number }[]; mine: Item[];
};

const SEP = " / ";
const nf = (value: number) => value.toLocaleString(getLocale(), { maximumFractionDigits: 2 });
const num = (v: number | null | undefined) => (v == null ? "—" : money(v));
const dec = (v: number | null | undefined) => (v == null ? "—" : nf(v));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${nf(v)}%`);
const sum = (v: number | null | undefined) => (v == null ? "—" : formatMessage("{0} сум", money(v)));
const date = (v: string | null) => (v ? new Date(v).toLocaleDateString(getLocale()) : "—");

const FORMULA: [string, (s: Side) => string][] = [
  ["Цена", (s) => sum(s.median_price)],
  ["Рейтинг", (s) => dec(s.rating)],
  ["Отзывы", (s) => num(s.median_reviews)],
  ["FBO", (s) => pct(s.fbo)],
  ["Со скидкой", (s) => pct(s.discounted)],
  ["Скидка", (s) => pct(s.discount)],
  ["Слов в названии", (s) => dec(s.title_words)],
  ["В наличии", (s) => pct(s.in_stock)],
];

function StatCells({ s }: { s: Stats }) {
  return (
    <>
      <td>{num(s.products)}</td>
      <td>{num(s.shops)}</td>
      <td>{num(s.reviews)}</td>
      <td>{pct(s.review_share)}</td>
      <td>{num(s.median_price)}</td>
      <td>{dec(s.rating)}</td>
      <td>{pct(s.with_reviews)}</td>
      <td>{pct(s.fbo)}</td>
    </>
  );
}
const STAT_HEAD = ["Товары", "Магазины", "Отзывы", "Доля спроса", "Медианная цена, сум", "Рейтинг", "С отзывами", "FBO"];

function ProductCell({ p }: { p: Item }) {
  return (
    <div className="mk-product">
      {p.photo && <img src={p.photo} alt="" loading="lazy" />}
      <a className="mk-link" href={p.url} target="_blank" rel="noreferrer">
        {p.title} <ExternalLink />
      </a>
    </div>
  );
}

function SegmentTip({ active, payload }: { active?: boolean; payload?: { payload: Segment & { label: string } }[] }) {
  if (!active || !payload?.length) return null;
  const s = payload[0].payload;
  return (
    <ChartTooltip>
      <strong>{s.label} {translate(" сум")}</strong>
      <span>{translate("Отзывов на товар ")}<b>{dec(s.reviews_per_product)}</b></span>
      <span>{translate("Товаров ")}<b>{num(s.products)}</b></span>
      <span>{translate("Отзывов ")}<b>{num(s.reviews)}</b></span>
      <span>{translate("Рейтинг ")}<b>{dec(s.rating)}</b></span>
    </ChartTooltip>
  );
}

export default function MarketPage() {
  const shop = localStorage.getItem(MY_STORE_KEY) || "";
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [path, setPath] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    api<Overview>("/api/birla/market/categories").then(setData, (e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!path) return setDetail(null);
    let live = true;
    setDetail(null);
    setDetailError("");
    api<Detail>(`/api/birla/market/category?path=${encodeURIComponent(path)}&shop=${encodeURIComponent(shop)}`)
      .then((d) => live && setDetail(d), (e: Error) => live && setDetailError(e.message));
    return () => { live = false; };
  }, [path, shop]);

  function select(p: string) {
    setPath(p);
    if (!p.includes(SEP)) setOpen((o) => (o === p ? "" : p));
  }

  const crumbs = path ? path.split(SEP) : [];
  const t = data?.totals;
  const chart = detail?.segments.map((s) => ({ ...s, label: `${compact(s.from)}–${compact(s.to)}` })) ?? [];

  return (
    <div className="ui-page mk-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Категории")}</Heading>
            <p>{translate("Рынок Uzum · спрос по отзывам")}</p>
          </div>
          {!!data?.categories.length && <span className="mk-caption">{translate("Данные на ")}{date(data.observed_at)}</span>}
        </div>
      </Card>

      {error && <Card className="mk-error" role="alert">{diagnosticText(error)}</Card>}
      {!data && !error && <Skeleton shape="report" />}

      {data && !data.categories.length && !error && <Card><MarketEmpty /></Card>}
      {t && !!data?.categories.length && (
        <section className="ui-metric-grid" aria-label={translate("Итоги рынка")}>
          <MetricCard name={translate("Товары")} value={num(t.products)} note={translate("с категорией")} />
          <MetricCard name={translate("Магазины")} value={num(t.shops)} note={translate("в базе Birla")} />
          <MetricCard name={translate("Категории")} value={num(t.categories)} note={formatMessage("{0} подкатегорий", num(t.subcategories))} />
          <MetricCard name={translate("Отзывы")} value={compact(t.reviews)} note={translate("всего по категориям")} />
        </section>
      )}

      {data && data.categories.length > 0 && (
        <Card as="section">
          <Heading level={2} className="mk-title">{translate("Категории рынка")}</Heading>
          <div className="table-wrap">
            <table className="mk-table">
              <thead><tr><th>{translate("Категория")}</th>{STAT_HEAD.map((h) => <th key={h}>{translate(h)}</th>)}</tr></thead>
              <tbody>
                {data.categories.map((c) => (
                  <Fragment key={c.path}>
                    <tr className={path === c.path ? "mk-active" : ""}>
                      <td>
                        <Button variant="text" className="mk-name" aria-expanded={open === c.path} onClick={() => select(c.path)}>
                          {open === c.path ? <ChevronDown /> : <ChevronRight />}
                          {c.title}
                        </Button>
                      </td>
                      <StatCells s={c} />
                    </tr>
                    {open === c.path && c.children.map((ch) => (
                      <tr key={ch.path} className={`mk-child ${path === ch.path ? "mk-active" : ""}`}>
                        <td><Button variant="text" className="mk-name" onClick={() => select(ch.path)}>{ch.title}</Button></td>
                        <StatCells s={ch} />
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {path && (
        <Card as="section" className="mk-crumbs-card">
          <nav className="mk-crumbs" aria-label={translate("Путь категории")}>
            <Button variant="text" onClick={() => { setPath(""); setOpen(""); }}>{translate("Все категории")}</Button>
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                <ChevronRight aria-hidden="true" />
                {i === crumbs.length - 1 ? <strong>{c}</strong> : (
                  <Button variant="text" onClick={() => setPath(crumbs.slice(0, i + 1).join(SEP))}>{c}</Button>
                )}
              </Fragment>
            ))}
          </nav>
          {detailError && <p className="mk-error-text" role="alert">{diagnosticText(detailError)}</p>}
          {!detail && !detailError && <Skeleton shape="chart" />}
        </Card>
      )}

      {detail && <CategoryDetail d={detail} chart={chart} shop={shop} onSelect={setPath} />}
    </div>
  );
}

function CategoryDetail({ d, chart, shop, onSelect }: {
  d: Detail; chart: (Segment & { label: string })[]; shop: string; onSelect: (p: string) => void;
}) {
  const s = d.summary;
  const f = d.formula;
  return (
    <>
      <section className="ui-metric-grid" aria-label={translate("Показатели категории")}>
        <MetricCard name={translate("Товары")} value={num(s.products)} note={formatMessage("{0} магазинов", num(s.shops))} />
        <MetricCard name={translate("Отзывы")} value={compact(s.reviews)} note={formatMessage("{0} товаров с отзывами", pct(s.with_reviews))} />
        <MetricCard name={translate("Медианная цена")} value={num(s.median_price)} unit={translate("сум")} note={formatMessage("рейтинг {0}", dec(s.rating))} />
        <MetricCard name="FBO" value={pct(s.fbo)} note={formatMessage("со скидкой {0}", pct(s.discounted))} />
      </section>

      {d.path.includes(SEP) && d.children.length > 0 && (
        <Card as="section">
          <Heading level={2} className="mk-title">{translate("Подкатегории")}</Heading>
          <div className="table-wrap">
            <table className="mk-table">
              <thead><tr><th>{translate("Категория")}</th>{STAT_HEAD.map((h) => <th key={h}>{translate(h)}</th>)}</tr></thead>
              <tbody>{d.children.map((c) => (
                <tr key={c.path}>
                  <td><Button variant="text" className="mk-name" onClick={() => onSelect(c.path)}>{c.title}</Button></td>
                  <StatCells s={c} />
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="ui-card-grid mk-grid">
        <Card as="section">
          <Heading level={2} className="mk-title">{translate("Карта цен")}</Heading>
          {chart.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} interval={0} angle={-30} textAnchor="end" height={56} />
                <YAxis tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={48} />
                <Tooltip content={<SegmentTip />} cursor={{ fill: "var(--color-surface-hover)" }} />
                <Bar dataKey="reviews_per_product" name={translate("Отзывов на товар")} fill="var(--color-chart-1)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : <p className="mk-muted">{translate("Мало товаров для карты цен")}</p>}
        </Card>

        <Card as="section">
          <Heading level={2} className="mk-title">{translate("Формула топа")}</Heading>
          <div className="table-wrap">
            <table className="mk-table mk-formula">
              <thead><tr><th>{translate("Показатель")}</th><th>{translate("Топ‑10")}</th><th>{translate("Остальные")}</th></tr></thead>
              <tbody>{FORMULA.map(([name, get]) => (
                <tr key={name}><td>{name}</td><td><b>{get(f.top)}</b></td><td>{get(f.rest)}</td></tr>
              ))}</tbody>
            </table>
          </div>
          {f.keywords.length > 0 && (
            <div className="mk-keywords" aria-label={translate("Слова в названиях топа")}>
              {f.keywords.map((k) => <Badge key={k}>{k}</Badge>)}
            </div>
          )}
        </Card>

        <Card as="section">
          <Heading level={2} className="mk-title">{translate("Лидеры по отзывам")}</Heading>
          <div className="table-wrap">
            <table className="mk-table">
              <thead><tr><th>{translate("Магазин")}</th><th>{translate("Отзывы")}</th><th>{translate("Товары")}</th><th>{translate("Доля")}</th></tr></thead>
              <tbody>{d.leaders.map((l) => (
                <tr key={l.shop}><td className="mk-wrap">{l.shop}</td><td>{num(l.reviews)}</td><td>{num(l.products)}</td><td>{pct(l.share)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Card>

        <Card as="section">
          <div className="mk-head">
            <Heading level={2}>{translate("Ваши товары в категории")}</Heading>
            {d.mine.length > 0 && <Badge tone="success">{d.mine.length}</Badge>}
          </div>
          {!shop ? <p className="mk-muted">{translate("Магазин не указан")}</p> : !d.mine.length ? <p className="mk-muted">{translate("Нет ваших товаров")}</p> : (
            <div className="table-wrap">
              <table className="mk-table">
                <thead><tr><th>{translate("Место")}</th><th>{translate("Товар")}</th><th>{translate("Цена, сум")}</th><th>{translate("Рейтинг")}</th><th>{translate("Отзывы")}</th></tr></thead>
                <tbody>{d.mine.map((p) => (
                  <tr key={p.id}><td>#{p.rank}</td><td><ProductCell p={p} /></td><td>{num(p.price)}</td><td>{dec(p.rating)}</td><td>{num(p.reviews)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card as="section">
        <Heading level={2} className="mk-title">{translate("Топ товаров")}</Heading>
        <div className="table-wrap">
          <table className="mk-table">
            <thead><tr><th>#</th><th>{translate("Товар")}</th><th>{translate("Цена, сум")}</th><th>{translate("Рейтинг")}</th><th>{translate("Отзывы")}</th><th>{translate("Магазин")}</th></tr></thead>
            <tbody>{d.top.map((p) => (
              <tr key={p.id}>
                <td>{p.rank}</td>
                <td><ProductCell p={p} /></td>
                <td>
                  {num(p.price)}
                  {p.full_price && p.price && p.full_price > p.price ? <small className="mk-old">{num(p.full_price)}</small> : null}
                </td>
                <td>{dec(p.rating)}</td>
                <td>{num(p.reviews)}</td>
                <td className="mk-wrap">{p.shop ?? "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
