import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line,
  Pie, PieChart, Scatter, ScatterChart, XAxis, YAxis } from "recharts";
import { BirlaChart, Tooltip } from "./charts";
import { Card, ChartTooltip, Heading, Text } from "./primitives";
import { t } from "../i18n";
import { money } from "../data";
import { compact } from "../buyouts-data";

const demo = [
  { day: "01.12", revenue: 2400000, previous: 1800000, estimate: 400000, orders: 40 },
  { day: "02.12", revenue: 1800000, previous: 2000000, estimate: 0, orders: 24 },
  { day: "03.12", revenue: 3200000, previous: 2400000, estimate: 600000, orders: 56 },
  { day: "04.12", revenue: null, previous: 1800000, estimate: 0, orders: 0 },
  { day: "05.12", revenue: 2600000, previous: 2200000, estimate: 300000, orders: 38 },
  { day: "06.12", revenue: 3800000, previous: 2100000, estimate: 500000, orders: 62 },
];

function DemoTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return <ChartTooltip><strong>{label ?? payload[0].name}</strong>
    {payload.map((p: any) => <span key={p.dataKey}>{p.name}<b>{money(Number(p.value))} {t("сум")}</b></span>)}
  </ChartTooltip>;
}

export function ChartCatalog() {
  const [hidden, setHidden] = useState(false);
  return <section className="ui-page" id="kit-charts">
    <Heading>{t("Графики")}</Heading>
    <Text size="caption" tone="muted">{t("Демонстрационные данные")} · shadcn / Birla</Text>
    <div className="ui-card-grid birla-chart-examples">
      <Card><Heading level={3}>{t("Выручка")}</Heading>
        <BirlaChart variant="area-gradient" height={260}><AreaChart data={demo} margin={{ top: 16, right: 16, left: 0 }}>
          <CartesianGrid vertical={false} /><XAxis dataKey="day" /><YAxis tickFormatter={compact} width={64} />
          <Tooltip content={<DemoTip />} /><Area dataKey="revenue" name={t("Выручка")} stroke="var(--color-brand)" />
        </AreaChart></BirlaChart>
      </Card>
      <Card><Heading level={3}>{t("Выплаты по дням")}</Heading>
        <BirlaChart variant="bar-stacked" height={260}><BarChart data={demo} margin={{ top: 16, right: 16, left: 0 }}>
          <CartesianGrid vertical={false} /><XAxis dataKey="day" /><YAxis tickFormatter={compact} width={64} />
          <Tooltip content={<DemoTip />} /><Bar dataKey="revenue" name={t("По выданным заказам")} stackId="payout" radius={0} fill="var(--color-brand)" />
          <Bar dataKey="estimate" name={t("Оценка")} stackId="payout" fill="var(--color-brand-chart-soft)" />
        </BarChart></BirlaChart>
      </Card>
      <Card><Heading level={3}>{t("Сравнение")}</Heading>
        <BirlaChart variant="area-gradient" height={260}><ComposedChart data={demo} margin={{ top: 16, right: 16, left: 0 }}>
          <CartesianGrid vertical={false} /><XAxis dataKey="day" /><YAxis tickFormatter={compact} width={64} />
          <Tooltip content={<DemoTip />} /><Legend onClick={() => setHidden(h => !h)} />
          <Bar dataKey="revenue" name={t("Выручка")} fill="var(--color-brand)" />
          <Line dataKey="previous" name={t("Прошлый период")} stroke="var(--color-chart-previous)" strokeDasharray="4 4" hide={hidden} />
        </ComposedChart></BirlaChart>
      </Card>
      <Card><Heading level={3}>{t("Структура расходов")}</Heading>
        <BirlaChart variant="donut" height={260}><PieChart>
          <Pie data={demo.filter(d => d.revenue !== null)} dataKey="revenue" nameKey="day" innerRadius="65%" outerRadius="85%">
            {demo.filter(d => d.revenue !== null).map((d, i) => <Cell key={d.day} fill={`var(--color-chart-${i + 1})`} />)}
          </Pie><Tooltip content={<DemoTip />} />
        </PieChart></BirlaChart>
      </Card>
      <Card><Heading level={3}>{t("Категории")}</Heading>
        <BirlaChart variant="bar-horizontal" height={260}><BarChart data={demo} layout="vertical" margin={{ top: 16, right: 16, left: 0 }}>
          <CartesianGrid horizontal={false} /><XAxis type="number" tickFormatter={compact} /><YAxis type="category" dataKey="day" width={64} />
          <Tooltip content={<DemoTip />} /><Bar dataKey="revenue" name={t("Выручка")} fill="var(--color-brand)" />
        </BarChart></BirlaChart>
      </Card>
      <Card><Heading level={3}>{t("Выручка и заказы")}</Heading>
        <BirlaChart variant="scatter" height={260}><ScatterChart margin={{ top: 16, right: 16, left: 0 }}>
          <CartesianGrid /><XAxis type="number" dataKey="revenue" name={t("Выручка")} tickFormatter={compact} />
          <YAxis type="number" dataKey="orders" name={t("Заказы")} width={40} />
          <Tooltip content={({ active, payload }) => active && payload?.length ? <ChartTooltip>
            <strong>{payload[0].payload.day}</strong><span>{t("Выручка")}<b>{money(payload[0].payload.revenue)} {t("сум")}</b></span>
            <span>{t("Заказы")}<b>{payload[0].payload.orders}</b></span></ChartTooltip> : null} />
          <Scatter data={demo.filter(d => d.revenue !== null)} fill="var(--color-brand)" />
        </ScatterChart></BirlaChart>
      </Card>
    </div>
  </section>;
}
