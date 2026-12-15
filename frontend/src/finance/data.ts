import { dateFormatter } from "./locale";
import { t as translate } from "./i18n";
import { getLocale } from "./locale";
export type Mode = "demo" | "live";
export let MODE: Mode = "demo";
const DEMO_TODAY = "2026-12-06";
const DEMO_SHOPS = ["Falaq Nashr", "Noma Nashr", "Marjon Nashr"];
export let TODAY = DEMO_TODAY;
export let DEFAULT_RANGE = { from: "2026-12-01", to: TODAY };
export let SHOPS = DEMO_SHOPS;
const DEMO_SOURCES = [
  "Все",
  "Uzum Market",
  "Логистика",
  "Маркетинг",
  "Склад",
  "Центр подготовки товаров",
];
export let SOURCES = DEMO_SOURCES;
export type Range = { from: string; to: string };
export type Filters = Range & { returns: boolean; source: string };
export const initialFilters = (): Filters => ({
  ...DEFAULT_RANGE,
  returns: false,
  source: "Все",
});
export const money = (v: number) =>
  new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 }).format(v).replace(/\u00a0/g, "\u202f");
export const millions = (v: number) =>
  new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(v / 1e6) +
  (getLocale() === "en-US" ? "M sum" : getLocale() === "uz-UZ" ? " mln so‘m" : " млн сум");
export function addDays(date: string, count: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
export const shortDate = (date: string) =>
  getLocale() === "uz-UZ" ? date.slice(8,10)+"."+date.slice(5,7) :
  dateFormatter( {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(date + "T12:00:00Z"));
export const dateCell = (date: string) =>
  date.slice(8, 10) + "." + date.slice(5, 7);
export const rangeText = (r: Range) =>
  shortDate(r.from) +
  " — " +
  shortDate(r.to) +
  " " +
  r.to.slice(0, 4);
const values = [0, 42, 31, 45, 48, 39, 41, 43, 45, 46, 92, 58, 51, 47];
export type ForecastRow = {
  date: string;
  label: string;
  confirmed: number;
  estimated: number;
};
export type Transit = { amount: number; units: number; buyout: number | null };
let liveForecast: { date: string; shop: string; confirmed: number; estimated: number }[] = [];
let liveTransit: Record<string, Transit> = {};
export function transitFor(shop: string): Transit {
  if (MODE === "live")
    return liveTransit[shop === "all" ? "all" : shop] || { amount: 0, units: 0, buyout: liveTransit.all?.buyout ?? null };
  const factor =
    shop === "all" ? 1 : ([0.65, 0.23, 0.12][SHOPS.indexOf(shop)] ?? 1);
  return { amount: 31200000 * factor, units: Math.round(480 * factor), buyout: 68 };
}
export function forecastFor(shop: string): ForecastRow[] {
  if (MODE === "live")
    return Array.from({ length: 14 }, (_, i) => {
      const date = addDays(TODAY, i);
      const rows = liveForecast.filter(
        (r) => r.date === date && (shop === "all" || r.shop === shop),
      );
      return {
        date,
        label: i === 0 ? translate("Сегодня") : dateCell(date),
        confirmed: rows.reduce((a, r) => a + r.confirmed, 0),
        estimated: rows.reduce((a, r) => a + r.estimated, 0),
      };
    });
  const factor =
    shop === "all" ? 1 : ([0.65, 0.23, 0.12][SHOPS.indexOf(shop)] ?? 1);
  return values.map((v, i) => {
    const confirmed = i < 10 ? v : i === 10 ? 64 : 0;
    return {
      date: addDays(TODAY, i),
      label: i === 0 ? translate("Сегодня") : dateCell(addDays(TODAY, i)),
      confirmed: Math.round(confirmed * 100000 * factor),
      estimated: Math.round((v - confirmed) * 100000 * factor),
    };
  });
}
const demoTitlesEn = ["Letters from the Quran", "Here I Am, My Lord", "I’m Listening, My Daughter", "Forgive Me, My Lord", "A Trusted Message", "Yusuf’s Daughter and Fatima’s Child", "For the Brokenhearted", "The Cursed Girl", "Stars of Humanity", "The Art of Language", "Two Elders", "Enteresta"];
const demoTitlesUz = ["Qur’ondan maktublar", "Labbay Allohim, labbay", "Qulog‘im senda, qizim!", "Kechir Allohim", "Ishonchli xabar", "Yusufning qizi va Fotimaning bolasi", "Qalbi singanlarga", "La’natlangan qiz", "Insoniyat yulduzlari", "Til sayqali", "Ikki qariya", "Enteresta"];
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
export const demoTitle = (i: number) => (getLocale() === "en-US" ? demoTitlesEn : getLocale() === "uz-UZ" ? demoTitlesUz : titles)[i % titles.length];
export type Sale = {
  id: string;
  created: string;
  received: string;
  sku: string;
  title: string;
  qty: number;
  price: number;
  cost: number | null;
  payout: number | null;
  commission: number;
  logistics: number;
  returned: boolean;
  shop: string;
};
const demoSales: Sale[] = Array.from({ length: 72 }, (_, i) => {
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
    get title() { return demoTitle(i); },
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
const demoExpenses: Expense[] = Array.from({ length: 42 }, (_, i) => {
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
export let sales: Sale[] = demoSales;
export let expenses: Expense[] = demoExpenses;
export type FinanceData = {
  today: string;
  shops: string[];
  sources: string[];
  sales: Sale[];
  expenses: Expense[];
  forecast: { date: string; shop: string; confirmed: number; estimated: number }[];
  transit: Record<string, Transit>;
};
export function applyFinance(mode: Mode, d?: FinanceData) {
  MODE = mode;
  if (mode === "live" && d) {
    TODAY = d.today;
    SHOPS = d.shops;
    SOURCES = ["Все", ...d.sources];
    sales = d.sales;
    expenses = d.expenses;
    liveForecast = d.forecast;
    liveTransit = d.transit;
  } else {
    TODAY = DEMO_TODAY;
    SHOPS = DEMO_SHOPS;
    SOURCES = DEMO_SOURCES;
    sales = demoSales;
    expenses = demoExpenses;
  }
  DEFAULT_RANGE = { from: TODAY.slice(0, 8) + "01", to: TODAY };
}
export const monthStart = (d: string) => d.slice(0, 8) + "01";
export function previousMonth(d: string): Range {
  const first = monthStart(d);
  const last = addDays(first, -1);
  return { from: monthStart(last), to: last };
}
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
