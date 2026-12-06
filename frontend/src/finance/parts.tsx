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
} from "lucide-react";
import {
  TODAY,
  SOURCES,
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

export function Modal({
  open,
  onClose,
  title,
  children,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      const previous = document.activeElement as HTMLElement | null;
      dialog.showModal();
      const overflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        dialog.close();
        document.body.style.overflow = overflow;
        previous?.focus();
      };
    }
  }, [open]);
  return (
    <dialog
      className={"modal " + className}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close.current();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="modal-header">
        <h2>{title}</h2>
        <button className="icon-button" aria-label="Закрыть" onClick={onClose}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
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
        <span>С</span>
        <DatePicker
          label="Начало периода"
          value={value.from}
          max={value.to || TODAY}
          onChange={(from) => onChange({ ...value, from })}
        />
      </div>
      <div className="control-field">
        <span>По</span>
        <DatePicker
          label="Конец периода"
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
          ["Месяц", "2026-12-01"],
          ["Год", "2026-01-01"],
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
      title={tab === "sales" ? "Фильтр продаж" : "Фильтр услуг"}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (validRange(draft)) onApply(draft);
        }}
      >
        <p className="field-caption">
          Даты {tab === "sales" ? "заказа" : "оплаты"}
        </p>
        <RangeFields
          value={draft}
          onChange={(r) => setDraft({ ...draft, ...r })}
        />
        <div className="presets">
          {presets.map(([label, from]) => (
            <button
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
              {label}
            </button>
          ))}
        </div>
        {tab === "sales" ? (
          <CustomCheckbox
            checked={draft.returns}
            onChange={(returns) => setDraft({ ...draft, returns })}
          >
            Только возвраты
          </CustomCheckbox>
        ) : (
          <fieldset className="source-field">
            <legend>Источник оплаты</legend>
            <div className="presets">
              {SOURCES.map((s) => (
                <button
                  type="button"
                  key={s}
                  aria-pressed={draft.source === s}
                  className={draft.source === s ? "active" : ""}
                  onClick={() => setDraft({ ...draft, source: s })}
                >
                  {s}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <p className="muted-note">Фильтр применяется только к этой таблице</p>
        {!validRange(draft) && (
          <p className="form-error">
            Укажите корректный период: начало не позже окончания.
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            onClick={() => setDraft({ ...initialFilters(), ...globalRange })}
          >
            Очистить
          </button>
          <button
            className="primary"
            type="submit"
            disabled={!validRange(draft)}
          >
            Применить
          </button>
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
          <input
            type="search"
            aria-label={saleMode ? "Поиск продаж" : "Поиск услуг"}
            placeholder={
              saleMode
                ? "Товар, SKU или номер заказа"
                : "Услуга или номер операции"
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span aria-live="polite">
          {rows.length} {saleMode ? "продаж" : "операций"}
        </span>
      </div>
      <div
        className="table-scroll"
        tabIndex={0}
        role="region"
        aria-label={
          saleMode
            ? "Таблица продаж, прокручивается горизонтально"
            : "Таблица услуг, прокручивается горизонтально"
        }
      >
        <table>
          <caption className="sr-only">
            {saleMode
              ? "Продажи. Цена и себестоимость за единицу, остальные суммы за весь заказ."
              : "Оплата услуг. Минус — списание, плюс — возврат."}
          </caption>
          <thead>
            <tr>
              <th aria-sort={ascending ? "ascending" : "descending"}>
                <button
                  className="sort-button"
                  onClick={() => setAscending((v) => !v)}
                >
                  {saleMode ? "Создан, UZB" : "Дата оплаты"}
                  <ArrowUpDown />
                </button>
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
                <th key={i}>{h}</th>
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
            <h3>Операции не найдены</h3>
            <p>Попробуйте другой период, магазин или поисковый запрос.</p>
            {query && (
              <button onClick={() => setQuery("")}>Очистить поиск</button>
            )}
          </div>
        )}
      </div>
      <div className="table-bottom">
        <span>
          {rows.length
            ? "Показано " +
              (safePage * PAGE_SIZE + 1) +
              "–" +
              Math.min((safePage + 1) * PAGE_SIZE, rows.length) +
              " из " +
              rows.length
            : "Нет записей"}{" "}
          <span className="currency-note">· суммы в UZS</span>
        </span>
        <nav className="pagination" aria-label="Страницы таблицы">
          <button
            aria-label="Предыдущая страница"
            disabled={safePage === 0}
            onClick={() => setPage(safePage - 1)}
          >
            <ChevronLeft />
          </button>
          {Array.from({ length: pages }, (_, i) => i)
            .filter(
              (i) => i === 0 || i === pages - 1 || Math.abs(i - safePage) <= 1,
            )
            .map((p, i, a) => (
              <span className="page-slot" key={p}>
                {i > 0 && p - a[i - 1] > 1 && (
                  <span className="ellipsis">…</span>
                )}
                <button
                  aria-label={"Страница " + (p + 1)}
                  aria-current={p === safePage ? "page" : undefined}
                  className={p === safePage ? "active" : ""}
                  onClick={() => setPage(p)}
                >
                  {p + 1}
                </button>
              </span>
            ))}
          <button
            aria-label="Следующая страница"
            disabled={safePage === pages - 1}
            onClick={() => setPage(safePage + 1)}
          >
            <ChevronRight />
          </button>
        </nav>
      </div>
    </>
  );
}
function SalesRow({ row: r }: { row: Sale }) {
  return (
    <tr>
      <td>{dateCell(r.created)} · 14:32</td>
      <td>{r.received ? dateCell(r.received) : "—"}</td>
      <td className="mono">{r.id}</td>
      <td className="product-cell">
        <strong>{r.title}</strong>
        <small>
          {r.sku} · {r.shop}
        </small>
        {r.returned && (
          <span className="return-badge">
            <ArrowDownLeft />
            Возврат
          </span>
        )}
      </td>
      <td>{r.qty}</td>
      <td>{money(r.price)}</td>
      <td className="muted-cell">{money(r.cost)}</td>
      <td className="payout-cell">
        {r.returned ? (
          <span title="Возвращённый заказ не включён в сумму к выводу">—</span>
        ) : (
          money(r.payout)
        )}
      </td>
      <td>{money(r.commission)}</td>
      <td>{money(r.logistics)}</td>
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
      <td>{dateCell(r.paid)} · 14:20</td>
      <td>{dateCell(r.serviceDate)}</td>
      <td className="mono">{r.id}</td>
      <td className="product-cell">
        <strong>{r.title}</strong>
        <small>{r.source}</small>
      </td>
      <td>
        {r.kind === "Возврат" ? (
          <span className="return-badge">
            <ArrowDownLeft />
            Возврат
          </span>
        ) : (
          "Оплата"
        )}
      </td>
      <td>{r.shop}</td>
      <td className={r.kind === "Возврат" ? "positive-amount" : ""}>
        {r.kind === "Возврат" ? "+" : "−"}
        {money(r.amount)}
      </td>
      <td>
        <span className="status-badge">
          <Check />
          {r.status}
        </span>
      </td>
      <td>
        <button
          className="text-button"
          aria-label={"Детали операции " + r.id}
          onClick={() => onDetail(r)}
        >
          Открыть
        </button>
      </td>
    </tr>
  );
}
