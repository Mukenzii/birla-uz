import { FEATURES } from "./features";
import { BirlaChart, Tooltip } from "./ui/charts";
import { formatMessage } from "./i18n";
import { useSelectedShop } from "./store-scope";
import { getLocale, t as translate, useLanguage } from "./i18n";
import { Fragment, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  AreaChart,
  Legend,
    XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, Blocks, Calculator, CalendarDays, ChartNoAxesCombined, KeyRound, Layers, Package, PackageCheck, ShoppingBag, Star, Swords, Tag, Truck, TrendingUp, Undo2, Wallet } from "@/icons";
import { Modal } from "./ui/dialog";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { DataStatus, SyncBanner, useSession } from "./session";
import { usePublicStore, type PublicStore } from "./public-store";
import { forecastFor, money, shortDate, transitFor } from "./data";
import { VARIANTS, compact, delta, effectiveCost, percent, previousRange, summary } from "./buyouts-data";
import { goTo, isPageEnabled, type Page } from "./routes";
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
  type Bucket,
} from "./analytics";
import "./overview.css";

const PERIODS = [
  ["1", "Сегодня"],
  ["7", "7 дней"],
  ["30", "30 дней"],
  ["90", "90 дней"],
] as const;

type Attention = { tone: "danger" | "warning" | "neutral"; title: string; value: string; page: Page; details?: string[]; deadline?: string | null };
type ServerAction = Attention & { code: string; items?: string[] };
const deadlineText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : formatMessage("до {0}", d.toLocaleString(getLocale(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }));
};

function AttentionList({ items }: { items: Attention[] }) {
  const [selected, setSelected] = useState<Attention | null>(null);
  const [showAll, setShowAll] = useState(false);
  const priority = { danger: 0, warning: 1, neutral: 2 };
  const sorted = [...items].sort((a, b) => priority[a.tone] - priority[b.tone]);
  const renderItems = (list: Attention[]) => <ul className="ov-attention">
    {list.map(item => <li key={item.title}>
      <Button variant="text" onClick={() => setSelected(item)} aria-haspopup="dialog">
        <span className="ov-attention-copy">
          <Badge tone={item.tone}>{translate(item.title)}</Badge>
          <span className="ov-attention-summary">{translate(item.value)}{item.deadline ? ` · ${deadlineText(item.deadline)}` : ""}</span>
        </span>
        <ArrowRight aria-hidden="true" />
      </Button>
    </li>)}
  </ul>;
  return <>
    {renderItems(sorted.slice(0, 3))}
    {items.length > 3 && <Button variant="ghost" className="ov-attention-all"
      onClick={() => setShowAll(true)} aria-haspopup="dialog">
      {formatMessage("Все уведомления · {0}", items.length)} <ArrowRight />
    </Button>}
    <Modal open={selected !== null || showAll} onClose={() => { setSelected(null); setShowAll(false); }}
      title={selected?.title ?? "Требует внимания"} className="ov-attention-dialog">
      {!selected && renderItems(sorted)}
      {selected && <>
        <p className="modal-intro">{translate(selected.value)}{selected.deadline ? ` · ${deadlineText(selected.deadline)}` : ""}</p>
        {selected.details && <ul className="ov-attention-details">
          {selected.details.map((name, index) => <li key={index}>{name}</li>)}
        </ul>}
        <div className="modal-actions">
          {isPageEnabled(selected.page) && <Button variant="primary" onClick={() => { goTo(selected.page); setSelected(null); setShowAll(false); }}>
            {translate("Перейти в раздел")} <ArrowRight />
          </Button>}
        </div>
      </>}
    </Modal>
  </>;
}

type TopVariant = { sku: string; name: string; code: string; revenue: number; units: number; share: number };
type TopBook = { key: string; name: string; skus: string[]; variants: TopVariant[]; revenue: number; units: number; share: number };

function ProductRankIcon({ rank }: { rank: number }) {
  const mask = `url(/icons/product-ranks/${rank}.svg)`;
  return <span className="ov-rank-icon" aria-hidden="true" style={{ maskImage: mask, WebkitMaskImage: mask }} />;
}

export default function OverviewPage() {
  const session = useSession();
  const [shop] = useSelectedShop();
  const language = useLanguage();
  const [days, setDays] = useState<"1" | "7" | "30" | "90">("1");
  const costs = useMemo(readCosts, []);
  const live = session.mode === "live";

  const d = useMemo(() => {
    const range = rangeLast(Number(days));
    const prev = previousRange(range);
    const rows = ordersIn(range, shop),
      before = ordersIn(prev, shop);
    const gran = days === "90" ? "week" : "day";
    const cur = buckets(rows, range, gran),
      old = buckets(before, prev, gran);
    const trend = cur.map((b, i) => ({ ...b, prevRevenue: old[i]?.revenue ?? null, prevLabel: old[i]?.label }));
    const t = totals(rows),
      p = totals(before);
    const s = summary(rows, costs),
      sp = summary(before, costs);
    const forecast = forecastFor(shop);
    const sum = (n: number) => forecast.slice(0, n).reduce((a, r) => a + r.confirmed + r.estimated, 0);
    const transit = transitFor(shop);
    const bySku = new Map(VARIANTS.map((v) => [v.id, v]));
    const revenueBySku = new Map<string, { revenue: number; units: number }>();
    for (const r of rows)
      if (r.status === "bought") {
        const x = revenueBySku.get(r.sku) || { revenue: 0, units: 0 };
        x.revenue += r.qty * r.price;
        x.units += r.qty;
        revenueBySku.set(r.sku, x);
      }
    // One row per book; a book whose card has several variants lists them underneath.
    const books = new Map<string, TopBook>();
    for (const [sku, x] of revenueBySku) {
      const variant = bySku.get(sku);
      const key = variant?.bookId ?? sku;
      const book = books.get(key) || { key, name: variant?.title || translate("Товар без названия"), skus: [], variants: [], revenue: 0, units: 0, share: 0 };
      book.skus.push(sku);
      book.variants.push({
        sku,
        name: variant && !variant.variant.startsWith("SKU ") ? variant.variant : "",
        code: sku.split(":").at(-1) ?? sku,
        ...x,
        share: t.revenue ? x.revenue / t.revenue : 0,
      });
      book.revenue += x.revenue;
      book.units += x.units;
      books.set(key, book);
    }
    const top = [...books.values()]
      .map((b) => ({ ...b, share: t.revenue ? b.revenue / t.revenue : 0, variants: b.variants.sort((a, c) => c.revenue - a.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);
    const soldSkus = new Set(rows.filter((r) => r.status === "bought").map((r) => r.sku));
    const noCost = [...soldSkus].filter((sku) => effectiveCost(sku, costs) === null).length;
    const attention: Attention[] = [];
    if (t.returnRate !== null && p.returnRate !== null && t.returned >= 3 && t.returnRate > p.returnRate * 1.3 && t.returnRate - p.returnRate >= 2)
      attention.push({ tone: "danger", title: "Рост возвратов", value: formatMessage("{0} против {1}", percent(t.returnRate), percent(p.returnRate)), page: "buyouts" });
    if (t.cancelRate !== null && t.cancelRate >= 10)
      attention.push({ tone: "warning", title: "Много отмен", value: formatMessage("{0} заказов", percent(t.cancelRate)), page: "analytics" });
    if (noCost)
      attention.push({ tone: "warning", title: "Нет себестоимости", value: formatMessage("{0} SKU · прибыль не считается", money(noCost)), page: "buyouts" });
    if (s.pending > 0)
      attention.push({ tone: "neutral", title: "Ожидает выплаты", value: formatMessage("{0} сум", money(s.pending)), page: "finance" });
    if (transit.amount > 0)
      attention.push({ tone: "neutral", title: "Товары в пути", value: formatMessage("{0} шт. · {1} сум", money(transit.units), money(Math.round(transit.amount))), page: "finance" });
    const dropped = top.filter((x) => {
      const prevRev = before.filter((r) => x.skus.includes(r.sku) && r.status === "bought").reduce((a, r) => a + r.qty * r.price, 0);
      return prevRev > 0 && x.revenue < prevRev * 0.6;
    });
    if (dropped.length)
      attention.push({ tone: "warning", title: "Падение продаж хитов", value: formatMessage("Товаров со снижением продаж: {0}", money(dropped.length)), details: dropped.map(x => x.name), page: "analytics" });
    return { range, t, p, s, sp, trend, top, attention, pay7: sum(7), pay14: sum(14), estimate14: forecast.slice(0, 14).reduce((a, r) => a + r.estimated, 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, costs, shop, session.generatedAt, language]);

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
    return [...actions.map((a) => ({ ...a, details: a.details ?? a.items })), ...local].sort((a, b) => rank[a.tone] - rank[b.tone]);
  }, [actions, d.attention]);

  const store = usePublicStore();
  if (live && !session.hasData)
    return (
      <div className="ui-page ov-page">
        <Card as="section" className="page-heading">
          <div className="heading-row">
            <div>
              <Heading level={1}>{translate("Обзор")}</Heading>
              <p>{translate(SOURCE)}</p>
            </div>
            <div className="ov-inline">
              <DataStatus banner />
              <Button variant="ghost" onClick={() => goTo("stores")}>
                <KeyRound />{translate("Подключить API-ключ")}</Button>
            </div>
          </div>
          <SyncBanner />
        </Card>
        <PublicFrame store={store} title={translate("Магазин на Uzum")}>
          {(p) => <PublicOverview d={p} />}
        </PublicFrame>
      </div>
    );

  return (
    <div className="ui-page ov-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Обзор")}</Heading>
            <p>{translate(periodLabel(d.range))}</p>
          </div>
          <div className="ov-inline">
            <DataStatus banner />
          </div>
        </div>
        <SyncBanner />
      </Card>
      <Card className="ui-page-filters">
        <div className="toolbar">
          <Segments<"1" | "7" | "30" | "90"> label={translate("Период")} value={days} items={PERIODS} onChange={setDays} />
        </div>
      </Card>

      <section className="ui-metric-grid ov-metrics" aria-label={translate("Ключевые показатели")}>
        <MetricCard icon={<Wallet />} name={translate("Выручка")} value={compact(d.t.revenue)} unit={translate("сум")} note={translate("Выкупленные товары")} change={delta(d.t.revenue, d.p.revenue)} />
        <MetricCard icon={<ShoppingBag />} name={translate("Заказы")} value={money(d.t.orders)} note={translate(formatMessage("В пути: {0} шт.", money(d.t.transit)))} change={delta(d.t.orders, d.p.orders)} />
        <MetricCard icon={<PackageCheck />} name={translate("Продано")} value={money(d.t.units)} unit={translate("шт.")} note={translate(formatMessage("Возвраты: {0} шт.", money(d.t.returned)))} change={delta(d.t.units, d.p.units)} />
        <MetricCard icon={<ChartNoAxesCombined />} name={translate("Процент выкупа")} value={percent(d.t.buyout)} note={translate("От завершённых")} change={delta(d.t.buyout, d.p.buyout, true)} />
        {FEATURES.forecast && <>
        <MetricCard icon={<CalendarDays />} name={translate("Выплаты за 7 дней")} value={compact(d.pay7)} unit={translate("сум")} note={translate("Прогноз Uzum")} />
        <MetricCard icon={<CalendarDays />} name={translate("Выплаты за 14 дней")} value={compact(d.pay14)} unit={translate("сум")} note={translate(formatMessage("Из них оценка: {0} сум", compact(d.estimate14)))} />
        </>}
        <MetricCard
          name={translate("Оценка прибыли")}
          icon={<TrendingUp />}
          value={d.s.missing ? "—" : compact(d.s.profit)}
          unit={translate(d.s.missing ? "" : "сум")}
          note={translate(d.s.missing ? formatMessage("Нет себестоимости: {0} шт.", money(d.s.missing)) : formatMessage("Маржа {0}", percent(d.s.margin)))}
          change={d.s.missing || d.sp.missing ? undefined : delta(d.s.profit, d.sp.profit)}
        />
      </section>

      <div className="ui-card-grid ov-grid">
        <Card as="section" className="ov-card ov-trend">
          <div className="ov-card-head">
            <Heading level={2}>{translate("Выручка и заказы")}</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("analytics")}>{translate("Аналитика ")}<ArrowRight />
            </Button>
          </div>
          <BirlaChart variant="area-gradient" width="100%" height={300}>
            <AreaChart data={d.trend} margin={{ top: 8, right: 8, left: 8 }}>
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
                      <strong>{translate(b.from === b.to ? shortDate(b.from) : `${shortDate(b.from)} — ${shortDate(b.to)}`)}</strong>
                      <span>{translate("Выручка ")}<b>{translate(money(b.revenue))}{translate(" сум")}</b></span>
                      {b.prevRevenue !== null && (
                        <span>{translate("Прошлый период (")}{translate(b.prevLabel)}) <b>{translate(money(b.prevRevenue))}{translate(" сум")}</b>
                        </span>
                      )}
                      <span>{translate("Заказы ")}<b>{translate(money(b.orders))}</b></span>
                    </ChartTooltip>
                  );
                }}
              />
              <Legend />
              <Area yAxisId="r" dataKey="revenue" name={translate("Выручка")} type="monotone" stroke="var(--color-chart-1)" fill="var(--color-brand-soft)" strokeWidth={2} />
              <Area yAxisId="r" dataKey="prevRevenue" name={translate("Прошлый период")} type="monotone" stroke="var(--color-chart-previous)" strokeDasharray="5 4" dot={false} strokeWidth={2} />
              <Area yAxisId="o" dataKey="orders" name={translate("Заказы")} type="monotone" stroke="var(--color-chart-3)" dot={false} strokeWidth={2} />
            </AreaChart>
          </BirlaChart>
        </Card>

        <Card as="section" className="ov-card">
          <div className="ov-card-head">
            <Heading level={2}>{translate("Что сделать сегодня")}</Heading>
            {todo.length > 0 && <Badge tone={todo[0].tone}>{todo.length}</Badge>}
          </div>
          {todo.length === 0 ? (
            <p className="ov-muted">{translate("Всё в порядке")}</p>
          ) : (
            <AttentionList items={todo} />
          )}
        </Card>
      </div>

      <Card as="section" className="ov-card ov-products">
        <div className="ov-card-head">
          <div className="ov-table-heading">
            <Heading level={2}>{translate("Топ товаров")}</Heading>
            <p>{translate("Топ-10 по выручке")} · {translate(periodLabel(d.range))}</p>
          </div>
          <Button variant="ghost" className="ov-link" onClick={() => goTo("products")}>
            {translate("Все товары ")}<ArrowRight />
          </Button>
        </div>
        {d.top.length === 0 ? <p className="ov-muted">{translate("Нет продаж")}</p> : (
          <div className="table-wrap" role="region" aria-label={translate("Топ товаров")} tabIndex={0}>
            <table className="ov-table ov-products-table">
              <colgroup><col className="ov-col-rank" /><col /><col className="ov-col-units" /><col className="ov-col-revenue" /><col className="ov-col-share" /></colgroup>
              <thead>
                <tr>
                  <th scope="col" className="ov-rank-cell">{translate("Место")}</th>
                  <th scope="col">{translate("Товар")}</th>
                  <th scope="col" className="ov-number">{translate("Продано, шт.")}</th>
                  <th scope="col" className="ov-number">{translate("Выручка, сум")}</th>
                  <th scope="col" className="ov-number" title={translate("Доля от общей выручки магазина")}>{translate("Доля выручки")}</th>
                </tr>
              </thead>
              <tbody>
                {d.top.map((x, index) => (
                  <Fragment key={x.key}>
                    <tr className={x.variants.length > 1 ? "ov-book-row" : undefined}>
                      <td className="ov-rank-cell"><span className="sr-only">{index + 1}</span><ProductRankIcon rank={index + 1} /></td>
                      <th scope="row">
                        <div className="ov-name">
                          <span>{x.name}</span>
                          {x.variants.length > 1 ? (
                            <small>{formatMessage("{0} варианта", x.variants.length)}</small>
                          ) : (
                            <small>{x.variants[0].name && <>{x.variants[0].name} · </>}<span className="ui-sku">SKU {x.variants[0].code}</span></small>
                          )}
                        </div>
                      </th>
                      <td className="ov-number">{money(x.units)}</td>
                      <td className="ov-number ov-revenue">{money(x.revenue)}</td>
                      <td className="ov-number"><div className="ov-share"><span>{percent(x.share * 100)}</span><div className="ov-bar" aria-hidden="true"><i style={{ width: `${x.share * 100}%` }} /></div></div></td>
                    </tr>
                    {x.variants.length > 1 && x.variants.map((v) => (
                      <tr key={v.sku} className="ov-variant-row">
                        <td className="ov-rank-cell" />
                        <th scope="row"><div className="ov-name"><span>{v.name || translate("Без названия")}</span><small><span className="ui-sku">SKU {v.code}</span></small></div></th>
                        <td className="ov-number">{money(v.units)}</td>
                        <td className="ov-number">{money(v.revenue)}</td>
                        <td className="ov-number">{percent(v.share * 100)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <section className="ov-shortcuts" aria-label={translate("Разделы")}>
        {(
          [
            ["finance", "Финансы", Wallet, "Продажи, комиссии и оплата услуг"],
            ["buyouts", "Выкупы и прибыль", ShoppingBag, formatMessage("Выкуп {0}", percent(d.t.buyout))],
            ["products", "Товары", Package, `${money(d.top.length ? VARIANTS.length : 0)} SKU`],
            ["analytics", "Аналитика", ChartNoAxesCombined, formatMessage("{0} заказов", money(d.t.orders))],
            ["competitors", "Конкуренты", Swords, "Анализ рынка"],
            ["fbs", "FBS/DBS заказы", Truck, "Сборка и отгрузка"],
            ["returns", "Возвраты", Undo2, formatMessage("{0} шт. за период", money(d.t.returned))],
            ["warehouse", "ВГХ и хранение", PackageCheck, "Габариты и платное хранение"],
            ["calculator", "Калькулятор", Calculator, "Юнит-экономика"],
            ["market", "Рынок Uzum", Layers, "Категории и магазины"],
          ] as const
        ).filter(([page]) => isPageEnabled(page)).map(([page, title, Icon, note]) => (
          <Button key={page} variant="ghost" className="ov-shortcut" onClick={() => goTo(page)}>
            <Icon />
            <span>
              <b>{translate(title)}</b>
              <small>{translate(note)}</small>
            </span>
            <ArrowRight />
          </Button>
        ))}
      </section>

      <PublicFrame store={store} title={translate("Магазин на Uzum")}>
        {(p) => <PublicOverview d={p} />}
      </PublicFrame>
    </div>
  );
}

type PubAttention = { tone: "danger" | "warning" | "neutral"; title: string; value: string; page: Page };
const shortName = (t: string, n = 30) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

/** Overview of the seller's public Uzum profile: estimates, top products, attention list. */
function PublicOverview({ d }: { d: PublicStore }) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => pubRows(d), [d]);
  const r = d.shop.revenue;
  const t = d.totals;
  const top = rows.slice(0, 10);
  const chart = rows.slice(0, 10).map((p) => ({ ...p, name: shortName(p.title, 24) }));
  const history = d.history.filter((h) => h.orders != null).map((h) => ({ ...h, label: obsDate(h.observed_at) }));
  const low = rows.filter((p) => p.days_of_stock != null && p.stock && p.days_of_stock < 14);
  const out = rows.filter((p) => p.stock === 0);
  const zero = rows.filter((p) => !p.reviews);
  const deep = rows.filter((p) => p.discount >= 0.4);
  const attention: PubAttention[] = [];
  if (out.length) attention.push({ tone: "danger", title: "Нет в наличии", value: formatMessage("{0} товаров · {1}", money(out.length), out.slice(0, 2).map((p) => shortName(p.title, 24)).join(", ")), page: "analytics" });
  if (low.length) attention.push({ tone: "danger", title: "Заканчивается запас", value: formatMessage("{0} товаров < 14 дн. · {1}", money(low.length), shortName(low[0].title, 24)), page: "analytics" });
  if (zero.length) attention.push({ tone: "warning", title: "Без отзывов", value: formatMessage("{0} из {1} товаров", money(zero.length), money(rows.length)), page: "products" });
  if (deep.length) attention.push({ tone: "warning", title: "Скидка от 40%", value: formatMessage("{0} товаров", money(deep.length)), page: "analytics" });
  if (d.shop.rating != null && d.shop.rating < 4.5) attention.push({ tone: "warning", title: "Рейтинг ниже 4,5", value: rating(d.shop.rating), page: "competitors" });
  const toggle = (e: { dataKey?: unknown }) => setHidden((h) => ({ ...h, [String(e.dataKey)]: !h[String(e.dataKey)] }));

  return (
    <>
      <section className="ui-metric-grid ov-metrics" aria-label={translate("Магазин на Uzum")}>
        <MetricCard icon={<Wallet />} name={translate("Выручка в месяц")} value={r.monthly_revenue == null ? "—" : compact(r.monthly_revenue)} unit={translate(r.monthly_revenue == null ? "" : "сум")} note={translate(basisNote(r.basis))} />
        <MetricCard icon={<ShoppingBag />} name={translate("Заказов в месяц")} value={r.monthly_orders == null ? "—" : money(Math.round(r.monthly_orders))} note={translate(basisNote(r.basis))} />
        <MetricCard icon={<ShoppingBag />} name={translate("Заказов всего")} value={d.shop.orders == null ? "—" : money(d.shop.orders)} note={translate("Счётчик Uzum")} />
        <MetricCard icon={<Star />} name={translate("Рейтинг")} value={rating(d.shop.rating)} note={translate(formatMessage("Отзывы: {0}", d.shop.reviews == null ? "—" : money(d.shop.reviews)))} />
        <MetricCard icon={<Blocks />} name={translate("Товары")} value={money(t.products_observed)} note={translate(t.products_total ? formatMessage("Всего на витрине: {0}", money(t.products_total)) : "На витрине")} />
        <MetricCard icon={<Package />} name={translate("Остаток")} value={t.stock_units == null ? "—" : money(t.stock_units)} unit={translate(t.stock_units == null ? "" : "шт.")} note={translate(formatMessage("Нет в наличии: {0}", money(t.out_of_stock)))} />
        <MetricCard icon={<Layers />} name={translate("Стоимость остатка")} value={t.stock_value == null ? "—" : compact(t.stock_value)} unit={translate(t.stock_value == null ? "" : "сум")} note={translate("По текущим ценам")} />
        <MetricCard icon={<Tag />} name={translate("Средняя скидка")} value={percent(Math.round(t.avg_discount * 1000) / 10)} note={translate(formatMessage("Со скидкой: {0}", percent(Math.round(t.discount_share * 1000) / 10)))} />
      </section>

      <div className="ui-card-grid ov-grid">
        <Card as="section" className="ov-card ov-trend">
          <div className="ov-card-head">
            <Heading level={2}>{translate(history.length >= 2 ? "Заказы магазина" : "Выручка по товарам · оценка")}</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("analytics")}>{translate("Аналитика ")}<ArrowRight />
            </Button>
          </div>
          {history.length >= 2 ? (
            <BirlaChart variant="area-gradient" width="100%" height={300}>
              <AreaChart data={history} margin={{ top: 8, right: 8, left: 8 }}>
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
                        <strong>{translate(h.label)}</strong>
                        <span>{translate("Заказы всего ")}<b>{translate(money(h.orders ?? 0))}</b></span>
                        <span>{translate("Отзывы ")}<b>{translate(h.reviews == null ? "—" : money(h.reviews))}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend onClick={toggle} wrapperStyle={{ cursor: "pointer" }} />
                <Area yAxisId="o" dataKey="orders" name={translate("Заказы")} type="monotone" stroke="var(--color-chart-1)" fill="var(--color-brand-soft)" strokeWidth={2} hide={hidden.orders} />
                <Area yAxisId="r" dataKey="reviews" name={translate("Отзывы")} type="monotone" stroke="var(--color-chart-3)" dot={false} strokeWidth={2} hide={hidden.reviews} connectNulls />
              </AreaChart>
            </BirlaChart>
          ) : chart.length === 0 ? (
            <p className="ov-muted">{translate("Нет данных")}</p>
          ) : (
            <BirlaChart variant="bar-horizontal" width="100%" height={Math.max(240, chart.length * 30)}
              emptyMessage={translate("Нет данных о выручке товаров. Оценку пока нельзя построить.")}>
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
                        <strong>{translate(shortName(p.title, 48))}</strong>
                        <span>{translate("Выручка/мес ")}<b>{translate(sumOrDash(p.est_monthly_revenue))}</b>{translate(" · оценка")}</span>
                        <span>{translate("Заказов/мес ")}<b>{translate(p.est_monthly_orders == null ? "—" : money(Math.round(p.est_monthly_orders)))}</b></span>
                        <span>{translate("Цена ")}<b>{p.price == null ? "—" : formatMessage("{0} сум", money(p.price))}</b></span>
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend onClick={toggle} wrapperStyle={{ cursor: "pointer" }} />
                <Bar dataKey="est_monthly_revenue" name={translate("Выручка/мес, оценка")} fill="var(--color-chart-1)" radius={[0, 6, 6, 0]} maxBarSize={20} hide={hidden.est_monthly_revenue} />
              </BarChart>
            </BirlaChart>
          )}
        </Card>

        <Card as="section" className="ov-card">
          <Heading level={2}>{translate("Требует внимания")}</Heading>
          {attention.length === 0 ? (
            <p className="ov-muted">{translate("Всё в порядке")}</p>
          ) : (
            <AttentionList items={attention} />
          )}
        </Card>
      </div>

      <div className="ui-page">
        <Card as="section" className="ov-card">
          <div className="ov-card-head">
            <Heading level={2}>{translate("Топ товаров · оценка")}</Heading>
            <Button variant="ghost" className="ov-link" onClick={() => goTo("analytics")}>{translate("Все товары ")}<ArrowRight />
            </Button>
          </div>
          <div className="table-wrap">
            <table className="ov-table ov-products-table">
              <thead>
                <tr>
                  <th scope="col">{translate("Товар")}</th>
                  <th scope="col" className="ov-number">{translate("Цена, сум")}</th>
                  <th scope="col" className="ov-number">{translate("Рейтинг")}</th>
                  <th scope="col" className="ov-number">{translate("Выручка/мес (оценка), сум")}</th>
                  <th scope="col" className="ov-number">{translate("Запас")}</th>
                </tr>
              </thead>
              <tbody>
                {top.map((p, index) => (
                  <tr key={p.id}>
                    <td>
                      <div className="ov-ranked-name">
                      <ProductRankIcon rank={index + 1} />
                      <div className="ov-name">
                        <span title={translate(p.title)}>{p.title}</span>
                        <small>
                          {translate(p.reviews == null ? "—" : money(p.reviews))}{translate(" отзывов · ")}{translate(p.orders_counter == null ? "—" : money(p.orders_counter))}{translate(" заказов")}</small>
                      </div>
                      </div>
                    </td>
                    <td className="ov-number">{translate(p.price == null ? "—" : money(p.price))}</td>
                    <td className="ov-number">{translate(rating(p.rating))}</td>
                    <td className="ov-number ov-revenue">{translate(p.est_monthly_revenue == null ? "—" : money(p.est_monthly_revenue))}</td>
                    <td className="ov-number">
                      {translate(p.days_of_stock == null ? (p.stock === 0 ? <Badge tone="danger">{translate("Нет")}</Badge> : "—") : <Badge tone={p.days_of_stock < 14 ? "danger" : p.days_of_stock < 30 ? "warning" : "neutral"}>{translate(daysLabel(p.days_of_stock))}</Badge>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
