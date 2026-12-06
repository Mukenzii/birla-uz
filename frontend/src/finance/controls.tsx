import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { DropdownMenu, Popover } from "radix-ui";
import {
  Store,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Check,
} from "lucide-react";
import { SHOPS, TODAY, addDays } from "./data";

export function StoreSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="store-trigger"
          aria-label={"Магазин: " + (value === "all" ? "Все магазины" : value)}
        >
          <Store />
          <span>{value === "all" ? "Все магазины" : value}</span>
          <ChevronDown className="trigger-chevron" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        className="store-menu custom-popup"
        align="start"
        sideOffset={8}
        collisionPadding={12}
        loop
      >
        <DropdownMenu.Label className="menu-caption">
          Показать данные
        </DropdownMenu.Label>
        <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
          {["all", ...SHOPS].map((s) => (
            <DropdownMenu.RadioItem className="store-option" value={s} key={s}>
              <Store />
              <span>{s === "all" ? "Все магазины" : s}</span>
              <DropdownMenu.ItemIndicator className="option-check">
                <Check />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}
function monthStart(date: string) {
  return date.slice(0, 7) + "-01";
}
function moveMonth(month: string, offset: number) {
  const d = new Date(month + "T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 10);
}
const formatDate = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(date + "T12:00:00Z"))
    .replace(" г.", "");
const formatMonth = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(date + "T12:00:00Z"))
    .replace(" г.", "");
export function DatePicker({
  value,
  onChange,
  label,
  min,
  max,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  min?: string;
  max?: string;
}) {
  const [open, setOpen] = useState(false),
    [month, setMonth] = useState(monthStart(value || TODAY)),
    [cursor, setCursor] = useState(value || TODAY);
  const grid = useRef<HTMLDivElement>(null),
    heading = useId();
  function allowed(d: string) {
    return (!min || d >= min) && (!max || d <= max);
  }
  function choose(d: string) {
    if (allowed(d)) {
      onChange(d);
      setOpen(false);
    }
  }
  function focusDay(d: string) {
    if (!allowed(d)) return;
    setCursor(d);
    setMonth(monthStart(d));
    requestAnimationFrame(() =>
      grid.current
        ?.querySelector<HTMLButtonElement>('[data-date="' + d + '"]')
        ?.focus(),
    );
  }
  function dayKey(e: KeyboardEvent<HTMLButtonElement>, d: string) {
    let target: string | undefined;
    if (e.key === "ArrowRight") target = addDays(d, 1);
    if (e.key === "ArrowLeft") target = addDays(d, -1);
    if (e.key === "ArrowDown") target = addDays(d, 7);
    if (e.key === "ArrowUp") target = addDays(d, -7);
    const day = (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
    if (e.key === "Home") target = addDays(d, -day);
    if (e.key === "End") target = addDays(d, 6 - day);
    if (e.key === "PageUp" || e.key === "PageDown") {
      const next = moveMonth(monthStart(d), e.key === "PageUp" ? -1 : 1);
      target = next;
      if (min && target < min) target = min;
      if (max && target > max) target = max;
    }
    if (target) {
      e.preventDefault();
      focusDay(target);
    }
  }
  const offset = (new Date(month + "T12:00:00Z").getUTCDay() + 6) % 7;
  const start = addDays(month, -offset);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const prev = moveMonth(month, -1),
    next = moveMonth(month, 1);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(v) => {
        if (v) {
          setMonth(monthStart(value || TODAY));
          setCursor(value || TODAY);
        }
        setOpen(v);
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" className="date-trigger" aria-label={label}>
          <span>{value ? formatDate(value) : "Выберите дату"}</span>
          <CalendarDays />
        </button>
      </Popover.Trigger>
      <Popover.Content
        className="calendar-popup custom-popup"
        align="start"
        sideOffset={8}
        collisionPadding={12}
        aria-label={label + " — календарь"}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          grid.current
            ?.querySelector<HTMLButtonElement>(
              '[data-date="' + (value || TODAY) + '"]',
            )
            ?.focus();
        }}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }}
      >
        <div className="calendar-header">
          <button
            type="button"
            className="calendar-nav"
            aria-label="Предыдущий месяц"
            disabled={!!min && addDays(month, -1) < min}
            onClick={() => {
              setMonth(prev);
              setCursor(min && prev < min ? min : prev);
            }}
          >
            <ChevronLeft />
          </button>
          <h3 id={heading} aria-live="polite">
            {formatMonth(month)}
          </h3>
          <button
            type="button"
            className="calendar-nav"
            aria-label="Следующий месяц"
            disabled={!!max && next > max}
            onClick={() => {
              setMonth(next);
              setCursor(next);
            }}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="calendar-week" aria-hidden="true">
          {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div
          ref={grid}
          role="grid"
          aria-labelledby={heading}
          className="calendar-grid"
        >
          {Array.from({ length: 6 }, (_, row) => (
            <div role="row" className="calendar-row" key={row}>
              {days.slice(row * 7, row * 7 + 7).map((d) => (
                <button
                  type="button"
                  role="gridcell"
                  data-date={d}
                  key={d}
                  aria-label={formatDate(d)}
                  aria-selected={d === value}
                  aria-current={d === TODAY ? "date" : undefined}
                  tabIndex={d === cursor ? 0 : -1}
                  disabled={!allowed(d)}
                  className={
                    "calendar-day" +
                    (d === value ? " chosen" : "") +
                    (monthStart(d) !== month ? " outside" : "") +
                    (d === TODAY ? " today" : "")
                  }
                  onClick={() => choose(d)}
                  onKeyDown={(e) => dayKey(e, d)}
                  onFocus={() => setCursor(d)}
                >
                  {Number(d.slice(8))}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="calendar-footer">
          <button
            type="button"
            className="text-button"
            disabled={!allowed(TODAY)}
            onClick={() => choose(TODAY)}
          >
            Сегодня
          </button>
          <button
            type="button"
            className="calendar-done"
            onClick={() => setOpen(false)}
          >
            Закрыть
          </button>
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
export function CustomCheckbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      className="custom-checkbox"
      onClick={() => onChange(!checked)}
    >
      <span className="checkbox-box" aria-hidden="true">
        {checked && <Check />}
      </span>
      <span>{children}</span>
    </button>
  );
}
