import { t as localizedText, formatMessage as localizedMessage } from "./i18n";
import type { Product } from "./listing-model";
export type Bilingual = { ru: string; uz: string };
export type CardProperty = { name: string; value: string };
export type SpecificationValue = {
  code: string;
  value: string;
  value_uz: string;
};
export type Specifications = Record<string, SpecificationValue[]>;
export type CardGroup = {
  id: string;
  kind: "color" | "size" | "custom";
  name: Bilingual;
  values: (Bilingual & { id: string })[];
};
export type CardVariant = {
  id: string;
  name: string;
  sku: string;
  seller_item_code?: string;
  barcode: string;
  ikpu: string;
  price: number;
  discount: number;
  length: number;
  width: number;
  height: number;
  weight: number;
  images: string[];
  properties: CardProperty[];
  specifications?: Specifications;
};
export type UzumCard = {
  short_description: Bilingual;
  composition: Bilingual;
  care: Bilingual;
  size_grid: Bilingual;
  certificate_number: string;
  certificate_expiry: string;
  certificates: string[];
  video: string;
  photo360: string;
  country: string;
  model: string;
  no_country: boolean;
  no_brand: boolean;
  no_model: boolean;
  warranty: number;
  seller_item_code?: string;
  shop_sku: string;
  ikpu: string;
  discount: number;
  groups: CardGroup[];
  variants: CardVariant[];
  properties: CardProperty[];
  specifications: Specifications;
};
export const emptyUzumCard = (): UzumCard => ({
  short_description: { ru: "", uz: "" },
  composition: { ru: "", uz: "" },
  care: { ru: "", uz: "" },
  size_grid: { ru: "", uz: "" },
  certificate_number: "",
  certificate_expiry: "",
  certificates: [],
  video: "",
  photo360: "",
  country: "",
  model: "",
  no_country: false,
  no_brand: false,
  no_model: false,
  warranty: 6,
  shop_sku: "",
  ikpu: "",
  discount: 0,
  groups: [],
  variants: [],
  properties: [],
  specifications: {},
});
export function cardOf(p: Product): UzumCard {
  return { ...emptyUzumCard(), ...p.uzum_card };
}
export function makeVariants(p: Product): CardVariant[] {
  const card = cardOf(p);
  if (card.groups.some((g) => !g.values.length))
    throw new Error("Добавьте значения в каждую группу.");
  if (card.groups.reduce((n, g) => n * g.values.length, 1) > 100)
    throw new Error(
      "В одной карточке Birla можно подготовить до 100 вариантов.",
    );
  if (card.groups.filter((g) => g.kind === "custom").length > 3)
    throw new Error("Можно добавить до трёх собственных групп.");
  let combinations: { id: string; labels: string[] }[] = [
    { id: "", labels: [] },
  ];
  for (const group of card.groups)
    combinations = combinations.flatMap((c) =>
      group.values.map((v, i) => ({
        id: `${c.id}/${group.id}:${v.id || i}`,
        labels: [...c.labels, v.ru || v.uz || localizedMessage("Значение {0}", i + 1)],
      })),
    );
  const usedSkus = new Set(card.variants.map((v) => v.sku));
  return combinations.map((c, i) => {
    const old = card.variants.find((v) => v.id === c.id);
    let suffix = i + 1;
    while (!old && usedSkus.has(`${p.offer_id || "SKU"}-${suffix}`)) suffix++;
    const sku = old?.sku || `${p.offer_id || "SKU"}-${suffix}`;
    usedSkus.add(sku);
    return {
      id: c.id,
      sku,
      barcode: "",
      ikpu: card.ikpu,
      price: p.price,
      discount: card.discount,
      length: p.length * 10,
      width: p.width * 10,
      height: p.height * 10,
      weight: p.weight,
      images: [],
      properties: [],
      ...old,
      name: c.labels.join(" / "),
    };
  });
}
export function uzumExportRows(p: Product): (string | number)[][] {
  const c = cardOf(p);
  const rows: (string | number)[][] = [
    ["SKU магазина", c.shop_sku],
    ["НДС", p.vat],
    ["ИКПУ", c.ikpu],
    ["Скидка, сум", c.discount],
    ["Видео", c.video],
    ["Фото 360", c.photo360],
    ["Страна производства", c.no_country ? localizedText("Не указана") : c.country],
    ["Бренд отсутствует", localizedText(c.no_brand ? "Да" : "Нет")],
    ["Модель", c.no_model ? localizedText("Отсутствует модель") : c.model],
    ["Гарантия, месяцев", c.warranty],
  ];
  for (const [key, label] of [
    ["short_description", "Краткое описание"],
    ["composition", "Состав"],
    ["care", "Уход и эксплуатация"],
    ["size_grid", "Размерная сетка"],
  ] as const) {
    rows.push([`${localizedText(label)} · RU`, c[key].ru], [`${localizedText(label)} · UZ`, c[key].uz]);
  }
  c.certificates.forEach((url, i) => rows.push([localizedMessage("Сертификат {0}", i + 1), url]));
  c.groups.forEach((g) =>
    rows.push([
      localizedMessage("Характеристика · {0} / {1}", g.name.ru, g.name.uz),
      g.values.map((v) => `${v.ru} / ${v.uz}`).join("; "),
    ]),
  );
  c.properties.forEach((v) => rows.push([localizedMessage("Свойство · {0}", v.name), v.value]));
  Object.entries(c.specifications).forEach(([code, values]) =>
    rows.push([
      code,
      values
        .map((v) => [v.value, v.value_uz].filter(Boolean).join(" / "))
        .join("; "),
    ]),
  );
  c.variants.forEach((v) => {
    for (const key of [
      "sku",
      "barcode",
      "ikpu",
      "price",
      "discount",
      "length",
      "width",
      "height",
      "weight",
    ] as const)
      rows.push([
        `${v.name} · ${localizedText({ sku: "SKU", barcode: "Штрихкод", ikpu: "ИКПУ", price: "Цена, сум", discount: "Скидка, сум", length: "Длина, мм", width: "Ширина, мм", height: "Высота, мм", weight: "Вес, г" }[key])}`,
        v[key],
      ]);
    v.images.forEach((url, i) => rows.push([localizedMessage("{0} · Фото {1}", v.name, i + 1), url]));
    v.properties.forEach((x) => rows.push([`${v.name} · ${x.name}`, x.value]));
    Object.entries(v.specifications || {}).forEach(([code, values]) =>
      rows.push([
        `${v.name} · ${code}`,
        values
          .map((x) => [x.value, x.value_uz].filter(Boolean).join(" / "))
          .join("; "),
      ]),
    );
  });
  return rows.map(([label, ...values]) => [localizedText(label), ...values]);
}
