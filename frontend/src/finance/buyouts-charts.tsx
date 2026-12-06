import { MetricCard } from "./ui/metric-card";
import { Card, ChartTooltip } from "./ui/primitives";
import { Button, Heading } from "./ui/primitives";
import { useState } from "react";
import {
  Area,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { ArrowDown, ArrowUp, Info } from "lucide-react";
import { money, shortDate } from "./data";
import {
  chartBuckets,
  compact,
  delta,
  percent,
  type Query,
  type Costs,
  type Totals,
} from "./buyouts-data";
import { Segments } from "./buyouts-controls";

export function Metrics({
  totals: t,
  previous: p,
  compare,
}: {
  totals: Totals;
  previous: Totals;
  compare: boolean;
}) {
  const metrics = [
    {
      name: "Выручка",
      value: compact(t.revenue),
      unit: "сум",
      note: "Только выкупленные товары",
      change: delta(t.revenue, p.revenue),
    },
    {
      name: "Выкуплено",
      value: money(t.units),
      unit: "шт.",
      note: `${money(t.orders)} заказов`,
      change: delta(t.units, p.units),
    },
    {
      name: "Процент выкупа",
      value: percent(t.buyout),
      unit: "",
      note: "От завершённых товаров",
      change: delta(t.buyout, p.buyout, true),
    },
    {
      name: "Себестоимость",
      value: t.missing ? "—" : compact(t.cost),
      unit: t.missing ? "" : "сум",
      note: t.missing
        ? `Не заполнена: ${t.missing} шт.`
        : "Стоимость выкупленных товаров",
      change:
        t.missing || p.missing ? "Недостаточно данных" : delta(t.cost, p.cost),
    },
    {
      name: "Чистая прибыль",
      value: t.missing ? "—" : compact(t.profit),
      unit: t.missing ? "" : "сум",
      note: t.missing
        ? "Укажите всю себестоимость"
        : "После удержаний и налога",
      change:
        t.missing || p.missing
          ? "Недостаточно данных"
          : delta(t.profit, p.profit),
    },
    {
      name: "Маржа",
      value: t.missing ? "—" : percent(t.margin),
      unit: "",
      note: "Прибыль / выручка",
      change:
        t.missing || p.missing
          ? "Недостаточно данных"
          : delta(t.margin, p.margin, true),
    },
  ];
  return (
    <section className="buy-metrics" aria-label="Основные показатели">
      {metrics.map((m) => (
        <MetricCard
          key={m.name}
          name={m.name}
          value={m.value}
          unit={m.unit}
          note={m.note}
          change={compare ? m.change : undefined}
        />
      ))}
    </section>
  );
}
export function Trend({
  query,
  costs,
  compare,
}: {
  query: Query;
  costs: Costs;
  compare: boolean;
}) {
  const [metric, setMetric] = useState<
      "revenue" | "profit" | "margin" | "units"
    >("revenue"),
    [step, setStep] = useState<"days" | "weeks">("days");
  const data = chartBuckets(query, costs, step === "weeks", metric);
  const labels = {
    revenue: "Выручка",
    profit: "Прибыль",
    margin: "Маржа",
    units: "Выкуплено",
  };
  const format = (n: number) =>
    metric === "margin"
      ? percent(n)
      : metric === "units"
        ? money(n) + " шт."
        : money(n) + " сум";
  const hasGaps = data.some(
    (d) => d.current === null || (compare && d.previous === null),
  );
  return (
    <Card as="section" className="buy-trend">
      <div className="buy-section-head">
        <div>
          <Heading level={2}>Динамика выкупов и прибыли</Heading>
          <p>Как меняется результат в выбранном периоде</p>
        </div>
        <Segments<"days" | "weeks">
          label="Шаг графика"
          value={step}
          onChange={setStep}
          items={[
            ["days", "По дням"],
            ["weeks", "По неделям"],
          ]}
        />
      </div>
      <div className="buy-chart-toolbar">
        <Segments<"revenue" | "profit" | "margin" | "units">
          label="Показатель графика"
          value={metric}
          onChange={setMetric}
          items={[
            ["revenue", "Выручка"],
            ["profit", "Прибыль"],
            ["margin", "Маржа"],
            ["units", "Выкуплено"],
          ]}
        />
        <div className="buy-legend">
          <span>
            <i />
            Текущий период
          </span>
          {compare && (
            <span>
              <i className="previous" />
              Предыдущий период
            </span>
          )}
        </div>
      </div>
      <div className="buy-chart" aria-label={`График: ${labels[metric]}`}>
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 1000, height: 270 }}
        >
          <ComposedChart
            data={data}
            accessibilityLayer
            margin={{ top: 16, right: 12, left: 0, bottom: 8 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--border)"
              strokeDasharray="4 6"
            />
            <XAxis
              dataKey="date"
              tickFormatter={shortDate}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: "var(--text-caption)", fill: "var(--muted)" }}
              minTickGap={32}
            />
            <YAxis
              tickFormatter={(v) =>
                metric === "margin" ? percent(v) : compact(v)
              }
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: "var(--text-caption)", fill: "var(--muted)" }}
              width={66}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload;
                return (
                  <ChartTooltip>
                    <b>
                      {shortDate(d.date)}
                      {step === "weeks" ? ` — ${shortDate(d.until)}` : ""}
                    </b>
                    <span>
                      {labels[metric]}:{" "}
                      <strong>
                        {d.current === null
                          ? "Нет себестоимости"
                          : format(d.current)}
                      </strong>
                    </span>
                    {compare && (
                      <span>
                        Предыдущий:{" "}
                        <strong>
                          {d.previous === null
                            ? "Нет себестоимости"
                            : format(d.previous)}
                        </strong>
                      </span>
                    )}
                  </ChartTooltip>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="current"
              name="Текущий период"
              stroke="var(--brand)"
              fill="var(--brand-soft)"
              strokeWidth={2.5}
              isAnimationActive={false}
              connectNulls={false}
            />
            {compare && (
              <Line
                type="monotone"
                dataKey="previous"
                name="Предыдущий период"
                stroke="var(--color-chart-previous)"
                strokeWidth={1.5}
                strokeDasharray="5 5"
                dot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {hasGaps && (
        <p className="buy-muted">
          <Info size={14} /> Разрывы означают отсутствие себестоимости или
          выручки для расчёта маржи.
        </p>
      )}
      <details className="buy-chart-data">
        <summary>Значения в таблице</summary>
        <div className="buy-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Период</th>
                <th>{labels[metric]}</th>
                {compare && <th>Предыдущий период</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date}>
                  <td>
                    {shortDate(d.date)}
                    {step === "weeks" ? ` — ${shortDate(d.until)}` : ""}
                  </td>
                  <td>{d.current === null ? "—" : format(d.current)}</td>
                  {compare && (
                    <td>{d.previous === null ? "—" : format(d.previous)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
export function MoneyFlow({ totals: t }: { totals: Totals }) {
  const expenses = [
    { name: "Себестоимость", value: t.cost },
    { name: "Комиссия Uzum", value: t.commission },
    { name: "Логистика", value: t.logistics },
    { name: "Продвижение", value: t.promotion },
    { name: "Хранение", value: t.storage },
    { name: "Прочие удержания", value: t.other },
    { name: "Налог", value: t.tax },
  ];
  const colors = [
    "var(--color-brand)",
    "var(--color-chart-2)",
    "var(--color-chart-3)",
    "var(--color-chart-4)",
    "var(--color-chart-5)",
    "var(--color-chart-6)",
    "var(--color-chart-7)",
  ];
  const total = expenses.reduce((a, r) => a + r.value, 0);
  return (
    <div className="buy-two-col">
      <Card as="section" className="">
        <div className="buy-section-head">
          <div>
            <Heading level={2}>От выручки к прибыли</Heading>
            <p>Что остаётся после всех расходов</p>
          </div>
        </div>
        <div className="buy-flow">
          <div>
            <span>Выручка по выкупам</span>
            <strong>{money(t.revenue)} сум</strong>
          </div>
          <div>
            <span>
              Удержания Uzum<small>Комиссия, логистика и услуги</small>
            </span>
            <span>−{money(t.withholding)}</span>
          </div>
          <div className="buy-flow-subtotal">
            <span>Выплата на счёт</span>
            <strong>{money(t.payout)}</strong>
          </div>
          <div>
            <span>Себестоимость</span>
            <span>
              {t.missing ? "Не заполнена полностью" : "−" + money(t.cost)}
            </span>
          </div>
          <div>
            <span>
              Налог<small>Демонстрационная ставка 1%</small>
            </span>
            <span>−{money(t.tax)}</span>
          </div>
          <div className="buy-flow-total">
            <span>Чистая прибыль</span>
            <strong>{t.missing ? "—" : money(t.profit) + " сум"}</strong>
          </div>
        </div>
        <p className="buy-note">
          Выплата — ещё не прибыль. Себестоимость и налог учитываются отдельно.
        </p>
      </Card>
      <Card as="section" className="">
        <div className="buy-section-head">
          <div>
            <Heading level={2}>Структура расходов</Heading>
            <p>
              {t.missing
                ? "Неполный расчёт: не вся себестоимость заполнена"
                : `${percent(t.revenue ? (total / t.revenue) * 100 : null)} от выручки`}
            </p>
          </div>
        </div>
        <div className="buy-expenses-layout">
          <div className="buy-donut" aria-label="Структура расходов">
            <ResponsiveContainer
              width="100%"
              height="100%"
              minWidth={0}
              initialDimension={{ width: 180, height: 180 }}
            >
              <PieChart>
                <Pie
                  data={expenses.filter((e) => e.value > 0)}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="70%"
                  outerRadius="92%"
                  stroke="var(--color-surface)"
                  strokeWidth={3}
                  isAnimationActive={false}
                >
                  {expenses
                    .filter((e) => e.value > 0)
                    .map((e) => (
                      <Cell key={e.name} fill={colors[expenses.indexOf(e)]} />
                    ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <ChartTooltip>
                        <b>{payload[0].name}</b>
                        <strong>{money(Number(payload[0].value))} сум</strong>
                      </ChartTooltip>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="buy-donut-label">
              <strong>{compact(total)}</strong>
              <span>{total ? "сум расходов" : "Нет расходов"}</span>
            </div>
          </div>
          <ul className="buy-expense-legend">
            {expenses.map((e, i) => (
              <li key={e.name}>
                <span>
                  <i style={{ background: colors[i] }} />
                  {e.name}
                </span>
                <b aria-label={`${money(e.value)} сум`}>{compact(e.value)}</b>
              </li>
            ))}
          </ul>
        </div>
      </Card>
    </div>
  );
}
