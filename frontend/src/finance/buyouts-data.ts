import { t as translate } from "./i18n";
import { getLocale } from "./locale";
import { addDays, SHOPS, type Range } from "./data";

// Demo mode: deliberately synthetic, reproducible data. Live mode: applyBuyouts() swaps in
// the tenant's own Uzum records from /api/birla/overview in the same shapes.
export let LIVE = false;
export let AS_OF = "2026-12-07";
export let DATA_START = "2026-01-01";
export let MIN_DATE = "2026-09-01";
export let START_RANGE = { from: "2026-12-01", to: AS_OF };
export type Basis = "received" | "ordered";
export type Status = "bought" | "returned" | "cancelled" | "transit";
export type Variant = {
  id: string;
  bookId: string;
  title: string;
  variant: string;
  shop: string;
  category: string;
  price: number;
  cost: number | null;
};
const titles = [
  "Письма из Корана",
  "Лаббай Аллохим, лаббай",
  "Кулоғим сенда, қизим!",
  "Кечир Аллохим",
  "Ишончли хабар",
  "Юсуфнинг қизи ва Фотиманинг боласи",
  "Қалби синганларга",
  "Лаънатланган қиз",
  "Инсоният юлдузлари",
  "Тил сайқали",
  "Икки қария",
  "Энтереста",
];
const DEMO_VARIANTS: Variant[] = titles.flatMap((title, i) =>
  Array.from({ length: [0, 5, 8].includes(i) ? 3 : 1 }, (_, j) => ({
    id: `BOOK-${String(i + 1).padStart(3, "0")}-${j + 1}`,
    bookId: `book-${i}`,
    title,
    variant: ["Мягкая обложка", "Твёрдая обложка", "Подарочное издание"][j],
    shop: SHOPS[i % 3],
    category: [
      "Духовная литература",
      "Саморазвитие",
      "Художественная литература",
    ][i % 3],
    price: [89000, 42000, 92000, 45000, 99000, 68000][i % 6] + j * 18000,
    cost: Math.round(
      ([89000, 42000, 92000, 45000, 99000, 68000][i % 6] + j * 18000) *
        (i === 7 ? 0.86 : 0.43 + (i % 4) * 0.065),
    ),
  })),
);
export type Order = {
  id: string;
  sku: string;
  ordered: string;
  received: string | null;
  status: Status;
  qty: number;
  price: number;
  reason: string;
  // Live orders carry Uzum's actual fees for the bought part; demo orders use model rates.
  commission?: number;
  logistics?: number;
};
const DEMO_ORDERS: Order[] = [];
let day = 0;
for (let date = DATA_START; date <= AS_OF; date = addDays(date, 1), day++) {
  DEMO_VARIANTS.forEach((v, i) => {
    const n = (day * 37 + i * 53 + day * i * 7) % 997;
    if (n % 5 === 0) return;
    const received = addDays(date, 1 + (n % 5));
    const cancelled = n % (i === 7 ? 4 : 11) === 0;
    const status: Status = cancelled
      ? "cancelled"
      : received > AS_OF
        ? "transit"
        : n % 17 === 0
          ? "returned"
          : "bought";
    DEMO_ORDERS.push({
      id: `DEMO-${day}-${i}`,
      sku: v.id,
      ordered: date,
      received: cancelled || status === "transit" ? null : received,
      status,
      qty: n % 7 === 0 ? 2 : 1,
      price: v.price,
      reason: cancelled
        ? "Отменён до получения"
        : status === "returned"
          ? [
              "Не подошёл товар",
              "Повреждение при доставке",
              "Причина не указана",
            ][n % 3]
          : "",
    });
  });
}
export let VARIANTS: Variant[] = DEMO_VARIANTS;
export let ORDERS: Order[] = DEMO_ORDERS;
let bySku = new Map(VARIANTS.map((v) => [v.id, v]));
export type BuyoutsData = {
  as_of: string;
  data_start: string;
  variants: Variant[];
  orders: Order[];
};
export function applyBuyouts(d?: BuyoutsData) {
  if (d) {
    LIVE = true;
    AS_OF = d.as_of;
    DATA_START = d.data_start;
    MIN_DATE = d.data_start;
    VARIANTS = d.variants;
    ORDERS = d.orders;
    const monthFirst = AS_OF.slice(0, 8) + "01";
    START_RANGE = { from: monthFirst < MIN_DATE ? MIN_DATE : monthFirst, to: AS_OF };
  } else {
    LIVE = false;
    AS_OF = "2026-12-07";
    DATA_START = "2026-01-01";
    MIN_DATE = "2026-09-01";
    VARIANTS = DEMO_VARIANTS;
    ORDERS = DEMO_ORDERS;
    START_RANGE = { from: "2026-12-01", to: AS_OF };
  }
  bySku = new Map(VARIANTS.map((v) => [v.id, v]));
}
export type Query = {
  range: Range;
  shop: string;
  search: string;
  sku: string;
  category: string;
  variant: string;
  basis: Basis;
};
export const eventDate = (o: Order, basis: Basis) =>
  basis === "ordered" ? o.ordered : o.received || o.ordered;
export function selectOrders(q: Query, range = q.range) {
  const ids = new Set(
    VARIANTS.filter(
      (v) =>
        (q.shop === "all" || v.shop === q.shop) &&
        (q.sku === "all" || v.id === q.sku) &&
        (q.category === "all" || v.category === q.category) &&
        (q.variant === "all" || v.variant === q.variant) &&
        `${v.title} ${v.id} ${v.shop}`
          .toLocaleLowerCase()
          .includes(q.search.toLocaleLowerCase().trim()),
    ).map((v) => v.id),
  );
  return ORDERS.filter(
    (o) =>
      ids.has(o.sku) &&
      eventDate(o, q.basis) >= range.from &&
      eventDate(o, q.basis) <= range.to,
  );
}
export type Costs = Record<string, number | null>;
export function effectiveCost(sku: string, overrides: Costs): number | null {
  return Object.prototype.hasOwnProperty.call(overrides, sku)
    ? overrides[sku]
    : (bySku.get(sku)?.cost ?? null);
}
export function summary(rows: Order[], costs: Costs = {}) {
  const bought = rows.filter((r) => r.status === "bought");
  const qty = (status: Status) =>
    rows.filter((r) => r.status === status).reduce((a, r) => a + r.qty, 0);
  const units = qty("bought"),
    returned = qty("returned"),
    cancelled = qty("cancelled"),
    transit = qty("transit");
  const revenue = bought.reduce((a, r) => a + r.qty * r.price, 0);
  const real = (r: Order) => r.commission !== undefined;
  const commission = bought.reduce(
      (a, r) =>
        a + (real(r) ? r.commission! : Math.round(r.price * r.qty * 0.19)),
      0,
    ),
    logistics = bought.reduce(
      (a, r) => a + (real(r) ? (r.logistics ?? 0) : r.qty * 5250),
      0,
    );
  // Promotion, storage and other services are not per order in Uzum; live mode shows them on Finance.
  const demoUnits = bought.filter((r) => !real(r));
  const promotion = demoUnits.reduce(
      (a, r) => a + Math.round(r.price * r.qty * 0.018),
      0,
    ),
    storage = demoUnits.reduce((a, r) => a + r.qty * 240, 0),
    other = demoUnits.reduce((a, r) => a + r.qty * 180, 0);
  const withholding = commission + logistics + promotion + storage + other;
  const missing = bought
    .filter((r) => effectiveCost(r.sku, costs) === null)
    .reduce((a, r) => a + r.qty, 0);
  const cost = bought.reduce(
    (a, r) => a + r.qty * (effectiveCost(r.sku, costs) ?? 0),
    0,
  );
  const tax = bought.reduce(
    (a, r) => a + Math.round(r.price * r.qty * 0.01),
    0,
  );
  const payout = revenue - withholding;
  const profit = payout - cost - tax;
  const completed = units + returned + cancelled;
  const buyout = completed ? (units / completed) * 100 : null;
  const delivered = units + returned;
  const retained = delivered ? (units / delivered) * 100 : null;
  const availableGross = bought
    .filter((r) => r.received && addDays(r.received, 10) <= AS_OF)
    .reduce((a, r) => a + r.qty * r.price, 0);
  const available = revenue
    ? Math.round((payout * availableGross) / revenue)
    : 0;
  return {
    revenue,
    units,
    returned,
    cancelled,
    transit,
    total: completed + transit,
    completed,
    delivered,
    buyout,
    retained,
    orders: bought.length,
    cost,
    tax,
    commission,
    logistics,
    promotion,
    storage,
    other,
    withholding,
    payout,
    profit,
    missing,
    margin: revenue ? (profit / revenue) * 100 : null,
    available,
    pending: payout - available,
    lostValue: rows
      .filter((r) => r.status === "cancelled" || r.status === "returned")
      .reduce((a, r) => a + r.qty * r.price, 0),
  };
}
export type Totals = ReturnType<typeof summary>;
export const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) /
      86400000,
  );
export function previousRange(r: Range): Range {
  const length = daysBetween(r.from, r.to) + 1;
  return { from: addDays(r.from, -length), to: addDays(r.from, -1) };
}
export function periodPreset(key: string): Range {
  const weekDay = (new Date(AS_OF + "T12:00:00Z").getUTCDay() + 6) % 7;
  switch (key) {
    case "today":
      return { from: AS_OF, to: AS_OF };
    case "yesterday":
      return { from: addDays(AS_OF, -1), to: addDays(AS_OF, -1) };
    case "week":
      return { from: addDays(AS_OF, -weekDay), to: AS_OF };
    case "last-week":
      return {
        from: addDays(AS_OF, -weekDay - 7),
        to: addDays(AS_OF, -weekDay - 1),
      };
    case "month":
      return { from: AS_OF.slice(0, 7) + "-01", to: AS_OF };
    case "last-month": {
      const last = addDays(AS_OF.slice(0, 8) + "01", -1);
      return { from: last.slice(0, 8) + "01", to: last };
    }
    case "30":
      return { from: addDays(AS_OF, -29), to: AS_OF };
    default:
      return { from: addDays(AS_OF, -6), to: AS_OF };
  }
}
export const PRESETS = [
  ["today", "Сегодня"],
  ["yesterday", "Вчера"],
  ["7", "7 дней"],
  ["week", "Эта неделя"],
  ["last-week", "Прошлая неделя"],
  ["month", "Этот месяц"],
  ["last-month", "Прошлый месяц"],
  ["30", "30 дней"],
];
export function productRows(rows: Order[], costs: Costs) {
  const present = new Set(rows.map((r) => r.sku));
  const books = new Map<string, Variant>();
  for (const v of VARIANTS) if (!books.has(v.bookId)) books.set(v.bookId, v);
  return Array.from(books.values())
    .map(({ bookId, title, shop }) => {
      const variants = VARIANTS.filter(
        (v) => v.bookId === bookId && present.has(v.id),
      ).map((v) => ({
        ...v,
        ...summary(
          rows.filter((r) => r.sku === v.id),
          costs,
        ),
      }));
      return {
        id: bookId,
        title,
        shop,
        variants,
        ...summary(
          rows.filter((r) => variants.some((v) => v.id === r.sku)),
          costs,
        ),
      };
    })
    .filter((p) => p.variants.length);
}
export function chartBuckets(
  q: Query,
  costs: Costs,
  weekly: boolean,
  metric: "revenue" | "profit" | "margin" | "units",
) {
  const prev = previousRange(q.range),
    current = selectOrders(q),
    previous = selectOrders(q, prev),
    length = daysBetween(q.range.from, q.range.to) + 1;
  const spans: { offset: number; end: number }[] = [];
  for (let offset = 0; offset < length;) {
    const date = addDays(q.range.from, offset),
      weekday = (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7,
      end = Math.min(length - 1, offset + (weekly ? 7 - weekday : 1) - 1);
    spans.push({ offset, end });
    offset = end + 1;
  }
  return spans.map(({ offset, end }) => {
    const from = addDays(q.range.from, offset),
      to = addDays(q.range.from, end);
    const priorFrom = addDays(prev.from, offset),
      priorTo = addDays(prev.from, end);
    const a = summary(
        current.filter(
          (r) => eventDate(r, q.basis) >= from && eventDate(r, q.basis) <= to,
        ),
        costs,
      ),
      b = summary(
        previous.filter(
          (r) =>
            eventDate(r, q.basis) >= priorFrom &&
            eventDate(r, q.basis) <= priorTo,
        ),
        costs,
      );
    return {
      date: from,
      until: to,
      previousDate: priorFrom,
      current:
        (metric === "profit" || metric === "margin") && a.missing
          ? null
          : a[metric],
      previous:
        (metric === "profit" || metric === "margin") && b.missing
          ? null
          : b[metric],
    };
  });
}
export const percent = (v: number | null) =>
  v === null
    ? "—"
    : new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(v) +
      "%";
export const compact = (v: number) =>
  new Intl.NumberFormat(getLocale(), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(v);
export function delta(
  current: number | null,
  previous: number | null,
  points = false,
) {
  if (current === null || previous === null) return "Недостаточно данных";
  if (!previous && !points)
    return current ? "Нет базы сравнения" : "Без изменений";
  const d = points
    ? current - previous
    : ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(d) < 0.05) return "Без изменений";
  return (
    (d > 0 ? "+" : "−") +
    new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(
      Math.abs(d),
    ) +
    (points ? (" " + translate("п.п.")) : "%")
  );
}
export function exportCsv(rows: (string | number)[][], name: string) {
  const escape = (v: string | number) =>
    '"' + String(v).replace(/"/g, '""') + '"';
  const url = URL.createObjectURL(
    new Blob(
      ["\ufeff" + rows.map((r) => r.map(escape).join(";")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
