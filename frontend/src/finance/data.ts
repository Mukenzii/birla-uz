export const TODAY = "2026-12-06";
export const DEFAULT_RANGE = { from: "2026-12-01", to: TODAY };
export const SHOPS = ["Falaq Nashr", "Noma Nashr", "Marjon Nashr"];
export const SOURCES = [
  "Все",
  "Uzum Market",
  "Логистика",
  "Маркетинг",
  "Склад",
  "Центр подготовки товаров",
];
export type Range = { from: string; to: string };
export type Filters = Range & { returns: boolean; source: string };
export const initialFilters = (): Filters => ({
  ...DEFAULT_RANGE,
  returns: false,
  source: "Все",
});
export const money = (v: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(v).replace(/\u00a0/g, "\u202f");
export const millions = (v: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(v / 1e6) +
  " млн сум";
export function addDays(date: string, count: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
export const shortDate = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(date + "T12:00:00Z"));
export const dateCell = (date: string) =>
  date.slice(8, 10) + "." + date.slice(5, 7);
export const rangeText = (r: Range) =>
  shortDate(r.from) + " — " + shortDate(r.to) + " 2026";
const values = [0, 42, 31, 45, 48, 39, 41, 43, 45, 46, 92, 58, 51, 47];
export function forecastFor(shop: string) {
  const factor =
    shop === "all" ? 1 : ([0.65, 0.23, 0.12][SHOPS.indexOf(shop)] ?? 1);
  return values.map((v, i) => {
    const confirmed = i < 10 ? v : i === 10 ? 64 : 0;
    return {
      date: addDays(TODAY, i),
      label: i === 0 ? "Сегодня" : dateCell(addDays(TODAY, i)),
      confirmed: Math.round(confirmed * 100000 * factor),
      estimated: Math.round((v - confirmed) * 100000 * factor),
    };
  });
}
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
export type Sale = {
  id: string;
  created: string;
  received: string;
  sku: string;
  title: string;
  qty: number;
  price: number;
  cost: number;
  payout: number;
  commission: number;
  logistics: number;
  returned: boolean;
  shop: string;
};
export const sales: Sale[] = Array.from({ length: 72 }, (_, i) => {
  const qty = i % 4 === 1 ? 2 : 1,
    price = [89000, 40000, 92000, 45000, 99000, 62000][i % 6];
  const commission = Math.round(price * qty * 0.2),
    logistics = 5250 * qty;
  const created = addDays(TODAY, -Math.floor(i / 6));
  return {
    id: String(10002481 - i),
    created,
    received:
      i % 9 === 0
        ? ""
        : addDays(created, 1) > TODAY
          ? TODAY
          : addDays(created, 1),
    sku: "BOOK-" + String(i + 1).padStart(3, "0"),
    title: titles[i % titles.length],
    qty,
    price,
    cost: Math.round(price * 0.52),
    payout: price * qty - commission - logistics,
    commission,
    logistics,
    returned: i % 11 === 5,
    shop: SHOPS[i % 3],
  };
});
export type Expense = {
  id: string;
  paid: string;
  serviceDate: string;
  title: string;
  kind: string;
  shop: string;
  amount: number;
  source: string;
  status: string;
};
export const expenses: Expense[] = Array.from({ length: 42 }, (_, i) => {
  const source = SOURCES[1 + (i % 5)];
  return {
    id: String(20001014 - i),
    paid: addDays(TODAY, -Math.floor(i / 4)),
    serviceDate: addDays(TODAY, -Math.floor(i / 4) - 1),
    title: [
      "Услуга маркетплейса",
      "Логистика по заказу № " + (10002481 - i),
      "Продвижение карточек",
      "Хранение товаров на складе",
      "Подготовка и упаковка заказа",
    ][i % 5],
    kind: i % 7 === 1 ? "Возврат" : "Оплата",
    shop: SHOPS[i % 3],
    amount: [5250, 10500, 45000, 12000, 8000][i % 5],
    source,
    status: "Проведено",
  };
});
export function validRange(r: Range) {
  return !!r.from && !!r.to && r.from <= r.to;
}
export function filterSales(f: Filters, shop: string) {
  return sales.filter(
    (r) =>
      r.created >= f.from &&
      r.created <= f.to &&
      (!f.returns || r.returned) &&
      (shop === "all" || r.shop === shop),
  );
}
export function filterExpenses(f: Filters, shop: string) {
  return expenses.filter(
    (r) =>
      r.paid >= f.from &&
      r.paid <= f.to &&
      (f.source === "Все" || r.source === f.source) &&
      (shop === "all" || r.shop === shop),
  );
}
