import { api } from "./api";
import { trialStatus, TrialMeter, TrialNotice, TrialEnd } from "./trial-status";
import { dateFormatter } from "./locale";
import { PageSkeleton } from "./ui/skeleton";
import { StoreStart, isReport, showStoreStart, needsStore } from "./store-empty";
import { formatMessage } from "./i18n";
import AdminApp from "./admin";
import { BirlaChart, Tooltip } from "./ui/charts";
import { getLocale } from "./locale";
import { compact as compactNumber } from "./buyouts-data";
import { useSelectedShop, StoreScope } from "./store-scope";
import UICatalog from "./ui/catalog";
import { Card, ChartTooltip } from "./ui/primitives";
import { Tooltip as MenuTooltip, TooltipProvider } from "./ui/tooltip";
import { Segments } from "./ui/segments";
import { Button, Input, Heading } from "./ui/primitives";
import React, { useEffect, useState, type ReactNode } from "react";
import { version as appVersion } from "../../package.json";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  ChartNoAxesCombined,
  Wallet,
  ShoppingBag,
  ShoppingCart,
  Blocks,
  Package,
  Store,
  Users,
  Settings,
  CircleHelp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  SlidersHorizontal,
  Menu,
  X,
  ArrowUpRight,
  Check,
  Download,
  Search,
  ArrowDownLeft,
  Swords,
  LogOut,
  Tag, FileText, TrendingUp, Clock, AlertCircle, MessageSquare, Plus,
  Calculator,
  Wand,
  Truck,
  Undo2,
  PackageCheck,
  Layers,
  Globe,
  Compare,
} from "@/icons";
import {
  BarChart,
  Bar,
  Rectangle,
  XAxis,
  YAxis,
  CartesianGrid,
  } from "recharts";
import {
  TODAY,
  DEFAULT_RANGE,
  SHOPS,
  SOURCES,
  initialFilters,
  money,
  millions,
  addDays,
  shortDate,
  dateCell,
  rangeText,
  forecastFor,
  transitFor,
  monthStart,
  previousMonth,
  validRange,
  filterSales,
  filterExpenses,
  type Range,
  type Filters,
  type Sale,
  type Expense,
} from "./data";
import { FilterDialog, Modal, RangeFields, TableSection } from "./parts";
import { StoreSelect, DatePicker } from "./controls";
import "./style.css";
import BuyoutsPage from "./buyouts";
import CompetitorsPage from "./competitors";
import { SessionRoot, useSession, DataStatus, SyncBanner } from "./session";
import PublicFinance from "./public-finance";

import { ROUTES, pageFromLocation, pathFor, isPageEnabled, navPage, SALES_PAGES, SETTINGS_PAGES, type Page } from "./routes";
import OverviewPage from "./overview";
import AnalyticsSection from "./analytics-section";
import ABCPage from "./abc";
import GrowthPage from "./growth";
import DeadStockPage from "./dead-stock";
import LossesPage from "./losses";
import ReviewsPage from "./reviews";
import ProductsPage from "./products";
import ProductCreatePage from "./product-create";
import StoresPage from "./stores";
import MarketplacesPage from "./marketplaces";
import TeamPage from "./team";
import { SubscriptionGate, AccessContext } from "./subscription-gate";
import { Subscriptions } from "./subscriptions";
import SettingsPage from "./settings";
import HelpPage from "./help";
import AdvancedCalculatorPage from "./calculator";
import SimpleCalculator from "./simple-calculator";
import { FEATURES } from "./features";
import ReturnsPage from "./returns";
import ForecastPage from "./forecast";
import WarehousePage from "./warehouse";
import FbsPage from "./fbs";
import MarketPage from "./market";
import MarketShopsPage from "./market-shops";
import ComparePage from "./compare";
import { LanguageSelect, Notifications } from "./header-actions";
import { useLanguage, t as translate } from "./i18n";
import { downloadXlsx, tableSheet } from "./xlsx";
const pageTitles: Record<Page, string> = Object.fromEntries(
  ROUTES.map((r) => [r.page, r.title]),
) as Record<Page, string>;
const NAV_ICONS: Record<Page, typeof Wallet> = {
  marketplaces: Store,
  research: Search,
  growth: TrendingUp,
  supply: ShoppingCart,
  planner: FileText,
  overview: LayoutDashboard,
  analytics: ChartNoAxesCombined,
  abc: Layers,
  "dead-stock": Clock,
  losses: AlertCircle,
  reviews: MessageSquare,
  finance: Wallet,
  buyouts: ShoppingBag,
  competitors: Swords,
  products: Package,
  "product-create": Plus,
  calculator: Calculator,
  forecast: Wand,
  fbs: Truck,
  returns: Undo2,
  warehouse: PackageCheck,
  market: Tag,
  "market-shops": Globe,
  compare: Compare,
  stores: Store,
  team: Users,
  subscriptions: Tag,
  settings: Settings,
  help: CircleHelp,
  "ui-kit": Blocks,
};
const weekday = (date: string) =>
  dateFormatter( { weekday: "long", timeZone: "UTC" }).format(
    new Date(date + "T12:00:00Z"),
  );
function PayoutBaseBar({ payload, ...props }: React.ComponentProps<typeof Rectangle> & { payload?: { estimated: number } }) {
  return <Rectangle {...props} stroke="none" radius={(payload?.estimated ?? 0) > 0 ? 0 : [5, 5, 0, 0]} />;
}
/** «Наверх» only on pages taller than two screens; short pages end with their last card. */
function BackToTop({ page }: { page: string }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const check = () => setLong(document.documentElement.scrollHeight > window.innerHeight * 2);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(document.body);
    window.addEventListener("resize", check);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [page]);
  if (!long) return null;
  return (
    <div className="back-to-top">
      <Button className="text-button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
        {translate("Наверх ↑")}
      </Button>
    </div>
  );
}

type MenuMode = "expanded" | "compact";
function Navigation({page, menuMode, setMenuMode, mobile, setMobile, navigate, live}: {
  page: Page; menuMode: MenuMode; setMenuMode: (next: MenuMode) => void;
  mobile: boolean; setMobile: (open: boolean) => void; navigate: (page: Page) => void; live: boolean;
}) {
  const access = React.useContext(AccessContext);
  const restricted = access?.allowed === false;
  const canManage = access?.can_manage ?? true;
  const trial = live ? trialStatus(access) : null;
  const allowed = (next: Page) => next === "overview" || (canManage && next === "subscriptions");
  const toggleLabel = translate(menuMode === "compact" ? "Развернуть меню" : "Свернуть меню");
  const menuRoutes = ROUTES.filter(r => r.nav && (canManage || r.page !== "subscriptions"));
  if (restricted) {
    const index = menuRoutes.findIndex(r => r.page === "subscriptions");
    if (index >= 0) {
      const [subscription] = menuRoutes.splice(index, 1);
      const following = menuRoutes[index];
      if (following && !following.section) {
        menuRoutes[index] = { ...following, section: subscription.section };
      }
      menuRoutes.splice(1, 0, { ...subscription, section: undefined });
    }
  }
  const nav = (
    <TooltipProvider delayDuration={220} skipDelayDuration={350}>
      <div className="brand">
        <MenuTooltip label={toggleLabel} side="right">
          <Button
            className="sidebar-toggle icon-button"
            aria-label={toggleLabel}
            aria-controls="desktop-navigation"
            aria-expanded={menuMode !== "compact"}
            onClick={() => setMenuMode(menuMode === "compact" ? "expanded" : "compact")}
          >
            <Menu />
          </Button>
        </MenuTooltip>
        <a
          className="brand-home"
          href="/overview"
          aria-label={translate("Birla — на главную")}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            navigate("overview");
          }}
        >
          <img src="/brand/birla-black.svg" alt="" width="365" height="144" />
        </a>
      </div>
      <nav data-trial-ended={restricted} aria-label={translate("Основная навигация")}>
        {menuRoutes.map((r) => {
          const Icon = NAV_ICONS[r.page];
          return (
            <React.Fragment key={r.page}>
              {r.dividerBefore && <div className="nav-divider" />}
              {r.section && <div className="nav-section" aria-disabled={restricted && !allowed(r.page)}>{translate(r.section)}</div>}
              <MenuTooltip label={translate(r.title)} side="right" enabled={menuMode === "compact" && !mobile}>
                <Button
                  className={navPage(page) === r.page ? "selected" : ""}
                  aria-current={navPage(page) === r.page ? "page" : undefined}
                  aria-label={translate(r.title)}
                  disabled={restricted && !allowed(r.page)}
                  onClick={() => navigate(r.page)}
                >
                  <Icon variant="solid" animate="hover" />
                  <span className="nav-label">{translate(r.title)}</span>
                  {r.badge && <span className="nav-badge">{r.badge}</span>}
                </Button>
              </MenuTooltip>
            </React.Fragment>
          );
        })}
      </nav>
    </TooltipProvider>
  );
  const navFooter = (
      <div className="nav-foot">
        {trial && <TrialMeter trial={trial} choose={() => navigate("subscriptions")} />}
        <small>{translate("Birla · версия ")}{translate(appVersion)}</small>
        {!live && (
          <span className="demo-nav">
            <i />{translate("Демо-режим")}</span>
        )}
      </div>
  );
  return <>
      <aside className="sidebar" id="desktop-navigation">
        <div className="sidebar-content">{nav}</div>
        {navFooter}
      </aside>
      <Modal
        open={mobile}
        onClose={() => setMobile(false)}
        title={translate("Навигация")}
        className="mobile-navigation"
      >
        {nav}
        {navFooter}
      </Modal>
  </>;
}

// Mount only navigation and billing while locked. No store queries or cached reports.
function Renewal() {
  useLanguage();
  const access = React.useContext(AccessContext);
  const [menuMode, setMenuMode] = useState<MenuMode>("expanded");
  const [mobile, setMobile] = useState(false);
  const [error, setError] = useState(false);
  const canManage = access?.can_manage === true;
  const [page, setPage] = useState<Page>(pageFromLocation);
  const current = canManage && page === "subscriptions" ? "subscriptions" : "overview";
  useEffect(() => {
    function sync() {
      const next = canManage && location.pathname === "/subscriptions" ? "subscriptions" : "overview";
      if (location.pathname !== pathFor(next) || location.hash || location.search)
        history.replaceState(null, "", pathFor(next));
      setPage(next);
    }
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [canManage]);
  function navigate(next: Page) {
    if (next !== "overview" && !(canManage && next === "subscriptions")) return;
    if (current !== next) history.pushState(null, "", pathFor(next));
    setMobile(false);
    setPage(next);
    window.scrollTo(0, 0);
  }
  return <div className="finance-app" id="top" data-menu={menuMode}>
    <Navigation {...{menuMode, setMenuMode, mobile, setMobile, navigate}} page={current} live />
    <main id="main" tabIndex={-1}>
      <header className="topbar">
        <Button className="mobile-menu icon-button" aria-label={translate("Открыть меню")} onClick={() => setMobile(true)}><Menu /></Button>
        <span className="breadcrumb">{translate("Рабочее пространство")} <ChevronRight /> <b>{translate(pageTitles[current])}</b></span>
        <div className="account">
          <LanguageSelect />
          <Button variant="ghost" onClick={async () => {
            try {
              await api("/api/auth/logout", { method: "POST" });
              location.replace("/overview");
            } catch { setError(true); }
          }}>{translate("Выйти")}</Button>
        </div>
      </header>
      {error && <p role="alert">{translate("Сервер недоступен")}</p>}
      {current === "subscriptions" ? <Subscriptions renewalOnly /> :
        <TrialEnd trial={!!access?.trial_until} choose={canManage ? () => navigate("subscriptions") : undefined} />}
    </main>
  </div>;
}

function App() {
  const listingBack = React.useRef<(() => void) | null>(null);
  const language = useLanguage();
  const [menuMode, setMenuMode] = useState<"expanded" | "compact">(() => {
    try {
      const saved = localStorage.getItem("birla.sidebar.mode");
      if (saved === "compact") return saved;
    } catch {}
    return "expanded";
  });
  useEffect(() => {
    try { localStorage.setItem("birla.sidebar.mode", menuMode); } catch {}
  }, [menuMode]);
  const trial = trialStatus(React.useContext(AccessContext));
  const session = useSession();
  const live = session.mode === "live";
  const workspaceName = live ? session.user?.workspace || "Рабочее пространство" : "Falaq Nashr";
  const [page, setPage] = useState<Page>(pageFromLocation);
  useEffect(() => {
    // Old finance.html#/x links land on their real address.
    if (location.pathname !== pathFor(page)) history.replaceState(null, "", pathFor(page) + location.search);
    const sync = () => {
      setPage(pageFromLocation());
      window.scrollTo(0, 0);
    };
    const go = (e: Event) => navigate((e as CustomEvent<Page>).detail);
    window.addEventListener("popstate", sync);
    window.addEventListener("birla:navigate", go);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("birla:navigate", go);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    document.title = `${translate(pageTitles[page])} · Birla`;
  }, [page, language]);
  function navigate(next: Page) {
    setPage(next);
    if (location.pathname !== pathFor(next)) history.pushState(null, "", pathFor(next));
    setMobile(false);
    window.scrollTo(0, 0);
  }
  const [tab, setTab] = useState<"sales" | "expenses">("sales");
  const [shop, setShop] = useSelectedShop(),
    [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const [salesFilter, setSalesFilter] = useState(initialFilters),
    [expenseFilter, setExpenseFilter] = useState(initialFilters);
  const [filterOpen, setFilterOpen] = useState(false),
    [periodOpen, setPeriodOpen] = useState(false),
    [draftRange, setDraftRange] = useState<Range>(DEFAULT_RANGE);
  const [mobile, setMobile] = useState(false),
    [help, setHelp] = useState(""),
    [detail, setDetail] = useState<Expense | null>(null);
  const [calculator, setCalculator] = useState(() => {
    try {
      const v = JSON.parse(
        localStorage.getItem("birla.calculator") ||
          localStorage.getItem("falaq.finance.calculator") ||
          "null",
      );
      if (
        v &&
        Number.isFinite(v.balance) &&
        Number.isFinite(v.purchase) &&
        v.balance >= 0 &&
        v.purchase >= 0 &&
        typeof v.date === "string" &&
        v.date >= TODAY &&
        v.date <= addDays(TODAY, 13)
      )
        return v;
    } catch {}
    return { balance: 5000000, purchase: 30000000, date: addDays(TODAY, 13) };
  });
  useEffect(() => {
    try {
      localStorage.setItem(
        "birla.calculator",
        JSON.stringify(calculator),
      );
    } catch {}
  }, [calculator]);
  const forecast = forecastFor(shop);
  const total = forecast.reduce((s, r) => s + r.confirmed + r.estimated, 0),
    estimate = forecast.reduce((s, r) => s + r.estimated, 0);
  const seven = forecast
    .slice(0, 7)
    .reduce((s, r) => s + r.confirmed + r.estimated, 0);
  const peak = forecast.reduce((a, b) =>
    a.confirmed + a.estimated > b.confirmed + b.estimated ? a : b,
  );
  const untilDate = forecast
    .filter((r) => r.date <= calculator.date)
    .reduce((s, r) => s + r.confirmed + r.estimated, 0);
  const remainder = calculator.balance + untilDate - calculator.purchase;
  const transit = transitFor(shop);
  const filter = tab === "sales" ? salesFilter : expenseFilter;
  const setFilter = tab === "sales" ? setSalesFilter : setExpenseFilter;
  const saleRows = filterSales(salesFilter, shop),
    expenseRows = filterExpenses(expenseFilter, shop);
  function applyRange(r: Range) {
    setRange(r);
    setSalesFilter((f) => ({ ...f, ...r }));
    setExpenseFilter((f) => ({ ...f, ...r }));
    setPeriodOpen(false);
  }
  function jump(id: string, newTab?: "sales" | "expenses") {
    if (newTab) setTab(newTab);
    if (page !== "finance") navigate("finance");
    setMobile(false);
    requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      }),
    );
  }
  function exportRows() {
    const rows = tab === "sales" ? saleRows : expenseRows;
    const data =
      tab === "sales"
        ? [
            [
              "Заказ",
              "Дата",
              "Товар",
              "Магазин",
              "Количество",
              "Цена за шт.",
              "К выводу",
              "Возврат",
            ],
            ...saleRows.map((r) => [
              r.id,
              r.created,
              r.title,
              r.shop,
              r.qty,
              r.price,
              r.returned ? "" : r.payout,
              r.returned ? "Да" : "Нет",
            ]),
          ]
        : [
            ["Оплата", "Дата", "Услуга", "Магазин", "Тип", "Сумма"],
            ...expenseRows.map((r) => [
              r.id,
              r.paid,
              r.title,
              r.shop,
              r.kind,
              r.amount,
            ]),
          ];
    if (!rows.length) return;
    const [head, ...body] = data as (string | number)[][];
    downloadXlsx(
      [
        tableSheet({
          name: tab === "sales" ? translate("Продажи") : translate("Расходы"),
          title: tab === "sales" ? translate("Birla · Продажи") : translate("Birla · Расходы"),
          meta: [[translate("Дата"), TODAY], [translate("Строк"), body.length]],
          head: head.map((h) => translate(String(h))),
          rows: body,
          money: tab === "sales" ? [5, 6] : [5],
        }),
      ],
      "birla-" + tab + "-" + TODAY + ".xlsx",
    );
  }
  return (
    <div className="finance-app" id="top" data-menu={menuMode}>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >{translate("Перейти к содержимому")}</a>
      <Navigation {...{page, menuMode, setMenuMode, mobile, setMobile, navigate, live}} />
      <main id="main" tabIndex={-1}>
        <header className="topbar">
          <Button
            className="mobile-menu icon-button"
            aria-label={translate("Открыть меню")}
            onClick={() => setMobile(true)}
          >
            <Menu />
          </Button>
          <span className={page === "product-create" ? "breadcrumb listing-crumb" : "breadcrumb"}>
            {page === "product-create" ? (
              <a href={pathFor("products")} onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                listingBack.current?.();
              }}>{translate(pageTitles.products)}</a>
            ) : (
            <a href={pathFor("overview")} onClick={(e) => { e.preventDefault(); navigate("overview"); }}>{translate("Рабочее пространство")}</a>
            )}
            <ChevronRight /> <b>{translate(pageTitles[page])}</b>
          </span>
          <div className="account">
            <LanguageSelect />
            <Notifications />
            {page !== "marketplaces" && page !== "subscriptions" && !needsStore(session) && <StoreSelect className="company header-island" value={shop} onChange={setShop} />}
          </div>
        </header>
        {live && trial && trial.days <= 3 && page !== "subscriptions" &&
          <TrialNotice trial={trial} choose={() => navigate("subscriptions")} />}
        <React.Suspense fallback={<PageSkeleton page={page} />}>
        {isPageEnabled(page) && (SALES_PAGES.includes(page) || SETTINGS_PAGES.includes(page)) && (
          <Card className="mvp-section-nav">
            <Segments<Page> label={translate(SALES_PAGES.includes(page) ? "Продажи и прибыль" : "Настройки")}
              value={page} onChange={navigate}
              items={SALES_PAGES.includes(page)
                ? [["buyouts", "Продажи и прибыль"], ["finance", "Финансы"], ["returns", "Возвраты"]]
                : [["settings", "Аккаунт и Telegram"], ["stores", "Магазины и подключения"], ["help", "Помощь"]]} />
          </Card>
        )}
        {!isPageEnabled(page) ? (
          <Card className="ui-page"><Heading level={1}>{translate("Раздел временно отключён")}</Heading>
            <p>{translate("Эта функция сохранена для следующего этапа. Ваши данные не удалены.")}</p>
            <Button variant="primary" onClick={() => navigate("overview")}>{translate("Открыть обзор")}</Button>
          </Card>
        ) : isReport(page) && showStoreStart(page, session) ? (
          <StoreStart page={page} title={pageTitles[page]} icon={NAV_ICONS[page]} />
        ) : page === "marketplaces" ? (
          <MarketplacesPage />
        ) : page === "ui-kit" ? (
          <UICatalog />
        ) : page === "competitors" ? (
          <CompetitorsPage />
        ) : page === "overview" ? (
          <OverviewPage />
        ) : page === "analytics" ? (
          <AnalyticsSection />
        ) : page === "abc" ? (
          <ABCPage />
        ) : ["research", "growth", "supply", "planner"].includes(page) ? (
          <GrowthPage key={page} section={page as "research" | "growth" | "supply" | "planner"} />
        ) : page === "dead-stock" ? (
          <DeadStockPage />
        ) : page === "losses" ? (
          <LossesPage />
        ) : page === "reviews" ? (
          <ReviewsPage />
        ) : page === "calculator" ? (
          FEATURES.advancedCalculator ? <AdvancedCalculatorPage /> : <SimpleCalculator />
        ) : page === "forecast" ? (
          <ForecastPage />
        ) : page === "returns" ? (
          <ReturnsPage />
        ) : page === "warehouse" ? (
          <WarehousePage />
        ) : page === "fbs" ? (
          <FbsPage />
        ) : page === "market" ? (
          <MarketPage />
        ) : page === "market-shops" ? (
          <MarketShopsPage />
        ) : page === "compare" ? (
          <ComparePage />
        ) : page === "product-create" ? (
          <ProductCreatePage backRef={listingBack} />
        ) : page === "products" ? (
          <ProductsPage />
        ) : page === "stores" ? (
          <StoresPage />
        ) : page === "team" ? (
          <TeamPage />
        ) : page === "subscriptions" ? (
          <Subscriptions demo={session.mode === "demo"} />
        ) : page === "settings" ? (
          <SettingsPage />
        ) : page === "help" ? (
          <HelpPage />
        ) : page === "buyouts" ? (
          live && !session.hasData ? (
            <PublicFinance page="buyouts" />
          ) : (
            <BuyoutsPage />
          )
        ) : live && !session.hasData ? (
          <PublicFinance page="finance" />
        ) : (
          <>
            <Card as="section" className="page-heading">
              <div className="heading-row">
                <div>
                  <Heading level={1}>{translate("Финансы")}</Heading>
                  <p>{translate("Продажи, комиссии и оплата услуг — в одном месте")}</p>
                </div>
                <DataStatus banner />
              </div>
              <SyncBanner />
            </Card>
            <Card as="section" className="toolbar ui-page-filters">
                <Button
                  className="outline"
                  onClick={() => {
                    setDraftRange(range);
                    setPeriodOpen(true);
                  }}
                >
                  <CalendarDays />
                  {translate(rangeText(range))}
                  <ChevronDown />
                </Button>
                <StoreSelect value={shop} onChange={setShop} />
                <span className="toolbar-note">{translate("История операций за выбранный период")}</span>
            </Card>
            <Card as="section" className="forecast" id="forecast">
              <div className="section-heading">
                <div>
                  <Heading level={2}>{translate("Прогноз денег")}</Heading>
                  <p>{translate("Ожидаемые выплаты Uzum на ближайшие 14 дней")}</p>
                </div>
                <Button
                  className="text-button"
                  onClick={() => setHelp("Как считается прогноз")}
                >{translate("Как считается прогноз ")}<ArrowUpRight />
                </Button>
              </div>
              <div className="metrics">
                <Metric
                  label={translate("За 7 дней")}
                  value={millions(seven)}
                  note={translate("По выданным заказам")}
                />
                <Metric
                  label={translate("За 14 дней")}
                  value={millions(total)}
                  note={formatMessage("В том числе оценка: {0}", millions(estimate))}
                />
                <Metric
                  label={translate("Самый денежный день")}
                  value={millions(peak.confirmed + peak.estimated)}
                  note={
                    translate(peak.confirmed + peak.estimated
                      ? shortDate(peak.date) + " · " + weekday(peak.date)
                      : "Нет ожидаемых выплат")
                  }
                />
                <Metric
                  label={translate("Заказы в пути")}
                  value={millions(transit.amount)}
                  note={
                    transit.buyout === null
                      ? formatMessage("{0} товаров", transit.units)
                      : formatMessage("{0} товаров · выкуп {1}%", transit.units,
                          new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 }).format(transit.buyout))
                  }
                />
              </div>
              <div className="chart-top">
                <Heading level={3}>{translate("Выплаты по дням")}</Heading>
                <div className="legend">
                  <span>
                    <i />{translate("По выданным заказам")}</span>
                  <span>
                    <i className="estimated" />{translate("Оценка")}</span>
                </div>
              </div>
              <div
                className="chart"
                role="img"
                aria-label={
                  formatMessage("График выплат с {0} по {1}. Всего {2}. Подробные значения доступны в таблице под графиком.",
                    shortDate(forecast[0].date), shortDate(forecast[forecast.length - 1].date), millions(total))
                }
              >
                <BirlaChart variant="bar-stacked"
                  width="100%"
                  height="100%"
                  minWidth={0}
                  initialDimension={{ width: 1000, height: 228 }}
                >
                  <BarChart
                    data={forecast}
                    barCategoryGap="24%"
                    margin={{ top: 18, right: 0, left: -12, bottom: 0 }}
                    accessibilityLayer
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="var(--color-surface-hover)"
                      strokeDasharray="4 5"
                    />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{
                        fontSize: "var(--text-caption)",
                        fill: "var(--color-muted)",
                      }}
                      interval="preserveStartEnd"
                      minTickGap={12}
                      dy={8}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tick={{
                        fontSize: "var(--text-caption)",
                        fill: "var(--color-muted)",
                      }}
                      tickFormatter={(v) => (v === 0 ? "0" : compactNumber(v))}
                      width={64}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--color-canvas)", radius: 8 }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0].payload;
                        return (
                          <ChartTooltip>
                            <b>{translate(shortDate(d.date))}</b>
                            <span>{translate("По выданным:")}{" "}
                              <strong>{translate(money(d.confirmed))}{translate(" сум")}</strong>
                            </span>
                            <span>{translate("Оценка: ")}<strong>{translate(money(d.estimated))}{translate(" сум")}</strong>
                            </span>
                            <div>{translate("Всего")}{" "}
                              <b>{translate(money(d.confirmed + d.estimated))}{translate(" сум")}</b>
                            </div>
                          </ChartTooltip>
                        );
                      }}
                    />
                    <Bar
                      dataKey="confirmed"
                      stackId="payout"
                      fill="var(--brand)"
                      radius={0}
                      shape={<PayoutBaseBar />}
                    />
                    <Bar
                      dataKey="estimated"
                      stackId="payout"
                      fill="var(--brand-chart-soft)"
                      stroke="none"
                      radius={[5, 5, 0, 0]}
                    />
                  </BarChart>
                </BirlaChart>
              </div>
              <div className="chart-footer">
                <p>{translate("Прогноз на 6–19 декабря 2026 ·")}{" "}
                  {translate(shop === "all" ? "Все магазины" : shop)}{translate(". Оценочные суммы могут измениться.")}</p>
                <details>
                  <summary>
                    <ChevronDown />{translate("Значения по дням")}</summary>
                  <div className="mini-grid">
                    {forecast.map((d) => (
                      <div key={d.date}>
                        <span>{translate(shortDate(d.date))}</span>
                        <strong>{translate(money(d.confirmed + d.estimated))}{translate(" сум")}</strong>
                      </div>
                    ))}
                  </div>
                </details>
              </div>
            </Card>
            <div className="calculator-grid">
              <Card as="section" className="calculator">
                <div className="section-heading">
                  <div>
                    <Heading level={2}>{translate("Хватит ли на закупку?")}</Heading>
                    <p>{translate("Проверьте бюджет с учётом ожидаемых выплат")}</p>
                  </div>
                  <span className="calculator-icon">
                    <Wallet />
                  </span>
                </div>
                <div className="calculator-fields">
                  <label>{translate("Сейчас на счёте")}<div className="money-input">
                      <Input
                        aria-label={translate("Сейчас на счёте")}
                        type="number"
                        min="0"
                        max="1000000000000"
                        step="100000"
                        value={calculator.balance}
                        onChange={(e) =>
                          setCalculator({
                            ...calculator,
                            balance: Math.min(
                              1e12,
                              Math.max(0, Number(e.target.value)),
                            ),
                          })
                        }
                      />
                      <span>{translate("сум")}</span>
                    </div>
                  </label>
                  <label>{translate("Сумма закупки")}<div className="money-input">
                      <Input
                        aria-label={translate("Сумма закупки")}
                        type="number"
                        min="0"
                        max="1000000000000"
                        step="100000"
                        value={calculator.purchase}
                        onChange={(e) =>
                          setCalculator({
                            ...calculator,
                            purchase: Math.min(
                              1e12,
                              Math.max(0, Number(e.target.value)),
                            ),
                          })
                        }
                      />
                      <span>{translate("сум")}</span>
                    </div>
                  </label>
                  <div className="control-field">
                    <span>{translate("К дате")}</span>
                    <DatePicker
                      label={translate("Дата закупки")}
                      value={calculator.date}
                      min={TODAY}
                      max={addDays(TODAY, 13)}
                      onChange={(date) =>
                        setCalculator({ ...calculator, date })
                      }
                    />
                  </div>
                </div>
                <div
                  className={
                    "calculation-result " + (remainder < 0 ? "negative" : "")
                  }
                  aria-live="polite"
                >
                  <span className="result-icon">
                    {remainder >= 0 ? <Check /> : <Wallet />}
                  </span>
                  <div>
                    <strong>
                      {translate(remainder >= 0
                        ? "На закупку хватит"
                        : "На закупку не хватает")}
                    </strong>
                    <p>
                      {translate(remainder >= 0 ? "Останется " : "Нужно ещё ")}
                      {translate(money(Math.abs(remainder)))}{translate(" сум с учётом прогноза")}</p>
                  </div>
                  <span className="result-amount">
                    {translate(millions(Math.abs(remainder)))}
                  </span>
                </div>
                <small>{translate("Расчёт сохранён в этом браузере · учитываются выплаты выбранного магазина")}</small>
              </Card>
              <Card as="section" className="help-card">
                <span className="eyebrow">{translate("ПОЛЕЗНО ЗНАТЬ")}</span>
                <Heading level={2}>{translate("О выплатах")}</Heading>
                <p>{translate("Деньги становятся доступны через 10 дней после выдачи заказа покупателю.")}</p>
                {[
                  "Чем прогноз отличается от выплаты?",
                  "Как учитываются возвраты?",
                  "Что означает «К выводу»?",
                ].map((t) => (
                  <Button
                    className="text-button"
                    key={t}
                    onClick={() => setHelp(t)}
                  >
                    {translate(t)}
                    <ArrowUpRight />
                  </Button>
                ))}
              </Card>
            </div>
            <Card as="section" className="transactions" id="transactions">
              <Segments<"sales" | "expenses">
                tabs
                label={translate("Вид операций")}
                value={tab}
                items={
                  [
                    ["sales", "Продажи"],
                    ["expenses", "Оплата услуг"],
                  ] as const
                }
                onChange={setTab}
                panelId="transaction-panel"
              />
              <div
                role="tabpanel"
                id="transaction-panel"
                aria-labelledby={tab + "-tab"}
              >
                <div className="section-heading table-heading">
                  <div>
                    <Heading level={2}>
                      {translate(tab === "sales"
                        ? "Детализация продаж"
                        : "Операции по услугам")}
                    </Heading>
                    <p>
                      {translate(rangeText(filter))} ·{" "}
                      {translate(shop === "all" ? "Все магазины" : shop)}
                    </p>
                  </div>
                  <div className="table-actions">
                    <Button
                      className="outline"
                      onClick={exportRows}
                      disabled={
                        !(tab === "sales" ? saleRows : expenseRows).length
                      }
                    >
                      <Download />
                      Excel
                    </Button>
                    <Button className="ui-filter-trigger" onClick={() => setFilterOpen(true)}>
                      <SlidersHorizontal />{translate("Фильтр")}</Button>
                  </div>
                </div>
                <div className="filter-chips">
                  <span>{translate("Даты ")}{translate(tab === "sales" ? "заказа" : "оплаты")}:{" "}
                    {translate(shortDate(filter.from))} — {translate(shortDate(filter.to))}
                  </span>
                  <span>
                    {translate(tab === "sales"
                      ? formatMessage("Только возвраты: {0}", filter.returns ? "вкл." : "выкл.")
                      : filter.source === "Все"
                        ? "Все источники оплаты"
                        : filter.source)}
                  </span>
                  <Button
                    className="text-button"
                    onClick={() => setFilter({ ...initialFilters(), ...range })}
                  >{translate("Сбросить")}</Button>
                </div>
                <TableSection
                  key={tab}
                  tab={tab}
                  sales={saleRows}
                  expenses={expenseRows}
                  onDetail={setDetail}
                />
              </div>
            </Card>
          </>
        )}
        <BackToTop page={page} />
        </React.Suspense>
      </main>
      <FilterDialog
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        tab={tab}
        value={filter}
        globalRange={range}
        onApply={(f) => {
          setFilter(f);
          setFilterOpen(false);
        }}
      />
      <Modal
        open={periodOpen}
        onClose={() => setPeriodOpen(false)}
        title={translate("Период операций")}
      >
        <p className="modal-intro">{translate("Период применяется к продажам и оплате услуг. Прогноз всегда показывает ближайшие 14 дней.")}</p>
        <RangeFields value={draftRange} onChange={setDraftRange} />
        <div className="presets">
          {(
            [
              ["Сегодня", { from: TODAY, to: TODAY }],
              ["Последние 7 дней", { from: addDays(TODAY, -6), to: TODAY }],
              ["Этот месяц", { from: monthStart(TODAY), to: TODAY }],
              ["Прошлый месяц", previousMonth(TODAY)],
            ] as [string, Range][]
          ).map(([name, r]) => (
            <Button key={name} onClick={() => setDraftRange(r)}>
              {translate(name)}
            </Button>
          ))}
        </div>
        {!validRange(draftRange) && (
          <p className="form-error">{translate("Начало периода должно быть раньше его окончания.")}</p>
        )}
        <div className="modal-actions">
          <Button onClick={() => setPeriodOpen(false)}>{translate("Отмена")}</Button>
          <Button
            className="primary"
            disabled={!validRange(draftRange)}
            onClick={() => applyRange(draftRange)}
          >{translate("Применить")}</Button>
        </div>
      </Modal>
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={translate("Детализация операции")}
      >
        {detail && (
          <>
            <span className="status-badge">
              <Check />
              {translate(detail.status)}
            </span>
            <Heading level={3} className="detail-title">
              {translate(detail.title)}
            </Heading>
            <dl className="detail-list">
              {[
                ["Номер оплаты", detail.id],
                ["Дата оплаты", shortDate(detail.paid)],
                ["Дата услуги", shortDate(detail.serviceDate)],
                ["Магазин", detail.shop],
                ["Источник", detail.source],
                ["Тип операции", detail.kind],
                [
                  "Сумма",
                  (detail.kind === "Возврат" ? "+" : "−") +
                    money(detail.amount) +
                    " сум",
                ],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{translate(k)}</dt>
                  <dd className={k === "Номер оплаты" ? "mono" : undefined}>{translate(v)}</dd>
                </div>
              ))}
            </dl>
            {!live && (
              <p className="modal-intro">{translate("Демонстрационная операция. Списания и возвраты показаны отдельно.")}</p>
            )}
          </>
        )}
      </Modal>
      <Modal open={!!help} onClose={() => setHelp("")} title={translate(help)}>
        <Help
          topic={help}
          live={live}
          user={session.user}
          workspace={workspaceName}
          onLogout={() => {
            setHelp("");
            session.logout();
          }}
          onShop={(s) => {
            setShop(s);
            setHelp("");
          }}
          onReset={() => {
            setCalculator({
              balance: 5000000,
              purchase: 30000000,
              date: addDays(TODAY, 13),
            });
            setShop("all");
            applyRange(DEFAULT_RANGE);
            setHelp("");
          }}
        />
      </Modal>
    </div>
  );
}
function Metric({
  label,
  value,
  note,
  accent = false,
}: {
  label: string;
  value: string;
  note: string;
  accent?: boolean;
}) {
  return (
    <div className={"metric " + (accent ? "accent" : "")}>
      <span>{translate(label)}</span>
      <strong>{translate(value)}</strong>
      <small>{translate(note)}</small>
    </div>
  );
}
function Help({
  topic,
  live,
  user,
  workspace,
  onLogout,
  onShop,
  onReset,
}: {
  topic: string;
  live: boolean;
  user: { name: string; email: string; role: string } | null;
  workspace: string;
  onLogout: () => void;
  onShop: (s: string) => void;
  onReset: () => void;
}) {
  if (topic === "Рабочее пространство")
    return (
      <>
        <div className="account-user">
          <strong>{translate(workspace)}</strong>
          {user && (
            <small>
              {translate(user.name)} · {translate(user.email)} · {translate(user.role)}
            </small>
          )}
          {!live && <small>{translate("Демо-режим")}</small>}
        </div>
        <Button className="outline" onClick={onLogout}>
          <LogOut />
          {translate(live ? "Выйти" : "Выйти из демо-режима")}
        </Button>
      </>
    );
  if (topic === "Магазины")
    return (
      <>
        <p className="modal-intro">{translate("Выберите магазин, чтобы пересчитать прогноз и отфильтровать операции.")}</p>
        <div className="store-list">
          {["all", ...SHOPS].map((s) => (
            <Button key={s} onClick={() => onShop(s)}>
              <Store />
              <span>{translate(s === "all" ? "Все магазины" : s)}</span>
              <ChevronRight />
            </Button>
          ))}
        </div>
      </>
    );
  if (topic === "Настройки")
    return (
      <>
        {!live && (
          <p className="modal-intro">{translate("Калькулятор сохраняется локально. Все числа демонстрационные, подключение к маркетплейсу не требуется.")}</p>
        )}
        <Button className="primary" onClick={onReset}>{translate("Сбросить настройки и расчёт")}</Button>
      </>
    );
  const copy: Record<string, string> = {
    "Как считается прогноз":
      "Синие столбцы показывают ожидаемые поступления по выданным заказам. Светлые — оценку по заказам в пути с учётом выкупа. На 14 дней предусмотрено 62,8 млн сум: 44,4 млн по выданным заказам и 18,4 млн оценки. Это демонстрационная модель, а не подтверждённый баланс Uzum.",
    "Чем прогноз отличается от выплаты?":
      "Прогноз помогает планировать закупки. Реальная выплата зависит от выкупа, возвратов и расчётов площадки. В этом прототипе суммы используются только для демонстрации интерфейса.",
    "Как учитываются возвраты?":
      "В продажах включите фильтр «Только возвраты», чтобы увидеть возвращённые товары. В оплате услуг возврат — отдельная операция со знаком плюс, списание — со знаком минус. Числа являются демонстрационными.",
    "Что означает «К выводу»?":
      "Это сумма продажи за все единицы в строке за вычетом комиссии и логистики. Себестоимость в неё не входит: сумма к выводу не равна прибыли. Цена и себестоимость в таблице указаны за одну единицу.",
    "Рабочее пространство":
      "Falaq Nashr · демонстрационное рабочее пространство. В прототип включены три магазина с разными операциями. Пользователи, приглашения и реальные подключения не создаются.",
    "Как работает этот экран":
      "Выберите период и магазин, изучите выплаты на графике, проверьте бюджет закупки. Ниже переключайтесь между продажами и услугами, применяйте фильтры, ищите операции и выгружайте CSV. Все действия работают на демонстрационных данных.",
  };
  const liveCopy: Record<string, string> = {
    "Как считается прогноз":
      "Синие столбцы: выданные заказы (выручка − комиссия − логистика), дата выдачи + 10 дней. Светлые: заказы в пути × выкуп × (1 − доля удержаний), дата заказа + 13 дней. Выкуп и удержания считаются по вашим заказам за 90 дней.",
    "Чем прогноз отличается от выплаты?":
      "Прогноз построен по заказам из Uzum Seller API. Фактическая выплата зависит от выкупа, возвратов и расчётов площадки.",
    "Как учитываются возвраты?":
      "В продажах включите фильтр «Только возвраты». В оплате услуг возврат — операция со знаком плюс, списание — со знаком минус.",
    "Как работает этот экран":
      "Выберите период и магазин. Данные обновляются при синхронизации с Uzum.",
  };
  return (
    <>
      <p className="help-copy">
        {translate((live && liveCopy[topic]) ||
          copy[topic] ||
          (live ? liveCopy : copy)["Как работает этот экран"])}
      </p>
      {!live && (
      <div className="info-note">
        <CircleHelp />{translate("Дата демонстрации: 6 декабря 2026 года. Данные не запрашиваются у маркетплейсов.")}</div>
      )}
    </>
  );
}
// Shared chart/theme updates can invalidate this entry during Vite HMR.
// Reuse the existing React root instead of creating two owners of the same DOM.
const appRoot = import.meta.hot?.data.appRoot ?? createRoot(document.getElementById("root")!);
if (import.meta.hot) import.meta.hot.data.appRoot = appRoot;
appRoot.render(
  <React.StrictMode>
    <SubscriptionGate restricted={<Renewal />}>
      {location.pathname === "/admin" || location.pathname.startsWith("/admin/") ? (
        <AdminApp />
      ) : (
        <SessionRoot>{(version) => <StoreScope><App key={version} /></StoreScope>}</SessionRoot>
      )}
    </SubscriptionGate>
  </React.StrictMode>,
);
