import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { BirlaChart, Tooltip } from "./charts";
import { Card, ChartTooltip, Heading } from "./primitives";
import { Select } from "./select";
import { t } from "../i18n";
import { money, shortDate } from "../data";
import { compact } from "../buyouts-data";

type Week = { week: string; days: { date: string; value: number | null }[] };

export function WeekdayChart({ weeks, weekdays }: { weeks: Week[]; weekdays: readonly string[] }) {
  const [selected, setSelected] = useState("all");
  const value = selected === "all" || weeks.some(w => w.week === selected) ? selected : "all";
  const chosen = value === "all" ? weeks : weeks.filter(w => w.week === value);
  const data = weekdays.map((name, day) => {
    const observations = chosen.map(w => w.days[day]).filter(d => d && d.value !== null);
    return { name: t(name), value: observations.length ? observations.reduce((sum, d) => sum + d.value!, 0) : null,
      date: value === "all" ? null : observations[0]?.date };
  });
  return <Card>
    <div className="an-card-head">
      <Heading>{t("Выручка по дням недели")}</Heading>
      <Select label={t("Период")} value={value} onChange={setSelected}
        options={[{ value: "all", label: t("Весь период") }, ...weeks.map(w => ({ value: w.week, label: w.week }))]} />
    </div>
    <BirlaChart variant="bar" height={280}>
      <BarChart data={data} margin={{ top: 16, right: 16, left: 8, bottom: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="name" />
        <YAxis tickFormatter={compact} width={64} />
        <Tooltip content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const d = payload[0].payload;
          return <ChartTooltip><strong>{d.name}{d.date ? ` · ${shortDate(d.date)}` : ""}</strong>
            <span>{t("Выручка")}<b>{d.value === null ? "—" : `${money(d.value)} ${t("сум")}`}</b></span>
          </ChartTooltip>;
        }} />
        <Bar dataKey="value" name={t("Выручка")} fill="var(--color-chart-1)" />
      </BarChart>
    </BirlaChart>
  </Card>;
}
