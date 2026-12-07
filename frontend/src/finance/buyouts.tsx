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
  RotateCcw,
} from "lucide-react";
import { StoreSelect, DatePicker } from "./controls";
import { DataStatus } from "./session";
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
  const [range, setRange] = useState<Range>(START_RANGE),
    [draft, setDraft] = useState<Range>(START_RANGE),
    [periodOpen, setPeriodOpen] = useState(false),
    [preset, setPreset] = useState("month");
  const [shop, setShop] = useState("all"),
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
            <Heading level={1}>Выкупы и прибыль</Heading>
            <p>От заказов к реальному результату магазина</p>
          </div>
          <div className="buy-inline">
            <DataStatus />
            <Button
              className="icon-button"
              aria-label="Как считается отчёт"
              onClick={() => setHelp(true)}
            >
              <CircleHelp />
            </Button>
            <Button
              className="primary"
              onClick={downloadReport}
              disabled={!rows.length}
            >
              <Download />
              Скачать отчёт
            </Button>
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
            {periodText(range)}
            <ChevronDown />
          </Button>
          <StoreSelect value={shop} onChange={setShop} />
          <Choice
            label="Сравнение"
            value={compare}
            options={[
              { value: "previous", label: "С предыдущим периодом" },
              { value: "none", label: "Без сравнения" },
            ]}
            onChange={setCompare}
          />
          <Button
            aria-expanded={extra}
            aria-controls="buy-extra-filters"
            onClick={() => setExtra(!extra)}
          >
            <SlidersHorizontal />
            Фильтры
            {activeCount > 0 && (
              <span className="buy-count">{activeCount}</span>
            )}
          </Button>
        </div>
        <div
          className="buy-presets"
          role="group"
          aria-label="Быстрый выбор периода"
        >
          {PRESETS.map(([key, label]) => (
            <Button
              key={key}
              className={preset === key ? "is-selected" : ""}
              aria-pressed={preset === key}
              onClick={() => choosePeriod(key)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="buy-filter-bottom">
          <label className="search-input">
            <Search />
            <Input
              aria-label="Поиск выкупов по товару или SKU"
              type="search"
              placeholder="Название товара или SKU"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="buy-inline">
            <span className="buy-muted">Считать по</span>
            <Segments<Basis>
              label="Дата расчёта"
              value={basis}
              onChange={setBasis}
              items={[
                ["received", "Дате получения"],
                ["ordered", "Дате заказа"],
              ]}
            />
          </div>
          <Button className="text-button buy-reset" onClick={reset}>
            <RotateCcw />
            Сбросить
          </Button>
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
              label="Категория"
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
              label="Издание"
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
          {totals.units
            ? `Себестоимость заполнена для ${percent(((totals.units - totals.missing) / totals.units) * 100)} выкупленных товаров`
            : "В выбранной выборке пока нет выкупов"}
          <Button className="text-button" onClick={() => setEditor(true)}>
            Изменить
          </Button>
        </span>
        <span>
          {LIVE ? "Uzum" : "Демо"} на {shortDate(AS_OF)} {AS_OF.slice(0, 4)} ·
          Ташкент
        </span>
      </div>
      {notice && (
        <div className="buy-notice" role="status">
          {notice}
          <Button className="text-button" onClick={() => setNotice("")}>
            Скрыть
          </Button>
        </div>
      )}
      {totals.missing > 0 && (
        <div className="buy-warning" role="status">
          Не указана себестоимость для {totals.missing} выкупленных товаров.
          Прибыль и маржа не рассчитаны — неизвестные затраты не считаются
          нулевыми.
        </div>
      )}
      {!rows.length && (
        <Card as="div" className="buy-empty" role="status">
          <Search />
          <Heading level={2}>Заказов не найдено</Heading>
          <p>Попробуйте другой период, магазин или название товара.</p>
          <Button onClick={reset}>Сбросить все фильтры</Button>
        </Card>
      )}
      <Metrics
        totals={totals}
        previous={prior}
        compare={compare === "previous"}
      />
      {compare === "previous" && (
        <p className="buy-comparison-note">
          Сравнение с {periodText(previousRange(range))} — столько же
          календарных дней. Недели начинаются с понедельника.
        </p>
      )}
      <Trend query={query} costs={costs} compare={compare === "previous"} />
      <Card as="div" className="buy-settlement">
        <div>
          <span>К выплате после удержаний</span>
          <strong>
            {money(totals.payout)} <small>сум</small>
          </strong>
        </div>
        <div>
          <span>Уже доступно</span>
          <strong>
            {money(totals.available)} <small>сум</small>
          </strong>
        </div>
        <div>
          <span>Ожидает выплаты</span>
          <strong>
            {money(totals.pending)} <small>сум</small>
          </strong>
        </div>
        <p>
          В демо деньги доступны через 10 дней после получения заказа. Это
          модель, а не баланс кабинета Uzum.
        </p>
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
          <Heading level={2}>Итог за период</Heading>
          <p>
            {periodText(range)} · {shop === "all" ? "Все магазины" : shop}
          </p>
          <p className="buy-muted">
            {totals.transit
              ? `${totals.transit} товаров ещё в пути — результат предварительный.`
              : "Все заказы выборки завершены."}
          </p>
        </div>
        <div className="buy-report-value">
          <span>Чистая прибыль</span>
          <strong>
            {totals.missing ? "—" : money(totals.profit)}{" "}
            <small>{totals.missing ? "" : "сум"}</small>
          </strong>
        </div>
        <div className="buy-inline">
          <Button className="outline" onClick={() => window.print()}>
            <FileText />
            Печать / PDF
          </Button>
          <Button
            className="primary"
            onClick={downloadReport}
            disabled={!rows.length}
          >
            <Download />
            CSV для Excel
          </Button>
        </div>
      </Card>
      <Modal
        open={periodOpen}
        onClose={() => setPeriodOpen(false)}
        title="Период отчёта"
      >
        <p className="modal-intro">
          {LIVE ? "Данные Uzum" : "Демонстрационные данные"}: с{" "}
          {shortDate(MIN_DATE)} по {shortDate(AS_OF)} {AS_OF.slice(0, 4)} года.
        </p>
        <div className="range-fields">
          <div className="control-field">
            <span>Начало периода</span>
            <DatePicker
              value={draft.from}
              label="Начало периода выкупов"
              min={MIN_DATE}
              max={draft.to}
              onChange={(from) => setDraft({ ...draft, from })}
            />
          </div>
          <div className="control-field">
            <span>Конец периода</span>
            <DatePicker
              value={draft.to}
              label="Конец периода выкупов"
              min={draft.from}
              max={AS_OF}
              onChange={(to) => setDraft({ ...draft, to })}
            />
          </div>
        </div>
        <div className="modal-actions">
          <Button onClick={() => setPeriodOpen(false)}>Отмена</Button>
          <Button
            className="primary"
            disabled={!validRange}
            onClick={() => {
              setRange(draft);
              setPreset("custom");
              setPeriodOpen(false);
            }}
          >
            Применить
          </Button>
        </div>
      </Modal>
      <Modal
        open={help}
        onClose={() => setHelp(false)}
        title="Как устроен расчёт"
      >
        <div className="buy-method">
          <p>
            <strong>Выручка</strong> — сумма полученных и не возвращённых
            товаров. Заказы в пути в неё не входят.
          </p>
          <p>
            <strong>Прибыль</strong> = выручка − удержания Uzum − себестоимость
            − налог. Маржа = прибыль / выручка. Если себестоимость неизвестна,
            прибыль и маржа не показываются.
          </p>
          <p>
            <strong>Процент выкупа</strong> = выкуплено / (выкуплено + отменено
            + возвращено). Везде используется количество товаров, а не заказов.
            Отдельно показана доля выданных товаров без возврата.
          </p>
          <p>
            <strong>По дате получения:</strong> полученные и возвращённые товары
            входят по дате получения, отменённые и ещё не полученные — по дате
            заказа. Это смешанная выборка событий, а не конверсия одной когорты.
            Для когорты используйте «Дату заказа».
          </p>
          <p>
            <strong>Воронка</strong> использует ту же выборку. Переключатель
            «Заказы / товары» меняет только единицы воронки; карточки остаются в
            товарах.
          </p>
          {LIVE ? (
            <p>
              <strong>Расходы:</strong> комиссия и логистика — фактические
              суммы Uzum по каждому заказу; налог 1% — расчётная ставка.
              Продвижение и хранение показаны в разделе «Финансы».
            </p>
          ) : (
            <p>
              <strong>Демо-расходы:</strong> комиссия 19%, продвижение 1,8%,
              налог 1%; логистика 5 250, хранение 240 и прочие удержания 180 сум
              на выкупленную единицу. Это демонстрационные допущения, не
              действующие тарифы Uzum. Затраты рассчитываются по каждой записи,
              затем суммируются.
            </p>
          )}
          <p>
            <strong>Сравнение</strong> — предыдущий период той же длительности.
            Поиск и фильтры пересчитывают весь отчёт; фильтры таблицы меняют
            только таблицу и её CSV.
          </p>
          <p>
            Данные созданы для прототипа. Реальные API, платежи и отправка
            отчётов в Telegram не подключены.
          </p>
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
