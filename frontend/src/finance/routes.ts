import { FEATURES } from "./features";
// Birla pages and their real addresses. The sidebar, titles and history routing read from here.
export type Page =
  | "research"
  | "growth"
  | "supply"
  | "planner"
  | "marketplaces"
  | "overview"
  | "analytics"
  | "abc"
  | "dead-stock"
  | "losses"
  | "reviews"
  | "finance"
  | "buyouts"
  | "competitors"
  | "product-create"
  | "products"
  | "returns"
  | "warehouse"
  | "fbs"
  | "calculator"
  | "forecast"
  | "market"
  | "market-shops"
  | "compare"
  | "stores"
  | "team"
  | "subscriptions"
  | "settings"
  | "help"
  | "ui-kit";

export type Route = { page: Page; path: string; title: string; nav: boolean; dividerBefore?: boolean; section?: string; badge?: string };

const ALL_ROUTES: Route[] = [
  { page: "overview", path: "/overview", title: "Обзор", nav: true, section: "Мой магазин" },
  { page: "marketplaces", path: "/marketplaces", title: "Маркетплейсы", nav: true },
  { page: "analytics", path: "/analytics", title: "Аналитика", nav: true },
  { page: "abc", path: "/abc", title: "ABC-анализ", nav: true },
  { page: "finance", path: "/finance", title: "Финансы", nav: true },
  { page: "buyouts", path: "/buyouts", title: "Продажи и прибыль", nav: true },
  { page: "product-create", path: "/products/new", title: "Создать карточку товара", nav: false },
  { page: "products", path: "/products", title: "Товары и остатки", nav: true },
  { page: "dead-stock", path: "/dead-stock", title: "Неликвиды", nav: true },
  { page: "reviews", path: "/reviews", title: "Отзывы и ответы", nav: true },
  { page: "calculator", path: "/calculator", title: "Калькулятор", nav: true },
  { page: "growth", path: "/growth", title: "Рост магазина", nav: true },
  { page: "planner", path: "/planner", title: "Бизнес-план", nav: true },
  { page: "forecast", path: "/forecast", title: "Прогноз и советы", nav: true, section: "AI-прогноз" },
  { page: "supply", path: "/supply", title: "Закупки и поставки", nav: true, section: "Склад и логистика" },
  { page: "fbs", path: "/fbs", title: "FBS/DBS заказы", nav: true },
  { page: "returns", path: "/returns", title: "Возвраты", nav: true },
  { page: "losses", path: "/losses", title: "Потери и компенсации", nav: true },
  { page: "warehouse", path: "/warehouse", title: "ВГХ и хранение", nav: true },
  { page: "research", path: "/research", title: "Исследование рынка", nav: true, section: "Рынок Uzum" },
  { page: "market", path: "/market", title: "Категории", nav: true },
  { page: "market-shops", path: "/market/shops", title: "Магазины рынка", nav: true },
  { page: "competitors", path: "/competitors", title: "Конкуренты", nav: true },
  { page: "compare", path: "/compare", title: "Сравнение товаров", nav: true },
  { page: "stores", path: "/stores", title: "Магазины", nav: true, section: "Аккаунт" },
  { page: "team", path: "/team", title: "Команда", nav: true },
  { page: "subscriptions", path: "/subscriptions", title: "Подписки", nav: true, section: "Аккаунт" },
  { page: "settings", path: "/settings", title: "Настройки", nav: true },
  { page: "help", path: "/help", title: "Помощь", nav: true },
  { page: "ui-kit", path: "/ui-kit", title: "UI-кит", nav: false },
];

// Page-level switches keep unfinished/deferred sections out of both navigation and rendering.
const PAGE_FEATURES: Partial<Record<Page, keyof typeof FEATURES>> = {
  abc: "advancedAbc", forecast: "forecast", research: "marketResearch", market: "marketResearch",
  "market-shops": "marketResearch", competitors: "marketResearch", compare: "marketResearch",
  growth: "growth", planner: "businessPlanner", "dead-stock": "deadStock", losses: "claims",
  warehouse: "warehouse", team: "team",
};
export function isPageEnabled(page: Page): boolean {
  const feature = PAGE_FEATURES[page];
  return !feature || FEATURES[feature];
}
export const SALES_PAGES: Page[] = ["buyouts", "finance", "returns"];
export const SETTINGS_PAGES: Page[] = ["settings", "stores", "help"];
export const navPage = (page: Page): Page => SALES_PAGES.includes(page) ? "buyouts"
  : SETTINGS_PAGES.includes(page) ? "settings" : page === "product-create" ? "products" : page;
export const ROUTES: Route[] = ALL_ROUTES.map(route => ({ ...route,
  nav: route.nav && isPageEnabled(route.page) && navPage(route.page) === route.page,
}));

export const pathFor = (page: Page) => ROUTES.find((r) => r.page === page)!.path;

export function pageFromLocation(): Page {
  const legacy = location.hash.match(/^#\/([\w-]+)/)?.[1];
  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/check") return "competitors";
  const byPath = ROUTES.find((r) => r.path === path);
  if (byPath) return byPath.page;
  const byHash = ROUTES.find((r) => r.page === legacy);
  if (byHash) return byHash.page;
  return path === "/finance.html" ? "finance" : "overview";
}

/** Navigate from any page component without prop drilling. */
export function goTo(page: Page) {
  window.dispatchEvent(new CustomEvent<Page>("birla:navigate", { detail: page }));
}
