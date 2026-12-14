import { useEffect, useState } from "react";
import { Button, Field, Text } from "./ui/primitives";
import { t, formatMessage } from "./i18n";

export type ReportSchedule = { days: number[]; time: string };
export type ReportSchedules = Record<string, ReportSchedule>;
const DAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const FULL_DAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];

export function ReportScheduleEditor({ label, value, save }: {
  label: string; value: ReportSchedule; save: (value: ReportSchedule) => void;
}) {
  const [days, setDays] = useState(value.days);
  const [time, setTime] = useState(value.time);
  const savedDays = value.days.join(",");
  useEffect(() => { setDays(value.days); setTime(value.time); }, [savedDays, value.time]);
  const changed = [...days].sort().join(",") !== [...value.days].sort().join(",") || time !== value.time;
  const summary = value.days.length === 7 ? t("Каждый день") : [...value.days].sort().map(d => t(DAYS[d])).join(", ");
  return <details className="report-schedule">
    <summary aria-label={formatMessage("Расписание: {0}", label)}>{summary} · {value.time}</summary>
    <div className="report-schedule-body">
      <Text size="label">{t("Дни отправки")}</Text>
      <div className="report-days" role="group" aria-label={formatMessage("Дни отправки: {0}", label)}>
        {DAYS.map((day, index) => <Button key={day} size="sm" variant={days.includes(index) ? "secondary" : "outline"}
          aria-label={t(FULL_DAYS[index])} aria-pressed={days.includes(index)} onClick={() =>
            setDays(days.includes(index) ? days.filter(d => d !== index) : [...days, index].sort())}>{t(day)}</Button>)}
      </div>
      <div className="acct-actions">
        <Button size="sm" variant="ghost" onClick={() => setDays([0,1,2,3,4,5,6])}>{t("Каждый день")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setDays([0,1,2,3,4])}>{t("По будням")}</Button>
      </div>
      <Field type="time" label={t("Время отправки")} aria-label={formatMessage("Время отправки: {0}", label)}
        value={time} onChange={e => setTime(e.target.value)} />
      {!days.length && <Text role="alert" size="caption">{t("Выберите хотя бы один день.")}</Text>}
      <Button variant="outline" disabled={!days.length || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !changed}
        onClick={() => save({ days, time })}>{t("Сохранить расписание")}</Button>
    </div>
  </details>;
}
