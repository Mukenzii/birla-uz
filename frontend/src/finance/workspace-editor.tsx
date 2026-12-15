import { serverMessage as diagnosticText } from "./i18n";
import { t as uiText } from "./i18n";
import { Select } from "./ui/select";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Button, Card, Field, Heading } from "./ui/primitives";
import {
  Entry,
  config,
  metrics,
  statuses,
  downloadText,
  proposal,
} from "./workspace-model";
import { t } from "./i18n";
import { getLocale } from "./locale";
export default function WorkspaceEditor({
  initial,
  onClose,
  onSaved,
  readOnly = false,
}: {
  readOnly?: boolean;
  initial: Entry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(initial),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focus.current?.querySelector("input")?.focus();
  }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (readOnly) return;
    const form = new FormData(e.currentTarget);
    const payload = {
      ...value,
      start: String(form.get("start") || "") || null,
      end: String(form.get("end") || "") || null,
    };
    setBusy(true);
    setError("");
    try {
      await api(
        "/api/birla/growth/entries" + (value.id ? "/" + value.id : ""),
        { method: value.id ? "PUT" : "POST", body: payload },
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <div ref={focus}>
        <Heading level={2}>
          {value.id ? "Редактировать запись" : "Новая запись"} ·{" "}
          {t(config[value.kind].title)}
        </Heading>
        <form className="tool-form" onSubmit={submit}>
          <Field
            readOnly={readOnly}
            label={uiText("Название")}
            required
            maxLength={300}
            value={value.title}
            onChange={(e) => setValue({ ...value, title: e.target.value })}
          />
          <div className="tool-fields">
            <Field
              label={value.kind === "payout" ? "Ожидаемая дата" : "Дата начала"}
              type="date"
              name="start"
              readOnly={readOnly}
              onInput={(e) => {
                const start = e.currentTarget.value || null;
                setValue((v) => ({ ...v, start }));
              }}
              value={value.start || ""}
              onChange={(e) =>
                setValue({ ...value, start: e.target.value || null })
              }
            />
            <Field
              label={
                value.kind === "supply" ? "Дата прибытия" : "Срок / окончание"
              }
              type="date"
              name="end"
              readOnly={readOnly}
              onInput={(e) => {
                const end = e.currentTarget.value || null;
                setValue((v) => ({ ...v, end }));
              }}
              min={value.start || undefined}
              value={value.end || ""}
              onChange={(e) =>
                setValue({ ...value, end: e.target.value || null })
              }
            />
          </div>
          <div className="tool-field">
            <span>{t("Статус")}</span>
            <Select
              label={t("Статус")}
              className="work-select"
              disabled={readOnly}
              value={value.status}
              options={Object.entries(statuses).map(([value, label]) => ({ value, label: t(label) }))}
              onChange={(status) => setValue({ ...value, status })}
            />
          </div>
          <div className="tool-fields">
            {config[value.kind].fields.map((f) => (
              <Field
                key={f.key}
                readOnly={readOnly}
                label={f.label}
                type={f.text ? "text" : "number"}
                min={f.text ? undefined : 0}
                max={f.text ? undefined : f.percent ? 100 : 1e13}
                step={
                  f.text
                    ? undefined
                    : [
                          "impressions",
                          "clicks",
                          "orders",
                          "units",
                          "qty",
                        ].includes(f.key)
                      ? 1
                      : "any"
                }
                maxLength={f.text ? 500 : undefined}
                required={!f.text}
                disabled={value.kind === "comparison" && !!value.id}
                value={value.fields[f.key] ?? (f.text ? "" : 0)}
                onChange={(e) =>
                  setValue({
                    ...value,
                    fields: {
                      ...value.fields,
                      [f.key]: f.text ? e.target.value : Number(e.target.value),
                    },
                  })
                }
              />
            ))}
          </div>
          <label className="tool-field">
            {t("Заметки")}
            <textarea
              readOnly={readOnly}
              maxLength={5000}
              value={value.note}
              onChange={(e) => setValue({ ...value, note: e.target.value })}
            />
          </label>
          {!!Object.keys(metrics(value)).length && (
            <div className="work-metrics" aria-live="polite">
              {Object.entries(metrics(value)).map(([k, v]) => (
                <div key={k}>
                  <span>{t(k)}</span>
                  <strong>
                    {v == null
                      ? "—"
                      : new Intl.NumberFormat(getLocale(), {
                          maximumFractionDigits: 2,
                        }).format(v)}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {value.kind === "cooperation" && (
            <Button
              onClick={() =>
                downloadText("birla-partnership.txt", proposal(value))
              }
            >
              {t("Скачать предложение")}
            </Button>
          )}
          {value.snapshot && (
            <div className="tool-preview">
              <Heading level={3}>{t("Сохранённое сравнение")}</Heading>
              <p>
                {value.snapshot.mine.title} ↔ {value.snapshot.rival.title}
              </p>
              <p>
                {t("Цена")}: {value.snapshot.mine.price ?? "—"} /{" "}
                {value.snapshot.rival.price ?? "—"} · {t("Отзывы")}:{" "}
                {value.snapshot.mine.reviews ?? "—"} /{" "}
                {value.snapshot.rival.reviews ?? "—"}
              </p>
              {value.snapshot.tips.map((tip, i) => (
                <p key={i}>{t(tip.text)}</p>
              ))}
            </div>
          )}
          {error && <p role="alert">{diagnosticText(error)}</p>}
          <div className="tool-toolbar">
            <Button
              variant="primary"
              type="submit"
              disabled={readOnly}
              loading={busy}
            >
              {t("Сохранить")}
            </Button>
            <Button disabled={busy} onClick={onClose}>
              {t("Закрыть")}
            </Button>
          </div>
        </form>
      </div>
    </Card>
  );
}
