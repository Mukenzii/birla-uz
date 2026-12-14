import { useEffect, useState } from "react";
import { Button, Field, Text } from "./ui/primitives";
import { t, formatMessage } from "./i18n";

export type ReportSchedule = { days: number[]; time: string };
export type ReportSchedules = Record<string, ReportSchedule>;
const DAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const FULL_DAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];

export function ReportScheduleEditor({ label, value, save, enableOnSave = false }: {
  label: string; value: ReportSchedule; save: (value: ReportSchedule) => void; enableOnSave?: boolean;
}) {
  const [days, setDays] = useState(value.days);
  const [time, setTime] = useState(value.time);
  const savedDays = value.days.join(",");
  useEffect(() => { setDays(value.days); setTime(value.time); }, [savedDays, value.time]);
  const changed = [...days].sort().join(",") !== [...value.days].sort().join(",") || time !== value.time;
  return <div className="report-schedule" role="group" aria-label={formatMessage("Расписание: {0}", label)}>
      <Field type="time" step={60} label={t("Отправлять в · ЧЧ:ММ")} aria-label={formatMessage("Время отправки: {0}", label)}
        value={time} onChange={e => setTime(e.target.value)} />
      <Text size="label">{t("Дни отправки")}</Text>
      <div className="report-days" role="group" aria-label={formatMessage("Дни отправки: {0}", label)}>
        {DAYS.map((day, index) => <Button key={day} size="sm" variant={days.includes(index) ? "secondary" : "outline"}
          aria-label={t(FULL_DAYS[index])} aria-pressed={days.includes(index)} onClick={() =>
            setDays(days.includes(index) ? days.filter(d => d !== index) : [...days, index].sort())}>{t(day)}</Button>)}
      </div>
      {!days.length && <Text role="alert" size="caption">{t("Выберите хотя бы один день.")}</Text>}
      <Button variant="outline" disabled={!days.length || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || (!changed && !enableOnSave)}
        onClick={() => save({ days, time })}>{t(enableOnSave ? "Включить и сохранить" : "Сохранить расписание")}</Button>
  </div>;
}
