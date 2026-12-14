import { useEffect, useRef, useState } from "react";
import { Globe } from "@/icons";
import { api } from "./api";
import { Button, Text, TextareaField } from "./ui/primitives";
import { formatMessage, t } from "./i18n";

type Language = "ru" | "uz";
export type TranslationField = "title" | "short_description" | "description" | "composition" | "care" | "size_grid" | "characteristic";

export function ListingTranslate(props: {
  label: string; field: TranslationField; source: Language; text: string; targetText: string;
  apply: (text: string) => void;
}) {
  const latest = useRef(props);
  latest.current = props;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{ text: string; source: string } | null>(null);
  const target = props.source === "ru" ? "UZ" : "RU";
  const name = formatMessage("Перевести: {0} → {1}", props.label, target);
  async function translate() {
    if (busy) return;
    const snapshot = latest.current;
    setBusy(true); setError(""); setNotice(""); setPreview(null);
    try {
      const result = await api<{ text: string }>("/api/birla/listing-translation", {
        method: "POST", body: { text: snapshot.text, source: snapshot.source, field: snapshot.field },
      });
      if (!mounted.current) return;
      if (latest.current.text !== snapshot.text) {
        setError(t("Исходный текст изменился. Нажмите перевод ещё раз."));
      } else if (latest.current.targetText.trim()) {
        setPreview({ text: result.text, source: snapshot.text });
      } else {
        latest.current.apply(result.text);
        setNotice(formatMessage("Перевод добавлен в поле {0}. Проверьте текст и сохраните карточку.", target));
      }
    } catch (e) { setError(e instanceof Error ? t(e.message) : t("Не удалось перевести текст. Попробуйте ещё раз.")); }
    finally { setBusy(false); }
  }
  return <div className="listing-translation">
    <Button size="sm" variant="text" loading={busy} disabled={!props.text.trim()} onClick={translate}
      aria-label={name} title={name}><Globe />{props.source.toUpperCase()} → {target}</Button>
    {error && <Text size="caption" role="alert">{error}</Text>}
    {notice && <Text size="caption" role="status">{notice}</Text>}
    {preview && <div className="listing-stack">
      <Text size="caption">{t("В другом языке уже есть текст. Заменить его переводом?")}</Text>
      <TextareaField label={t("Предпросмотр перевода")} value={props.field === "description" ? new DOMParser().parseFromString(preview.text, "text/html").body.textContent || "" : preview.text} readOnly rows={4} />
      <div className="listing-inline">
        <Button size="sm" variant="secondary" disabled={props.text !== preview.source} onClick={() => {
          latest.current.apply(preview.text); setPreview(null);
          setNotice(formatMessage("Перевод добавлен в поле {0}. Проверьте текст и сохраните карточку.", target));
        }}>{t("Заменить переводом")}</Button>
        <Button size="sm" variant="text" onClick={() => setPreview(null)}>{t("Отмена")}</Button>
      </div>
      {props.text !== preview.source && <Text role="alert" size="caption">{t("Исходный текст изменился. Нажмите перевод ещё раз.")}</Text>}
    </div>}
  </div>;
}

export function TranslatePair({ label, value, onChange }: {
  label: string; value: { ru: string; uz: string }; onChange: (value: { ru: string; uz: string }) => void;
}) {
  return <div className="listing-stack">{(["ru", "uz"] as const).map(source =>
    <ListingTranslate key={source} label={`${label} · ${source.toUpperCase()}`} field="characteristic" source={source}
      text={value[source]} targetText={value[source === "ru" ? "uz" : "ru"]}
      apply={text => onChange({ ...value, [source === "ru" ? "uz" : "ru"]: text })} />)}</div>;
}
