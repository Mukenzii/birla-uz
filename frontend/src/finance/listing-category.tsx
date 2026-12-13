import { useEffect, useState } from "react";
import { api } from "./api";
import { Button, Field, Heading, Text } from "./ui/primitives";
import { Select } from "./ui/select";
import type {
  Attribute,
  AttributeValue,
  Category,
  Product,
} from "./listing-model";

export function ListingCategory({
  product,
  change,
}: {
  product: Product;
  change: (p: Partial<Product>) => void;
}) {
  const [query, setQuery] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [attrs, setAttrs] = useState<Attribute[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const search = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ items: Category[]; more: boolean }>(
        `/api/birla/listings/categories/${product.market}?q=${encodeURIComponent(query)}`,
      );
      setCategories(result.items);
      setMore(result.more);
      if (!result.items.length)
        setError("Категории не найдены. Попробуйте другое название.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let active = true;
    setAttrs([]);
    setError("");
    if (product.category_id && product.market !== "uzum") {
      setBusy(true);
      api<Attribute[]>(
        `/api/birla/listings/attributes/${product.market}?category_id=${product.category_id}&type_id=${product.type_id}`,
      )
        .then((data) => {
          if (active) setAttrs(data);
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }
    return () => {
      active = false;
    };
  }, [product.category_id, product.type_id, product.market]);
  const setAttribute = (id: number, value: AttributeValue[]) =>
    change({ attributes: { ...product.attributes, [id]: value } });
  return (
    <div className="listing-stack">
      <Heading>Категория и характеристики</Heading>
      <div className="listing-search">
        <Field
          label="Найти категорию"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Например, книги"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void search();
            }
          }}
        />
        <Button variant="secondary" loading={busy} onClick={search}>
          Найти
        </Button>
      </div>
      {(categories.length > 0 || product.category_id > 0) && (
        <Select
          label="Категория"
          value={`${product.category_id}:${product.type_id}`}
          displayValue={product.category_name || undefined}
          options={[
            ...(product.category_id &&
            !categories.some(
              (c) =>
                c.id === product.category_id && c.type_id === product.type_id,
            )
              ? [
                  {
                    value: `${product.category_id}:${product.type_id}`,
                    label: product.category_name,
                  },
                ]
              : []),
            ...categories.map((x) => ({
              value: `${x.id}:${x.type_id}`,
              label: x.path,
            })),
          ]}
          onChange={(value) => {
            const c = categories.find((x) => `${x.id}:${x.type_id}` === value);
            if (c)
              change({
                category_id: c.id,
                type_id: c.type_id,
                category_name: c.path,
                attributes: {},
              });
          }}
        />
      )}
      {more && (
        <Text tone="muted" size="label">
          Показаны первые 100 категорий. Уточните название.
        </Text>
      )}
      {error && (
        <p role="alert" className="listing-error">
          {error}
        </p>
      )}
      {product.category_id > 0 && (
        <Text tone="muted" size="label">
          Поля со звёздочкой обязательны для этой категории.
        </Text>
      )}
      <div className="listing-fields">
        {attrs
          .filter((a) => a.required)
          .map((a) => (
            <AttributeField
              key={a.id}
              attribute={a}
              product={product}
              value={product.attributes[a.id] || []}
              onChange={(v) => setAttribute(a.id, v)}
            />
          ))}
      </div>
      {attrs.some((a) => !a.required) && (
        <details>
          <summary>Необязательные характеристики</summary>
          <div className="listing-fields">
            {attrs
              .filter((a) => !a.required)
              .map((a) => (
                <AttributeField
                  key={a.id}
                  attribute={a}
                  product={product}
                  value={product.attributes[a.id] || []}
                  onChange={(v) => setAttribute(a.id, v)}
                />
              ))}
          </div>
        </details>
      )}
    </div>
  );
}
function AttributeField({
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
  const label = `${a.name}${a.unit ? `, ${a.unit}` : ""}${a.required ? " *" : ""}`;
  if (a.complex)
    return (
      <Text tone="muted">
        {label}: составную характеристику нужно заполнить в кабинете
        маркетплейса.
      </Text>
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
      inputMode={a.numeric ? "decimal" : "text"}
      hint={
        a.multiple && !a.numeric
          ? "Несколько значений — через точку с запятой"
          : undefined
      }
      onChange={(e) =>
        onChange(
          e.target.value
            ? (a.multiple && !a.numeric
                ? e.target.value.split(";")
                : [e.target.value]
              ).map((v) => ({ value: v }))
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
  const [items, setItems] = useState<{ id: number; value: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const search = async (next = false) => {
    setBusy(true);
    setError("");
    try {
      const d = await api<{
        result: { id: number; value: string }[];
        has_next?: boolean;
      }>(
        `/api/birla/listings/dictionary?category_id=${p.category_id}&type_id=${p.type_id}&attribute_id=${a.id}&q=${encodeURIComponent(query)}&after=${next ? items.at(-1)?.id || 0 : 0}`,
      );
      setItems(next ? [...items, ...d.result] : d.result);
      setHasMore(!!d.has_next && !query);
      if (!d.result.length) setError("Ничего не найдено. Измените запрос.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="listing-stack listing-dictionary">
      <div className="listing-search">
        <Field
          label={`${a.name}${a.required ? " *" : ""}`}
          value={query}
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
          aria-label={`Найти: ${a.name}`}
          onClick={() => search()}
        >
          Найти
        </Button>
      </div>
      {items.length > 0 && (
        <Select
          label={a.name}
          value={String(value[0]?.dictionary_value_id || "")}
          displayValue={value.map((v) => v.value).join(", ") || undefined}
          options={items.map((x) => ({ value: String(x.id), label: x.value }))}
          onChange={(id) => {
            const item = items.find((x) => String(x.id) === id);
            if (item) {
              const v = { dictionary_value_id: item.id, value: item.value };
              onChange(
                a.multiple
                  ? [
                      ...value.filter((v) => v.dictionary_value_id !== item.id),
                      v,
                    ]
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
              key={v.dictionary_value_id}
              title="Убрать значение"
              onClick={() => onChange(value.filter((x) => x !== v))}
            >
              {v.value} ×
            </Button>
          ))}
        </div>
      )}
      {hasMore && (
        <Button variant="text" loading={busy} onClick={() => search(true)}>
          Ещё значения
        </Button>
      )}
      {error && (
        <p role="alert" className="listing-error">
          {error}
        </p>
      )}
    </div>
  );
}
