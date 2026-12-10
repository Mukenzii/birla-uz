import { formatMessage } from "./i18n";
import { useSelectedShop } from "./store-scope";
import { t as translate } from "./i18n";
import { Card } from "./ui/primitives";
import { Button, Input, Heading } from "./ui/primitives";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Download,
  FileText,
  Search,
  Check,
  Info,
  SlidersHorizontal,
  X,
} from "@/icons";
import { StoreSelect, DatePicker } from "./controls";
import { DataStatus, useSession } from "./session";
import { api } from "./api";
import { Modal } from "./parts";
import { money, shortDate, type Range } from "./data";
import {
  AS_OF,
  LIVE,
  MIN_DATE,
  START_RANGE,
  VARIANTS,
  PRESETS,
  periodPreset,
  previousRange,
  selectOrders,
  summary,
  exportCsv,
  percent,
  type Costs,
  type Query,
  type Basis,
} from "./buyouts-data";
import { Choice, CostEditor, Segments } from "./buyouts-controls";
import { Metrics, MoneyFlow, Trend } from "./buyouts-charts";
import { ProductTable } from "./buyouts-products";
import { Funnel, Insights } from "./buyouts-funnel";
import "./buyouts.css";

const periodText = (r: Range) =>
  `${shortDate(r.from)} — ${shortDate(r.to)} ${r.to.slice(0, 4)}`;

function MissingCostWarning({ scope, count }: { scope: string; count: number }) {
  const storageKey = `birla.dismissed-cost-warning:${scope}`;
  const [closed, setClosed] = useState(() => {
    try { return localStorage.getItem(storageKey) === "1"; } catch { return false; }
  });
  if (closed) return null;
  return <div className="buy-warning buy-warning-dismissible" role="status">
    <span>{translate("Не указана себестоимость для ")}{count}{translate(" выкупленных товаров. Прибыль и маржа не рассчитаны — неизвестные затраты не считаются нулевыми.")}</span>
    <Button variant="text" size="sm" className="buy-warning-close"
      aria-label={translate("Закрыть")}
      onClick={() => {
        setClosed(true);
        try { localStorage.setItem(storageKey, "1"); } catch { /* Still dismiss in this view. */ }
      }}><X aria-hidden="true" /></Button>
  </div>;
}
function readCosts(): Costs {
  try {
    const raw = JSON.parse(localStorage.getItem("birla.buyouts.costs") || "{}");
    return Object.fromEntries(
      VARIANTS.filter(
        (v) =>
          raw &&
          Object.prototype.hasOwnProperty.call(raw, v.id) &&
          (raw[v.id] === null ||
            (typeof raw[v.id] === "number" &&
              Number.isFinite(raw[v.id]) &&
              raw[v.id] >= 0 &&
              raw[v.id] <= 100000000)),
      ).map((v) => [v.id, raw[v.id]]),
    );
  } catch {
    return {};
  }
}
export default function BuyoutsPage() {
  const session = useSession();
  const [range, setRange] = useState<Range>(START_RANGE),
    [draft, setDraft] = useState<Range>(START_RANGE),
    [periodOpen, setPeriodOpen] = useState(false),
    [preset, setPreset] = useState("month");
  const [shop, setShop] = useSelectedShop(),
    [basis, setBasis] = useState<Basis>("received"),
    [search, setSearch] = useState(""),
    [sku, setSku] = useState("all"),
    [category, setCategory] = useState("all"),
    [variant, setVariant] = useState("all"),
    [compare, setCompare] = useState("previous");
  const [extra, setExtra] = useState(false),
    [help, setHelp] = useState(false),
    [editor, setEditor] = useState(false),
    [costs, setCosts] = useState<Costs>(readCosts),
    [notice, setNotice] = useState(""),
    [focused, setFocused] = useState("");
  const query = useMemo<Query>(
    () => ({ range, shop, basis, search, sku, category, variant }),
    [range, shop, basis, search, sku, category, variant],
  );
  const warningScope = JSON.stringify([session.mode, session.user?.email, shop, range.from, range.to, basis]);
  const rows = useMemo(() => selectOrders(query), [query]);
  const totals = useMemo(() => summary(rows, costs), [rows, costs]),
    prior = useMemo(
      () => summary(selectOrders(query, previousRange(range)), costs),
      [query, range, costs],
    );
  useEffect(() => setFocused(""), [query]);
  const validRange =
    !!draft.from &&
    !!draft.to &&
    draft.from >= MIN_DATE &&
    draft.to <= AS_OF &&
    draft.from <= draft.to;
  const activeCount = [sku, category, variant].filter(
    (v) => v !== "all",
  ).length;
  function choosePeriod(key: string) {
    setRange(periodPreset(key));
    setPreset(key);
  }
  function reset() {
    setRange(START_RANGE);
    setPreset("month");
    setShop("all");
    setBasis("received");
    setSearch("");
    setSku("all");
    setCategory("all");
    setVariant("all");
    setCompare("previous");
    setFocused("");
  }
  function saveCosts(next: Costs) {
    setCosts(next);
    setEditor(false);
    if (LIVE) {
      const changed = Object.entries(next).filter(
        ([, v]) => typeof v === "number",
      ) as [string, number][];
      Promise.all(
        changed.map(([sku, cost]) =>
          api("/api/costs", { method: "POST", body: { sku, cost } }),
        ),
      )
        .then(() => setNotice("Себестоимость сохранена в аккаунте. Показатели пересчитаны."))
        .catch((e) => setNotice(e.message));
    }
    try {
      localStorage.setItem("birla.buyouts.costs", JSON.stringify(next));
      setNotice(
        "Себестоимость сохранена в этом браузере. Показатели пересчитаны.",
      );
    } catch {
      setNotice(
        "Расчёт обновлён. Сохранение в браузере недоступно — после перезагрузки изменения исчезнут.",
      );
    }
  }
  function downloadReport() {
    exportCsv(
      [
        ["Birla — демонстрационный отчёт"],
        ["Период", periodText(range)],
        ["Магазин", shop === "all" ? "Все магазины" : shop],
        [
          "Расчёт по",
          basis === "received" ? "Дате получения / события" : "Дате заказа",
        ],
        ["Поиск", search],
        ["SKU", sku],
        ["Категория", category],
        ["Издание", variant],
        ["Показатель", "Значение"],
        ["Выручка, сум", totals.revenue],
        ["Выкуплено, шт.", totals.units],
        ["Выкуплено, заказов", totals.orders],
        ["Процент выкупа", percent(totals.buyout)],
        ["Удержания Uzum, сум", totals.withholding],
        ["Выплата, сум", totals.payout],
        ["Себестоимость, сум", totals.missing ? "Не заполнена" : totals.cost],
        ["Налог, сум", totals.tax],
        [
          "Чистая прибыль, сум",
          totals.missing ? "Не рассчитана" : totals.profit,
        ],
        ["Маржа", totals.missing ? "Не рассчитана" : percent(totals.margin)],
        ["Отменено, шт.", totals.cancelled],
        ["Возвращено, шт.", totals.returned],
        ["В пути, шт.", totals.transit],
      ],
      `birla-buyouts-${range.from}-${range.to}.csv`,
    );
  }
  return (
    <div className="buyouts-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Выкупы и прибыль")}</Heading>
            <p>{translate("От заказов к реальному результату магазина")}</p>
          </div>
          <div className="buy-inline">
            <DataStatus />
            <Button
              className="icon-button"
              aria-label={translate("Как считается отчёт")}
              onClick={() => setHelp(true)}
            >
              <CircleHelp />
            </Button>
            <Button
              className="primary"
              onClick={downloadReport}
              disabled={!rows.length}
            >
              <Download />{translate("Скачать отчёт")}</Button>
          </div>
        </div>
        <div className="toolbar buy-filters">
          <Button
            className="outline"
            aria-haspopup="dialog"
            aria-expanded={periodOpen}
            onClick={() => {
              setDraft(range);
              setPeriodOpen(true);
            }}
          >
            <CalendarDays />
            {translate(periodText(range))}
            <ChevronDown />
          </Button>
          <StoreSelect value={shop} onChange={setShop} />
          <Choice
            label={translate("Сравнение")}
            value={compare}
            options={[
              { value: "previous", label: "С предыдущим периодом" },
              { value: "none", label: "Без сравнения" },
            ]}
            onChange={setCompare}
          />
          <Button
            className="ui-filter-trigger"
            aria-expanded={extra}
            aria-controls="buy-extra-filters"
            onClick={() => setExtra(!extra)}
          >
            <SlidersHorizontal />{translate("Фильтры")}{activeCount > 0 && (
              <span className="buy-count">{activeCount}</span>
            )}
          </Button>
        </div>
        <div
          className="buy-presets"
          role="group"
          aria-label={translate("Быстрый выбор периода")}
        >
          {PRESETS.map(([key, label]) => (
            <Button
              key={key}
              className={preset === key ? "is-selected" : ""}
              aria-pressed={preset === key}
              onClick={() => choosePeriod(key)}
            >
              {translate(label)}
            </Button>
          ))}
        </div>
        <div className="buy-filter-bottom">
          <label className="search-input">
            <Search />
            <Input
              aria-label={translate("Поиск выкупов по товару или SKU")}
              type="search"
              placeholder={translate("Название товара или SKU")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="buy-inline">
            <span className="buy-muted">{translate("Считать по")}</span>
            <Segments<Basis>
              label={translate("Дата расчёта")}
              value={basis}
              onChange={setBasis}
              items={[
                ["received", "Дате получения"],
                ["ordered", "Дате заказа"],
              ]}
            />
          </div>
          <Button variant="secondary" className="buy-reset" onClick={reset}>{translate("Сбросить")}</Button>
        </div>
        {extra && (
          <div className="buy-extra-filters" id="buy-extra-filters">
            <Choice
              label="SKU"
              value={sku}
              onChange={setSku}
              options={[
                { value: "all", label: "Все SKU" },
                ...VARIANTS.map((v) => ({
                  value: v.id,
                  label: `${v.id} · ${v.title}`,
                })),
              ]}
            />
            <Choice
              label={translate("Категория")}
              value={category}
              onChange={setCategory}
              options={[
                { value: "all", label: "Все категории" },
                ...Array.from(new Set(VARIANTS.map((v) => v.category))).map(
                  (v) => ({ value: v, label: v }),
                ),
              ]}
            />
            <Choice
              label={translate("Издание")}
              value={variant}
              onChange={setVariant}
              options={[
                { value: "all", label: "Все издания" },
                ...Array.from(new Set(VARIANTS.map((v) => v.variant))).map(
                  (v) => ({ value: v, label: v }),
                ),
              ]}
            />
          </div>
        )}
      </Card>
      <div className="buy-status">
        <span>
          {totals.missing ? <Info /> : <Check />}
          {translate(totals.units
            ? formatMessage("Себестоимость заполнена для {0} выкупленных товаров", percent(((totals.units - totals.missing) / totals.units) * 100))
            : "В выбранной выборке пока нет выкупов")}
          <Button className="text-button" onClick={() => setEditor(true)}>{translate("Изменить")}</Button>
        </span>
        <span>
          {translate(LIVE ? "Uzum" : "Демо")}{translate(" на ")}{translate(shortDate(AS_OF))} {translate(AS_OF.slice(0, 4))}{translate(" · Ташкент")}</span>
      </div>
      {notice && (
        <div className="buy-notice" role="status">
          {translate(notice)}
          <Button className="text-button" onClick={() => setNotice("")}>{translate("Скрыть")}</Button>
        </div>
      )}
      {totals.missing > 0 && (
        <MissingCostWarning key={warningScope} scope={warningScope} count={totals.missing} />
      )}
      {!rows.length && (
        <Card as="div" className="buy-empty" role="status">
          <Search />
          <Heading level={2}>{translate("Заказов не найдено")}</Heading>
          <p>{translate("Попробуйте другой период, магазин или название товара.")}</p>
          <Button onClick={reset}>{translate("Сбросить все фильтры")}</Button>
        </Card>
      )}
      <Metrics
        totals={totals}
        previous={prior}
        compare={compare === "previous"}
      />
      {compare === "previous" && (
        <p className="buy-comparison-note">{translate("Сравнение с ")}{translate(periodText(previousRange(range)))}{translate(" — столько же календарных дней. Недели начинаются с понедельника.")}</p>
      )}
      <Trend query={query} costs={costs} compare={compare === "previous"} />
      <Card as="div" className="buy-settlement">
        <div>
          <span>{translate("К выплате после удержаний")}</span>
          <strong>
            {translate(money(totals.payout))} <small>{translate("сум")}</small>
          </strong>
        </div>
        <div>
          <span>{translate("Уже доступно")}</span>
          <strong>
            {translate(money(totals.available))} <small>{translate("сум")}</small>
          </strong>
        </div>
        <div>
          <span>{translate("Ожидает выплаты")}</span>
          <strong>
            {translate(money(totals.pending))} <small>{translate("сум")}</small>
          </strong>
        </div>
        <p>{translate("В демо деньги доступны через 10 дней после получения заказа. Это модель, а не баланс кабинета Uzum.")}</p>
      </Card>
      <MoneyFlow totals={totals} />
      <Funnel rows={rows} />
      <Insights
        rows={rows}
        costs={costs}
        onSelect={(id) => {
          setFocused(id);
          document
            .getElementById("buy-products")
            ?.scrollIntoView({ behavior: "smooth" });
        }}
      />
      <ProductTable
        rows={rows}
        costs={costs}
        onEdit={() => setEditor(true)}
        focus={focused}
        onFocus={setFocused}
      />
      <Card as="section" className="buy-report">
        <div>
          <Heading level={2}>{translate("Итог за период")}</Heading>
          <p>
            {translate(periodText(range))} · {translate(shop === "all" ? "Все магазины" : shop)}
          </p>
          <p className="buy-muted">
            {translate(totals.transit
              ? formatMessage("{0} товаров ещё в пути — результат предварительный.", totals.transit)
              : "Все заказы выборки завершены.")}
          </p>
        </div>
        <div className="buy-report-value">
          <span>{translate("Чистая прибыль")}</span>
          <strong>
            {translate(totals.missing ? "—" : money(totals.profit))}{" "}
            <small>{translate(totals.missing ? "" : "сум")}</small>
          </strong>
        </div>
        <div className="buy-inline">
          <Button className="outline" onClick={() => window.print()}>
            <FileText />{translate("Печать / PDF")}</Button>
          <Button
            className="primary"
            onClick={downloadReport}
            disabled={!rows.length}
          >
            <Download />{translate("CSV для Excel")}</Button>
        </div>
      </Card>
      <Modal
        open={periodOpen}
        onClose={() => setPeriodOpen(false)}
        title={translate("Период отчёта")}
      >
        <p className="modal-intro">
          {translate(LIVE ? "Данные Uzum" : "Демонстрационные данные")}{translate(": с")}{" "}
          {translate(shortDate(MIN_DATE))}{translate(" по ")}{translate(shortDate(AS_OF))} {translate(AS_OF.slice(0, 4))}{translate(" года.")}</p>
        <div className="range-fields">
          <div className="control-field">
            <span>{translate("Начало периода")}</span>
            <DatePicker
              value={draft.from}
              label={translate("Начало периода выкупов")}
              min={MIN_DATE}
              max={draft.to}
              onChange={(from) => setDraft({ ...draft, from })}
            />
          </div>
          <div className="control-field">
            <span>{translate("Конец периода")}</span>
            <DatePicker
              value={draft.to}
              label={translate("Конец периода выкупов")}
              min={draft.from}
              max={AS_OF}
              onChange={(to) => setDraft({ ...draft, to })}
            />
          </div>
        </div>
        <div className="modal-actions">
          <Button onClick={() => setPeriodOpen(false)}>{translate("Отмена")}</Button>
          <Button
            className="primary"
            disabled={!validRange}
            onClick={() => {
              setRange(draft);
              setPreset("custom");
              setPeriodOpen(false);
            }}
          >{translate("Применить")}</Button>
        </div>
      </Modal>
      <Modal
        open={help}
        onClose={() => setHelp(false)}
        title={translate("Как устроен расчёт")}
      >
        <div className="buy-method">
          <p>
            <strong>{translate("Выручка")}</strong>{translate(" — сумма полученных и не возвращённых товаров. Заказы в пути в неё не входят.")}</p>
          <p>
            <strong>{translate("Прибыль")}</strong>{translate(" = выручка − удержания Uzum − себестоимость − налог. Маржа = прибыль / выручка. Если себестоимость неизвестна, прибыль и маржа не показываются.")}</p>
          <p>
            <strong>{translate("Процент выкупа")}</strong>{translate(" = выкуплено / (выкуплено + отменено + возвращено). Везде используется количество товаров, а не заказов. Отдельно показана доля выданных товаров без возврата.")}</p>
          <p>
            <strong>{translate("По дате получения:")}</strong>{translate(" полученные и возвращённые товары входят по дате получения, отменённые и ещё не полученные — по дате заказа. Это смешанная выборка событий, а не конверсия одной когорты. Для когорты используйте «Дату заказа».")}</p>
          <p>
            <strong>{translate("Воронка")}</strong>{translate(" использует ту же выборку. Переключатель «Заказы / товары» меняет только единицы воронки; карточки остаются в товарах.")}</p>
          {LIVE ? (
            <p>
              <strong>{translate("Расходы:")}</strong>{translate(" комиссия и логистика — фактические суммы Uzum по каждому заказу; налог 1% — расчётная ставка. Продвижение и хранение показаны в разделе «Финансы».")}</p>
          ) : (
            <p>
              <strong>{translate("Демо-расходы:")}</strong>{translate(" комиссия 19%, продвижение 1,8%, налог 1%; логистика 5 250, хранение 240 и прочие удержания 180 сум на выкупленную единицу. Это демонстрационные допущения, не действующие тарифы Uzum. Затраты рассчитываются по каждой записи, затем суммируются.")}</p>
          )}
          <p>
            <strong>{translate("Сравнение")}</strong>{translate(" — предыдущий период той же длительности. Поиск и фильтры пересчитывают весь отчёт; фильтры таблицы меняют только таблицу и её CSV.")}</p>
          <p>{translate("Данные созданы для прототипа. Реальные API, платежи и отправка отчётов в Telegram не подключены.")}</p>
        </div>
      </Modal>
      {editor && (
        <CostEditor
          costs={costs}
          onSave={saveCosts}
          onClose={() => setEditor(false)}
        />
      )}
    </div>
  );
}
