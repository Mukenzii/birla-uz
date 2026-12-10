import { t as translate } from "./i18n";
import { Button, Input, Heading } from "./ui/primitives";
import { Modal } from "./ui/dialog";
export { Modal } from "./ui/dialog";
import { DatePicker, CustomCheckbox } from "./controls";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  X,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowDownLeft,
  Check,
  SearchX,
} from "@/icons";
import {
  TODAY,
  SOURCES,
  MODE,
  money,
  dateCell,
  shortDate,
  addDays,
  validRange,
  initialFilters,
  type Range,
  type Filters,
  type Sale,
  type Expense,
} from "./data";

export function RangeFields({
  value,
  onChange,
}: {
  value: Range;
  onChange: (r: Range) => void;
}) {
  return (
    <div className="range-fields">
      <div className="control-field">
        <span>{translate("С")}</span>
        <DatePicker
          label={translate("Начало периода")}
          value={value.from}
          max={value.to || TODAY}
          onChange={(from) => onChange({ ...value, from })}
        />
      </div>
      <div className="control-field">
        <span>{translate("По")}</span>
        <DatePicker
          label={translate("Конец периода")}
          value={value.to}
          min={value.from}
          max={TODAY}
          onChange={(to) => onChange({ ...value, to })}
        />
      </div>
    </div>
  );
}
export function FilterDialog({
  open,
  onClose,
  tab,
  value,
  globalRange,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  tab: "sales" | "expenses";
  value: Filters;
  globalRange: Range;
  onApply: (f: Filters) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (open) setDraft({ ...value });
  }, [open, value]);
  const presets =
    tab === "sales"
      ? [
          ["Неделя", addDays(TODAY, -6)],
          ["Месяц", TODAY.slice(0, 8) + "01"],
          ["Год", TODAY.slice(0, 5) + "01-01"],
        ]
      : [
          ["Сегодня", TODAY],
          ["Вчера", addDays(TODAY, -1)],
          ["7 дней", addDays(TODAY, -6)],
        ];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={translate(tab === "sales" ? "Фильтр продаж" : "Фильтр услуг")}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (validRange(draft)) onApply(draft);
        }}
      >
        <p className="field-caption">{translate("Даты ")}{translate(tab === "sales" ? "заказа" : "оплаты")}
        </p>
        <RangeFields
          value={draft}
          onChange={(r) => setDraft({ ...draft, ...r })}
        />
        <div className="presets">
          {presets.map(([label, from]) => (
            <Button
              type="button"
              key={label}
              className={
                draft.from === from &&
                draft.to === (label === "Вчера" ? from : TODAY)
                  ? "active"
                  : ""
              }
              onClick={() =>
                setDraft({
                  ...draft,
                  from,
                  to: label === "Вчера" ? from : TODAY,
                })
              }
            >
              {translate(label)}
            </Button>
          ))}
        </div>
        {tab === "sales" ? (
          <CustomCheckbox
            checked={draft.returns}
            onChange={(returns) => setDraft({ ...draft, returns })}
          >{translate("Только возвраты")}</CustomCheckbox>
        ) : (
          <fieldset className="source-field">
            <legend>{translate("Источник оплаты")}</legend>
            <div className="presets">
              {SOURCES.map((s) => (
                <Button
                  type="button"
                  key={s}
                  aria-pressed={draft.source === s}
                  className={draft.source === s ? "active" : ""}
                  onClick={() => setDraft({ ...draft, source: s })}
                >
                  {translate(s)}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <p className="muted-note">{translate("Фильтр применяется только к этой таблице")}</p>
        {!validRange(draft) && (
          <p className="form-error">{translate("Укажите корректный период: начало не позже окончания.")}</p>
        )}
        <div className="modal-actions">
          <Button
            type="button"
            onClick={() => setDraft({ ...initialFilters(), ...globalRange })}
          >{translate("Очистить")}</Button>
          <Button
            className="primary"
            type="submit"
            disabled={!validRange(draft)}
          >{translate("Применить")}</Button>
        </div>
      </form>
    </Modal>
  );
}
const PAGE_SIZE = 6;
export function TableSection({
  tab,
  sales,
  expenses,
  onDetail,
}: {
  tab: "sales" | "expenses";
  sales: Sale[];
  expenses: Expense[];
  onDetail: (e: Expense) => void;
}) {
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [ascending, setAscending] = useState(false);
  const saleMode = tab === "sales";
  const rows = (saleMode ? sales : expenses)
    .filter((r) =>
      Object.values(r)
        .join(" ")
        .toLocaleLowerCase("ru")
        .includes(query.toLocaleLowerCase("ru")),
    )
    .sort((a, b) => {
      const da = "created" in a ? a.created : a.paid,
        db = "created" in b ? b.created : b.paid;
      return (
        (ascending ? 1 : -1) *
        (da.localeCompare(db) || a.id.localeCompare(b.id))
      );
    });
  const signature = rows.map((r) => r.id).join(",");
  useEffect(() => setPage(0), [signature, ascending]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
    safePage = Math.min(page, pages - 1),
    visible = rows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  return (
    <>
      <div className="search-row">
        <label className="search-input">
          <Search />
          <Input
            type="search"
            aria-label={translate(saleMode ? "Поиск продаж" : "Поиск услуг")}
            placeholder={
              translate(saleMode
                ? "Товар, SKU или номер заказа"
                : "Услуга или номер операции")
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span aria-live="polite">
          {rows.length} {translate(saleMode ? "продаж" : "операций")}
        </span>
      </div>
      <div
        className="table-scroll"
        tabIndex={0}
        role="region"
        aria-label={
          translate(saleMode
            ? "Таблица продаж, прокручивается горизонтально"
            : "Таблица услуг, прокручивается горизонтально")
        }
      >
        <table>
          <caption className="sr-only">
            {translate(saleMode
              ? "Продажи. Цена и себестоимость за единицу, остальные суммы за весь заказ."
              : "Оплата услуг. Минус — списание, плюс — возврат.")}
          </caption>
          <thead>
            <tr>
              <th aria-sort={ascending ? "ascending" : "descending"}>
                <Button
                  className="sort-button"
                  onClick={() => setAscending((v) => !v)}
                >
                  {translate(saleMode ? "Создан, UZB" : "Дата оплаты")}
                  <ArrowUpDown />
                </Button>
              </th>
              {(saleMode
                ? [
                    "Получен, UZB",
                    "№ заказа",
                    "Товар / SKU",
                    "Кол-во",
                    "Цена / шт.",
                    "Себест. / шт.",
                    "К выводу",
                    "Комиссия",
                    "Логистика",
                  ]
                : [
                    "Дата услуги",
                    "№ оплаты",
                    "Услуга",
                    "Тип операции",
                    "Магазин",
                    "Сумма",
                    "Статус",
                    "",
                  ]
              ).map((h, i) => (
                <th key={i}>{translate(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) =>
              saleMode ? (
                <SalesRow key={row.id} row={row as Sale} />
              ) : (
                <ExpenseRow
                  key={row.id}
                  row={row as Expense}
                  onDetail={onDetail}
                />
              ),
            )}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty-state" role="status">
            <SearchX />
            <Heading level={3}>{translate("Операции не найдены")}</Heading>
            <p>{translate("Попробуйте другой период, магазин или поисковый запрос.")}</p>
            {query && (
              <Button onClick={() => setQuery("")}>{translate("Очистить поиск")}</Button>
            )}
          </div>
        )}
      </div>
      <div className="table-bottom">
        <span>
          {translate(rows.length
            ? "Показано " +
              (safePage * PAGE_SIZE + 1) +
              "–" +
              Math.min((safePage + 1) * PAGE_SIZE, rows.length) +
              " из " +
              rows.length
            : "Нет записей")}{" "}
          <span className="currency-note">{translate("· суммы в сум")}</span>
        </span>
        <nav className="pagination" aria-label={translate("Страницы таблицы")}>
          <Button
            aria-label={translate("Предыдущая страница")}
            disabled={safePage === 0}
            onClick={() => setPage(safePage - 1)}
          >
            <ChevronLeft />
          </Button>
          {Array.from({ length: pages }, (_, i) => i)
            .filter(
              (i) => i === 0 || i === pages - 1 || Math.abs(i - safePage) <= 1,
            )
            .map((p, i, a) => (
              <span className="page-slot" key={p}>
                {i > 0 && p - a[i - 1] > 1 && (
                  <span className="ellipsis">…</span>
                )}
                <Button
                  aria-label={translate("Страница " + (p + 1))}
                  aria-current={p === safePage ? "page" : undefined}
                  className={p === safePage ? "active" : ""}
                  onClick={() => setPage(p)}
                >
                  {p + 1}
                </Button>
              </span>
            ))}
          <Button
            aria-label={translate("Следующая страница")}
            disabled={safePage === pages - 1}
            onClick={() => setPage(safePage + 1)}
          >
            <ChevronRight />
          </Button>
        </nav>
      </div>
    </>
  );
}
function SalesRow({ row: r }: { row: Sale }) {
  return (
    <tr>
      <td className="table-date">
        {translate(dateCell(r.created))}
        {translate(MODE === "demo" ? " · 14:32" : "")}
      </td>
      <td className="table-date">{translate(r.received ? dateCell(r.received) : "—")}</td>
      <td className="transaction-id">{translate(r.id)}</td>
      <td className="product-cell">
        <strong>{translate(r.title)}</strong>
        <small>
          <span className="ui-sku">{translate(r.sku)}</span> · {translate(r.shop)}
        </small>
        {r.returned && (
          <span className="return-badge">
            <ArrowDownLeft />{translate("Возврат")}</span>
        )}
      </td>
      <td>{r.qty}</td>
      <td>{translate(money(r.price))}</td>
      <td className="muted-cell">{translate(r.cost == null ? "—" : money(r.cost))}</td>
      <td className="payout-cell">
        {translate(r.returned ? (
          <span title={translate("Возвращённый заказ не включён в сумму к выводу")}>—</span>
        ) : r.payout == null ? (
          <span title={translate("Заказ ещё не выдан")}>—</span>
        ) : (
          money(r.payout)
        ))}
      </td>
      <td>{translate(money(r.commission))}</td>
      <td>{translate(money(r.logistics))}</td>
    </tr>
  );
}
function ExpenseRow({
  row: r,
  onDetail,
}: {
  row: Expense;
  onDetail: (e: Expense) => void;
}) {
  return (
    <tr>
      <td className="table-date">{translate(dateCell(r.paid))} · 14:20</td>
      <td className="table-date">{translate(dateCell(r.serviceDate))}</td>
      <td className="transaction-id">{translate(r.id)}</td>
      <td className="product-cell">
        <strong>{translate(r.title)}</strong>
        <small>{translate(r.source)}</small>
      </td>
      <td>
        {translate(r.kind === "Возврат" ? (
          <span className="return-badge">
            <ArrowDownLeft />{translate("Возврат")}</span>
        ) : (
          "Оплата"
        ))}
      </td>
      <td>{translate(r.shop)}</td>
      <td className={r.kind === "Возврат" ? "positive-amount" : ""}>
        {translate(r.kind === "Возврат" ? "+" : "−")}
        {translate(money(r.amount))}
      </td>
      <td>
        <span className="status-badge">
          <Check />
          {translate(r.status)}
        </span>
      </td>
      <td>
        <Button
          className="text-button"
          aria-label={translate("Детали операции " + r.id)}
          onClick={() => onDetail(r)}
        >{translate("Открыть")}</Button>
      </td>
    </tr>
  );
}
