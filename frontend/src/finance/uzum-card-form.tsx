import { getLocale } from "./locale";
import { formatMessage as uiMessage } from "./i18n";
import { t as uiText } from "./i18n";
import { ListingTranslate, type TranslationField } from "./listing-translate";
import { t } from "./i18n";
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
import { Check, ChevronRight } from "@/icons";
import { ListingNumberField } from "./listing-number-field";
import { ListingMedia } from "./listing-media";
import { UzumProperties } from "./uzum-properties";
import { UzumCategoryPicker } from "./uzum-category-picker";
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
      {(["uz", "ru"] as const).map((lang) => (
        <ListingTranslate
          key={lang}
          label={`${label} · ${lang.toUpperCase()}`}
          field={field}
          source={lang}
          text={value[lang]}
          targetText={value[lang === "uz" ? "ru" : "uz"]}
          apply={(target, text) => onChange({ ...value, [target]: text })}
        >
          {(action) => (
            <TextareaField
              label={`${label} · ${lang.toUpperCase()}`}
              labelAction={action}
              rows={rows}
              value={value[lang]}
              maxLength={maxLength}
              hint={`${value[lang].length} / ${maxLength}`}
              onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
            />
          )}
        </ListingTranslate>
      ))}
    </div>
  );
}
export function UzumCardForm({
  product: p,
  dirty,
  onSave,
  onCheck,
  change,
  onBusy,
  onError,
}: {
  product: Product;
  dirty: boolean;
  onSave: () => void;
  onCheck: () => void;
  change: (p: Partial<Product>) => void;
  onBusy: (v: boolean) => void;
  onError: (v: string) => void;
}) {
  const [step, setStep] = useState("content");
  const c = cardOf(p);
  const patch = (next: Partial<UzumCard>) =>
    change({ uzum_card: { ...c, ...next } });
  const media = { onBusy, onError };
  const steps = [
    ["content", "Карточка товара"],
    ["sku", "SKU и цены"],
    ["properties", "Свойства товара"],
  ];
  const jump = (key: string, id = "uc-steps") => {
    setStep(key);
    requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ block: "start" }),
    );
  };
  const checks = [
    ["Категория", !!p.category_id, "content", "uc-category"],
    [
      "Название на двух языках",
      !!(p.title.trim() && p.title_uz.trim()),
      "content",
      "uc-title",
    ],
    [
      "Описание на двух языках",
      !!(p.description.trim() && p.description_uz.trim()),
      "content",
      "uc-description",
    ],
    ["Фотографии", p.images.some(Boolean), "content", "uc-media"],
    ["SKU товара", !!p.offer_id.trim(), "sku", "uc-code"],
    ["Цена продажи", p.price > c.discount, "sku", "uc-price"],
  ] as const;
  const done = checks.filter((x) => x[1]).length;
  return (
    <>
      <nav id="uc-steps" aria-label={uiText("Шаг создания карточки")}>
        {steps.map(([key, label], i) => (
          <button
            key={key}
            type="button"
            aria-current={step === key ? "step" : undefined}
            onClick={() => jump(key)}
          >
            <span>{i + 1}</span>
            {uiText(label)}
          </button>
        ))}
      </nav>
      <div className="uc-editor">
        <div className="uc-content">
          {step === "content" && (
            <>
              <Card id="uc-category" className="listing-stack">
                <UzumCategoryPicker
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
              </Card>
              <Card id="uc-title" className="listing-stack">
                <Heading>{uiText("Название товара")}</Heading>
                <Text size="label" tone="muted">
                  {uiText("Для сохранения черновика достаточно названия на русском языке.")}
                </Text>
                <div className="listing-fields">
                  {(["uz", "ru"] as const).map((lang) => (
                    <ListingTranslate
                      key={lang}
                      label={uiMessage("Название товара · {0}", lang.toUpperCase())}
                      field="title"
                      source={lang}
                      text={lang === "uz" ? p.title_uz : p.title}
                      targetText={lang === "uz" ? p.title : p.title_uz}
                      apply={(target, text) =>
                        change({
                          [target === "uz" ? "title_uz" : "title"]: text,
                        })
                      }
                    >
                      {(action) => (
                        <Field
                          label={uiMessage("Название товара · {0} *", lang.toUpperCase())}
                          labelAction={action}
                          placeholder={
                            uiText(lang === "uz"
                              ? "Masalan, paxtali futbolka"
                              : "Например, хлопковая футболка")
                          }
                          value={lang === "uz" ? p.title_uz : p.title}
                          maxLength={90}
                          hint={`${(lang === "uz" ? p.title_uz : p.title).length} / 90`}
                          onChange={(e) =>
                            change({
                              [lang === "uz" ? "title_uz" : "title"]:
                                e.target.value,
                            })
                          }
                        />
                      )}
                    </ListingTranslate>
                  ))}
                </div>
                <Text size="caption" tone="muted">
                  {t(
                    "Нажмите «Перевести»: язык определяется по тексту автоматически. Узбекский переводится на русский, русский — на узбекский.",
                  )}
                </Text>
              </Card>
              {p.category_id > 0 && (
                <Card className="listing-stack">
                  <Heading>{uiText("Производство и бренд")}</Heading>
                  <div className="listing-fields">
                    <div className="listing-stack">
                      <Field
                        label={uiText("Страна производства")}
                        value={c.country}
                        disabled={c.no_country}
                        onChange={(e) => patch({ country: e.target.value })}
                      />
                      <label className="listing-inline">
                        <Checkbox
                          checked={c.no_country}
                          onChange={(e) =>
                            patch({ no_country: e.target.checked })
                          }
                        />
                        {uiText("Отсутствует страна производства")}
                      </label>
                    </div>
                    <div className="listing-stack">
                      <Field
                        label={uiText("Бренд *")}
                        value={p.brand}
                        disabled={c.no_brand}
                        onChange={(e) => change({ brand: e.target.value })}
                      />
                      <label className="listing-inline">
                        <Checkbox
                          checked={c.no_brand}
                          onChange={(e) =>
                            patch({ no_brand: e.target.checked })
                          }
                        />
                        {uiText("Отсутствует бренд")}
                      </label>
                    </div>
                    <div className="listing-stack">
                      <Field
                        label={uiText("Модель")}
                        value={c.model}
                        disabled={c.no_model}
                        onChange={(e) => patch({ model: e.target.value })}
                      />
                      <label className="listing-inline">
                        <Checkbox
                          checked={c.no_model}
                          onChange={(e) =>
                            patch({ no_model: e.target.checked })
                          }
                        />
                        {uiText("Отсутствует модель")}
                      </label>
                    </div>
                    <ListingNumberField
                      label={uiText("Гарантия, месяцев")}
                      value={c.warranty}
                      onValue={(warranty) =>
                        patch({ warranty: Math.floor(warranty) })
                      }
                    />
                  </div>
                </Card>
              )}
              <Card id="uc-description" className="listing-stack">
                <Heading>{uiText("Описание товара")}</Heading>
                <BilingualFields
                  label={uiText("Краткое описание")}
                  field="short_description"
                  maxLength={390}
                  value={c.short_description}
                  onChange={(short_description) => patch({ short_description })}
                />
                <Text size="label" tone="muted">
                  {uiText("Кратко опишите товар в 1–2 предложениях.")}
                </Text>
                {(
                  [
                    ["description_uz", "UZ"],
                    ["description", "RU"],
                  ] as const
                ).map(([key, lang]) => (
                  <ListingTranslate
                    key={key}
                    label={uiMessage("Описание товара · {0}", lang)}
                    field="description"
                    source={lang === "UZ" ? "uz" : "ru"}
                    text={p[key]}
                    targetText={
                      p[
                        key === "description" ? "description_uz" : "description"
                      ]
                    }
                    apply={(target, text) =>
                      change({
                        [target === "uz" ? "description_uz" : "description"]:
                          text,
                      })
                    }
                  >
                    {(action) => (
                      <RichTextField
                        label={uiMessage("Описание товара · {0} *", lang)}
                        labelAction={action}
                        value={p[key]}
                        onChange={(v) => change({ [key]: v })}
                        imageControl={(insert) => (
                          <details>
                            <summary>{uiText("Добавить изображение в описание")}</summary>
                            <ListingMedia
                              label={uiMessage("Изображение в описание · {0}", lang)}
                              kind="description"
                              limit={1}
                              value={[]}
                              onChange={(urls) => urls[0] && insert(urls[0])}
                              {...media}
                            />
                          </details>
                        )}
                      />
                    )}
                  </ListingTranslate>
                ))}
              </Card>
              <Card id="uc-media" className="listing-stack">
                <ListingMedia
                  heading
                  label={uiText("Фотографии и видео *")}
                  value={p.images}
                  onChange={(images) => change({ images })}
                  {...media}
                />
                <details
                  className="media-toggle"
                  open={!!(c.video || c.photo360)}
                >
                  <summary>{uiText("Видео и фото 360°")}</summary>
                  <div className="listing-fields">
                    <ListingMedia
                      label={uiText("Видео товара")}
                      kind="video"
                      limit={1}
                      value={c.video ? [c.video] : []}
                      onChange={(v) => patch({ video: v[0] || "" })}
                      {...media}
                    />
                    <ListingMedia
                      label={uiText("Фото 360")}
                      kind="photo360"
                      limit={1}
                      value={c.photo360 ? [c.photo360] : []}
                      onChange={(v) => patch({ photo360: v[0] || "" })}
                      {...media}
                    />
                  </div>
                </details>
              </Card>
              {p.category_id > 0 ? (
                <Groups card={c} change={patch} />
              ) : (
                <Card>
                  <Text tone="muted">
                    {uiText("Добавить характеристику можно после выбора категории.")}
                  </Text>
                </Card>
              )}
              <Card className="listing-stack">
                <Heading>{uiText("Дополнительные поля")}</Heading>
                <Text size="label" tone="muted">
                  {uiText("Откройте только те разделы, которые нужны вашему товару.")}
                </Text>
                {(
                  [
                    ["composition", "Состав"],
                    ["care", "Инструкция по уходу и эксплуатации"],
                    ["size_grid", "Размерная сетка"],
                  ] as const
                ).map(([key, label]) => (
                  <details key={key}>
                    <summary>{uiText(label)}</summary>
                    <BilingualFields
                      label={uiText(label)}
                      field={key}
                      value={c[key]}
                      onChange={(v) => patch({ [key]: v })}
                    />
                  </details>
                ))}
                <details>
                  <summary>{uiText("Сертификаты")}</summary>
                  <ListingMedia
                    label={uiText("Сертификаты товара")}
                    kind="certificate"
                    value={c.certificates}
                    onChange={(certificates) => patch({ certificates })}
                    {...media}
                  />
                  {c.certificates.length > 0 && <div className="listing-fields"><Field label={uiText("Номер сертификата")} value={c.certificate_number} onChange={e => patch({certificate_number: e.target.value})}/><Field label={uiText("Срок действия сертификата")} type="date" value={c.certificate_expiry} onChange={e => patch({certificate_expiry: e.target.value})}/></div>}
                </details>
              </Card>
            </>
          )}
          {step === "sku" && (
            <>
              <Card id="uc-code" className="listing-stack">
                <Heading>{uiText("SKU и штрихкод")}</Heading>
                <div className="listing-fields">
                  <Field
                    label={uiText("SKU магазина")}
                    value={c.shop_sku}
                    maxLength={50}
                    readOnly
                    hint={uiText("SKU магазина загружается из Uzum автоматически.")}
                  />
                  <Field
                    label={uiText("SKU товара *")}
                    value={p.offer_id}
                    maxLength={64}
                    onChange={(e) => change({ offer_id: e.target.value })}
                  />
                  <Field label={uiText("Идентификатор SKU продавца")} value={c.seller_item_code || ""} onChange={e => patch({seller_item_code: e.target.value})} />
                  <Field
                    label={uiText("Штрихкод EAN-13")}
                    value={p.barcode}
                    maxLength={13}
                    inputMode="numeric"
                    onChange={(e) => change({ barcode: e.target.value })}
                    hint={uiText("Если своего нет, оставьте пустым. Uzum назначит его при публикации.")}
                  />
                  <Field
                    label={uiText("ИКПУ *")}
                    value={c.ikpu}
                    maxLength={30}
                    inputMode="numeric"
                    onChange={(e) => patch({ ikpu: e.target.value })}
                  />
                  <div className="ui-field">
                    <span>{uiText("НДС *")}</span>
                    <Select
                      label={uiText("НДС")}
                      value={p.vat}
                      displayValue={uiText(p.vat ? undefined : "Выберите ставку")}
                      options={[
                        { value: "0", label: "0%" },
                        { value: "0.12", label: "12%" },
                      ]}
                      onChange={(vat) => change({ vat })}
                    />
                  </div>
                </div>
                <Text size="label" tone="muted">
                  {uiText("ИКПУ и ставку НДС выбирает продавец по своему товару.")}
                </Text>
              </Card>
              <Card id="uc-price" className="listing-stack">
                <Heading>{uiText("Цена и скидка")}</Heading>
                <div className="listing-fields">
                  <ListingNumberField
                    label={uiText("Цена, сум *")}
                    value={p.price}
                    onValue={(price) => change({ price })}
                  />
                  <ListingNumberField
                    label={uiText("Скидка, сум")}
                    value={c.discount}
                    onValue={(discount) => patch({ discount })}
                  />
                </div>
                {c.discount > p.price && (
                  <Text className="listing-error" role="alert">
                    {uiText("Скидка не может превышать цену.")}
                  </Text>
                )}
                <Text>
                  {uiText("Цена продажи:")}{" "}
                  <strong>
                    {Math.max(0, p.price - c.discount).toLocaleString(getLocale())}{" "}
                    {uiText("сум")}
                  </strong>
                </Text>
                <Text size="label" tone="muted">
                  {uiText("Комиссию и сумму к выводу рассчитает Uzum по выбранной категории и условиям продажи.")}
                </Text>
              </Card>
              <Card className="listing-stack">
                <Heading>{uiText("Габариты и вес в упаковке")}</Heading>
                <Text size="label" tone="muted">
                  {uiText("Размеры одной упакованной единицы, как в Uzum: миллиметры и граммы.")}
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
                      label={uiText(label)}
                      value={p[key] * 10}
                      onValue={(v) => change({ [key]: v / 10 })}
                    />
                  ))}
                  <ListingNumberField
                    label={uiText("Вес, г")}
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
              <Heading>{uiText("Свойства товара для фильтров")}</Heading>
              <UzumProperties
                category={p.category_id}
                value={c.specifications}
                onChange={(specifications) => patch({ specifications })}
                legacy={c.properties}
                onLegacy={(properties) => patch({ properties })}
              />
              {c.variants.map((v, i) => (
                <details key={v.id}>
                  <summary>{v.name}{uiText(": свойства варианта")}</summary>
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

          <div className="listing-inline uc-controls">
            {step !== "content" && (
              <Button
                variant="secondary"
                onClick={() => jump(step === "sku" ? "content" : "sku")}
              >
                {uiText("Назад")}
              </Button>
            )}
            {step !== "properties" ? (
              <Button
                variant="primary"
                onClick={() => jump(step === "content" ? "sku" : "properties")}
              >
                {uiText("Далее ")}<ChevronRight />
              </Button>
            ) : (
              <Button variant="primary" onClick={onCheck}>
                {uiText("Проверить карточку")}
              </Button>
            )}
          </div>
        </div>
        <aside className="uc-rail">
          <Card className="listing-stack">
            <div className="uc-count">
              <Heading>{uiText("Основные поля")}</Heading>
              <Text tone="muted">
                {done}{uiText(" из ")}{checks.length}
              </Text>
            </div>
            <progress
              value={done}
              max={checks.length}
              aria-label={uiText("Основные поля")}
            />
            <div>
              {checks.map(([label, ok, key, id]) => (
                <button
                  type="button"
                  key={id}
                  className="uc-link"
                  onClick={() => jump(key, id)}
                >
                  <span
                    data-ok={ok}
                    aria-label={uiText(ok ? "Заполнено" : "Не заполнено")}
                  >
                    {ok && <Check />}
                  </span>
                  {uiText(label)}
                </button>
              ))}
            </div>
            <div className="uc-actions">
              <Button variant="primary" onClick={onSave}>
                {uiText("Сохранить черновик")}
              </Button>
              <Button variant="secondary" onClick={onCheck}>
                {uiText("Проверить карточку")}
              </Button>
            </div>
            <Text tone="muted" size="label">
              {uiText(dirty ? "Есть несохранённые изменения. " : "")}{uiText("Черновик сохраняется в Birla. Для передачи используйте «Создать карточку в Uzum Seller».")}
            </Text>
          </Card>
        </aside>
      </div>
    </>
  );
}
