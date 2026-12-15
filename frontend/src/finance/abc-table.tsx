import { t as localize } from "./i18n";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Search,
  SearchX,
} from "@/icons";
import { Badge, Button, Card, Heading, Input, Text } from "./ui/primitives";
import { CustomCheckbox } from "./ui/controls";
import { Segments } from "./ui/segments";
import { t } from "./i18n";
import type { ABCGroup, ABCRow } from "./abc-data";
export type ABCSort = "title" | "units" | "revenue" | "share";
export type ABCCount = {
  key: ABCGroup;
  count: number;
  revenue: number;
  units: number;
};
const advice: Record<string, string> = {
  all: "Сначала проверьте остатки товаров A: они дают основную выручку.",
  A: "Поддерживайте запас этих товаров и пополняйте его вовремя.",
  B: "Проверьте цену и карточки: у этих товаров есть потенциал роста.",
  C: "Проверьте спрос и расходы перед следующей закупкой.",
};
export default function ABCTable({
  rows,
  totalRows,
  counts,
  group,
  onGroup,
  search,
  onSearch,
  sort,
  ascending,
  onSort,
  page,
  onPage,
  details,
  onDetails,
  number,
  money,
  percent,
}: {
  rows: ABCRow[];
  totalRows: number;
  counts: ABCCount[];
  group: string;
  onGroup: (value: string) => void;
  search: string;
  onSearch: (value: string) => void;
  sort: ABCSort;
  ascending: boolean;
  onSort: (value: ABCSort) => void;
  page: number;
  onPage: (value: number) => void;
  details: boolean;
  onDetails: (value: boolean) => void;
  number: (n: number) => string;
  money: (n: number) => string;
  percent: (n: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(rows.length / 20));
  const header = (key: ABCSort, label: string) => (
    <th
      scope="col"
      aria-sort={
        sort === key ? (ascending ? "ascending" : "descending") : "none"
      }
      className={key === "title" ? "" : "abc-numeric"}
    >
      <Button
        variant="text"
        className="sort-button"
        onClick={() => onSort(key)}
      >
        {t(label)}
        {sort === key &&
          (ascending ? (
            <ArrowUp aria-hidden="true" />
          ) : (
            <ArrowDown aria-hidden="true" />
          ))}
      </Button>
    </th>
  );
  return (
    <Card className="abc-results">
      <div className="abc-results-heading">
        <div>
          <Heading level={2}>{t("Товары по группам")}</Heading>
          <Text tone="muted" size="label">
            {number(rows.length)} SKU · {t("Выручка")}:{" "}
            {money(rows.reduce((sum, r) => sum + r.revenue, 0))}
          </Text>
        </div>
        <label className="search-input">
          <Search aria-hidden="true" />
          <Input
            type="search"
            aria-label={t("Поиск по названию или SKU")}
            placeholder={t("Название, SKU или магазин")}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="abc-results-controls">
        <Segments
          label={localize("Группа ABC")}
          value={group}
          items={[
            ["all", `${t("Все")} · ${number(totalRows)}`],
            ...counts.map(
              (c) => [c.key, `${c.key} · ${number(c.count)}`] as const,
            ),
          ]}
          onChange={onGroup}
        />
        <CustomCheckbox checked={details} onChange={onDetails}>
          {t("Подробные данные")}
        </CustomCheckbox>
      </div>
      <Text tone="muted" size="label">
        {t(advice[group])}
      </Text>
      {!rows.length ? (
        <div className="abc-empty">
          <SearchX aria-hidden="true" />
          <Heading level={3}>
            {t(
              totalRows
                ? "По этим фильтрам товаров нет"
                : "Нет товаров за выбранный период",
            )}
          </Heading>
          <Text tone="muted">
            {t("Выберите другой магазин, период или очистите поиск.")}
          </Text>
          <Button
            onClick={() => {
              onSearch("");
              onGroup("all");
            }}
          >
            {t("Сбросить фильтры")}
          </Button>
        </div>
      ) : (
        <div
          className="table-wrap"
          tabIndex={0}
          role="region"
          aria-label={t("Товары ABC: таблица")}
        >
          <table className="abc-table">
            <thead>
              <tr>
                <th scope="col">ABC</th>
                {header("title", "Товар")}
                {header("units", "Выкуплено, шт.")}
                {header("revenue", "Выручка, сум")}
                {header("share", "Доля выручки")}
                {details && (
                  <th scope="col" className="abc-numeric">
                    {t("Накопленная доля")}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * 20, page * 20 + 20).map((r) => (
                <tr key={r.sku}>
                  <td>
                    <Badge tone="neutral">{r.group}</Badge>
                  </td>
                  <td className="abc-product">
                    <strong>{r.title}</strong>
                    <span>
                      <code>{r.sku}</code>
                      <span aria-hidden="true"> · </span>
                      {r.shop}
                    </span>
                  </td>
                  <td className="abc-numeric">{number(r.units)}</td>
                  <td className="abc-numeric">{number(r.revenue)}</td>
                  <td className="abc-numeric">{percent(r.share)}</td>
                  {details && (
                    <td className="abc-numeric">{percent(r.cumulative)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="abc-pagination">
        <Text size="caption" tone="muted">
          {rows.length
            ? `${page * 20 + 1}–${Math.min((page + 1) * 20, rows.length)} ${t("из")} ${number(rows.length)}`
            : t("Нет товаров")}
        </Text>
        <div>
          <Button
            aria-label={t("Предыдущая страница")}
            disabled={!page}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Text size="label" as="span">
            {page + 1} / {pages}
          </Text>
          <Button
            aria-label={t("Следующая страница")}
            disabled={page + 1 >= pages}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>
    </Card>
  );
}
