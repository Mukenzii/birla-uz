import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  ChartNoAxesCombined,
  Wallet,
  ShoppingBag,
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
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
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

function App() {
  const [page, setPage] = useState(() =>
    location.hash === "#/buyouts" ? "buyouts" : "finance",
  );
  useEffect(() => {
    const sync = () => {
      setPage(location.hash === "#/buyouts" ? "buyouts" : "finance");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    document.title = `${page === "buyouts" ? "Выкупы и прибыль" : "Финансы"} · Birla`;
  }, [page]);
  function navigate(next: "finance" | "buyouts") {
    setPage(next);
    location.hash = "/" + next;
    setMobile(false);
    window.scrollTo(0, 0);
  }
  const [tab, setTab] = useState<"sales" | "expenses">("sales");
  const [shop, setShop] = useState("all"),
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
        localStorage.getItem("falaq.finance.calculator") || "null",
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
        "falaq.finance.calculator",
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
  const factor =
    shop === "all" ? 1 : ([0.65, 0.23, 0.12][SHOPS.indexOf(shop)] ?? 1);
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
    const csv = data
      .map((row) =>
        row.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(";"),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "falaq-" + tab + "-" + TODAY + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const nav = (
    <>
      <div className="brand">
        <img
          src="/brand/birla-black.svg"
          alt="Birla"
          width="365"
          height="144"
        />
      </div>
      <nav aria-label="Основная навигация">
        <button onClick={() => jump("forecast")}>
          <LayoutDashboard />
          Обзор
        </button>
        <button onClick={() => jump("transactions", "sales")}>
          <ChartNoAxesCombined />
          Аналитика
        </button>
        <button
          className={page === "finance" ? "selected" : ""}
          aria-current={page === "finance" ? "page" : undefined}
          onClick={() => navigate("finance")}
        >
          <Wallet />
          Финансы
        </button>
        <button
          className={page === "buyouts" ? "selected" : ""}
          aria-current={page === "buyouts" ? "page" : undefined}
          onClick={() => navigate("buyouts")}
        >
          <ShoppingBag />
          Выкупы и прибыль
        </button>
        <button onClick={() => jump("transactions", "sales")}>
          <Package />
          Товары
        </button>
        <div className="nav-divider" />
        <button
          onClick={() => {
            setHelp("Магазины");
            setMobile(false);
          }}
        >
          <Store />
          Магазины
        </button>
        <button
          onClick={() => {
            setHelp("Рабочее пространство");
            setMobile(false);
          }}
        >
          <Users />
          Команда
        </button>
        <div className="nav-divider" />
        <button
          onClick={() => {
            setHelp("Настройки прототипа");
            setMobile(false);
          }}
        >
          <Settings />
          Настройки
        </button>
        <button
          onClick={() => {
            setHelp("Как работает этот экран");
            setMobile(false);
          }}
        >
          <CircleHelp />
          Помощь
        </button>
      </nav>
      <div className="nav-foot">
        <span>RU · Русский</span>
        <small>Falaq Analytics · 2026</small>
        <span className="demo-nav">
          <i />
          Интерактивный прототип
        </span>
      </div>
    </>
  );
  return (
    <div className="finance-app" id="top">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Перейти к содержимому
      </a>
      <aside className="sidebar">{nav}</aside>
      <Modal
        open={mobile}
        onClose={() => setMobile(false)}
        title="Навигация"
        className="mobile-navigation"
      >
        {nav}
      </Modal>
      <main id="main" tabIndex={-1}>
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            aria-label="Открыть меню"
            onClick={() => setMobile(true)}
          >
            <Menu />
          </button>
          <span className="breadcrumb">
            Рабочее пространство <ChevronRight />{" "}
            <b>{page === "buyouts" ? "Выкупы и прибыль" : "Финансы"}</b>
          </span>
          <div className="account">
            <button
              className="company"
              onClick={() => setHelp("Рабочее пространство")}
            >
              <Store /> Falaq Nashr <ChevronDown />
            </button>
            <button
              className="avatar"
              aria-label="Профиль рабочего пространства"
              onClick={() => setHelp("Рабочее пространство")}
            >
              FN
            </button>
          </div>
        </header>
        {page === "buyouts" ? (
          <BuyoutsPage />
        ) : (
          <>
            <section className="card page-heading">
              <div className="heading-row">
                <div>
                  <h1>Финансы</h1>
                  <p>Продажи, комиссии и оплата услуг — в одном месте</p>
                </div>
                <span className="demo-badge">
                  <i />
                  Демо-данные
                </span>
              </div>
              <div className="toolbar">
                <button
                  className="outline"
                  onClick={() => {
                    setDraftRange(range);
                    setPeriodOpen(true);
                  }}
                >
                  <CalendarDays />
                  {rangeText(range)}
                  <ChevronDown />
                </button>
                <StoreSelect value={shop} onChange={setShop} />
                <span className="toolbar-note">
                  История операций за выбранный период
                </span>
              </div>
            </section>
            <section className="card forecast" id="forecast">
              <div className="section-heading">
                <div>
                  <h2>Прогноз денег</h2>
                  <p>Ожидаемые выплаты Uzum на ближайшие 14 дней</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => setHelp("Как считается прогноз")}
                >
                  Как считается прогноз <ArrowUpRight />
                </button>
              </div>
              <div className="metrics">
                <Metric
                  label="За 7 дней"
                  value={millions(seven)}
                  note="По выданным заказам"
                />
                <Metric
                  label="За 14 дней"
                  value={millions(total)}
                  note={"В том числе оценка: " + millions(estimate)}
                />
                <Metric
                  label="Самый денежный день"
                  value={millions(peak.confirmed + peak.estimated)}
                  note={shortDate(peak.date) + " · среда"}
                  accent
                />
                <Metric
                  label="Заказы в пути"
                  value={millions(31200000 * factor)}
                  note={Math.round(480 * factor) + " товаров · выкуп около 68%"}
                />
              </div>
              <div className="chart-top">
                <h3>Выплаты по дням</h3>
                <div className="legend">
                  <span>
                    <i />
                    По выданным заказам
                  </span>
                  <span>
                    <i className="estimated" />
                    Оценка
                  </span>
                </div>
              </div>
              <div
                className="chart"
                role="img"
                aria-label={
                  "График выплат с 6 по 19 декабря. Всего " +
                  millions(total) +
                  ". Подробные значения доступны в таблице под графиком."
                }
              >
                <ResponsiveContainer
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
                      stroke="#eceef2"
                      strokeDasharray="4 5"
                    />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 12, fill: "#767985" }}
                      interval="preserveStartEnd"
                      minTickGap={12}
                      dy={8}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 12, fill: "#767985" }}
                      tickFormatter={(v) => (v === 0 ? "0" : v / 1e6 + " млн")}
                      width={64}
                    />
                    <Tooltip
                      cursor={{ fill: "#f5f6f8", radius: 8 }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0].payload;
                        return (
                          <div className="chart-tooltip">
                            <b>{shortDate(d.date)}</b>
                            <span>
                              По выданным:{" "}
                              <strong>{money(d.confirmed)} сум</strong>
                            </span>
                            <span>
                              Оценка: <strong>{money(d.estimated)} сум</strong>
                            </span>
                            <div>
                              Всего{" "}
                              <b>{money(d.confirmed + d.estimated)} сум</b>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="confirmed"
                      stackId="payout"
                      fill="var(--brand)"
                      radius={[5, 5, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="estimated"
                      stackId="payout"
                      fill="var(--brand-chart-soft)"
                      stroke="var(--brand)"
                      strokeWidth={1}
                      radius={[5, 5, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="chart-footer">
                <p>
                  Прогноз на 6–19 декабря 2026 ·{" "}
                  {shop === "all" ? "Все магазины" : shop}. Оценочные суммы
                  могут измениться.
                </p>
                <details>
                  <summary>
                    <ChevronDown />
                    Значения по дням
                  </summary>
                  <div className="mini-grid">
                    {forecast.map((d) => (
                      <div key={d.date}>
                        <span>{shortDate(d.date)}</span>
                        <strong>{money(d.confirmed + d.estimated)} сум</strong>
                      </div>
                    ))}
                  </div>
                </details>
              </div>
            </section>
            <div className="calculator-grid">
              <section className="card calculator">
                <div className="section-heading">
                  <div>
                    <h2>Хватит ли на закупку?</h2>
                    <p>Проверьте бюджет с учётом ожидаемых выплат</p>
                  </div>
                  <span className="calculator-icon">
                    <Wallet />
                  </span>
                </div>
                <div className="calculator-fields">
                  <label>
                    Сейчас на счёте
                    <div className="money-input">
                      <input
                        aria-label="Сейчас на счёте"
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
                      <span>сум</span>
                    </div>
                  </label>
                  <label>
                    Сумма закупки
                    <div className="money-input">
                      <input
                        aria-label="Сумма закупки"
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
                      <span>сум</span>
                    </div>
                  </label>
                  <div className="control-field">
                    <span>К дате</span>
                    <DatePicker
                      label="Дата закупки"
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
                      {remainder >= 0
                        ? "На закупку хватит"
                        : "На закупку не хватает"}
                    </strong>
                    <p>
                      {remainder >= 0 ? "Останется " : "Нужно ещё "}
                      {money(Math.abs(remainder))} сум с учётом прогноза
                    </p>
                  </div>
                  <span className="result-amount">
                    {millions(Math.abs(remainder))}
                  </span>
                </div>
                <small>
                  Расчёт сохранён в этом браузере · учитываются выплаты
                  выбранного магазина
                </small>
              </section>
              <section className="card help-card">
                <span className="eyebrow">ПОЛЕЗНО ЗНАТЬ</span>
                <h2>О выплатах</h2>
                <p>
                  В модели Sellerman деньги становятся доступны через 10 дней
                  после выдачи заказа покупателю.
                </p>
                {[
                  "Чем прогноз отличается от выплаты?",
                  "Как учитываются возвраты?",
                  "Что означает «К выводу»?",
                ].map((t) => (
                  <button
                    className="text-button"
                    key={t}
                    onClick={() => setHelp(t)}
                  >
                    {t}
                    <ArrowUpRight />
                  </button>
                ))}
              </section>
            </div>
            <section className="card transactions" id="transactions">
              <div className="tabs" role="tablist" aria-label="Вид операций">
                {(["sales", "expenses"] as const).map((t) => (
                  <button
                    role="tab"
                    id={t + "-tab"}
                    aria-controls="transaction-panel"
                    aria-selected={tab === t}
                    className={tab === t ? "active" : ""}
                    key={t}
                    onClick={() => setTab(t)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                        const next = t === "sales" ? "expenses" : "sales";
                        setTab(next);
                        document.getElementById(next + "-tab")?.focus();
                      }
                    }}
                  >
                    {t === "sales" ? "Продажи" : "Оплата услуг"}
                  </button>
                ))}
              </div>
              <div
                role="tabpanel"
                id="transaction-panel"
                aria-labelledby={tab + "-tab"}
              >
                <div className="section-heading table-heading">
                  <div>
                    <h2>
                      {tab === "sales"
                        ? "Детализация продаж"
                        : "Операции по услугам"}
                    </h2>
                    <p>
                      {rangeText(filter)} ·{" "}
                      {shop === "all" ? "Все магазины" : shop}
                    </p>
                  </div>
                  <div className="table-actions">
                    <button
                      className="outline"
                      onClick={exportRows}
                      disabled={
                        !(tab === "sales" ? saleRows : expenseRows).length
                      }
                    >
                      <Download />
                      CSV
                    </button>
                    <button onClick={() => setFilterOpen(true)}>
                      <SlidersHorizontal />
                      Фильтр
                    </button>
                  </div>
                </div>
                <div className="filter-chips">
                  <span>
                    Даты {tab === "sales" ? "заказа" : "оплаты"}:{" "}
                    {shortDate(filter.from)} — {shortDate(filter.to)}
                  </span>
                  <span>
                    {tab === "sales"
                      ? "Только возвраты: " +
                        (filter.returns ? "вкл." : "выкл.")
                      : filter.source === "Все"
                        ? "Все источники оплаты"
                        : filter.source}
                  </span>
                  <button
                    className="text-button"
                    onClick={() => setFilter({ ...initialFilters(), ...range })}
                  >
                    Сбросить
                  </button>
                </div>
                <TableSection
                  key={tab}
                  tab={tab}
                  sales={saleRows}
                  expenses={expenseRows}
                  onDetail={setDetail}
                />
              </div>
            </section>
          </>
        )}
        <footer className="page-footer">
          <span>Falaq Analytics</span>
          <span>Демонстрационные данные · не финансовый отчёт</span>
          <button
            className="text-button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            Наверх ↑
          </button>
        </footer>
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
        title="Период операций"
      >
        <p className="modal-intro">
          Период применяется к продажам и оплате услуг. Прогноз всегда
          показывает ближайшие 14 дней.
        </p>
        <RangeFields value={draftRange} onChange={setDraftRange} />
        <div className="presets">
          {[
            ["Сегодня", TODAY],
            ["Последние 7 дней", addDays(TODAY, -6)],
            ["Этот месяц", "2026-12-01"],
            ["Ноябрь", "2026-11-01"],
          ].map(([name, from]) => (
            <button
              key={name}
              onClick={() =>
                setDraftRange({
                  from,
                  to: name === "Ноябрь" ? "2026-11-30" : TODAY,
                })
              }
            >
              {name}
            </button>
          ))}
        </div>
        {!validRange(draftRange) && (
          <p className="form-error">
            Начало периода должно быть раньше его окончания.
          </p>
        )}
        <div className="modal-actions">
          <button onClick={() => setPeriodOpen(false)}>Отмена</button>
          <button
            className="primary"
            disabled={!validRange(draftRange)}
            onClick={() => applyRange(draftRange)}
          >
            Применить
          </button>
        </div>
      </Modal>
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title="Детализация операции"
      >
        {detail && (
          <>
            <span className="status-badge">
              <Check />
              {detail.status}
            </span>
            <h3 className="detail-title">{detail.title}</h3>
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
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="modal-intro">
              Демонстрационная операция. Списания и возвраты показаны отдельно.
            </p>
          </>
        )}
      </Modal>
      <Modal open={!!help} onClose={() => setHelp("")} title={help}>
        <Help
          topic={help}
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
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
function Help({
  topic,
  onShop,
  onReset,
}: {
  topic: string;
  onShop: (s: string) => void;
  onReset: () => void;
}) {
  if (topic === "Магазины")
    return (
      <>
        <p className="modal-intro">
          Выберите магазин, чтобы пересчитать прогноз и отфильтровать операции.
        </p>
        <div className="store-list">
          {["all", ...SHOPS].map((s) => (
            <button key={s} onClick={() => onShop(s)}>
              <Store />
              <span>{s === "all" ? "Все магазины" : s}</span>
              <ChevronRight />
            </button>
          ))}
        </div>
      </>
    );
  if (topic === "Настройки прототипа")
    return (
      <>
        <p className="modal-intro">
          Калькулятор сохраняется локально. Все числа демонстрационные,
          подключение к маркетплейсу не требуется.
        </p>
        <button className="primary" onClick={onReset}>
          Сбросить настройки и расчёт
        </button>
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
  return (
    <>
      <p className="help-copy">
        {copy[topic] || copy["Как работает этот экран"]}
      </p>
      <div className="info-note">
        <CircleHelp />
        Дата демонстрации: 6 декабря 2026 года. Данные не запрашиваются у
        маркетплейсов.
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
