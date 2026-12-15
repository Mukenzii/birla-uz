import { getLocale } from "./i18n";
import { formatMessage as localizedMessage } from "./i18n";
import { t as localize } from "./i18n";
import { TranslatePair } from "./listing-translate";
import { Button, Card, Field, Heading, Text } from "./ui/primitives";
import { Select } from "./ui/select";
import { ListingNumberField } from "./listing-number-field";
import { ListingMedia } from "./listing-media";
import {
  cardOf,
  makeVariants,
  type CardGroup,
  type CardProperty,
  type CardVariant,
  type UzumCard,
} from "./uzum-card-model";
import type { Product } from "./listing-model";

export function Properties({
  value,
  onChange,
}: {
  value: CardProperty[];
  onChange: (v: CardProperty[]) => void;
}) {
  return (
    <div className="listing-stack">
      {value.map((row, i) => (
        <div className="listing-property-row" key={i}>
          <Field
            label={localizedMessage("Свойство {0}", i + 1)}
            value={row.name}
            placeholder={localize("Например, язык книги")}
            onChange={(e) =>
              onChange(
                value.map((x, n) =>
                  n === i ? { ...x, name: e.target.value } : x,
                ),
              )
            }
          />
          <Field
            label={localizedMessage("Значение {0}", i + 1)}
            value={row.value}
            onChange={(e) =>
              onChange(
                value.map((x, n) =>
                  n === i ? { ...x, value: e.target.value } : x,
                ),
              )
            }
          />
          <Button
            variant="text"
            aria-label={localizedMessage("Убрать свойство {0}", i + 1)}
            onClick={() => onChange(value.filter((_, n) => n !== i))}
          >{localize("Убрать")}</Button>
        </div>
      ))}
      <Button
        variant="secondary"
        disabled={value.length >= 100}
        onClick={() => onChange([...value, { name: "", value: "" }])}
      >{localize("Добавить свойство")}</Button>
    </div>
  );
}
export function Groups({
  card,
  change,
}: {
  card: UzumCard;
  change: (c: Partial<UzumCard>) => void;
}) {
  const update = (index: number, patch: Partial<CardGroup>) =>
    change({
      groups: card.groups.map((g, i) => (i === index ? { ...g, ...patch } : g)),
    });
  return (
    <Card className="listing-stack">
      <Heading>{localize("Характеристики и варианты")}</Heading>
      <Text size="label" tone="muted">{localize("Цвет, размер или другие отличия одного товара. До 5 групп, из них до 3 собственных. Если вариантов нет, пропустите этот блок.")}</Text>
      {card.groups.map((g, i) => (
        <div className="listing-variant" key={g.id}>
          <div className="listing-inline">
            <Heading level={3}>{localize("Группа")}{i + 1}</Heading>
            <Button
              variant="text"
              onClick={() =>
                change({ groups: card.groups.filter((_, n) => n !== i) })
              }
            >{localize("Убрать группу")}</Button>
          </div>
          <Select
            label={localizedMessage("Тип характеристики {0}", i + 1)}
            value={g.kind}
            options={[
              { value: "color", label: "Цвет" },
              { value: "size", label: "Размер" },
              { value: "custom", label: "Своя характеристика" },
            ]}
            onChange={(v) =>
              update(i, {
                kind: v as CardGroup["kind"],
                name:
                  v === "color"
                    ? { ru: "Цвет", uz: "Rang" }
                    : v === "size"
                      ? { ru: "Размер", uz: "O‘lcham" }
                      : g.name,
              })
            }
          />
          <div className="listing-fields">
            <Field
              label={localize("Характеристика · RU")}
              value={g.name.ru}
              onChange={(e) =>
                update(i, { name: { ...g.name, ru: e.target.value } })
              }
            />
            <Field
              label={localize("Характеристика · UZ")}
              value={g.name.uz}
              onChange={(e) =>
                update(i, { name: { ...g.name, uz: e.target.value } })
              }
            />
          </div>
          <TranslatePair label={localizedMessage("Характеристика {0}", i + 1)} value={g.name} onChange={name => update(i, { name })} />
          {g.values.map((v, j) => (
            <div className="listing-property-row" key={j}>
              <Field
                label={localizedMessage("Значение {0} · RU", j + 1)}
                value={v.ru}
                onChange={(e) =>
                  update(i, {
                    values: g.values.map((x, n) =>
                      n === j ? { ...x, ru: e.target.value } : x,
                    ),
                  })
                }
              />
              <Field
                label={localizedMessage("Значение {0} · UZ", j + 1)}
                value={v.uz}
                onChange={(e) =>
                  update(i, {
                    values: g.values.map((x, n) =>
                      n === j ? { ...x, uz: e.target.value } : x,
                    ),
                  })
                }
              />
              <TranslatePair label={localizedMessage("Значение {0}", j + 1)} value={v} onChange={next => update(i, {
                values: g.values.map((x, n) => n === j ? { ...x, ...next } : x),
              })} />
              <Button
                variant="text"
                aria-label={localizedMessage("Убрать значение {0}", j + 1)}
                onClick={() =>
                  update(i, { values: g.values.filter((_, n) => n !== j) })
                }
              >{localize("Убрать")}</Button>
            </div>
          ))}
          <Button
            variant="secondary"
            disabled={g.values.length >= 50}
            onClick={() =>
              update(i, {
                values: [
                  ...g.values,
                  { id: crypto.randomUUID(), ru: "", uz: "" },
                ],
              })
            }
          >{localize("Добавить значение")}</Button>
        </div>
      ))}
      <Button
        variant="secondary"
        disabled={card.groups.length >= 5}
        onClick={() =>
          change({
            groups: [
              ...card.groups,
              {
                id: crypto.randomUUID(),
                kind: "custom",
                name: { ru: "", uz: "" },
                values: [{ id: crypto.randomUUID(), ru: "", uz: "" }],
              },
            ],
          })
        }
      >{localize("Добавить характеристику")}</Button>
    </Card>
  );
}
export function VariantFields({
  product,
  changeCard,
  onBusy,
  onError,
}: {
  product: Product;
  changeCard: (c: Partial<UzumCard>) => void;
  onBusy: (v: boolean) => void;
  onError: (v: string) => void;
}) {
  const card = cardOf(product);
  const update = (index: number, patch: Partial<CardVariant>) =>
    changeCard({
      variants: card.variants.map((v, i) =>
        i === index ? { ...v, ...patch } : v,
      ),
    });
  return (
    <Card className="listing-stack">
      <Heading>{localize("Варианты SKU")}</Heading>
      <Text size="label" tone="muted">{localize("Сформируйте варианты из характеристик первого шага. Изменённые цены и размеры сохраняются для прежних комбинаций.")}</Text>
      <Button
        variant="secondary"
        disabled={!card.groups.length}
        onClick={() => {
          try {
            changeCard({ variants: makeVariants(product) });
            onError("");
          } catch (e) {
            onError((e as Error).message);
          }
        }}
      >
        {card.variants.length ? "Обновить варианты" : "Сформировать варианты"}
      </Button>
      {!card.groups.length && card.variants.length > 0 && <Button variant="secondary" onClick={() => changeCard({variants:[]})}>{localize("Убрать прежние варианты")}</Button>}
      {card.variants.map((v, i) => (
        <details
          className="listing-variant"
          key={v.id}
          open={card.variants.length === 1 || undefined}
        >
          <summary>
            {v.name || localizedMessage("Вариант {0}", i + 1)} · {v.sku}
          </summary>
          <div className="listing-stack">
            <div className="listing-fields">
              <Field
                label={localize("SKU варианта")}
                value={v.sku}
                onChange={(e) => update(i, { sku: e.target.value })}
              />
              <Field
                label={localize("Штрихкод EAN-13")}
                value={v.barcode}
                maxLength={13}
                onChange={(e) => update(i, { barcode: e.target.value })}
              />
              <Field
                label={localize("ИКПУ варианта")}
                value={v.ikpu}
                onChange={(e) => update(i, { ikpu: e.target.value })}
              />
              <ListingNumberField
                label={localize("Цена варианта, сум")}
                value={v.price}
                onValue={(price) => update(i, { price })}
              />
              <ListingNumberField
                label={localize("Скидка варианта, сум")}
                value={v.discount}
                onValue={(discount) => update(i, { discount })}
              />
            </div>
            <Text>{localize("Цена продажи:")}{" "}
              {Math.max(0, v.price - v.discount).toLocaleString(getLocale())}{localize("сум")}</Text>
            <div className="listing-dimensions">
              {(
                [
                  ["length", "Длина, мм"],
                  ["width", "Ширина, мм"],
                  ["height", "Высота, мм"],
                  ["weight", "Вес, г"],
                ] as const
              ).map(([key, label]) => (
                <ListingNumberField
                  key={key}
                  label={label}
                  value={v[key]}
                  onValue={(n) => update(i, { [key]: n })}
                />
              ))}
            </div>
            <ListingMedia
              label={localizedMessage("Фото варианта {0}", i + 1)}
              value={v.images}
              onChange={(images) => update(i, { images })}
              onBusy={onBusy}
              onError={onError}
            />
          </div>
        </details>
      ))}
    </Card>
  );
}
