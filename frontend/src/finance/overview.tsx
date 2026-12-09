import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  PackageCheck,
  Calculator,
  ChartNoAxesCombined,
  KeyRound,
  Layers,
  Package,
  ShoppingBag,
  Swords,
  Truck,
  Undo2,
  Wallet,
} from "@/icons";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { DataStatus, useSession } from "./session";
import { usePublicStore, type PublicStore } from "./public-store";
import { forecastFor, money, shortDate, transitFor } from "./data";
import { VARIANTS, compact, delta, effectiveCost, percent, previousRange, summary } from "./buyouts-data";
import { goTo, type Page } from "./routes";
import { api } from "./api";
import {
  PublicFrame,
  SOURCE,
  basisNote,
  buckets,
  days as daysLabel,
  obsDate,
  ordersIn,
  periodLabel,
  pubRows,
  rangeLast,
  rating,
  readCosts,
  sumOrDash,
  totals,
  variantName,
  type Bucket,
} from "./analytics";
import "./overview.css";

type Competitor = {
  status: string;
  seller?: { title: string; revenue: { monthly_revenue: number | null } };
  main?: { title: string; slug: string; revenue: { monthly_revenue: number | null }; similarity: { total: number } } | null;
  tips?: { code: string; impact: number }[];
  share?: { seller: number | null };
};
const TIP_SHORT: Record<string, string> = {
  price_high: "Цена выше конкурента",
  price_low: "Есть запас по цене",
  rating_gap: "Рейтинг ниже конкурента",
  review_rate: "Мало отзывов на заказ",
  assortment: "Ассортимент меньше",
  category_gap: "Категории, где вас нет",
  discount: "Конкурент чаще даёт скидки",
  fbo: "Конкурент быстрее доставляет (FBO)",
  zero_reviews: "Товары без отзывов",
  winning_products: "Хиты конкурента, которых нет у вас",
  official: "У конкурента официальный статус",
};
const PERIODS = [
  ["7", "7 дней"],
  ["30", "30 дней"],
  ["90", "90 дней"],
] as const;

type Attention = { tone: "danger" | "warning" | "neutral"; title: string; value: string; page: Page; deadline?: string | null };
type ServerAction = Attention & { code: string; items?: string[] };
const deadlineText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : `до ${d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
};

export default function OverviewPage() {
  const session = useSession();
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const costs = useMemo(readCosts, []);
  const live = session.mode === "live";

  const d = useMemo(() => {
    const range = rangeLast(Number(days));
    const prev = previousRange(range);
    const rows = ordersIn(range),
      before = ordersIn(prev);
    const gran = days === "90" ? "week" : "day";
    const cur = buckets(rows, range, gran),
      old = buckets(before, prev, gran);
    const trend = cur.map((b, i) => ({ ...b, prevRevenue: old[i]?.revenue ?? null, prevLabel: old[i]?.label }));
    const t = totals(rows),
      p = totals(before);
    const s = summary(rows, costs),
      sp = summary(before, costs);
    const forecast = forecastFor("all");
    const sum = (n: number) => forecast.slice(0, n).reduce((a, r) => a + r.confirmed + r.estimated, 0);
    const transit = transitFor("all");
    const bySku = new Map(VARIANTS.map((v) => [v.id, v]));
    const revenueBySku = new Map<string, { revenue: number; units: number }>();
    for (const r of rows)
      if (r.status === "bought") {
        const x = revenueBySku.get(r.sku) || { revenue: 0, units: 0 };
        x.revenue += r.qty * r.price;
        x.units += r.qty;
        revenueBySku.set(r.sku, x);
      }
    const top = [...revenueBySku.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 6)
      .map(([sku, x]) => ({ sku, name: variantName(bySku.get(sku), sku), ...x, share: t.revenue ? x.revenue / t.revenue : 0 }));
    const soldSkus = new Set(rows.filter((r) => r.status === "bought").map((r) => r.sku));
    const noCost = [...soldSkus].filter((sku) => effectiveCost(sku, costs) === null).length;
    const attention: Attention[] = [];
    if (t.returnRate !== null && p.returnRate !== null && t.returned >= 3 && t.returnRate > p.returnRate * 1.3 && t.returnRate - p.returnRate >= 2)
      attention.push({ tone: "danger", title: "Рост возвратов", value: `${percent(t.returnRate)} против ${percent(p.returnRate)}`, page: "buyouts" });
    if (t.cancelRate !== null && t.cancelRate >= 10)
      attention.push({ tone: "warning", title: "Много отмен", value: `${percent(t.cancelRate)} заказов`, page: "analytics" });
    if (noCost)
      attention.push({ tone: "warning", title: "Нет себестоимости", value: `${money(noCost)} SKU · прибыль не считается`, page: "buyouts" });
    if (s.pending > 0)
      attention.push({ tone: "neutral", title: "Ожидает выплаты", value: `${money(s.pending)} сум`, page: "finance" });
    if (transit.amount > 0)
      attention.push({ tone: "neutral", title: "Товары в пути", value: `${money(transit.units)} шт. · ${money(Math.round(transit.amount))} сум`, page: "finance" });
    const dropped = top.filter((x) => {
      const prevRev = before.filter((r) => r.sku === x.sku && r.status === "bought").reduce((a, r) => a + r.qty * r.price, 0);
      return prevRev > 0 && x.revenue < prevRev * 0.6;
    });
    if (dropped.length)
      attention.push({ tone: "warning", title: "Падение продаж хитов", value: dropped.map((x) => x.name).join(", "), page: "analytics" });
    return { range, t, p, s, sp, trend, top, attention, pay7: sum(7), pay14: sum(14), estimate14: forecast.slice(0, 14).reduce((a, r) => a + r.estimated, 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, costs, session.generatedAt]);

  const [actions, setActions] = useState<ServerAction[]>([]);
  useEffect(() => {
    if (!live || !session.hasData) return;
    let cancelled = false;
    api<{ actions: ServerAction[] }>("/api/birla/ops/actions")
      .then((r) => !cancelled && setActions(r.actions))
      .catch(() => !cancelled && setActions([]));
    return () => {
      cancelled = true;
    };
  }, [live, session.hasData, session.generatedAt]);
  const todo = useMemo(() => {
    const local = d.attention.filter((a) => !(a.title === "Нет себестоимости" && actions.some((x) => x.code === "no_cost")));
    const rank = { danger: 0, warning: 1, neutral: 2 } as const;
    return [...actions, ...local].sort((a, b) => rank[a.tone] - rank[b.tone]);
  }, [actions, d.attention]);

  const store = usePublicStore();
  const savedShop = store.slug || null;
  const [competitor, setCompetitor] = useState<Competitor | "error" | null>(null);
  useEffect(() => {
    if (!savedShop) return;
    let cancelled = false;
    setCompetitor(null);
    const load = () =>
      api<Competitor>(`/api/birla/competitors?shop=${encodeURIComponent(savedShop)}`)
        .then((r) => {
          if (cancelled) return;
          setCompetitor(r);
          if (r.status !== "ok") timer = window.setTimeout(load, 10000);
        })
        .catch(() => !cancelled && setCompetitor("error"));
    let timer = 0;
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [savedShop]);
  const comp = competitor === "error" ? null : competitor;

  if (live && !session.hasData)
    return (
      <div className="ui-page ov-page">
        <Card as="section" className="page-heading">
          <div className="heading-row">
            <div>
              <Heading level={1}>Обзор</Heading>
              <p>{SOURCE}</p>
            </div>
            <div className="ov-inline">
              <DataStatus />
              <Button variant="ghost" onClick={() => goTo("stores")}>
                <KeyRound />
                Подключить API-ключ
              </Button>
            </div>
          </div>
        </Card>
        <PublicFrame store={store} title="Магазин на Uzum">
          {(p) => <PublicOverview d={p} competitor={<CompetitorCard shop={savedShop} data={competitor} />} />}
        </PublicFrame>
        {store.state.kind !== "ok" && <CompetitorCard shop={savedShop} data={competitor} />}
      </div>
    );

  return (
    <div className="ui-page ov-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>Обзор</Heading>
            <p>{periodLabel(d.range)}</p>
          </div>
          <div className="ov-inline">
            <DataStatus />
            <Segments<"7" | "30" | "90"> label="Период" value={days} items={PERIODS} onChange={setDays} />
          </div>
        </div>
      </Card>

      <section className="ui-metric-grid ov-metrics" aria-label="Ключевые показатели">
        <MetricCard name="Выручка" value={compact(d.t.revenue)} unit="сум" note="Выкупленные товары" change={delta(d.t.revenue, d.p.revenue)} />
        <MetricCard name="Заказы" value={money(d.t.orders)} note={`В пути: ${money(d.t.transit)} шт.`} change={delta(d.t.orders, d.p.orders)} />
        <MetricCard name="Продано" value={money(d.t.units)} unit="шт." note={`Возвраты: ${money(d.t.returned)} шт.`} change={delta(d.t.units, d.p.units)} />
        <MetricCard name="Процент выкупа" value={percent(d.t.buyout)} note="От завершённых" change={delta(d.t.buyout, d.p.buyout, true)} />
        <MetricCard name="Выплаты за 7 дней" value={compact(d.pay7)} unit="сум" note="Прогноз Uzum" />
        <MetricCard name="Выплаты за 14 дней" value={compact(d.pay14)} unit="сум" note={`Из них оценка: ${compact(d.estimate14)} сум`} />
        <MetricCard
          name="Чистая прибыль"
          value={d.s.missing ? "—" : compact(d.s.profit)}
          unit={d.s.missing ? "" : "сум"}
          note={d.s.missing ? `Нет себестоимости: ${money(d.s.missing)} шт.` : `Маржа ${percent(d.s.margin)}`}
          change={d.s.missing || d.sp.missing ? undefined : delta(d.s.profit, d.sp.profit)}
        />
      </section>

      <div className="ui-card-grid ov-grid">
        <Card as="section" className="ov-card ov-trend">
          <div className="ov-card-head">
            <Heading level={2}>Выручка и заказы</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("analytics")}>
              Аналитика <ArrowRight />
            </Button>
          </div>
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={d.trend} margin={{ top: 8, right: 8, left: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} minTickGap={12} />
              <YAxis yAxisId="r" tickFormatter={(v) => compact(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={56} />
              <YAxis yAxisId="o" orientation="right" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={36} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const b = payload[0].payload as Bucket & { prevRevenue: number | null; prevLabel?: string };
                  return (
                    <ChartTooltip>
                      <strong>{b.from === b.to ? shortDate(b.from) : `${shortDate(b.from)} — ${shortDate(b.to)}`}</strong>
                      <span>Выручка <b>{money(b.revenue)} сум</b></span>
                      {b.prevRevenue !== null && (
                        <span>
                          Прошлый период ({b.prevLabel}) <b>{money(b.prevRevenue)} сум</b>
                        </span>
                      )}
                      <span>Заказы <b>{money(b.orders)}</b></span>
                    </ChartTooltip>
                  );
                }}
              />
              <Legend />
              <Area yAxisId="r" dataKey="revenue" name="Выручка" type="monotone" stroke="var(--color-chart-1)" fill="var(--color-brand-soft)" strokeWidth={2} />
              <Line yAxisId="r" dataKey="prevRevenue" name="Прошлый период" type="monotone" stroke="var(--color-chart-previous)" strokeDasharray="5 4" dot={false} strokeWidth={2} />
              <Line yAxisId="o" dataKey="orders" name="Заказы" type="monotone" stroke="var(--color-chart-3)" dot={false} strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>

        <Card as="section" className="ov-card">
          <div className="ov-card-head">
            <Heading level={2}>Что сделать сегодня</Heading>
            {todo.length > 0 && <Badge tone={todo[0].tone}>{todo.length}</Badge>}
          </div>
          {todo.length === 0 ? (
            <p className="ov-muted">Всё в порядке</p>
          ) : (
            <ul className="ov-attention">
              {todo.map((a) => (
                <li key={a.title}>
                  <Button variant="ghost" onClick={() => goTo(a.page)}>
                    <Badge tone={a.tone}>{a.title}</Badge>
                    <span>
                      {a.value}
                      {a.deadline ? ` · ${deadlineText(a.deadline)}` : ""}
                    </span>
                    <ArrowRight />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="ui-card-grid ov-grid">
        <Card as="section" className="ov-card">
          <div className="ov-card-head">
            <Heading level={2}>Топ товаров</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("products")}>
              Все товары <ArrowRight />
            </Button>
          </div>
          {d.top.length === 0 ? (
            <p className="ov-muted">Нет продаж</p>
          ) : (
            <ol className="ov-top">
              {d.top.map((x) => (
                <li key={x.sku}>
                  <div className="ov-top-row">
                    <span>{x.name}</span>
                    <b>{money(x.revenue)} сум</b>
                  </div>
                  <div className="ov-bar" aria-hidden="true">
                    <i style={{ width: `${Math.max(2, Math.round(x.share * 100))}%` }} />
                  </div>
                  <small>
                    {money(x.units)} шт. · {percent(x.share * 100)}
                  </small>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <CompetitorCard shop={savedShop} data={competitor} />
      </div>

      <section className="ov-shortcuts" aria-label="Разделы">
        {(
          [
            ["finance", "Финансы", Wallet, `${compact(d.pay14)} сум за 14 дней`],
            ["buyouts", "Выкупы и прибыль", ShoppingBag, `Выкуп ${percent(d.t.buyout)}`],
            ["products", "Товары", Package, `${money(d.top.length ? VARIANTS.length : 0)} SKU`],
            ["analytics", "Аналитика", ChartNoAxesCombined, `${money(d.t.orders)} заказов`],
            ["competitors", "Конкуренты", Swords, comp?.main?.title || "Анализ рынка"],
            ["fbs", "FBS/DBS заказы", Truck, "Сборка и отгрузка"],
            ["returns", "Возвраты", Undo2, `${money(d.t.returned)} шт. за период`],
            ["warehouse", "ВГХ и хранение", PackageCheck, "Габариты и платное хранение"],
            ["calculator", "Калькулятор", Calculator, "Юнит-экономика"],
            ["market", "Рынок Uzum", Layers, "Категории и магазины"],
          ] as const
        ).map(([page, title, Icon, note]) => (
          <Button key={page} variant="ghost" className="ov-shortcut" onClick={() => goTo(page)}>
            <Icon />
            <span>
              <b>{title}</b>
              <small>{note}</small>
            </span>
            <ArrowRight />
          </Button>
        ))}
      </section>

      <PublicFrame store={store} title="Магазин на Uzum">
        {(p) => <PublicOverview d={p} />}
      </PublicFrame>
    </div>
  );
}

function CompetitorCard({ shop, data }: { shop: string | null; data: Competitor | "error" | null }) {
  const ok = data && data !== "error" && data.status === "ok" ? data : null;
  const tip = ok?.tips?.[0];
  return (
    <Card as="section" className="ov-card ov-competitor">
      <div className="ov-card-head">
        <Heading level={2}>Главный конкурент</Heading>
        <Button variant="ghost" className="ov-link" onClick={() => goTo("competitors")}>
          Конкуренты <ArrowRight />
        </Button>
      </div>
      {!shop ? (
        <Button className="primary" onClick={() => goTo("competitors")}>
          Указать свой магазин
        </Button>
      ) : data === "error" ? (
        <Badge tone="danger">Не удалось загрузить</Badge>
      ) : !ok ? (
        <Badge tone="warning">{data ? "Магазин в очереди на изучение" : "Загрузка…"}</Badge>
      ) : !ok.main ? (
        <Badge tone="neutral">Конкуренты не найдены</Badge>
      ) : (
        <div className="ov-comp">
          <div className="ov-comp-name">
            <b>{ok.main.title}</b>
            <Badge tone="danger">Сходство {percent(Math.round(ok.main.similarity.total * 100))}</Badge>
          </div>
          <dl>
            <div>
              <dt>Конкурент, выручка/мес</dt>
              <dd>{sumOrDash(ok.main.revenue.monthly_revenue)}</dd>
            </div>
            <div>
              <dt>Вы, выручка/мес</dt>
              <dd>{sumOrDash(ok.seller?.revenue.monthly_revenue)}</dd>
            </div>
            <div>
              <dt>Ваша доля</dt>
              <dd>{ok.share?.seller == null ? "—" : percent(Math.round(ok.share.seller * 1000) / 10)}</dd>
            </div>
          </dl>
          {tip && (
            <p className="ov-tip">
              <Badge tone={tip.impact >= 3 ? "danger" : tip.impact === 2 ? "warning" : "success"}>Совет</Badge>
              {TIP_SHORT[tip.code] || tip.code}
            </p>
          )}
          <small className="ov-muted">Оценка · {SOURCE}</small>
        </div>
      )}
    </Card>
  );
}

type PubAttention = { tone: "danger" | "warning" | "neutral"; title: string; value: string; page: Page };
const shortName = (t: string, n = 30) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

/** Overview of the seller's public Uzum profile: estimates, top products, attention list. */
function PublicOverview({ d, competitor }: { d: PublicStore; competitor?: ReactNode }) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => pubRows(d), [d]);
  const r = d.shop.revenue;
  const t = d.totals;
  const top = rows.slice(0, 8);
  const chart = rows.slice(0, 10).map((p) => ({ ...p, name: shortName(p.title, 24) }));
  const history = d.history.filter((h) => h.orders != null).map((h) => ({ ...h, label: obsDate(h.observed_at) }));
  const low = rows.filter((p) => p.days_of_stock != null && p.stock && p.days_of_stock < 14);
  const out = rows.filter((p) => p.stock === 0);
  const zero = rows.filter((p) => !p.reviews);
  const deep = rows.filter((p) => p.discount >= 0.4);
  const attention: PubAttention[] = [];
  if (out.length) attention.push({ tone: "danger", title: "Нет в наличии", value: `${money(out.length)} товаров · ${out.slice(0, 2).map((p) => shortName(p.title, 24)).join(", ")}`, page: "analytics" });
  if (low.length) attention.push({ tone: "danger", title: "Заканчивается запас", value: `${money(low.length)} товаров < 14 дн. · ${shortName(low[0].title, 24)}`, page: "analytics" });
  if (zero.length) attention.push({ tone: "warning", title: "Без отзывов", value: `${money(zero.length)} из ${money(rows.length)} товаров`, page: "products" });
  if (deep.length) attention.push({ tone: "warning", title: "Скидка от 40%", value: `${money(deep.length)} товаров`, page: "analytics" });
  if (d.shop.rating != null && d.shop.rating < 4.5) attention.push({ tone: "warning", title: "Рейтинг ниже 4,5", value: rating(d.shop.rating), page: "competitors" });
  const toggle = (e: { dataKey?: unknown }) => setHidden((h) => ({ ...h, [String(e.dataKey)]: !h[String(e.dataKey)] }));

  return (
    <>
      <section className="ui-metric-grid ov-metrics" aria-label="Магазин на Uzum">
        <MetricCard name="Выручка в месяц" value={r.monthly_revenue == null ? "—" : compact(r.monthly_revenue)} unit={r.monthly_revenue == null ? "" : "сум"} note={basisNote(r.basis)} />
        <MetricCard name="Заказов в месяц" value={r.monthly_orders == null ? "—" : money(Math.round(r.monthly_orders))} note={basisNote(r.basis)} />
        <MetricCard name="Заказов всего" value={d.shop.orders == null ? "—" : money(d.shop.orders)} note="Счётчик Uzum" />
        <MetricCard name="Рейтинг" value={rating(d.shop.rating)} note={`Отзывы: ${d.shop.reviews == null ? "—" : money(d.shop.reviews)}`} />
        <MetricCard name="Товары" value={money(t.products_observed)} note={t.products_total ? `Всего на витрине: ${money(t.products_total)}` : "На витрине"} />
        <MetricCard name="Остаток" value={t.stock_units == null ? "—" : money(t.stock_units)} unit={t.stock_units == null ? "" : "шт."} note={`Нет в наличии: ${money(t.out_of_stock)}`} />
        <MetricCard name="Стоимость остатка" value={t.stock_value == null ? "—" : compact(t.stock_value)} unit={t.stock_value == null ? "" : "сум"} note="По текущим ценам" />
        <MetricCard name="Средняя скидка" value={percent(Math.round(t.avg_discount * 1000) / 10)} note={`Со скидкой: ${percent(Math.round(t.discount_share * 1000) / 10)}`} />
      </section>

      <div className="ui-card-grid ov-grid">
        <Card as="section" className="ov-card ov-trend">
          <div className="ov-card-head">
            <Heading level={2}>{history.length >= 2 ? "Заказы магазина" : "Выручка по товарам · оценка"}</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("analytics")}>
              Аналитика <ArrowRight />
            </Button>
          </div>
          {history.length >= 2 ? (
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={history} margin={{ top: 8, right: 8, left: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} minTickGap={12} />
                <YAxis yAxisId="o" tickFormatter={(v) => compact(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={56} domain={["auto", "auto"]} />
                <YAxis yAxisId="r" orientation="right" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={44} domain={["auto", "auto"]} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const h = payload[0].payload as (typeof history)[number];
                    return (
                      <ChartTooltip>
                        <strong>{h.label}</strong>
                        <span>Заказы всего <b>{money(h.orders ?? 0)}</b></span>
                        <span>Отзывы <b>{h.reviews == null ? "—" : money(h.reviews)}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend onClick={toggle} wrapperStyle={{ cursor: "pointer" }} />
                <Area yAxisId="o" dataKey="orders" name="Заказы" type="monotone" stroke="var(--color-chart-1)" fill="var(--color-brand-soft)" strokeWidth={2} hide={hidden.orders} />
                <Line yAxisId="r" dataKey="reviews" name="Отзывы" type="monotone" stroke="var(--color-chart-3)" dot={false} strokeWidth={2} hide={hidden.reviews} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          ) : chart.length === 0 ? (
            <p className="ov-muted">Нет данных</p>
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(240, chart.length * 30)}>
              <BarChart data={chart} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis type="number" tickFormatter={(v) => compact(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={170} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "var(--color-surface-hover)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as (typeof chart)[number];
                    return (
                      <ChartTooltip>
                        <strong>{shortName(p.title, 48)}</strong>
                        <span>Выручка/мес <b>{sumOrDash(p.est_monthly_revenue)}</b> · оценка</span>
                        <span>Заказов/мес <b>{p.est_monthly_orders == null ? "—" : money(Math.round(p.est_monthly_orders))}</b></span>
                        <span>Цена <b>{p.price == null ? "—" : money(p.price) + " сум"}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend onClick={toggle} wrapperStyle={{ cursor: "pointer" }} />
                <Bar dataKey="est_monthly_revenue" name="Выручка/мес, оценка" fill="var(--color-chart-1)" radius={[0, 6, 6, 0]} maxBarSize={20} hide={hidden.est_monthly_revenue} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>

        <Card as="section" className="ov-card">
          <Heading level={2}>Требует внимания</Heading>
          {attention.length === 0 ? (
            <p className="ov-muted">Всё в порядке</p>
          ) : (
            <ul className="ov-attention">
              {attention.map((a) => (
                <li key={a.title}>
                  <Button variant="ghost" onClick={() => goTo(a.page)}>
                    <Badge tone={a.tone}>{a.title}</Badge>
                    <span>{a.value}</span>
                    <ArrowRight />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className={competitor ? "ui-card-grid ov-grid" : "ui-page"}>
        <Card as="section" className="ov-card">
          <div className="ov-card-head">
            <Heading level={2}>Топ товаров · оценка</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("analytics")}>
              Все товары <ArrowRight />
            </Button>
          </div>
          <div className="table-wrap">
            <table className="ov-table">
              <thead>
                <tr>
                  <th>Товар</th>
                  <th>Цена</th>
                  <th>Рейтинг</th>
                  <th>Выручка/мес</th>
                  <th>Запас</th>
                </tr>
              </thead>
              <tbody>
                {top.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="ov-name">
                        <span title={p.title}>{shortName(p.title, 44)}</span>
                        <small>
                          {p.reviews == null ? "—" : money(p.reviews)} отзывов · {p.orders_counter == null ? "—" : money(p.orders_counter)} заказов
                        </small>
                      </div>
                    </td>
                    <td>{p.price == null ? "—" : money(p.price)}</td>
                    <td>{rating(p.rating)}</td>
                    <td>{p.est_monthly_revenue == null ? "—" : money(p.est_monthly_revenue)}</td>
                    <td>
                      {p.days_of_stock == null ? (p.stock === 0 ? <Badge tone="danger">Нет</Badge> : "—") : <Badge tone={p.days_of_stock < 14 ? "danger" : p.days_of_stock < 30 ? "warning" : "neutral"}>{daysLabel(p.days_of_stock)}</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        {competitor}
      </div>
    </>
  );
}
