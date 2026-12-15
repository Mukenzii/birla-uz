import { serverMessage as diagnosticText } from "./i18n";
import { formatMessage as localeMessage } from "./i18n";
import { t as uiText } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Button, Field, Text, TextareaField } from "./ui/primitives";
import { Select } from "./ui/select";
import type { Attribute, AttributeValue, Product } from "./listing-model";

export function AttributeField({
  attribute: a,
  product: p,
  value,
  onChange,
}: {
  attribute: Attribute;
  product: Product;
  value: AttributeValue[];
  onChange: (v: AttributeValue[]) => void;
}) {
  const label = `${uiText(a.name)}${a.unit ? `, ${uiText(a.unit)}` : ""}${a.required ? " *" : ""}`;
  if (a.unsupported)
    return (
      <Text tone="muted">
        {label}: {uiText("Заполните это поле в кабинете маркетплейса.")}
      </Text>
    );
  if (a.field)
    return (
      <Field
        label={label}
        value={String(p[a.field] || "")}
        required={a.required}
        onChange={(e) => onChange([{ value: e.target.value }])}
      />
    );
  if (a.multiline && !a.dictionary)
    return (
      <TextareaField
        label={label}
        hint={a.description}
        required={a.required}
        rows={3}
        value={value.map((v) => v.value).join("; ")}
        onChange={(e) =>
          onChange(e.target.value ? [{ value: e.target.value }] : [])
        }
      />
    );
  if (a.dictionary)
    return (
      <DictionaryField
        attribute={a}
        product={p}
        value={value}
        onChange={onChange}
      />
    );
  return (
    <Field
      label={label}
      value={value.map((x) => x.value).join("; ")}
      required={a.required}
      inputMode={a.numeric ? "decimal" : "text"}
      hint={
        [
          a.description,
          a.multiple && !a.numeric
            ? "Несколько значений — через точку с запятой"
            : "",
          a.max_count ? localeMessage("Не больше {0} значений", a.max_count) : "",
        ]
          .filter(Boolean)
          .map(uiText)
          .join(". ") || undefined
      }
      onChange={(e) =>
        onChange(
          e.target.value
            ? (a.multiple && !a.numeric
                ? e.target.value.split(";")
                : [e.target.value]
              ).map((v) => ({ value: a.numeric ? v.replace(",", ".") : v }))
            : [],
        )
      }
    />
  );
}
function DictionaryField({
  attribute: a,
  product: p,
  value,
  onChange,
}: {
  attribute: Attribute;
  product: Product;
  value: AttributeValue[];
  onChange: (v: AttributeValue[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<
    { id: number | string; value: string; label?: string }[]
  >([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  const search = async (next = false) => {
    const seq = ++request.current;
    setBusy(true);
    setError("");
    try {
      const d = await api<{
        result: { id: number | string; value: string; label?: string }[];
        has_next?: boolean;
      }>(
        `/api/birla/listings/dictionary${p.market === "wb" ? "/wb" : ""}?category_id=${p.category_id}&type_id=${p.type_id}&attribute_id=${a.id}&q=${encodeURIComponent(query)}&after=${next ? (p.market === "wb" ? items.length : items.at(-1)?.id || 0) : 0}`,
      );
      if (seq !== request.current) return;
      setItems(next ? [...items, ...d.result] : d.result);
      setHasMore(!!d.has_next && (p.market === "wb" || !query));
      if (!d.result.length) setError("Ничего не найдено. Измените запрос.");
    } catch (e) {
      if (seq === request.current) setError((e as Error).message);
    } finally {
      if (seq === request.current) setBusy(false);
    }
  };
  return (
    <div className="listing-stack listing-dictionary">
      <div className="listing-search">
        <Field
          label={`${uiText(a.name)}${a.required ? " *" : ""}`}
          value={query}
          hint={
            a.description || "Выберите значение из справочника маркетплейса"
          }
          placeholder={
            value.length
              ? value.map((v) => v.value).join(", ")
              : "Найти значение"
          }
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          variant="secondary"
          loading={busy}
          aria-label={localeMessage("Найти: {0}", a.name)}
          onClick={() => search()}
        >
          {uiText("Найти")}
        </Button>
      </div>
      {items.length > 0 && (
        <Select
          label={a.name}
          value={String(value[0]?.dictionary_value_id || value[0]?.value || "")}
          displayValue={value.map((v) => v.value).join(", ") || undefined}
          options={items.map((x) => ({
            value: String(x.id),
            label: x.label || x.value,
          }))}
          onChange={(id) => {
            const item = items.find((x) => String(x.id) === id);
            if (item) {
              const v: AttributeValue =
                p.market === "wb"
                  ? { value: item.value }
                  : { dictionary_value_id: Number(item.id), value: item.value };
              if (
                a.multiple &&
                a.max_count &&
                value.length >= a.max_count &&
                !value.some((x) => x.value === v.value)
              ) {
                setError(
                  localeMessage("Не больше {0} значений. Уберите лишнее значение.", a.max_count),
                );
                return;
              }
              setError("");
              onChange(
                a.multiple
                  ? [...value.filter((x) => x.value !== v.value), v]
                  : [v],
              );
            }
          }}
        />
      )}
      {value.length > 0 && (
        <div className="listing-inline">
          {value.map((v) => (
            <Button
              size="sm"
              variant="ghost"
              key={v.dictionary_value_id || v.value}
              title={uiText("Убрать значение")}
              onClick={() => onChange(value.filter((x) => x !== v))}
            >
              {v.value} ×
            </Button>
          ))}
        </div>
      )}
      {hasMore && (
        <Button variant="text" loading={busy} onClick={() => search(true)}>
          {uiText("Ещё значения")}
        </Button>
      )}
      {error && (
        <p role="alert" className="listing-error">
          {diagnosticText(error)}
        </p>
      )}
    </div>
  );
}
