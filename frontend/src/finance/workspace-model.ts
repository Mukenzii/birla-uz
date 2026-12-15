import { getLanguage, t } from "./i18n";
export type Kind =
  | "task"
  | "campaign"
  | "promotion"
  | "cooperation"
  | "payout"
  | "supply"
  | "favorite"
  | "comparison";
export type Entry = {
  id?: string;
  kind: Kind;
  title: string;
  status: string;
  start: string | null;
  end: string | null;
  note: string;
  fields: Record<string, string | number>;
  metrics?: Record<string, number | null>;
  snapshot?: {
    mine: { title: string; price: number; reviews: number; rating: number };
    rival: { title: string; price: number; reviews: number; rating: number };
    tips: { text: string }[];
  };
  updated_at?: string;
};
export type FieldSpec = {
  key: string;
  label: string;
  text?: boolean;
  percent?: boolean;
};
export const config: Record<
  Kind,
  { title: string; description: string; fields: FieldSpec[] }
> = {
  task: {
    title: "Задачи",
    description: "План действий для команды: назначьте ответственного и срок.",
    fields: [
      { key: "sku", label: "SKU", text: true },
      { key: "owner", label: "Ответственный", text: true },
      { key: "priority", label: "Приоритет", text: true },
    ],
  },
  campaign: {
    title: "Реклама",
    description:
      "Внесите показатели из рекламного кабинета. Birla рассчитает эффективность. Запуск и расходы управляются в кабинете площадки.",
    fields: [
      { key: "channel", label: "Канал / кампания", text: true },
      { key: "impressions", label: "Показы" },
      { key: "clicks", label: "Клики" },
      { key: "orders", label: "Заказы из рекламы" },
      { key: "spend", label: "Расход, сум" },
      { key: "revenue", label: "Выручка из рекламы, сум" },
    ],
  },
  promotion: {
    title: "Акции",
    description:
      "Проверьте скидку и маржу до запуска акции. Календарь и расчёты сохраняются в Birla.",
    fields: [
      { key: "sku", label: "SKU", text: true },
      { key: "regular_price", label: "Обычная цена, сум" },
      { key: "sale_price", label: "Цена акции, сум" },
      { key: "cost", label: "Себестоимость, сум" },
      { key: "fee_percent", label: "Комиссия, %", percent: true },
      { key: "logistics", label: "Логистика на единицу, сум" },
      { key: "units", label: "План продаж, шт." },
    ],
  },
  cooperation: {
    title: "Партнёрства",
    description:
      "Сравните экономику совместной закупки или продажи. Сохраните контакт и подготовьте предложение.",
    fields: [
      { key: "partner", label: "Партнёр", text: true },
      { key: "contact", label: "Контакт", text: true },
      { key: "units", label: "Количество, шт." },
      { key: "unit_price", label: "Цена продажи, сум" },
      { key: "unit_cost", label: "Закупка на единицу, сум" },
      { key: "shipping", label: "Общая доставка, сум" },
      {
        key: "share_percent",
        label: "Доля партнёра от маржи, %",
        percent: true,
      },
    ],
  },
  payout: {
    title: "Выплаты",
    description:
      "Календарь ожидаемых выплат. Даты и полученные суммы вводятся вручную по данным кабинета.",
    fields: [
      { key: "amount", label: "Ожидается, сум" },
      { key: "received", label: "Получено, сум" },
      { key: "reference", label: "Номер выплаты / магазин", text: true },
    ],
  },
  supply: {
    title: "Поставки",
    description:
      "Сохраните закупку, дату прибытия и поставщика. Это внутренний план — накладная в Uzum не создаётся.",
    fields: [
      { key: "sku", label: "SKU", text: true },
      { key: "qty", label: "Количество, шт." },
      { key: "unit_cost", label: "Закупка на единицу, сум" },
      { key: "supplier", label: "Поставщик", text: true },
    ],
  },
  favorite: {
    title: "Избранное",
    description: "Сохранённые товары, ниши и идеи для проверки.",
    fields: [
      { key: "ref", label: "Товар / категория", text: true },
      { key: "type", label: "Тип", text: true },
    ],
  },
  comparison: {
    title: "Сравнения",
    description:
      "Снимки сравнения двух товаров. Показывают состояние на момент сохранения.",
    fields: [
      { key: "a", label: "ID первого товара Uzum", text: true },
      { key: "b", label: "ID второго товара Uzum", text: true },
    ],
  },
};
export const statuses: Record<string, string> = {
  planned: "Запланировано",
  active: "В работе",
  done: "Завершено",
  cancelled: "Отменено",
};
export function blank(kind: Kind): Entry {
  return {
    kind,
    title: "",
    status: "planned",
    start: null,
    end: null,
    note: "",
    fields: Object.fromEntries(
      config[kind].fields.map((f) => [f.key, f.text ? "" : 0]),
    ),
  };
}
export function metrics(e: Entry): Record<string, number | null> {
  const n = (k: string) => Number(e.fields[k] || 0);
  if (e.kind === "campaign")
    return {
      "CTR, %": n("impressions")
        ? (n("clicks") / n("impressions")) * 100
        : null,
      "Цена клика, сум": n("clicks") ? n("spend") / n("clicks") : null,
      "Цена заказа, сум": n("orders") ? n("spend") / n("orders") : null,
      ROAS: n("spend") ? n("revenue") / n("spend") : null,
      "Доля рекламы в выручке, %": n("revenue")
        ? (n("spend") / n("revenue")) * 100
        : null,
    };
  if (e.kind === "promotion") {
    const m =
      n("sale_price") * (1 - n("fee_percent") / 100) -
      n("cost") -
      n("logistics");
    return {
      "Скидка, %": n("regular_price")
        ? (1 - n("sale_price") / n("regular_price")) * 100
        : null,
      "Маржа на единицу до налогов, сум": m,
      "Маржа на план, сум": m * n("units"),
    };
  }
  if (e.kind === "cooperation") {
    const m = (n("unit_price") - n("unit_cost")) * n("units") - n("shipping");
    return {
      "Выручка, сум": n("unit_price") * n("units"),
      "Маржа до налогов, сум": m,
      "Доля партнёра, сум": (m * n("share_percent")) / 100,
      "Ваша доля, сум": m * (1 - n("share_percent") / 100),
    };
  }
  if (e.kind === "supply")
    return { "Бюджет закупки, сум": n("qty") * n("unit_cost") };
  if (e.kind === "payout")
    return { "Осталось получить, сум": n("amount") - n("received") };
  return {};
}
export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function proposal(e: Entry) {
  if (getLanguage() === "en") return `Partnership proposal

${e.title}
Partner: ${e.fields.partner || "—"}
Quantity: ${e.fields.units || 0}
Selling price per unit: ${e.fields.unit_price || 0} UZS
Purchase cost per unit: ${e.fields.unit_cost || 0} UZS
Delivery: ${e.fields.shipping || 0} UZS
Partner’s share of margin: ${e.fields.share_percent || 0}%

${Object.entries(metrics(e)).map(([k,v]) => `${t(k)}: ${v == null ? "—" : Math.round(v)}`).join("\n")}

${e.note}

This is a preliminary estimate. Payment terms, deadlines and responsibilities are agreed separately.`;
  if (getLanguage() === "uz") return `Hamkorlik taklifi

${e.title}
Hamkor: ${e.fields.partner || "—"}
Miqdor: ${e.fields.units || 0}
Bir dona sotuv narxi: ${e.fields.unit_price || 0} so‘m
Bir dona xarid narxi: ${e.fields.unit_cost || 0} so‘m
Yetkazish: ${e.fields.shipping || 0} so‘m
Hamkorning marjadagi ulushi: ${e.fields.share_percent || 0}%

${Object.entries(metrics(e)).map(([k,v]) => `${t(k)}: ${v == null ? "—" : Math.round(v)}`).join("\n")}

${e.note}

Hisob dastlabki. To‘lov shartlari, muddatlar va javobgarlik alohida kelishiladi.`;
  return `Предложение о сотрудничестве\n\n${e.title}\nПартнёр: ${e.fields.partner || "—"}\nКоличество: ${e.fields.units || 0}\nЦена продажи за единицу: ${e.fields.unit_price || 0} сум\nЗакупка за единицу: ${e.fields.unit_cost || 0} сум\nДоставка: ${e.fields.shipping || 0} сум\nДоля партнёра от маржи: ${e.fields.share_percent || 0}%\n\n${Object.entries(
    metrics(e),
  )
    .map(([k, v]) => `${k}: ${v == null ? "—" : Math.round(v)}`)
    .join(
      "\n",
    )}\n\n${e.note}\n\nРасчёт предварительный. Условия оплаты, сроки и ответственность согласуются отдельно.`;
}
