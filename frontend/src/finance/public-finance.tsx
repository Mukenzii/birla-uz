import { BirlaChart, Tooltip } from "./ui/charts";
import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { compact as compactNumber } from "./buyouts-data";
import { t as translate } from "./i18n";
// Finance / Buyouts without a seller API key: public Uzum estimates for the seller's store.
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { Calculator, ExternalLink, Layers, ShoppingBag, Star, Wallet } from "@/icons";
import { MetricCard } from "./ui/metric-card";
import { Badge, Card, ChartTooltip, Heading } from "./ui/primitives";
import { ConnectPanel, SyncBanner } from "./session";
import { PublicStoreStatus, StorePicker, usePublicStore, type PublicStore } from "./public-store";
import "./public-finance.css";

const nf = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
const mln = (v: number | null | undefined) =>
  v == null ? "—" : Math.abs(v) >= 1e6 ? compactNumber(v) : num(v);
const unit = (v: number | null | undefined) => (v == null ? "" : "сум");
const pct = (v: number | null | undefined) => (v == null ? "—" : Math.round(v * 100) + "%");

export default function PublicFinance({ page }: { page: "finance" | "buyouts" }) {
  const store = usePublicStore();
  const title = page === "finance" ? "Финансы" : "Выкупы и прибыль";
  return (
    <div className="pubfin">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate(title)}</Heading>
            <p>{translate(store.state.kind === "ok" ? store.state.data.shop.title + " · публичные данные Uzum" : "Публичные данные Uzum")}</p>
          </div>
          <div className="pubfin-badges">
            <Badge tone="warning">{translate("Оценка")}</Badge>
            <PublicStoreStatus state={store.state} />
          </div>
        </div>
        <SyncBanner />
        {(store.state.kind === "none" || store.state.kind === "error") && <StorePicker onPick={store.setSlug} />}
      </Card>
      {store.state.kind === "ok" && <Report data={store.state.data} page={page} />}
      <Card as="section" className="pubfin-connect">
        <Heading level={2}>{translate("Точные выплаты, выкупы и комиссии")}</Heading>
        <ConnectPanel />
      </Card>
    </div>
  );
}

function Report({ data, page }: { data: PublicStore; page: "finance" | "buyouts" }) {
  const { shop, totals, products, categories } = data;
  const r = shop.revenue;
  const top = products.filter((p) => p.est_monthly_revenue).slice(0, 10);
  const bars = top.map((p) => ({ name: p.title.length > 34 ? p.title.slice(0, 33) + "…" : p.title, full: p.title, value: p.est_monthly_revenue! }));
  return (
    <>
      <section className="pubfin-metrics" aria-label={translate("Показатели магазина")}>
        <MetricCard icon={<Wallet />} name={translate("Выручка в месяц")} value={mln(r.monthly_revenue)} unit={translate(unit(r.monthly_revenue))} note={translate(r.basis === "growth" ? "Оценка по росту заказов" : "Оценка · среднее с регистрации")} />
        <MetricCard icon={<ShoppingBag />} name={translate("Заказов в месяц")} value={num(r.monthly_orders)} note={translate(formatMessage("Всего заказов: {0}", num(shop.orders)))} />
        <MetricCard icon={<Calculator />} name={translate("Средний чек")} value={num(r.avg_price)} unit={translate("сум")} note={translate(formatMessage("Скидка в среднем {0}", pct(totals.avg_discount)))} />
        {page === "finance" ? (
          <MetricCard icon={<Layers />} name={translate("Товар на складе")} value={mln(totals.stock_value)} unit={translate(unit(totals.stock_value))} note={translate(formatMessage("{0} шт. · {1} товаров", num(totals.stock_units), totals.with_stock_data))} />
        ) : (
          <MetricCard icon={<Star />} name={translate("Рейтинг магазина")} value={shop.rating != null ? String(shop.rating) : "—"} note={translate(formatMessage("{0} отзывов", num(shop.reviews)))} />
        )}
      </section>
      <div className="pubfin-grid">
        <Card as="section">
          <Heading level={2}>{translate("Выручка по товарам в месяц, оценка")}</Heading>
          <BirlaChart variant="bar-horizontal" width="100%" height={Math.max(240, bars.length * 32)}>
            <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 24 }}>
              <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis type="number" tickFormatter={(v) => mln(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={220} tick={{ fill: "var(--color-ink)" }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "var(--color-surface-hover)" }}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <ChartTooltip>
                      <strong>{translate((payload[0].payload as { full: string }).full)}</strong>
                      <span>
                        <b>{translate(num(payload[0].value as number))}{translate(" сум")}</b>{translate(" в месяц")}</span>
                    </ChartTooltip>
                  ) : null
                }
              />
              <Bar dataKey="value" radius={[0, 8, 8, 0]} barSize={16}>
                {bars.map((b, i) => (
                  <Cell key={b.full} fill={i === 0 ? "var(--color-chart-1)" : "var(--color-chart-2)"} />
                ))}
              </Bar>
            </BarChart>
          </BirlaChart>
        </Card>
        <Card as="section">
          <Heading level={2}>{translate("По категориям")}</Heading>
          <div className="table-wrap">
            <table className="pubfin-table">
              <thead>
                <tr>
                  <th>{translate("Категория")}</th>
                  <th>{translate("Товаров")}</th>
                  <th>{translate("Выручка/мес")}</th>
                  <th>{translate("На складе")}</th>
                  <th>{translate("Сумма склада")}</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.title}>
                    <td>{translate(c.title)}</td>
                    <td>{c.products}</td>
                    <td>{translate(num(c.monthly_revenue))}</td>
                    <td>{translate(num(c.stock))}</td>
                    <td>{translate(num(c.stock_value))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <Card as="section">
        <div className="pubfin-head">
          <Heading level={2}>{translate("Товары")}</Heading>
          <a className="pubfin-link" href={shop.url} target="_blank" rel="noreferrer">{translate("Магазин на Uzum ")}<ExternalLink />
          </a>
        </div>
        <div className="table-wrap">
          <table className="pubfin-table">
            <thead>
              <tr>
                <th>{translate("Товар")}</th>
                <th>{translate("Цена")}</th>
                <th>{translate("Без скидки")}</th>
                <th>{translate("Заказов всего")}</th>
                <th>{translate("Заказов/мес")}</th>
                <th>{translate("Выручка/мес")}</th>
                <th>{translate("Остаток")}</th>
                <th>{translate("Хватит, дн.")}</th>
                <th>{translate("Отзывы")}</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="pubfin-product-cell">
                    <div className="pubfin-product">
                      {p.photo && <img src={p.photo} alt="" loading="lazy" />}
                      <a className="pubfin-link" href={`https://uzum.uz/uz/product/item-${p.id}`} target="_blank" rel="noreferrer">
                        {translate(p.title)}
                      </a>
                    </div>
                  </td>
                  <td>{translate(num(p.price))}</td>
                  <td>{translate(num(p.full_price))}</td>
                  <td>{translate(p.orders_counter != null ? num(p.orders_counter) + "+" : "—")}</td>
                  <td>{translate(num(p.est_monthly_orders))}</td>
                  <td>{translate(num(p.est_monthly_revenue))}</td>
                  <td>{translate(num(p.stock))}</td>
                  <td>{translate(p.days_of_stock != null ? num(p.days_of_stock) : "—")}</td>
                  <td>{translate(num(p.reviews))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="pubfin-note">{translate("Изучено товаров: ")}{totals.products_observed}{translate(" из ")}{translate(num(totals.products_total))}{translate(" · обновлено ")}{translate(data.generated_at.slice(0, 16).replace("T", " "))}
        </p>
      </Card>
    </>
  );
}
