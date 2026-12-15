import { useEffect, useState } from "react";
import { Button, Text } from "./ui/primitives";
import { Select } from "./ui/select";
import { t, formatMessage } from "./i18n";

export type ReportSchedule = { days: number[]; time: string };
export type ReportSchedules = Record<string, ReportSchedule>;
const HOURS = Array.from({ length: 24 }, (_, i) => ({ value: String(i).padStart(2, "0"), label: String(i).padStart(2, "0") }));
const MINUTES = Array.from({ length: 60 }, (_, i) => ({ value: String(i).padStart(2, "0"), label: String(i).padStart(2, "0") }));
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
      <Text size="label">{t("Своё время отправки · 24 часа")}</Text>
      <div className="report-custom-time" role="group" aria-label={formatMessage("Время отправки: {0}", label)}>
        <div><Text size="caption" tone="muted">{t("Часы")}</Text>
          <Select label={formatMessage("Часы: {0}", label)} value={time.slice(0, 2)} options={HOURS}
            onChange={hour => setTime(`${hour}:${time.slice(3, 5)}`)} /></div>
        <Text aria-hidden="true">:</Text>
        <div><Text size="caption" tone="muted">{t("Минуты")}</Text>
          <Select label={formatMessage("Минуты: {0}", label)} value={time.slice(3, 5)} options={MINUTES}
            onChange={minute => setTime(`${time.slice(0, 2)}:${minute}`)} /></div>
      </div>
      <Text size="caption" tone="muted">{formatMessage("Выбрано время: {0} · Ташкент (UTC+5)", time)}</Text>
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
