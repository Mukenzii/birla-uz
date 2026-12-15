import { t as localize } from "./i18n";
import { useState } from "react";
import { t as translate, formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { money, shortDate } from "./data";
import { Badge, Button, Card, Heading, Text } from "./ui/primitives";
import { Segments } from "./ui/segments";

export type ForecastResult = {
  day: string; expected: number | null; expected_units: number | null; actual: number | null;
  actual_units: number | null; difference: number | null; difference_pct: number | null;
  generated_at: string | null; status: "complete" | "no_forecast" | "awaiting_sync" | "in_progress" | "upcoming";
};
export type ForecastComparisonData = {
  rows: ForecastResult[]; days: number; expected: number | null; actual: number | null;
  difference: number | null; difference_pct: number | null; started_at: string | null; as_of: string;
};
export const signedMoney = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${money(Math.abs(value))}`;
export const signedPercent = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString(getLocale(), { maximumFractionDigits: 1 })}%`;
const statusLabels: Record<ForecastResult["status"], string> = {
  complete: "День завершён", no_forecast: "Прогноз не сохранялся", awaiting_sync: "Ждём синхронизацию",
  in_progress: "День ещё идёт", upcoming: "Ожидаем",
};

export default function ForecastComparison({ data }: { data: ForecastComparisonData }) {
  const [view, setView] = useState<"past" | "upcoming">("past");
  const [expanded, setExpanded] = useState(false);
  const selected = data.rows.filter(r => view === "past" ? r.day < data.as_of : r.day >= data.as_of);
  const sorted = view === "past" ? [...selected].reverse() : selected;
  const shown = expanded ? sorted : sorted.slice(0, 7);
  return <Card className="fc-card fc-comparison">
    <div className="fc-card-head"><div><Heading>{translate("Ожидали и получили")}</Heading><Text tone="muted" size="label">{translate("Сумма заказов после отмен, до комиссий и расходов.")}</Text></div><Segments label={localize("Период сравнения")} value={view} items={[["past", "Прошедшие дни"], ["upcoming", "Ожидаем"]] as const} onChange={v => { setView(v); setExpanded(false); }} /></div>
    {view === "past" && data.days > 0 && <div className="fc-result-totals" aria-label={translate("Итоги сравнения")}>
      <div><span>{translate("Ожидали")}</span><strong>{money(data.expected!)} <small>{translate("сум")}</small></strong></div>
      <div><span>{translate("Факт")}</span><strong>{money(data.actual!)} <small>{translate("сум")}</small></strong></div>
      <div><span>{translate("Разница")}</span><strong>{signedMoney(data.difference!)} <small>{translate("сум")}</small></strong><span>{data.difference_pct === null ? translate("Процент не считается при нулевом прогнозе") : signedPercent(data.difference_pct)}</span></div>
    </div>}
    {view === "past" && <p className="fc-muted">{data.days > 0 ? formatMessage("Итог за {0} завершённых дней с сохранённым прогнозом за последние 30 дней.", data.days) : translate("Сравнение появится после первого завершённого дня с сохранённым прогнозом. Прогнозы задним числом не создаются.")}</p>}
    <div className="fc-wrap" role="region" aria-label={translate("Прогноз и факт по дням")} tabIndex={0}>
      <table className="fc-table fc-result-table"><thead><tr><th scope="col">{translate("День")}</th><th scope="col">{translate("Ожидали, сум")}</th><th scope="col">{translate("Факт, сум")}</th><th scope="col">{translate("Разница")}</th><th scope="col">{translate("Статус")}</th></tr></thead>
        <tbody>{shown.map(r => <tr key={r.day}><th scope="row"><span>{shortDate(r.day)}</span>{r.generated_at && <small>{formatMessage("Прогноз от {0}", shortDate(r.generated_at.slice(0,10)))}</small>}</th><td>{r.expected === null ? "—" : money(r.expected)}</td><td>{r.actual === null ? "—" : money(r.actual)}</td><td>{r.difference === null ? "—" : <div className="fc-result-diff"><strong>{signedMoney(r.difference)}</strong><small>{r.difference_pct === null ? "—" : signedPercent(r.difference_pct)}</small></div>}</td><td><Badge tone={r.status === "complete" ? r.difference! > 0 ? "success" : r.difference! < 0 ? "warning" : "neutral" : "neutral"}>{r.status === "complete" ? translate(r.difference! > 0 ? "Выше прогноза" : r.difference! < 0 ? "Ниже прогноза" : "По прогнозу") : translate(statusLabels[r.status])}</Badge></td></tr>)}</tbody>
      </table>
      {!shown.length && <Text tone="muted">{translate("Сохранённых прогнозов пока нет.")}</Text>}
    </div>
    {sorted.length > 7 && <div className="fc-more"><Button variant="text" onClick={() => setExpanded(v => !v)}>{translate(expanded ? "Свернуть" : "Показать все дни")}</Button></div>}
    <p className="fc-muted">{translate("Прогноз фиксируется до начала дня по времени Ташкента. Факт появляется после завершения дня и синхронизации; поздние отмены могут его изменить.")}</p>
  </Card>;
}
