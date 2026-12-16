import type { Product } from "./listing-model";
import { cardOf } from "./uzum-card-model";

// Editorial completeness rules, not marketplace approval or a sales prediction.
export function plainText(value: string) {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|#160|#xA0);/gi, " ")
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => {
      const n =
        code[0].toLowerCase() === "x"
          ? parseInt(code.slice(1), 16)
          : Number(code);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&[a-z]+;/gi, "x")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export type CardCheck = {
  label: string;
  done: boolean;
  step: string;
  anchor: string;
};
export function cardGuidance(p: Product) {
  const c = cardOf(p);
  const variants = c.groups.length ? c.variants : [];
  const hasVariants = !c.groups.length || variants.length > 0;
  const all = (
    fn: (v: (typeof variants)[number]) => boolean,
    fallback: boolean,
  ) => hasVariants && (variants.length ? variants.every(fn) : fallback);
  const checks: CardCheck[] = [
    {
      label: "Категория",
      done: p.category_id > 0,
      step: "content",
      anchor: "uc-category",
    },
    {
      label: "Название · RU",
      done: !!p.title.trim() && p.title.length <= 90,
      step: "content",
      anchor: "uc-title",
    },
    {
      label: "Название · UZ",
      done: !!p.title_uz.trim() && p.title_uz.length <= 90,
      step: "content",
      anchor: "uc-title",
    },
    {
      label: "Описание · RU",
      done: !!plainText(p.description),
      step: "content",
      anchor: "uc-description",
    },
    {
      label: "Описание · UZ",
      done: !!plainText(p.description_uz),
      step: "content",
      anchor: "uc-description",
    },
    {
      label: "Фотографии",
      done: p.images.some((x) => x.trim()),
      step: "content",
      anchor: "uc-media",
    },
    {
      label: "Бренд или отметка «Без бренда»",
      done: c.no_brand || !!p.brand.trim(),
      step: "content",
      anchor: "uc-brand",
    },
    {
      label: "SKU товара",
      done: !!p.offer_id.trim() && all((v) => !!v.sku.trim(), true),
      step: "sku",
      anchor: "uc-code",
    },
    {
      label: "Цена продажи",
      done: all(
        (v) => v.price > v.discount && v.discount >= 0,
        p.price > c.discount && c.discount >= 0,
      ),
      step: "sku",
      anchor: "uc-price",
    },
    {
      label: "Габариты и вес",
      done: all(
        (v) => [v.length, v.width, v.height, v.weight].every((n) => n > 0),
        [p.length, p.width, p.height, p.weight].every((n) => n > 0),
      ),
      step: "sku",
      anchor: "uc-price",
    },
    {
      label: "ИКПУ",
      done: all((v) => /^\d{17}$/.test(v.ikpu), /^\d{17}$/.test(c.ikpu)),
      step: "sku",
      anchor: "uc-code",
    },
  ];
  const done = checks.filter((x) => x.done).length;
  const tips: { text: string; step: string; anchor: string }[] = [];
  if (new Set(p.images.filter((x) => x.trim())).size < 3)
    tips.push({
      text: "Добавьте 3 разных фото: общий вид, детали и размер товара.",
      step: "content",
      anchor: "uc-media",
    });
  if (
    [p.title, p.title_uz].some(
      (x) => x.trim() && x.trim().split(/\s+/).length < 3,
    )
  )
    tips.push({
      text: "Уточните название: тип товара, модель и важная характеристика.",
      step: "content",
      anchor: "uc-title",
    });
  if ([p.description, p.description_uz].some((x) => plainText(x).length < 200))
    tips.push({
      text: "Расскажите о назначении, характеристиках и комплектации на двух языках.",
      step: "content",
      anchor: "uc-description",
    });
  if (
    plainText(p.description) &&
    plainText(p.description) === plainText(p.description_uz)
  )
    tips.unshift({
      text: "Описания совпадают. Проверьте перевод на русский и узбекский.",
      step: "content",
      anchor: "uc-description",
    });
  return {
    checks,
    done,
    percent: Math.round((done / checks.length) * 100),
    tips: tips.slice(0, 3),
  };
}
export type CardBenchmark = {
  id: string;
  title: string;
  description: string | null;
  photo_count: number | null;
  category_id: number | null;
  price: number | null;
  observed_at: string;
  source: "public_page" | "saved_observation";
  url: string;
};
export function contentSignals(
  title: string,
  description: string | null,
  photos: number | null,
) {
  const text = plainText(title);
  return {
    title: text
      ? text.length >= 20 && text.length <= 90 && text.split(/\s+/).length >= 3
        ? 100
        : 50
      : 0,
    description:
      description === null
        ? null
        : Math.min(
            100,
            Math.round((plainText(description).length / 200) * 100),
          ),
    photos:
      photos === null ? null : Math.min(100, Math.round((photos / 3) * 100)),
  };
}
export function compareCard(p: Product, b: CardBenchmark) {
  const uz = /[А-Яа-яЁё]/.test(b.title) ? false : true;
  const mine = contentSignals(
    uz ? p.title_uz : p.title,
    uz ? p.description_uz : p.description,
    new Set(p.images.filter((x) => x.trim())).size,
  );
  const rival = contentSignals(b.title, b.description, b.photo_count);
  const rows = (["title", "description", "photos"] as const).map((key) => ({
    key,
    mine: mine[key]!,
    rival: rival[key],
  }));
  const known = rows.filter((x) => x.rival !== null);
  const comparable = !!p.category_id && b.category_id === p.category_id;
  const difference = known.length
    ? Math.round(
        known.reduce((n, x) => n + x.mine - x.rival!, 0) / known.length,
      )
    : 0;
  return {
    rows,
    comparable,
    available: known.length,
    verdict:
      !comparable || known.length < 2
        ? "unknown"
        : difference > 5
          ? "stronger"
          : difference < -5
            ? "weaker"
            : "similar",
  } as const;
}
