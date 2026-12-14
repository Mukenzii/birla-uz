import { ListingTranslate, type TranslationField } from "./listing-translate";
import { useState } from "react";
import { t } from "./i18n";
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
import { UzumProperties } from "./uzum-properties";
import { ListingCategory } from "./listing-category";
import { Checkbox } from "./ui/checkbox";
import { RichTextField } from "./ui/rich-text-field";
import { Groups, VariantFields } from "./uzum-card-variants";
import { cardOf, type Bilingual, type UzumCard } from "./uzum-card-model";
import type { Product } from "./listing-model";

function BilingualFields({
  label,
  value,
  onChange,
  rows = 3,
  maxLength = 28000,
  field,
}: {
  label: string;
  field: TranslationField;
  value: Bilingual;
  onChange: (v: Bilingual) => void;
  rows?: number;
  maxLength?: number;
}) {
  return (
    <div className="listing-fields">
      {(["uz", "ru"] as const).map(lang =>
        <ListingTranslate key={lang} label={`${label} · ${lang.toUpperCase()}`} field={field} source={lang}
          text={value[lang]} targetText={value[lang === "uz" ? "ru" : "uz"]}
          apply={(target, text) => onChange({ ...value, [target]: text })}>
          {action => <TextareaField label={`${label} · ${lang.toUpperCase()}`} labelAction={action} rows={rows} value={value[lang]}
            maxLength={maxLength} hint={`${value[lang].length} / ${maxLength}`}
            onChange={e => onChange({ ...value, [lang]: e.target.value })} />}
        </ListingTranslate>)}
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
            <ListingCategory
              product={p}
              change={(next) =>
                change({
                  ...next,
                  uzum_card: {
                    ...c,
                    groups: [],
                    variants: [],
                    properties: [],
                    specifications: {},
                  },
                })
              }
            />
            <Text size="label" tone="muted">
              При изменении категории характеристики и варианты очищаются.
            </Text>
          </Card>
          <Card className="listing-stack">
            <Heading>Название товара</Heading>
            <Text size="label" tone="muted">
              Заполните название на двух языках. Для сохранения черновика
              достаточно русского названия.
            </Text>
            <div className="listing-fields">
              {(["uz", "ru"] as const).map(lang =>
                <ListingTranslate key={lang} label={`Название товара · ${lang.toUpperCase()}`} field="title" source={lang}
                  text={lang === "uz" ? p.title_uz : p.title} targetText={lang === "uz" ? p.title : p.title_uz}
                  apply={(target, text) => change({ [target === "uz" ? "title_uz" : "title"]: text })}>
                  {action => <Field label={`Название товара · ${lang.toUpperCase()} *`} labelAction={action}
                    value={lang === "uz" ? p.title_uz : p.title}
                    maxLength={90} hint={`${(lang === "uz" ? p.title_uz : p.title).length} / 90`}
                    onChange={e => change({ [lang === "uz" ? "title_uz" : "title"]: e.target.value })} />}
                </ListingTranslate>)}
            </div>
            <Text size="caption" tone="muted">{t("Нажмите «Перевести»: язык определяется по тексту автоматически. Узбекский переводится на русский, русский — на узбекский.")}</Text>
          </Card>
          {p.category_id > 0 && (
            <Card className="listing-stack">
              <Heading>Производство и бренд</Heading>
              <div className="listing-fields">
                <div className="listing-stack">
                  <Field
                    label="Страна производства"
                    value={c.country}
                    disabled={c.no_country}
                    onChange={(e) => patch({ country: e.target.value })}
                  />
                  <label className="listing-inline">
                    <Checkbox
                      checked={c.no_country}
                      onChange={(e) => patch({ no_country: e.target.checked })}
                    />
                    Отсутствует страна производства
                  </label>
                </div>
                <div className="listing-stack">
                  <Field
                    label="Бренд *"
                    value={p.brand}
                    disabled={c.no_brand}
                    onChange={(e) => change({ brand: e.target.value })}
                  />
                  <label className="listing-inline">
                    <Checkbox
                      checked={c.no_brand}
                      onChange={(e) => patch({ no_brand: e.target.checked })}
                    />
                    Отсутствует бренд
                  </label>
                </div>
                <div className="listing-stack">
                  <Field
                    label="Модель"
                    value={c.model}
                    disabled={c.no_model}
                    onChange={(e) => patch({ model: e.target.value })}
                  />
                  <label className="listing-inline">
                    <Checkbox
                      checked={c.no_model}
                      onChange={(e) => patch({ no_model: e.target.checked })}
                    />
                    Отсутствует модель
                  </label>
                </div>
                <ListingNumberField
                  label="Гарантия, месяцев"
                  value={c.warranty}
                  onValue={(warranty) =>
                    patch({ warranty: Math.floor(warranty) })
                  }
                />
              </div>
            </Card>
          )}
          <Card className="listing-stack">
            <Heading>Описание товара</Heading>
            <BilingualFields
              label="Краткое описание"
              field="short_description"
              maxLength={390}
              value={c.short_description}
              onChange={(short_description) => patch({ short_description })}
            />
            <Text size="label" tone="muted">
              Кратко опишите товар в 1–2 предложениях.
            </Text>
            {(
              [
                ["description_uz", "UZ"],
                ["description", "RU"],
              ] as const
            ).map(([key, lang]) => (
              <ListingTranslate key={key} label={`Описание товара · ${lang}`} field="description" source={lang === "UZ" ? "uz" : "ru"}
                text={p[key]} targetText={p[key === "description" ? "description_uz" : "description"]}
                apply={(target, text) => change({ [target === "uz" ? "description_uz" : "description"]: text })}>
              {action => <RichTextField
                label={`Описание товара · ${lang} *`} labelAction={action}
                value={p[key]}
                onChange={(v) => change({ [key]: v })}
                imageControl={(insert) => (
                  <details>
                    <summary>Добавить изображение в описание</summary>
                    <ListingMedia
                      label={`Изображение в описание · ${lang}`}
                      kind="description"
                      limit={1}
                      value={[]}
                      onChange={(urls) => urls[0] && insert(urls[0])}
                      {...media}
                    />
                  </details>
                )}
              />}
              </ListingTranslate>
            ))}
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
            <ListingMedia
              label="Фото 360"
              kind="photo360"
              limit={1}
              value={c.photo360 ? [c.photo360] : []}
              onChange={(v) => patch({ photo360: v[0] || "" })}
              {...media}
            />
          </Card>
          {p.category_id > 0 ? (
            <Groups card={c} change={patch} />
          ) : (
            <Card>
              <Text tone="muted">
                Добавить характеристику можно после выбора категории.
              </Text>
            </Card>
          )}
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
                  field={key}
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
          <UzumProperties
            category={p.category_id}
            value={c.specifications}
            onChange={(specifications) => patch({ specifications })}
            legacy={c.properties}
            onLegacy={(properties) => patch({ properties })}
          />
          {c.variants.map((v, i) => (
            <details key={v.id}>
              <summary>{v.name}: свойства варианта</summary>
              <UzumProperties
                category={p.category_id}
                value={{ ...c.specifications, ...v.specifications }}
                onChange={(specifications) =>
                  patch({
                    variants: c.variants.map((x, n) =>
                      n === i ? { ...x, specifications } : x,
                    ),
                  })
                }
                legacy={v.properties}
                onLegacy={(properties) =>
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
