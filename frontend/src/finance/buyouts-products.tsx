import { t as translate } from "./i18n";
import { Card } from "./ui/primitives";
import { Button, Heading } from "./ui/primitives";
import { Fragment, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Download,
  Pencil,
  SearchX,
} from "@/icons";
import { money } from "./data";
import {
  compact,
  exportCsv,
  percent,
  productRows,
  type Costs,
  type Order,
} from "./buyouts-data";
import { Segments } from "./buyouts-controls";

type Product = ReturnType<typeof productRows>[number];
type Filter = "all" | "profitable" | "loss" | "low" | "high" | "missing";
export function ProductTable({
  rows,
  costs,
  onEdit,
  onFocus,
  focus,
}: {
  rows: Order[];
  costs: Costs;
  onEdit: () => void;
  onFocus: (v: string) => void;
  focus: string;
}) {
  const [filter, setFilter] = useState<Filter>("all"),
    [sort, setSort] = useState<"profit" | "revenue" | "units" | "margin">(
      "profit",
    ),
    [ascending, setAscending] = useState(false),
    [expanded, setExpanded] = useState<string[]>([]),
    [page, setPage] = useState(1);
  const products = productRows(rows, costs);
  const filtered = products
    .filter(
      (p) =>
        (!focus || p.id === focus) &&
        (filter === "all" ||
          (filter === "profitable" && !p.missing && p.profit > 0) ||
          (filter === "loss" && !p.missing && p.profit < 0) ||
          (filter === "low" && p.buyout !== null && p.buyout < 80) ||
          (filter === "high" &&
            p.revenue > 0 &&
            (p.withholding + p.tax) / p.revenue > 0.3) ||
          (filter === "missing" && p.missing > 0)),
    )
    .sort((a, b) => {
      const av =
          a.missing && (sort === "profit" || sort === "margin")
            ? null
            : a[sort],
        bv =
          b.missing && (sort === "profit" || sort === "margin")
            ? null
            : b[sort];
      return av === null
        ? 1
        : bv === null
          ? -1
          : (av - bv) * (ascending ? 1 : -1);
    });
  useEffect(() => setPage(1), [rows, filter, focus, sort, ascending]);
  const pages = Math.max(1, Math.ceil(filtered.length / 8)),
    safePage = Math.min(page, pages),
    visible = filtered.slice((safePage - 1) * 8, safePage * 8);
  function setOrder(key: typeof sort) {
    if (key === sort) setAscending(!ascending);
    else {
      setSort(key);
      setAscending(false);
    }
  }
  const toggle = (id: string) =>
    setExpanded((v) =>
      v.includes(id) ? v.filter((x) => x !== id) : [...v, id],
    );
  function download() {
    exportCsv(
      [
        [
          "Товар",
          "SKU",
          "Магазин",
          "Выдано, шт.",
          "Выкуплено, шт.",
          "Выкуп от завершённых, %",
          "Выручка, сум",
          "Себестоимость, сум",
          "Удержания и налог, сум",
          "Прибыль, сум",
          "Маржа, %",
        ],
        ...filtered.flatMap((p) =>
          p.variants.map((v) => [
            p.title,
            v.id,
            p.shop,
            v.delivered,
            v.units,
            v.buyout === null ? "" : v.buyout.toFixed(1),
            v.revenue,
            v.missing ? "" : v.cost,
            v.withholding + v.tax,
            v.missing ? "" : v.profit,
            v.missing || v.margin === null ? "" : v.margin.toFixed(1),
          ]),
        ),
      ],
      "birla-buyouts-products.csv",
    );
  }
  const cells = (p: Product | Product["variants"][number]) => (
    <>
      <td>{translate(money(p.delivered))}</td>
      <td>{translate(money(p.units))}</td>
      <td>{translate(percent(p.buyout))}</td>
      <td>{translate(compact(p.revenue))}</td>
      <td>
        {translate(p.missing ? (
          <span className="buy-warning-text">{translate("Не заполнена")}</span>
        ) : (
          compact(p.cost)
        ))}
      </td>
      <td>{translate(compact(p.withholding + p.tax))}</td>
      <td className={p.profit < 0 && !p.missing ? "buy-negative" : ""}>
        {translate(p.missing ? "—" : compact(p.profit))}
      </td>
      <td>{translate(p.missing ? "—" : percent(p.margin))}</td>
    </>
  );
  return (
    <Card as="section" className="buy-products" id="buy-products">
      <div className="buy-section-head">
        <div>
          <Heading level={2}>{translate("Экономика товаров")}</Heading>
          <p>{translate("От общей прибыли — к каждому товару и варианту")}</p>
        </div>
        <div className="buy-inline">
          <Button onClick={onEdit}>
            <Pencil />{translate("Себестоимость")}</Button>
          <Button
            className="outline"
            onClick={download}
            disabled={!filtered.length}
          >
            <Download />
            CSV
          </Button>
        </div>
      </div>
      <Segments<Filter>
        label={translate("Фильтр экономики товаров")}
        value={filter}
        onChange={setFilter}
        items={[
          ["all", "Все товары"],
          ["profitable", "Прибыльные"],
          ["loss", "Убыточные"],
          ["low", "Низкий выкуп"],
          ["high", "Высокие расходы"],
          ["missing", "Без себестоимости"],
        ]}
      />
      {focus && (
        <p className="buy-focused">{translate("Выбран товар из подсказки")}{" "}
          <Button className="text-button" onClick={() => onFocus("")}>{translate("Показать все")}</Button>
        </p>
      )}
      {!filtered.length ? (
        <div className="buy-empty" role="status">
          <SearchX />
          <Heading level={3}>{translate("Товары не найдены")}</Heading>
          <p>{translate("Измените период или фильтры.")}</p>
          <Button
            onClick={() => {
              setFilter("all");
              onFocus("");
            }}
          >{translate("Сбросить фильтр таблицы")}</Button>
        </div>
      ) : (
        <>
          <div
            className="buy-table-scroll"
            tabIndex={0}
            role="region"
            aria-label={translate("Экономика товаров, таблица прокручивается горизонтально")}
          >
            <table className="buy-product-table">
              <caption>{translate("Суммы в сумах. Процент выкупа — от завершённых товаров; заказы в пути исключены.")}</caption>
              <thead>
                <tr>
                  <th scope="col">{translate("Товар / SKU")}</th>
                  <th scope="col">{translate("Выдано")}</th>
                  {(["units"] as const).map((key) => (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={
                        sort === key
                          ? ascending
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <Button onClick={() => setOrder(key)}>{translate("Выкуплено")}{sort === key ? (
                          ascending ? (
                            <ArrowUp />
                          ) : (
                            <ArrowDown />
                          )
                        ) : null}
                      </Button>
                    </th>
                  ))}
                  <th scope="col">{translate("Выкуп")}</th>
                  {(["revenue"] as const).map((key) => (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={
                        sort === key
                          ? ascending
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <Button onClick={() => setOrder(key)}>{translate("Выручка")}{sort === key ? (
                          ascending ? (
                            <ArrowUp />
                          ) : (
                            <ArrowDown />
                          )
                        ) : null}
                      </Button>
                    </th>
                  ))}
                  <th scope="col">{translate("Себест.")}</th>
                  <th scope="col">{translate("Расходы¹")}</th>
                  {(["profit", "margin"] as const).map((key) => (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={
                        sort === key
                          ? ascending
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <Button onClick={() => setOrder(key)}>
                        {translate(key === "profit" ? "Прибыль" : "Маржа")}
                        {sort === key ? (
                          ascending ? (
                            <ArrowUp />
                          ) : (
                            <ArrowDown />
                          )
                        ) : null}
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <Fragment key={p.id}>
                    <tr>
                      <th scope="row">
                        <Button
                          className="buy-product-name"
                          aria-expanded={expanded.includes(p.id)}
                          onClick={() => toggle(p.id)}
                        >
                          {expanded.includes(p.id) ? (
                            <ChevronDown />
                          ) : (
                            <ChevronRight />
                          )}
                          <span>
                            {translate(p.title)}
                            <small>
                              {translate(p.shop)} · {p.variants.length} SKU
                            </small>
                          </span>
                        </Button>
                      </th>
                      {cells(p)}
                    </tr>
                    {expanded.includes(p.id) &&
                      p.variants.map((v) => (
                        <tr key={v.id} className="buy-variant-row">
                          <th scope="row">
                            <span className={v.variant.startsWith("SKU ") ? "ui-sku" : undefined}>{translate(v.variant)}</span>
                            <small className="ui-sku">{translate(v.id)}</small>
                          </th>
                          {cells(v)}
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="buy-table-footer">
            <span>
              {(safePage - 1) * 8 + 1}–{Math.min(safePage * 8, filtered.length)}{" "}{translate("из ")}{filtered.length}{translate(" товаров")}</span>
            <div className="buy-inline">
              <Button
                aria-label={translate("Предыдущая страница товаров")}
                disabled={safePage === 1}
                onClick={() => setPage(safePage - 1)}
              >
                ←
              </Button>
              <span>
                {safePage} / {pages}
              </span>
              <Button
                aria-label={translate("Следующая страница товаров")}
                disabled={safePage === pages}
                onClick={() => setPage(safePage + 1)}
              >
                →
              </Button>
            </div>
          </div>
        </>
      )}
      <p className="buy-note">{translate("¹ Комиссия, логистика, продвижение, хранение, прочие удержания и налог. «Высокие расходы» — более 30% выручки без себестоимости; «низкий выкуп» — менее 80%.")}</p>
    </Card>
  );
}
