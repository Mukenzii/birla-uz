import { BirlaChart, Tooltip } from "./ui/charts";
import { formatMessage } from "./i18n";
import { t as translate } from "./i18n";
import { MetricCard } from "./ui/metric-card";
import { Card, ChartTooltip } from "./ui/primitives";
import { Button, Heading } from "./ui/primitives";
import { useState } from "react";
import {
  Area,
  AreaChart,
    XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { Activity, ArrowDown, ArrowUp, ChartNoAxesCombined, Info, Package, PackageCheck, TrendingUp, Wallet } from "@/icons";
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
      icon: <Wallet />,
      value: compact(t.revenue),
      unit: "сум",
      note: "Только выкупленные товары",
      change: delta(t.revenue, p.revenue),
    },
    {
      name: "Выкуплено",
      icon: <PackageCheck />,
      value: money(t.units),
      unit: "шт.",
      note: formatMessage("{0} заказов", money(t.orders)),
      change: delta(t.units, p.units),
    },
    {
      name: "Процент выкупа",
      icon: <ChartNoAxesCombined />,
      value: percent(t.buyout),
      unit: "",
      note: "От завершённых товаров",
      change: delta(t.buyout, p.buyout, true),
    },
    {
      name: "Себестоимость",
      icon: <Package />,
      value: t.missing ? "—" : compact(t.cost),
      unit: t.missing ? "" : "сум",
      note: t.missing
        ? formatMessage("Не заполнена: {0} шт.", t.missing)
        : "Стоимость выкупленных товаров",
      change:
        t.missing || p.missing ? "Недостаточно данных" : delta(t.cost, p.cost),
    },
    {
      name: "Чистая прибыль",
      icon: <TrendingUp />,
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
      icon: <Activity />,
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
    <section className="buy-metrics" aria-label={translate("Основные показатели")}>
      {metrics.map((m) => (
        <MetricCard
          key={m.name}
          name={translate(m.name)}
          icon={m.icon}
          value={m.value}
          unit={translate(m.unit)}
          note={translate(m.note)}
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
        ? formatMessage("{0} шт.", money(n))
        : formatMessage("{0} сум", money(n));
  const hasGaps = data.some(
    (d) => d.current === null || (compare && d.previous === null),
  );
  return (
    <Card as="section" className="buy-trend">
      <div className="buy-section-head">
        <div>
          <Heading level={2}>{translate("Динамика выкупов и прибыли")}</Heading>
          <p>{translate("Как меняется результат в выбранном периоде")}</p>
        </div>
        <Segments<"days" | "weeks">
          label={translate("Шаг графика")}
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
          label={translate("Показатель графика")}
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
            <i />{translate("Текущий период")}</span>
          {compare && (
            <span>
              <i className="previous" />{translate("Предыдущий период")}</span>
          )}
        </div>
      </div>
      <div className="buy-chart" aria-label={translate(formatMessage("График: {0}", labels[metric]))}>
        <BirlaChart variant="area-gradient"
          width="100%"
          height="100%"
          minWidth={0}
          initialDimension={{ width: 1000, height: 270 }}
        >
          <AreaChart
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
                      {translate(shortDate(d.date))}
                      {translate(step === "weeks" ? ` — ${shortDate(d.until)}` : "")}
                    </b>
                    <span>
                      {translate(labels[metric])}:{" "}
                      <strong>
                        {translate(d.current === null
                          ? "Нет себестоимости"
                          : format(d.current))}
                      </strong>
                    </span>
                    {compare && (
                      <span>{translate("Предыдущий:")}{" "}
                        <strong>
                          {translate(d.previous === null
                            ? "Нет себестоимости"
                            : format(d.previous))}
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
              name={translate("Текущий период")}
              stroke="var(--brand)"
              fill="var(--brand-soft)"
              strokeWidth={2.5}
              connectNulls={false}
            />
            {compare && (
              <Area
                type="monotone"
                dataKey="previous"
                name={translate("Предыдущий период")}
                stroke="var(--color-chart-previous)"
                strokeWidth={1.5}
                strokeDasharray="5 5"
                dot={false}
                connectNulls={false}
              />
            )}
          </AreaChart>
        </BirlaChart>
      </div>
      {hasGaps && (
        <p className="buy-muted">
          <Info size={14} />{translate(" Разрывы означают отсутствие себестоимости или выручки для расчёта маржи.")}</p>
      )}
      <details className="buy-chart-data">
        <summary>{translate("Значения в таблице")}</summary>
        <div className="buy-table-scroll">
          <table>
            <thead>
              <tr>
                <th>{translate("Период")}</th>
                <th>{translate(labels[metric])}</th>
                {compare && <th>{translate("Предыдущий период")}</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date}>
                  <td>
                    {translate(shortDate(d.date))}
                    {translate(step === "weeks" ? ` — ${shortDate(d.until)}` : "")}
                  </td>
                  <td>{translate(d.current === null ? "—" : format(d.current))}</td>
                  {compare && (
                    <td>{translate(d.previous === null ? "—" : format(d.previous))}</td>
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
            <Heading level={2}>{translate("От выручки к прибыли")}</Heading>
            <p>{translate("Что остаётся после всех расходов")}</p>
          </div>
        </div>
        <div className="buy-flow">
          <div>
            <span>{translate("Выручка по выкупам")}</span>
            <strong>{translate(money(t.revenue))}{translate(" сум")}</strong>
          </div>
          <div>
            <span>{translate("Удержания Uzum")}<small>{translate("Комиссия, логистика и услуги")}</small>
            </span>
            <span>−{translate(money(t.withholding))}</span>
          </div>
          <div className="buy-flow-subtotal">
            <span>{translate("Выплата на счёт")}</span>
            <strong>{translate(money(t.payout))}</strong>
          </div>
          <div>
            <span>{translate("Себестоимость")}</span>
            <span>
              {translate(t.missing ? "Не заполнена полностью" : "−" + money(t.cost))}
            </span>
          </div>
          <div>
            <span>{translate("Налог")}<small>{translate("Расчётная ставка 1%")}</small>
            </span>
            <span>−{translate(money(t.tax))}</span>
          </div>
          <div className="buy-flow-total">
            <span>{translate("Чистая прибыль")}</span>
            <strong>{t.missing ? "—" : formatMessage("{0} сум", money(t.profit))}</strong>
          </div>
        </div>
        <p className="buy-note">{translate("Выплата — ещё не прибыль. Себестоимость и налог учитываются отдельно.")}</p>
      </Card>
      <Card as="section" className="">
        <div className="buy-section-head">
          <div>
            <Heading level={2}>{translate("Структура расходов")}</Heading>
            {(t.missing > 0 || t.revenue > 0) && <p>
              {translate(t.missing
                ? "Неполный расчёт: не вся себестоимость заполнена"
                : formatMessage("{0} от выручки", percent(t.revenue ? (total / t.revenue) * 100 : null)))}
            </p>}
          </div>
        </div>
        {total > 0 ? <div className="buy-expenses-layout">
          <div className="buy-donut" aria-label={translate("Структура расходов")}>
            <BirlaChart variant="donut"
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
                        <b>{translate(payload[0].name)}</b>
                        <strong>{translate(money(Number(payload[0].value)))}{translate(" сум")}</strong>
                      </ChartTooltip>
                    );
                  }}
                />
              </PieChart>
            </BirlaChart>
            <div className="buy-donut-label">
              <strong>{translate(compact(total))}</strong>
              <span>{translate(total ? "сум расходов" : "Нет расходов")}</span>
            </div>
          </div>
          <ul className="buy-expense-legend">
            {expenses.map((e, i) => (
              <li key={e.name}>
                <span>
                  <i style={{ background: colors[i] }} />
                  {translate(e.name)}
                </span>
                <b aria-label={translate(formatMessage("{0} сум", money(e.value)))}>{translate(compact(e.value))}</b>
              </li>
            ))}
          </ul>
        </div> : <div className="birla-chart-empty" role="status">
          {translate(t.missing ? "Недостаточно данных" : "Нет расходов")}
        </div>}
      </Card>
    </div>
  );
}
