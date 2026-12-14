import { useState } from "react";
import {
  Button,
  Card,
  Field,
  Heading,
  Text,
  TextareaField,
} from "./ui/primitives";
import { Select } from "./ui/select";
import { Segments } from "./ui/segments";
import { ListingNumberField } from "./listing-number-field";
import { ListingMedia } from "./listing-media";
import { Groups, Properties, VariantFields } from "./uzum-card-variants";
import { cardOf, type Bilingual, type UzumCard } from "./uzum-card-model";
import type { Product } from "./listing-model";

function BilingualFields({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string;
  value: Bilingual;
  onChange: (v: Bilingual) => void;
  rows?: number;
}) {
  return (
    <div className="listing-fields">
      <TextareaField
        label={`${label} · RU`}
        rows={rows}
        value={value.ru}
        maxLength={10000}
        onChange={(e) => onChange({ ...value, ru: e.target.value })}
      />
      <TextareaField
        label={`${label} · UZ`}
        rows={rows}
        value={value.uz}
        maxLength={10000}
        onChange={(e) => onChange({ ...value, uz: e.target.value })}
      />
    </div>
  );
}
export function UzumCardForm({
  product: p,
  change,
  onBusy,
  onError,
}: {
  product: Product;
  change: (p: Partial<Product>) => void;
  onBusy: (v: boolean) => void;
  onError: (v: string) => void;
}) {
  const [step, setStep] = useState("content");
  const c = cardOf(p);
  const patch = (next: Partial<UzumCard>) =>
    change({ uzum_card: { ...c, ...next } });
  const media = { onBusy, onError };
  return (
    <>
      <Card>
        <Segments
          label="Шаг создания карточки"
          value={step}
          onChange={setStep}
          className="listing-steps"
          items={[
            ["content", "1. Карточка товара"],
            ["sku", "2. SKU и цены"],
            ["properties", "3. Свойства товара"],
          ]}
        />
      </Card>
      {step === "content" && (
        <>
          <Card className="listing-stack">
            <Heading>Категория и название</Heading>
            <Text size="label" tone="muted">
              Заполните название на двух языках. Для сохранения черновика
              достаточно русского названия.
            </Text>
            <Field
              label="Категория товара *"
              value={p.category_name}
              placeholder="Например: Книги / Художественная литература"
              hint="Укажите полный путь категории из каталога Uzum Seller."
              onChange={(e) => change({ category_name: e.target.value })}
            />
            <div className="listing-fields">
              <Field
                label="Название товара · RU *"
                value={p.title}
                maxLength={500}
                onChange={(e) => change({ title: e.target.value })}
              />
              <Field
                label="Название товара · UZ *"
                value={p.title_uz}
                maxLength={500}
                onChange={(e) => change({ title_uz: e.target.value })}
              />
              <Field
                label="Бренд"
                value={p.brand}
                maxLength={100}
                onChange={(e) => change({ brand: e.target.value })}
              />
              <div className="ui-field">
                <span>НДС *</span>
                <Select
                  label="НДС"
                  value={p.vat}
                  displayValue={p.vat ? undefined : "Выберите ставку"}
                  options={[
                    { value: "0", label: "0%" },
                    { value: "0.12", label: "12%" },
                  ]}
                  onChange={(vat) => change({ vat })}
                />
              </div>
            </div>
          </Card>
          <Card className="listing-stack">
            <Heading>Описание товара</Heading>
            <BilingualFields
              label="Краткое описание *"
              value={c.short_description}
              onChange={(short_description) => patch({ short_description })}
            />
            <Text size="label" tone="muted">
              Кратко опишите товар в 1–2 предложениях.
            </Text>
            <BilingualFields
              label="Полное описание *"
              rows={5}
              value={{ ru: p.description, uz: p.description_uz }}
              onChange={(v) =>
                change({ description: v.ru, description_uz: v.uz })
              }
            />
          </Card>
          <Card className="listing-stack">
            <Heading>Фотографии и видео</Heading>
            <ListingMedia
              label="Фотографии товара *"
              value={p.images}
              onChange={(images) => change({ images })}
              {...media}
            />
            <ListingMedia
              label="Видео товара"
              kind="video"
              limit={1}
              value={c.video ? [c.video] : []}
              onChange={(v) => patch({ video: v[0] || "" })}
              {...media}
            />
          </Card>
          <Groups card={c} change={patch} />
          <Card className="listing-stack">
            <Heading>Дополнительные поля</Heading>
            <Text size="label" tone="muted">
              Откройте только те разделы, которые нужны вашему товару.
            </Text>
            {(
              [
                ["composition", "Состав"],
                ["care", "Инструкция по уходу и эксплуатации"],
                ["size_grid", "Размерная сетка"],
              ] as const
            ).map(([key, label]) => (
              <details key={key}>
                <summary>{label}</summary>
                <BilingualFields
                  label={label}
                  value={c[key]}
                  onChange={(v) => patch({ [key]: v })}
                />
              </details>
            ))}
            <details>
              <summary>Сертификаты</summary>
              <ListingMedia
                label="Сертификаты товара"
                kind="certificate"
                value={c.certificates}
                onChange={(certificates) => patch({ certificates })}
                {...media}
              />
            </details>
          </Card>
        </>
      )}
      {step === "sku" && (
        <>
          <Card className="listing-stack">
            <Heading>SKU и штрихкод</Heading>
            <div className="listing-fields">
              <Field
                label="SKU магазина"
                value={c.shop_sku}
                maxLength={50}
                onChange={(e) => patch({ shop_sku: e.target.value })}
                hint="Короткое обозначение из настроек магазина Uzum."
              />
              <Field
                label="SKU товара *"
                value={p.offer_id}
                maxLength={64}
                onChange={(e) => change({ offer_id: e.target.value })}
              />
              <Field
                label="Штрихкод EAN-13"
                value={p.barcode}
                maxLength={13}
                inputMode="numeric"
                onChange={(e) => change({ barcode: e.target.value })}
                hint="Если своего нет, оставьте пустым. Uzum назначит его при публикации."
              />
              <Field
                label="ИКПУ *"
                value={c.ikpu}
                maxLength={30}
                inputMode="numeric"
                onChange={(e) => patch({ ikpu: e.target.value })}
              />
            </div>
            <Text size="label" tone="muted">
              ИКПУ и ставку НДС выбирает продавец по своему товару.
            </Text>
          </Card>
          <Card className="listing-stack">
            <Heading>Цена и скидка</Heading>
            <div className="listing-fields">
              <ListingNumberField
                label="Цена, сум *"
                value={p.price}
                onValue={(price) => change({ price })}
              />
              <ListingNumberField
                label="Скидка, сум"
                value={c.discount}
                onValue={(discount) => patch({ discount })}
              />
            </div>
            {c.discount > p.price && (
              <Text className="listing-error" role="alert">
                Скидка не может превышать цену.
              </Text>
            )}
            <Text>
              Цена продажи:{" "}
              <strong>
                {Math.max(0, p.price - c.discount).toLocaleString("ru-RU")} сум
              </strong>
            </Text>
            <Text size="label" tone="muted">
              Комиссию и сумму к выводу рассчитает Uzum по выбранной категории и
              условиям продажи.
            </Text>
          </Card>
          <Card className="listing-stack">
            <Heading>Габариты и вес в упаковке</Heading>
            <Text size="label" tone="muted">
              Размеры одной упакованной единицы, как в Uzum: миллиметры и
              граммы.
            </Text>
            <div className="listing-dimensions">
              {(
                [
                  ["length", "Длина, мм"],
                  ["width", "Ширина, мм"],
                  ["height", "Высота, мм"],
                ] as const
              ).map(([key, label]) => (
                <ListingNumberField
                  key={key}
                  label={label}
                  value={p[key] * 10}
                  onValue={(v) => change({ [key]: v / 10 })}
                />
              ))}
              <ListingNumberField
                label="Вес, г"
                value={p.weight}
                onValue={(weight) => change({ weight })}
              />
            </div>
          </Card>
          {(c.groups.length > 0 || c.variants.length > 0) && (
            <VariantFields product={p} changeCard={patch} {...media} />
          )}
        </>
      )}
      {step === "properties" && (
        <Card className="listing-stack">
          <Heading>Свойства товара для фильтров</Heading>
          <Text size="label" tone="muted">
            Свойства зависят от категории. Перенесите названия и значения из
            третьего шага Uzum Seller: например, язык книги, автор, переплёт.
            Категорийный справочник Uzum пока не подключён.
          </Text>
          <Properties
            value={c.properties}
            onChange={(properties) => patch({ properties })}
          />
          {c.variants.map((v, i) => (
            <details key={v.id}>
              <summary>{v.name}: свойства варианта</summary>
              <Properties
                value={v.properties}
                onChange={(properties) =>
                  patch({
                    variants: c.variants.map((x, n) =>
                      n === i ? { ...x, properties } : x,
                    ),
                  })
                }
              />
            </details>
          ))}
        </Card>
      )}
      <Card>
        <div className="listing-inline">
          {step !== "content" && (
            <Button
              variant="secondary"
              onClick={() => setStep(step === "sku" ? "content" : "sku")}
            >
              Назад
            </Button>
          )}
          {step !== "properties" && (
            <Button
              variant="primary"
              onClick={() => setStep(step === "content" ? "sku" : "properties")}
            >
              Далее
            </Button>
          )}
          <Text size="label" tone="muted">
            Изменения между шагами сохраняются в форме. Нажмите «Сохранить
            карточку», чтобы вернуться позже.
          </Text>
        </div>
      </Card>
    </>
  );
}
