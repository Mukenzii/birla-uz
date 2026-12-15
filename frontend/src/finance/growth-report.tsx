import { serverMessage as diagnosticText } from "./i18n";
import { Select } from "./ui/select";
import { formatMessage as uiMessage } from "./i18n";
import { t as uiText } from "./i18n";
import { Checkbox } from "./ui/checkbox";
import { useState } from "react";
import { Button, Card, Field, Heading, Input } from "./ui/primitives";
import { ToolState, useToolData, Pager, exportTable } from "./tools-shared";
import { useSession } from "./session";
import { useSelectedShop } from "./store-scope";
import { StoreSelect } from "./controls";
import { t, reportDetail } from "./i18n";
import { getLocale } from "./locale";
import { Entry, blank } from "./workspace-model";
import WorkspaceEditor from "./workspace-editor";
import ResearchDetail from "./research-detail";
import "./workspace.css";
type Row = Record<string, string | number | null>;
type Report = {
  columns: { key: string; label: string }[];
  total?: number;
  rows: Row[];
  note: string;
  categories?: string[];
  observed_at?: string;
};
const labels: Record<string, string> = {
  hits: "Растущие товары",
  niches: "Ниши",
  pricing: "Цены и спрос",
  keywords: "Ключевые слова",
  partners: "Поиск партнёров",
  audit: "Карточки и SEO",
  signals: "Что сделать сегодня",
  supply: "Что заказать",
  costs: "История себестоимости",
};
export default function GrowthReport({
  kind,
  category = "",
  onCategoryChange,
  onExplore,
}: {
  kind: string;
  category?: string;
  onCategoryChange?: (category: string) => void;
  onExplore?: (category: string) => void;
}) {
  const market = ["hits", "niches", "pricing", "keywords", "partners"].includes(
    kind,
  );
  const [shop, setShop] = useSelectedShop();
  const [q, setQ] = useState(""),
    [query, setQuery] = useState(""),
    [lead, setLead] = useState(7),
    [cover, setCover] = useState(30),
    [filter, setFilter] = useState(""),
    [page, setPage] = useState(0),
    [onlyNeed, setOnlyNeed] = useState(false);
  const { user, mode } = useSession();
  const writable = mode !== "demo" && user?.role !== "analyst";
  const [edit, setEdit] = useState<Entry | null>(null),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [detail, setDetail] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const path =
    kind === "costs"
      ? `/api/birla/growth/cost-history?shop=${encodeURIComponent(shop)}`
      : market
        ? `/api/birla/growth/research/${kind}?q=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}&page=${page}`
        : `/api/birla/growth/own/${kind}?shop=${encodeURIComponent(shop)}&lead=${lead}&cover=${cover}&q=${encodeURIComponent(query)}`;
  const state = useToolData<Report>(path);
  const rows = (state.data?.rows || []).map((row): Row =>
    typeof row.detail === "string" ? { ...row, detail: reportDetail(row.detail) } : row
  ).filter(
    (r) =>
      (!onlyNeed || Number(r.qty) > 0) &&
      Object.values(r).join(" ").toLowerCase().includes(filter.toLowerCase()),
  );
  const total = market ? state.data?.total || 0 : rows.length;
  const current = market
    ? page
    : Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1));
  function draft(row: Row) {
    const type =
      kind === "supply"
        ? "supply"
        : kind === "partners"
          ? "cooperation"
          : market
            ? "favorite"
            : "task";
    const e = blank(type);
    e.title = String(row.title);
    e.note = String(row.detail || "");
    if (type === "supply")
      e.fields = {
        ...e.fields,
        sku: String(row.id),
        qty: Number(row.qty),
        unit_cost: Number(row.cost || 0),
      };
    else if (type === "cooperation")
      e.fields = { ...e.fields, partner: String(row.title) };
    else if (type === "favorite")
      e.fields = { ref: String(row.id), type: kind };
    else
      e.fields = {
        ...e.fields,
        sku: String(row.id),
        priority: Number(row.priority) === 1 ? "Высокий" : "Обычный",
      };
    setEdit(e);
  }
  function compare() {
    const e = blank("comparison");
    e.title = "Сравнение " + selected.join(" / ");
    e.fields = { a: selected[0], b: selected[1] };
    setEdit(e);
  }
  function download() {
    try {
      if (state.data)
        exportTable(
          kind,
          state.data.columns.map((c) => c.label),
          rows.map((r) => state.data!.columns.map((c) => r[c.key] ?? null)),
          t(labels[kind]),
        );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Card>
        <Heading level={2}>{t(labels[kind])}</Heading>
        {market || kind === "audit" ? (
          <form
            className="tool-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(q);
              setPage(0);
              setSelected([]);
            }}
          >
            <Input
              aria-label={
                uiText(kind === "audit"
                  ? "Целевые слова для карточек"
                  : "Товар или ключевые слова")
              }
              placeholder={
                uiText(kind === "audit"
                  ? "Целевые слова для карточек"
                  : "Товар или ключевые слова")
              }
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button type="submit">{t("Найти")}</Button>
            {market && (
              <Select
                label={t("Категория")}
                className="work-select"
                value={category}
                displayValue={category}
                options={[
                  { value: "", label: t("Все категории") },
                  ...(state.data?.categories ?? []).filter(Boolean).map((value) => ({ value, label: value })),
                ]}
                onChange={(next) => {
                  onCategoryChange?.(next);
                  setSelected([]);
                  setPage(0);
                }}
              />
            )}
          </form>
        ) : null}
        {!market && (
          <div className="tool-toolbar">
            <StoreSelect
              value={shop}
              onChange={(v) => {
                setShop(v);
                setPage(0);
              }}
            />
          </div>
        )}
        {kind === "supply" && (
          <>
            <div className="work-controls">
              <Field
                label={uiText("Доставка, дней")}
                type="number"
                min={0}
                max={180}
                value={lead}
                onChange={(e) =>
                  setLead(Math.min(180, Math.max(0, Number(e.target.value))))
                }
              />
              <Field
                label={uiText("Запас после поставки, дней")}
                type="number"
                min={1}
                max={365}
                value={cover}
                onChange={(e) =>
                  setCover(Math.min(365, Math.max(1, Number(e.target.value))))
                }
              />
            </div>
            <label className="tool-check">
              <Checkbox
                checked={onlyNeed}
                onChange={(e) => setOnlyNeed(e.target.checked)}
              />
              {t("Только товары для заказа")}
            </label>
          </>
        )}
        {state.data && (
          <>
            <p className="tool-muted">{t(state.data.note)}</p>
            {state.data.observed_at && (
              <p className="tool-muted">
                {t("Последнее наблюдение")}:{" "}
                {state.data.observed_at.slice(0, 10)}
              </p>
            )}
          </>
        )}
      </Card>
      <ToolState {...state} />
      {notice && (
        <p className="work-status" role="status">
          {t(notice)}
        </p>
      )}
      {error && <p role="alert">{diagnosticText(error)}</p>}
      {edit && (
        <WorkspaceEditor
          key={edit.title + edit.kind}
          initial={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            setNotice(
              "Сохранено в плане. Откройте соответствующую вкладку, чтобы продолжить.",
            );
          }}
        />
      )}
      {detail && (
        <ResearchDetail
          key={detail}
          id={detail}
          writable={writable}
          onClose={() => setDetail("")}
        />
      )}
      {state.data && (
        <Card>
          <div className="tool-toolbar">
            {!market && (
              <Input
                aria-label={uiText("Фильтр результатов")}
                placeholder={uiText("Фильтр результатов")}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              />
            )}
            <Button disabled={!rows.length} onClick={download}>
              {t(market ? "Скачать страницу Excel" : "Скачать Excel")}
            </Button>
            {["pricing", "hits"].includes(kind) && (
              <Button
                disabled={!writable || selected.length !== 2}
                onClick={compare}
              >
                {t("Сохранить сравнение")} ({selected.length}/2)
              </Button>
            )}
          </div>
          <p className="tool-muted">
            {t("Найдено")}: {total}
          </p>
          {!rows.length ? (
            <p className="tool-empty">
              {market
                ? t(
                    "Нет подходящих наблюдений. Измените поиск или дождитесь сбора данных рынка.",
                  )
                : t(
                    "Нет данных по выбранным условиям. Проверьте магазин и синхронизацию.",
                  )}
            </p>
          ) : (
            <div className="tool-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    {["pricing", "hits"].includes(kind) && (
                      <th>{t("Сравнить")}</th>
                    )}
                    {state.data.columns.map((c) => (
                      <th key={c.key}>{t(c.label)}</th>
                    ))}
                    {kind !== "costs" && <th>{t("Действие")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {(market
                    ? rows
                    : rows.slice(current * 20, current * 20 + 20)
                  ).map((r) => (
                    <tr key={r.id}>
                      {["pricing", "hits"].includes(kind) && (
                        <td>
                          <Checkbox
                            aria-label={uiMessage("Сравнить {0}", r.title)}
                            checked={selected.includes(String(r.id))}
                            disabled={
                              !selected.includes(String(r.id)) &&
                              selected.length === 2
                            }
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, String(r.id)]
                                  : selected.filter(
                                      (id) => id !== String(r.id),
                                    ),
                              )
                            }
                          />
                        </td>
                      )}
                      {state.data!.columns.map((c, i) => (
                        <td key={c.key}>
                          {i === 0 ? (
                            <>
                              <strong>{r[c.key]}</strong>
                              {r.detail && kind !== "audit" && (
                                <small>{r.detail}</small>
                              )}
                            </>
                          ) : typeof r[c.key] === "number" ? (
                            new Intl.NumberFormat(getLocale(), {
                              maximumFractionDigits: 2,
                            }).format(r[c.key] as number)
                          ) : (
                            (r[c.key] ?? "—")
                          )}
                        </td>
                      ))}
                      {kind !== "costs" && (
                        <td>
                          <div className="work-actions">
                            <Button
                              disabled={!writable}
                              onClick={() => draft(r)}
                            >
                              {t(
                                kind === "supply"
                                  ? "В план поставок"
                                  : kind === "partners"
                                    ? "Обсудить"
                                    : market
                                      ? "Сохранить"
                                      : "В задачи",
                              )}
                            </Button>
                            {["pricing", "hits"].includes(kind) && (
                              <Button onClick={() => setDetail(String(r.id))}>
                                {t("История")}
                              </Button>
                            )}
                            {kind === "niches" && (
                              <Button
                                onClick={() => {
                                  onExplore?.(String(r.id));
                                }}
                              >
                                {t("Выбрать нишу")}
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={current} total={total} onChange={setPage} />
        </Card>
      )}
    </>
  );
}
