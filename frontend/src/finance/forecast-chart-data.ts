import type { ForecastComparisonData } from "./forecast-comparison";
export type ForecastChartRow = {
  day: string; actual: number | null; forecast: number | null; band: [number, number] | null;
  difference: number | null; difference_pct: number | null; generated_at: string | null; status: string;
};
export function forecastChartRows(data: {
  history: { day: string; amount: number }[];
  forecast: { day: string; value: number; low: number; high: number }[];
  comparison: ForecastComparisonData;
}): ForecastChartRow[] {
  const saved = new Map(data.comparison.rows.map(r => [r.day, r]));
  const rows: ForecastChartRow[] = data.history.map(d => {
    const snapshot = saved.get(d.day);
    return {
      day: d.day, actual: d.day >= data.comparison.as_of ? null : snapshot ? snapshot.actual : d.amount,
      forecast: snapshot?.expected ?? null, band: null,
      difference: snapshot?.difference ?? null, difference_pct: snapshot?.difference_pct ?? null,
      generated_at: snapshot?.generated_at ?? null, status: snapshot?.status || "no_forecast",
    };
  });
  for (const p of data.forecast) rows.push({
    day: p.day, actual: null, forecast: p.value, band: [p.low, p.high], difference: null, difference_pct: null,
    generated_at: saved.get(p.day)?.generated_at ?? null, status: "upcoming",
  });
  return rows;
}
