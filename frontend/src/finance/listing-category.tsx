import { serverMessage as diagnosticText } from "./i18n";
import { formatMessage as localeMessage } from "./i18n";
import { t as uiText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { useEffect, useState, useRef } from "react";
import { AttributeField } from "./listing-attribute";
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
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const searchVersion = useRef(0);
  useEffect(
    () => () => {
      searchVersion.current++;
    },
    [],
  );
  const search = async () => {
    const seq = ++searchVersion.current;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ items: Category[]; more: boolean }>(
        `/api/birla/listings/categories/${product.market}?q=${encodeURIComponent(query)}`,
      );
      if (seq !== searchVersion.current) return;
      setCategories(result.items);
      setMore(result.more);
      if (!result.items.length)
        setError("Категории не найдены. Попробуйте другое название.");
    } catch (e) {
      if (seq === searchVersion.current) setError((e as Error).message);
    } finally {
      if (seq === searchVersion.current) setBusy(false);
    }
  };
  useEffect(() => {
    let active = true;
    setAttrs([]);
    setLoaded(false);
    setError("");
    if (product.category_id && product.market !== "uzum") {
      setBusy(true);
      api<Attribute[]>(
        `/api/birla/listings/attributes/${product.market}?category_id=${product.category_id}&type_id=${product.type_id}`,
      )
        .then((data) => {
          if (active) {
            setAttrs(data);
            setLoaded(true);
          }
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
  }, [product.category_id, product.type_id, product.market, retry]);
  const setAttribute = (a: Attribute, value: AttributeValue[]) => {
    if (a.field)
      change({
        [a.field]: ["length", "width", "height", "weight"].includes(a.field)
          ? Number(value[0]?.value || 0)
          : value[0]?.value || "",
      });
    else change({ attributes: { ...product.attributes, [a.id]: value } });
  };
  const required = attrs.filter((a) => a.required);
  const filled = required.filter((a) =>
    a.field
      ? !!product[a.field]
      : product.attributes[a.id]?.some(
          (v) => v.value.trim() || v.dictionary_value_id,
        ),
  ).length;
  return (
    <div className="listing-stack">
      <Heading>
        {product.market === "uzum"
          ? "Категория товара"
          : "Категория и характеристики"}
      </Heading>
      <Text tone="muted" size="label">
        {product.market === "uzum"
          ? "Найдите категорию по названию на русском или узбекском. Каталог Uzum Seller от 14 декабря 2026."
          : localeMessage("Выберите категорию — обязательные поля загрузятся из {0}.", product.market === "wb" ? "Wildberries" : "Ozon")}
      </Text>
      <div className="listing-search">
        <Field
          label={uiText("Найти категорию")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={uiText("Например, книги")}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void search();
            }
          }}
        />
        <Button variant="secondary" loading={busy} onClick={search}>
          {uiText("Найти")}
        </Button>
      </div>
      {(categories.length > 0 || product.category_id > 0) && (
        <Select
          label={
            product.market === "ozon"
              ? "Категория и тип товара *"
              : "Категория товара *"
          }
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
            if (c && (c.id !== product.category_id || c.type_id !== product.type_id))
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
          {uiText("Показаны первые 100 категорий. Уточните название.")}
        </Text>
      )}
      {error && (
        <div>
          <p role="alert" className="listing-error">
            {diagnosticText(error)}
          </p>
          {product.market !== "uzum" && product.category_id > 0 && !loaded && (
            <Button variant="secondary" onClick={() => setRetry((v) => v + 1)}>
              {uiText("Повторить загрузку полей")}
            </Button>
          )}
        </div>
      )}
      {busy && (
        <Skeleton shape="form" />
      )}
      {loaded && (
        <Text role="status" size="label">
          {uiText("Обязательные характеристики:")} {filled} {uiText("из")} {required.length} {uiText("заполнено")}
        </Text>
      )}
      {product.category_id > 0 && (
        <Text tone="muted" size="label">
          {uiText("Поля со звёздочкой обязательны для этой категории.")}
        </Text>
      )}
      {attrs.some((a) => a.complex) && (
        <Text tone="muted" size="label">
          {uiText("Связанные характеристики заполняются одним комплектом значений.")}
        </Text>
      )}
      <div className="listing-fields">
        {attrs
          .filter((a) => a.required)
          .map((a) => (
            <AttributeField
              key={`${product.category_id}:${product.type_id}:${a.id}`}
              attribute={a}
              product={product}
              value={product.attributes[a.id] || []}
              onChange={(v) => setAttribute(a, v)}
            />
          ))}
      </div>
      {attrs.some((a) => !a.required) && (
        <details>
          <summary>{uiText("Необязательные характеристики")}</summary>
          <div className="listing-fields">
            {attrs
              .filter((a) => !a.required)
              .map((a) => (
                <AttributeField
                  key={`${product.category_id}:${product.type_id}:${a.id}`}
                  attribute={a}
                  product={product}
                  value={product.attributes[a.id] || []}
                  onChange={(v) => setAttribute(a, v)}
                />
              ))}
          </div>
        </details>
      )}
    </div>
  );
}
