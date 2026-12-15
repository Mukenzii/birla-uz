import { formatMessage } from "./i18n";
import { t as translate } from "./i18n";
import { Card } from "./ui/primitives";
import { Button, Heading } from "./ui/primitives";
import { useState } from "react";
import { ArrowRight, PackageCheck, Truck, CircleX, Undo2 } from "@/icons";
import { Modal } from "./parts";
import { money, shortDate } from "./data";
import {
  VARIANTS,
  LIVE,
  compact,
  percent,
  productRows,
  summary,
  type Costs,
  type Order,
  type Status,
} from "./buyouts-data";
import { Segments } from "./buyouts-controls";
import { Bar, BarChart, LabelList, XAxis, YAxis } from "recharts";
import { BirlaChart, Tooltip } from "./ui/charts";
import { ChartTooltip } from "./ui/primitives";
export function Funnel({ rows }: { rows: Order[] }) {
  const [unit, setUnit] = useState<"items" | "orders">("items"),
    [detail, setDetail] = useState<Status | null>(null);
  const total = summary(rows),
    count = (statuses: Status[]) =>
      rows
        .filter((r) => statuses.includes(r.status))
        .reduce((a, r) => a + (unit === "items" ? r.qty : 1), 0);
  const stages = [
    {
      name: "Заказано",
      value: count(["bought", "returned", "cancelled", "transit"]),
      note: "Все записи в выборке",
    },
    {
      name: "Не отменено",
      value: count(["bought", "returned", "transit"]),
      note: formatMessage("{0} ещё в пути", money(count(["transit"]))),
    },
    {
      name: "Выдано",
      value: count(["bought", "returned"]),
      note: "Покупатель получил товар",
    },
    {
      name: "Выкуплено",
      value: count(["bought"]),
      note: "Получено и не возвращено",
    },
  ];
  const labels = {
    cancelled: "Отменены до получения",
    returned: "Возвращены после получения",
    transit: "Ещё в пути",
    bought: "Выкупленные товары",
  };
  const reasons = Object.entries(
    rows
      .filter((r) => r.reason)
      .reduce<Record<string, number>>((a, r) => {
        a[r.reason] = (a[r.reason] || 0) + (unit === "items" ? r.qty : 1);
        return a;
      }, {}),
  );
  return (
    <Card as="section" className="">
      <div className="buy-section-head">
        <div>
          <Heading level={2}>{translate("От заказа к выкупу")}</Heading>
          <p>{translate("В пути — не значит потеряно")}</p>
        </div>
        <Segments<"items" | "orders">
          label={translate("Единица воронки")}
          value={unit}
          onChange={setUnit}
          items={[
            ["items", "Товары"],
            ["orders", "Заказы"],
          ]}
        />
      </div>
      <BirlaChart variant="bar-horizontal" height={240} aria-label={translate("От заказа к выкупу")}>
        <BarChart data={stages.map(s => ({ ...s, name: translate(s.name) }))}
          layout="vertical" margin={{ top: 12, right: 72, bottom: 8, left: 0 }}>
          <XAxis type="number" hide domain={[0, stages[0].value || 1]} />
          <YAxis type="category" dataKey="name" width={130} />
          <Tooltip content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const stage = payload[0].payload;
            return <ChartTooltip><strong>{stage.name}</strong>
              <span>{translate(unit === "items" ? "Товары" : "Заказы")}<b>{money(stage.value)}</b></span>
              <span>{translate(stage.note)}</span>
            </ChartTooltip>;
          }} />
          <Bar dataKey="value" name={translate(unit === "items" ? "Товары" : "Заказы")}
            fill="var(--color-brand)" radius={[0, 6, 6, 0]} barSize={20}>
            <LabelList dataKey="value" position="right" offset={10}
              formatter={(value) => money(Number(value))} fill="var(--color-ink)" />
          </Bar>
        </BarChart>
      </BirlaChart>
      <div className="buy-funnel-bottom">
        <div className="buy-losses">
          <Button onClick={() => setDetail("cancelled")}>
            <CircleX />
            <span>{translate("Отменено")}<strong>{translate(money(count(["cancelled"])))}</strong>
            </span>
            <ArrowRight />
          </Button>
          <Button onClick={() => setDetail("returned")}>
            <Undo2 />
            <span>{translate("Возвращено")}<strong>{translate(money(count(["returned"])))}</strong>
            </span>
            <ArrowRight />
          </Button>
          <Button onClick={() => setDetail("transit")}>
            <Truck />
            <span>{translate("В пути")}<strong>{translate(money(count(["transit"])))}</strong>
            </span>
            <ArrowRight />
          </Button>
        </div>
        <div className="buy-reasons">
          <Heading level={3}>{translate("Причины невыкупа")}</Heading>
          {reasons.length ? (
            reasons.map(([reason, n]) => (
              <div key={reason}>
                <span>{translate(reason)}</span>
                <b>{translate(money(n))}</b>
              </div>
            ))
          ) : (
            <p className="buy-muted">{translate("В этой выборке нет отмен и возвратов.")}</p>
          )}
        </div>
      </div>
      <p className="buy-note">{translate("Процент выкупа: ")}{translate(percent(total.buyout))}{translate(" от завершённых товаров. Без возврата осталось ")}{translate(percent(total.retained))}{translate(" выданных товаров. Стоимость отмен и возвратов — ")}{translate(compact(total.lostValue))}{translate(" сум.")}</p>
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={translate(detail ? labels[detail] : "")}
      >
        <p className="modal-intro">
          {translate(LIVE ? "Заказы" : "Демонстрационные заказы")}{translate(" из текущей выборки.")}</p>
        <div className="buy-order-details">
          {rows.filter((r) => r.status === detail).length ? (
            rows
              .filter((r) => r.status === detail)
              .map((r) => (
                <div key={r.id}>
                  <span>
                    {translate(VARIANTS.find((v) => v.id === r.sku)?.title)}
                    <small>
                      <span className="ui-sku">{translate(r.sku)}</span>{translate(" · Заказан ")}{translate(shortDate(r.ordered))}
                    </small>
                  </span>
                  <b>{r.qty}{translate(" шт.")}</b>
                </div>
              ))
          ) : (
            <p>{translate("Таких заказов в выбранном периоде нет.")}</p>
          )}
        </div>
      </Modal>
    </Card>
  );
}
export function Insights({
  rows,
  costs,
  onSelect,
}: {
  rows: Order[];
  costs: Costs;
  onSelect: (id: string) => void;
}) {
  const products = productRows(rows, costs),
    complete = products.filter((p) => !p.missing && p.units > 0);
  const leader = [...complete].sort((a, b) => b.profit - a.profit)[0],
    low = [...products]
      .filter((p) => p.completed > 0 && p.buyout !== null && p.buyout < 80)
      .sort((a, b) => (a.buyout ?? 0) - (b.buyout ?? 0))[0],
    economy = [...complete]
      .filter((p) => p.margin !== null && p.margin < 10)
      .sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0))[0];
  const cards = [
    leader
      ? {
          p: leader,
          label: leader.profit >= 0 ? "Лидер по прибыли" : "Наименьший убыток",
          note: formatMessage("{0} сум · маржа {1}", compact(leader.profit), percent(leader.margin)),
          icon: PackageCheck,
        }
      : null,
    low
      ? {
          p: low,
          label: "Низкий выкуп",
          note: formatMessage("{0} · {1} товаров не выкуплено", percent(low.buyout), low.cancelled + low.returned),
          icon: CircleX,
        }
      : null,
    economy
      ? {
          p: economy,
          label: "Проверьте экономику",
          note: formatMessage("Маржа {0} · расходы {1}", percent(economy.margin), percent(economy.revenue ? ((economy.cost + economy.withholding + economy.tax) / economy.revenue) * 100 : null)),
          icon: Undo2,
        }
      : null,
  ].filter((c) => c !== null);
  if (!cards.length) return null;
  return (
    <section className="buy-insights" aria-label={translate("Подсказки по товарам")}>
      {cards.map((c) => (
        <Button
          className="card buy-insight"
          key={c.label}
          onClick={() => onSelect(c.p.id)}
        >
          <span className="buy-insight-label">
            <c.icon />
            {translate(c.label)}
            <ArrowRight />
          </span>
          <strong>{translate(c.p.title)}</strong>
          <span>{translate(c.note)}</span>
        </Button>
      ))}
    </section>
  );
}
