// Finance / Buyouts without a seller API key: public Uzum estimates for the seller's store.
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ExternalLink } from "@/icons";
import { MetricCard } from "./ui/metric-card";
import { Badge, Card, ChartTooltip, Heading } from "./ui/primitives";
import { ConnectPanel } from "./session";
import { PublicStoreStatus, StorePicker, usePublicStore, type PublicStore } from "./public-store";
import "./public-finance.css";

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
const mln = (v: number | null | undefined) =>
  v == null ? "—" : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(".", ",") : num(v);
const unit = (v: number | null | undefined) => (v != null && Math.abs(v) >= 1e6 ? "млн сум" : "сум");
const pct = (v: number | null | undefined) => (v == null ? "—" : Math.round(v * 100) + "%");

export default function PublicFinance({ page }: { page: "finance" | "buyouts" }) {
  const store = usePublicStore();
  const title = page === "finance" ? "Финансы" : "Выкупы и прибыль";
  return (
    <div className="pubfin">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{title}</Heading>
            <p>{store.state.kind === "ok" ? store.state.data.shop.title + " · публичные данные Uzum" : "Публичные данные Uzum"}</p>
          </div>
          <div className="pubfin-badges">
            <Badge tone="warning">Оценка</Badge>
            <PublicStoreStatus state={store.state} />
          </div>
        </div>
        {(store.state.kind === "none" || store.state.kind === "error") && <StorePicker onPick={store.setSlug} />}
      </Card>
      {store.state.kind === "ok" && <Report data={store.state.data} page={page} />}
      <Card as="section" className="pubfin-connect">
        <Heading level={2}>Точные выплаты, выкупы и комиссии</Heading>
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
      <section className="pubfin-metrics" aria-label="Показатели магазина">
        <MetricCard name="Выручка в месяц" value={mln(r.monthly_revenue)} unit={unit(r.monthly_revenue)} note={r.basis === "growth" ? "Оценка по росту заказов" : "Оценка · среднее с регистрации"} />
        <MetricCard name="Заказов в месяц" value={num(r.monthly_orders)} note={`Всего заказов: ${num(shop.orders)}`} />
        <MetricCard name="Средний чек" value={num(r.avg_price)} unit="сум" note={`Скидка в среднем ${pct(totals.avg_discount)}`} />
        {page === "finance" ? (
          <MetricCard name="Товар на складе" value={mln(totals.stock_value)} unit={unit(totals.stock_value)} note={`${num(totals.stock_units)} шт. · ${totals.with_stock_data} товаров`} />
        ) : (
          <MetricCard name="Рейтинг магазина" value={shop.rating != null ? String(shop.rating) : "—"} note={`${num(shop.reviews)} отзывов`} />
        )}
      </section>
      <div className="pubfin-grid">
        <Card as="section">
          <Heading level={2}>Выручка по товарам в месяц, оценка</Heading>
          <ResponsiveContainer width="100%" height={Math.max(240, bars.length * 32)}>
            <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 24 }}>
              <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis type="number" tickFormatter={(v) => mln(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={220} tick={{ fill: "var(--color-ink)" }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "var(--color-surface-hover)" }}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <ChartTooltip>
                      <strong>{(payload[0].payload as { full: string }).full}</strong>
                      <span>
                        <b>{num(payload[0].value as number)} сум</b> в месяц
                      </span>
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
          </ResponsiveContainer>
        </Card>
        <Card as="section">
          <Heading level={2}>По категориям</Heading>
          <div className="table-wrap">
            <table className="pubfin-table">
              <thead>
                <tr>
                  <th>Категория</th>
                  <th>Товаров</th>
                  <th>Выручка/мес</th>
                  <th>На складе</th>
                  <th>Сумма склада</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.title}>
                    <td>{c.title}</td>
                    <td>{c.products}</td>
                    <td>{num(c.monthly_revenue)}</td>
                    <td>{num(c.stock)}</td>
                    <td>{num(c.stock_value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <Card as="section">
        <div className="pubfin-head">
          <Heading level={2}>Товары</Heading>
          <a className="pubfin-link" href={shop.url} target="_blank" rel="noreferrer">
            Магазин на Uzum <ExternalLink />
          </a>
        </div>
        <div className="table-wrap">
          <table className="pubfin-table">
            <thead>
              <tr>
                <th>Товар</th>
                <th>Цена</th>
                <th>Без скидки</th>
                <th>Заказов всего</th>
                <th>Заказов/мес</th>
                <th>Выручка/мес</th>
                <th>Остаток</th>
                <th>Хватит, дн.</th>
                <th>Отзывы</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="pubfin-product-cell">
                    <div className="pubfin-product">
                      {p.photo && <img src={p.photo} alt="" loading="lazy" />}
                      <a className="pubfin-link" href={`https://uzum.uz/uz/product/item-${p.id}`} target="_blank" rel="noreferrer">
                        {p.title}
                      </a>
                    </div>
                  </td>
                  <td>{num(p.price)}</td>
                  <td>{num(p.full_price)}</td>
                  <td>{p.orders_counter != null ? num(p.orders_counter) + "+" : "—"}</td>
                  <td>{num(p.est_monthly_orders)}</td>
                  <td>{num(p.est_monthly_revenue)}</td>
                  <td>{num(p.stock)}</td>
                  <td>{p.days_of_stock != null ? num(p.days_of_stock) : "—"}</td>
                  <td>{num(p.reviews)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="pubfin-note">
          Изучено товаров: {totals.products_observed} из {num(totals.products_total)} · обновлено {data.generated_at.slice(0, 16).replace("T", " ")}
        </p>
      </Card>
    </>
  );
}
