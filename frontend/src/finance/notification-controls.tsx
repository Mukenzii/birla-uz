import { Select } from "./ui/select";
import { ReportScheduleEditor, type ReportSchedules } from "./report-schedule";
import { useEffect, useId, useState } from "react";
import { t, formatMessage } from "./i18n";
import { Button, Field, Heading, Text } from "./ui/primitives";
import { CustomCheckbox } from "./ui/controls";
import { Switch } from "./ui/switch";

export type TelegramChat = {
  digest_language?: "ru"|"uz"; id: string; name: string | null; linked_at: string | null;
  prefs: Record<string, boolean>; enabled: boolean; quiet: boolean;
  quiet_start: string; quiet_end: string; urgent: boolean; schedules: ReportSchedules;
};
export type NotificationPatch = Record<string, boolean | string | ReportSchedules>;
type Kind = { key: string; group: string; label: string };
const ESSENTIAL = ["fbs", "stock", "out_of_stock", "blocked", "sync"];
const BALANCED = [...ESSENTIAL, "daily", "plan", "evening", "statuses", "lost"];
const DAILY_SUMMARIES: Record<string, string> = {
  daily: "Заказы, выручка, выплаты и расходы за завершённый день.",
  plan: "Что принять, отгрузить и пополнить. Платное хранение и другие задачи магазина.",
  evening: "Продажи с начала дня, лучшие товары и оставшиеся задачи на момент отправки.",
};
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const DESCRIPTIONS: Record<string, string> = {
  reports: "Дополнительные отчёты по сохранённому расписанию. Время здесь менять не нужно.",
  orders: "События по заказам после обновления данных магазина.",
  warehouse: "Остатки, хранение и изменения товаров.",
  market: "Изменения рынка и магазинов конкурентов.",
  system: "Проблемы подключения и обновления данных.",
};

export function NotificationControls({ chat, kinds, groups, busy, save }: {
  chat: TelegramChat; kinds: Kind[]; groups: { key: string; label: string }[];
  busy: boolean; save: (patch: NotificationPatch) => void;
}) {
  const id = useId();
  const dailyReports = kinds.filter(k => k.key in DAILY_SUMMARIES);
  const [start, setStart] = useState(chat.quiet_start);
  const [end, setEnd] = useState(chat.quiet_end);
  useEffect(() => { setStart(chat.quiet_start); setEnd(chat.quiet_end); }, [chat.quiet_start, chat.quiet_end]);
  const preset = (keys: string[]) => save(Object.fromEntries(kinds.map(k => [k.key, keys.includes(k.key)])));
  const matches = (keys: string[]) => kinds.every(k => !!chat.prefs[k.key] === keys.includes(k.key));
  return <div className="notify-settings">
    <div className="notify-master">
      <div>
        <Heading level={3}>{t("Уведомления в Telegram")}</Heading>
        <Text size="label" tone="muted">{t(chat.enabled
          ? "Получайте выбранные отчёты и события в этом чате."
          : "Отправка приостановлена. Ваш выбор уведомлений сохранён.")}</Text>
      </div>
      <Switch checked={chat.enabled} disabled={busy} label={t("Уведомления в Telegram")}
        controls={id} onChange={enabled => save({ enabled })} />
    </div>
    {chat.enabled && <fieldset id={id} className="notify-options" disabled={busy} aria-busy={busy}>
      <legend className="sr-only">{t("Настройка уведомлений")}</legend>
      <section className="notify-block">
        <Heading level={3}>{t("Язык утренних отчётов и плана на день")}</Heading>
        <Select
          label={t("Язык утренних отчётов и плана на день")}
          value={chat.digest_language || "ru"}
          disabled={busy}
          options={[{ value: "ru", label: t("Русский") }, { value: "uz", label: "O‘zbekcha" }]}
          onChange={(digest_language) => save({ digest_language })}
        />
      </section>
      <section className="notify-block">
        <Heading level={3}>{t("Что получать")}</Heading>
        <Text size="label" tone="muted">{t("Выберите готовый набор или настройте каждый раздел ниже.")}</Text>
        <div className="acct-actions" role="group" aria-label={t("Набор уведомлений")}>
          {[{ label: "Только важное", keys: ESSENTIAL }, { label: "Сбалансированно", keys: BALANCED },
            { label: "Все события", keys: kinds.map(k => k.key) }].map(p =>
            <Button key={p.label} variant={matches(p.keys) ? "secondary" : "outline"} aria-pressed={matches(p.keys)}
              onClick={() => preset(p.keys)}>{t(p.label)}</Button>)}
        </div>
        <Text size="caption" tone="muted">{formatMessage("Выбрано уведомлений: {0} из {1}", kinds.filter(k => chat.prefs[k.key]).length, kinds.length)}</Text>
      </section>
      <section className="notify-block">
        <Heading level={3}>{t("Главные сводки для бизнеса")}</Heading>
        <Text size="label" tone="muted">{t("Выберите любые часы и минуты для каждой сводки, затем сохраните. Время Ташкента · UTC+5.")}</Text>
        <div className="notify-report-cards">
          {dailyReports.map(k =>
            <section className="notify-scheduled-card" key={k.key}>
              <div className="notify-master">
                <Heading level={3}>{t(k.label)}</Heading>
                <Switch label={formatMessage("Отправлять: {0}", t(k.label))} checked={!!chat.prefs[k.key]}
                  onChange={on => save({ [k.key]: on })} />
              </div>
              <Text size="label" tone="muted">{t(DAILY_SUMMARIES[k.key])}</Text>
              {chat.schedules[k.key] && <ReportScheduleEditor label={t(k.label)} value={chat.schedules[k.key]} enableOnSave={!chat.prefs[k.key]}
                save={schedule => save({ ...(chat.prefs[k.key] ? {} : { [k.key]: true }), schedules: { [k.key]: schedule } })} />}
            </section>)}
        </div>
        <Text size="caption" tone="muted">{t("Измените время и нажмите «Сохранить расписание». Если данные задерживаются, отправка возможна позже выбранного времени.")}</Text>
      </section>
      <section className="notify-block">
        <Heading level={3}>{t("Другие уведомления")}</Heading>
        <Text size="label" tone="muted">{t("Заказы, остатки и сбои — сразу после обнаружения при обновлении данных. Дополнительные отчёты — по расписанию ниже.")}</Text>
        <div className="notify-groups">
          {groups.map(g => {
            const items = kinds.filter(k => k.group === g.key && !(k.key in DAILY_SUMMARIES));
            if (!items.length) return null;
            const count = items.filter(k => chat.prefs[k.key]).length;
            return <details className="notify-group" key={g.key}>
              <summary><span>{t(g.key === "reports" ? "Дополнительные отчёты" : g.label)}</span><span className="notify-count">{count}/{items.length}</span></summary>
              <div className="notify-group-content">
                <Text size="label" tone="muted">{t(DESCRIPTIONS[g.key] || g.label)}</Text>
                <div className="notify-group-toggle">
                  <span>{t("Весь раздел")}</span>
                  <Switch label={formatMessage("Уведомления: {0}", t(g.label))} checked={count === items.length}
                    onChange={on => save(Object.fromEntries(items.map(k => [k.key, on])))} />
                </div>
                {items.map(k => <div className="notify-report-row" key={k.key}>
                  <CustomCheckbox checked={!!chat.prefs[k.key]} onChange={on => save({ [k.key]: on })}>{t(k.label)}</CustomCheckbox>
                  {chat.schedules?.[k.key] && <Text size="caption" tone="muted">{formatMessage("По расписанию: {0} · {1} · Ташкент", chat.schedules[k.key].days.map(day => t(WEEKDAYS[day])).join(", "), chat.schedules[k.key].time)}</Text>}
                  {k.key === "hourly" && chat.prefs[k.key] && <Text size="caption" tone="muted">{t("Каждый час после обновления данных. Учитываются тихие часы.")}</Text>}
                </div>)}
              </div>
            </details>;
          })}
        </div>
      </section>
      <section className="notify-block">
        <div className="notify-master">
          <div><Heading level={3}>{t("Тихие часы")}</Heading>
            <Text size="label" tone="muted">{t("Сообщения без звука; почасовые отчёты в это время пропускаются.")}</Text></div>
          <Switch label={t("Тихие часы")} checked={chat.quiet} onChange={quiet => save({ quiet })} />
        </div>
        {chat.quiet && <div className="notify-quiet">
          <div className="notify-time-fields">
            <Field type="time" label={t("Начало")} value={start} onChange={e => setStart(e.target.value)} />
            <Field type="time" label={t("Конец")} value={end} onChange={e => setEnd(e.target.value)} />
            <Button variant="outline" disabled={!start || !end || start === end || (start === chat.quiet_start && end === chat.quiet_end)}
              onClick={() => save({ quiet_start: start, quiet_end: end })}>{t("Применить время")}</Button>
          </div>
          <Text size="caption" tone="muted">{t("Время Ташкента · UTC+5. Тихие часы меняют звук уведомлений, а не время отправки сводок.")}</Text>
          {start === end && <Text role="alert">{t("Начало и конец тихих часов должны отличаться.")}</Text>}
          <CustomCheckbox checked={chat.urgent} onChange={urgent => save({ urgent })}>{t("Важные события — со звуком даже в тихие часы")}</CustomCheckbox>
          <Text size="caption" tone="muted">{t("Только выбранные уведомления: FBS/DBS к приёмке, товар закончился, блокировка товара и сбои синхронизации.")}</Text>
        </div>}
      </section>
      <Text size="caption" tone="muted">{t("Выбор уведомлений сохраняется автоматически, даже когда общая отправка выключена.")}</Text>
    </fieldset>}
  </div>;
}
