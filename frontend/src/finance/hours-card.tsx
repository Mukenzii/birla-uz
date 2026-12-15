import { Skeleton } from "./ui/skeleton";
import { t as translate } from "./i18n";
// Orders by hour of day (Tashkent time) from the Uzum order timestamps saved at sync.
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, Card, ChartTooltip, Heading } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { api } from "./api";
import { money } from "./data";

type Hours = {
  ready: boolean;
  peak: number | null;
  orders: number;
  hours: { hour: number; orders: number; units: number; revenue: number }[];
};
const PERIODS = [
  ["7", "7 дней"],
  ["30", "30 дней"],
  ["90", "90 дней"],
] as const;
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

export default function HoursCard() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [data, setData] = useState<Hours | null | "error">(null);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    api<Hours>(`/api/birla/ops/hours?days=${days}`)
      .then((r) => !cancelled && setData(r))
      .catch(() => !cancelled && setData("error"));
    return () => {
      cancelled = true;
    };
  }, [days]);
  return (
    <Card as="section" className="an-card">
      <div className="an-card-head">
        <Heading level={2}>{translate("Заказы по часам")}</Heading>
        <div className="an-inline">
          {data && data !== "error" && data.peak !== null && <Badge tone="success">{translate("Пик ")}{hh(data.peak)}</Badge>}
          <Segments<"7" | "30" | "90"> label={translate("Период")} value={days} items={PERIODS} onChange={setDays} />
        </div>
      </div>
      {data === null ? (
        <Skeleton shape="chart" />
      ) : data === "error" ? (
        <p className="an-muted">{translate("Не удалось загрузить")}</p>
      ) : !data.ready ? (
        <p className="an-muted">{translate("Появится после следующей синхронизации")}</p>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={data.hours} margin={{ top: 8, right: 8, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
            <XAxis dataKey="hour" tickFormatter={(h) => String(h).padStart(2, "0")} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} interval={1} />
            <YAxis allowDecimals={false} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={36} />
            <Tooltip
              cursor={{ fill: "var(--color-surface-hover)" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const b = payload[0].payload as Hours["hours"][number];
                return (
                  <ChartTooltip>
                    <strong>
                      {hh(b.hour)}–{hh((b.hour + 1) % 24)}
                    </strong>
                    <span>{translate("Заказы ")}<b>{money(b.orders)}</b></span>
                    <span>{translate("Товары ")}<b>{money(b.units)} {translate(" шт.")}</b></span>
                    <span>{translate("Сумма ")}<b>{money(b.revenue)} {translate(" сум")}</b></span>
                  </ChartTooltip>
                );
              }}
            />
            <Bar dataKey="orders" name={translate("Заказы")} radius={[4, 4, 0, 0]}>
              {data.hours.map((b) => (
                <Cell key={b.hour} fill={b.hour === data.peak ? "var(--color-chart-1)" : "var(--color-brand-chart-soft)"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  );
}
