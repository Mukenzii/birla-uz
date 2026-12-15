import { formatMessage as localeMessage } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { useLanguage, t as uiText } from "./i18n";
import { TranslatePair } from "./listing-translate";
import { useEffect, useState } from "react";
import { api } from "./api";
import { Button, Field, Text } from "./ui/primitives";
import { Select } from "./ui/select";
import { Properties } from "./uzum-card-variants";
import type {
  Specifications,
  SpecificationValue,
  CardProperty,
} from "./uzum-card-model";

type SpecField = {
  code: string;
  name: string;
  name_uz?: string;
  required: boolean;
  type: string;
  localizable: boolean;
  max_values: number;
  min: number | null;
  max: number | null;
  integer: boolean;
  options: SpecificationValue[];
};
export function UzumProperties({
  category,
  value,
  onChange,
  legacy,
  onLegacy,
}: {
  category: number;
  value: Specifications;
  onChange: (value: Specifications) => void;
  legacy: CardProperty[];
  onLegacy: (value: CardProperty[]) => void;
}) {
  const language = useLanguage();
  const [schema, setSchema] = useState<{
    available: boolean;
    fields: SpecField[];
  } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setSchema(null);
    setError("");
    if (category)
      api<{ available: boolean; fields: SpecField[] }>(
        `/api/birla/listings/uzum-schema?category_id=${category}`,
      )
        .then((x) => {
          if (active) setSchema(x);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [category, retry]);
  if (!category)
    return <Text tone="muted">{uiText("Сначала выберите категорию на первом шаге.")}</Text>;
  if (error)
    return (
      <div className="listing-stack">
        <Text role="alert">{uiText(error)}</Text>
        <Button onClick={() => setRetry((x) => x + 1)}>{uiText("Повторить")}</Button>
      </div>
    );
  if (!schema) return <Skeleton shape="form" />;
  if (!schema.available)
    return (
      <div className="listing-stack">
        <Text tone="muted" size="label">
          {uiText("Справочник свойств для этой категории ещё не загружен. Укажите свойства из Uzum Seller вручную.")}
        </Text>
        <Properties value={legacy} onChange={onLegacy} />
      </div>
    );
  return (
    <div className="listing-stack">
      <Text size="label" tone="muted">
        {uiText("Свойства и варианты из справочника Uzum Seller. Поля со звёздочкой обязательны.")}
      </Text>
      <div className="listing-fields">
        {schema.fields.map((f) => {
          const fieldName = language === "uz" && f.name_uz ? f.name_uz : uiText(f.name);
          const rows = value[f.code]?.length
            ? value[f.code]
            : [{ code: "", value: "", value_uz: "" }];
          const update = (i: number, next: SpecificationValue) =>
            onChange({
              ...value,
              [f.code]: rows.map((x, n) => (n === i ? next : x)),
            });
          return (
            <div className="listing-stack" key={f.code}>
              {rows.map((row, i) => (
                <div className="listing-stack" key={i}>
                  {f.type === "enum" ? (
                    <div className="ui-field">
                      <span>
                        {fieldName}
                        {f.required ? " *" : ""}
                      </span>
                      <Select
                        label={fieldName}
                        value={row.code}
                        options={[
                          { value: "", label: "Выберите значение" },
                          ...f.options.map((x) => ({
                            value: x.code,
                            label: language === "uz" ? x.value_uz || uiText(x.value) : uiText(x.value),
                          })),
                        ]}
                        onChange={(code) =>
                          update(
                            i,
                            f.options.find((x) => x.code === code) || {
                              code: "",
                              value: "",
                              value_uz: "",
                            },
                          )
                        }
                      />
                    </div>
                  ) : (
                    <Field
                      label={`${fieldName}${f.localizable ? " · RU" : ""}${f.required ? " *" : ""}`}
                      value={row.value}
                      inputMode={f.type === "numeric" ? "numeric" : undefined}
                      maxLength={1000}
                      hint={
                        uiText(f.type === "numeric"
                          ? [
                              f.min !== null && localeMessage("От {0}", f.min),
                              f.max !== null && localeMessage("до {0}", f.max),
                              f.integer && "целое число",
                            ]
                              .filter(Boolean)
                              .map(uiText)
                              .join(" · ")
                          : undefined)
                      }
                      onChange={(e) =>
                        update(i, { ...row, value: e.target.value })
                      }
                    />
                  )}
                  {f.type === "string" && f.localizable && (
                    <Field
                      label={`${fieldName} · UZ${f.required ? " *" : ""}`}
                      value={row.value_uz}
                      maxLength={1000}
                      onChange={(e) =>
                        update(i, { ...row, value_uz: e.target.value })
                      }
                    />
                  )}
                  {f.type === "string" && f.localizable && <TranslatePair label={fieldName}
                    value={{ ru: row.value, uz: row.value_uz }}
                    onChange={next => update(i, { ...row, value: next.ru, value_uz: next.uz })} />}
                  {rows.length > 1 && (
                    <Button
                      size="sm"
                      variant="text"
                      onClick={() =>
                        onChange({
                          ...value,
                          [f.code]: rows.filter((_, n) => n !== i),
                        })
                      }
                    >
                      {uiText("Убрать значение")}
                    </Button>
                  )}
                </div>
              ))}
              {f.max_values > 1 && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={rows.length >= f.max_values}
                  onClick={() =>
                    onChange({
                      ...value,
                      [f.code]: [
                        ...rows,
                        { code: "", value: "", value_uz: "" },
                      ],
                    })
                  }
                >
                  {uiText("Добавить: ")}{fieldName.toLowerCase()} · {rows.length}/
                  {f.max_values}
                </Button>
              )}
            </div>
          );
        })}
      </div>
      {legacy.length > 0 && (
        <details>
          <summary>{uiText("Ранее введённые свойства")}</summary>
          <Properties value={legacy} onChange={onLegacy} />
        </details>
      )}
    </div>
  );
}
