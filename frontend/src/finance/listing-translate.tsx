import { serverMessage as diagnosticText } from "./i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Globe } from "@/icons";
import { api } from "./api";
import { Button, Text, TextareaField } from "./ui/primitives";
import { formatMessage, t } from "./i18n";

type Language = "ru" | "uz";
export type TranslationField = "title" | "short_description" | "description" | "composition" | "care" | "size_grid" | "characteristic";

export function ListingTranslate(props: {
  label: string; field: TranslationField; source: Language; text: string; targetText: string;
  apply: (target: Language, text: string) => void;
  children?: (action: ReactNode) => ReactNode;
}) {
  const latest = useRef(props);
  latest.current = props;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{ text: string; source: string; target: Language; detected_language: Language } | null>(null);
  const [undo, setUndo] = useState<{ target: Language; previous: string; text: string } | null>(null);
  const name = formatMessage("Перевести автоматически: {0}", props.label);
  const destination = (target: Language) => target === latest.current.source ? latest.current.text : latest.current.targetText;
  function applyResult(result: { text: string; target: Language; detected_language: Language }) {
    setUndo({ target: result.target, previous: destination(result.target), text: result.text });
    latest.current.apply(result.target, result.text);
    setNotice(formatMessage("Язык определён: {0} → {1}. Проверьте перевод и сохраните карточку.", result.detected_language.toUpperCase(), result.target.toUpperCase()));
  }
  async function translate() {
    if (busy) return;
    const snapshot = latest.current;
    setBusy(true); setError(""); setNotice(""); setPreview(null);
    try {
      const result = await api<{ text: string; target: Language; detected_language: Language }>("/api/birla/listing-translation", {
        method: "POST", body: { text: snapshot.text, field: snapshot.field },
      });
      if (!mounted.current) return;
      if (latest.current.text !== snapshot.text) {
        setError(t("Исходный текст изменился. Нажмите перевод ещё раз."));
      } else if (result.target !== snapshot.source && destination(result.target).trim()) {
        setPreview({ ...result, source: snapshot.text });
      } else {
        applyResult(result);
      }
    } catch (e) { setError(e instanceof Error ? t(e.message) : t("Не удалось перевести текст. Попробуйте ещё раз.")); }
    finally { setBusy(false); }
  }
  const action = <Button size="sm" variant="secondary" loading={busy} disabled={!props.text.trim()} onClick={translate}
    aria-label={name} title={name}><Globe />{t("Перевести")}</Button>;
  return <div className="listing-translation">
    {props.children ? props.children(action) : action}
    {error && <Text size="caption" role="alert">{diagnosticText(error)}</Text>}
    {notice && <Text size="caption" role="status">{notice}</Text>}
    {undo && <Button size="sm" variant="text" disabled={busy || destination(undo.target) !== undo.text}
      aria-label={formatMessage("Отменить перевод: {0}", props.label)} onClick={() => {
        latest.current.apply(undo.target, undo.previous); setUndo(null); setNotice("");
      }}>{t("Отменить перевод")}</Button>}
    {preview && <div className="listing-stack">
      <Text size="caption">{formatMessage("Язык определён: {0} → {1}", preview.detected_language.toUpperCase(), preview.target.toUpperCase())}</Text>
      <Text size="caption">{t("В другом языке уже есть текст. Заменить его переводом?")}</Text>
      <TextareaField label={t("Предпросмотр перевода")} value={props.field === "description" ? new DOMParser().parseFromString(preview.text, "text/html").body.textContent || "" : preview.text} readOnly rows={4} />
      <div className="listing-inline">
        <Button size="sm" variant="secondary" disabled={props.text !== preview.source} onClick={() => {
          applyResult(preview); setPreview(null);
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
      apply={(target, text) => onChange({ ...value, [target]: text })} />)}</div>;
}
