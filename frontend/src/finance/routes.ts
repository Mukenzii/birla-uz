// Birla pages and their real addresses. The sidebar, titles and history routing read from here.
export type Page =
  | "overview"
  | "analytics"
  | "finance"
  | "buyouts"
  | "competitors"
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
  | "settings"
  | "help"
  | "ui-kit";

export type Route = { page: Page; path: string; title: string; nav: boolean; dividerBefore?: boolean; section?: string; badge?: string };

export const ROUTES: Route[] = [
  { page: "overview", path: "/overview", title: "Обзор", nav: true, section: "Мой магазин" },
  { page: "analytics", path: "/analytics", title: "Аналитика", nav: true },
  { page: "finance", path: "/finance", title: "Финансы", nav: true },
  { page: "buyouts", path: "/buyouts", title: "Выкупы и прибыль", nav: true },
  { page: "products", path: "/products", title: "Товары", nav: true },
  { page: "calculator", path: "/calculator", title: "Калькулятор", nav: true },
  { page: "forecast", path: "/forecast", title: "Прогноз и советы", nav: true, section: "AI-прогноз" },
  { page: "fbs", path: "/fbs", title: "FBS/DBS заказы", nav: true, section: "Склад и логистика" },
  { page: "returns", path: "/returns", title: "Возвраты", nav: true },
  { page: "warehouse", path: "/warehouse", title: "ВГХ и хранение", nav: true },
  { page: "market", path: "/market", title: "Категории", nav: true, section: "Рынок Uzum" },
  { page: "market-shops", path: "/market/shops", title: "Магазины рынка", nav: true },
  { page: "competitors", path: "/competitors", title: "Конкуренты", nav: true },
  { page: "compare", path: "/compare", title: "Сравнение товаров", nav: true },
  { page: "stores", path: "/stores", title: "Магазины", nav: true, section: "Аккаунт" },
  { page: "team", path: "/team", title: "Команда", nav: true },
  { page: "settings", path: "/settings", title: "Настройки", nav: true },
  { page: "help", path: "/help", title: "Помощь", nav: true },
  { page: "ui-kit", path: "/ui-kit", title: "UI-кит", nav: false },
];

export const pathFor = (page: Page) => ROUTES.find((r) => r.page === page)!.path;

export function pageFromLocation(): Page {
  const legacy = location.hash.match(/^#\/([\w-]+)/)?.[1];
  const path = location.pathname.replace(/\/+$/, "") || "/";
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
