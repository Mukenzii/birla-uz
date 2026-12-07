import { Card } from "./ui/primitives";
import { Button, Heading } from "./ui/primitives";
import { useState } from "react";
import { ArrowRight, PackageCheck, Truck, CircleX, Undo2 } from "lucide-react";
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
      note: `${money(count(["transit"]))} ещё в пути`,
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
          <Heading level={2}>От заказа к выкупу</Heading>
          <p>В пути — не значит потеряно</p>
        </div>
        <Segments<"items" | "orders">
          label="Единица воронки"
          value={unit}
          onChange={setUnit}
          items={[
            ["items", "Товары"],
            ["orders", "Заказы"],
          ]}
        />
      </div>
      <div className="buy-funnel">
        {stages.map((s, i) => (
          <div className="buy-funnel-stage" key={s.name}>
            <div className="buy-funnel-title">
              <span>{s.name}</span>
              {i < 3 && <ArrowRight />}
            </div>
            <strong>
              {money(s.value)}
              <small>{unit === "items" ? "шт." : "заказов"}</small>
            </strong>
            <div className="buy-funnel-track">
              <i
                style={{
                  width: `${stages[0].value ? (s.value / stages[0].value) * 100 : 0}%`,
                }}
              />
            </div>
            <p>{s.note}</p>
          </div>
        ))}
      </div>
      <div className="buy-funnel-bottom">
        <div className="buy-losses">
          <Button onClick={() => setDetail("cancelled")}>
            <CircleX />
            <span>
              Отменено<strong>{money(count(["cancelled"]))}</strong>
            </span>
            <ArrowRight />
          </Button>
          <Button onClick={() => setDetail("returned")}>
            <Undo2 />
            <span>
              Возвращено<strong>{money(count(["returned"]))}</strong>
            </span>
            <ArrowRight />
          </Button>
          <Button onClick={() => setDetail("transit")}>
            <Truck />
            <span>
              В пути<strong>{money(count(["transit"]))}</strong>
            </span>
            <ArrowRight />
          </Button>
        </div>
        <div className="buy-reasons">
          <Heading level={3}>Причины невыкупа</Heading>
          {reasons.length ? (
            reasons.map(([reason, n]) => (
              <div key={reason}>
                <span>{reason}</span>
                <b>{money(n)}</b>
              </div>
            ))
          ) : (
            <p className="buy-muted">В этой выборке нет отмен и возвратов.</p>
          )}
        </div>
      </div>
      <p className="buy-note">
        Процент выкупа: {percent(total.buyout)} от завершённых товаров. Без
        возврата осталось {percent(total.retained)} выданных товаров. Стоимость
        отмен и возвратов — {compact(total.lostValue)} сум.
      </p>
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? labels[detail] : ""}
      >
        <p className="modal-intro">
          {LIVE ? "Заказы" : "Демонстрационные заказы"} из текущей выборки.
        </p>
        <div className="buy-order-details">
          {rows.filter((r) => r.status === detail).length ? (
            rows
              .filter((r) => r.status === detail)
              .map((r) => (
                <div key={r.id}>
                  <span>
                    {VARIANTS.find((v) => v.id === r.sku)?.title}
                    <small>
                      {r.sku} · Заказан {shortDate(r.ordered)}
                    </small>
                  </span>
                  <b>{r.qty} шт.</b>
                </div>
              ))
          ) : (
            <p>Таких заказов в выбранном периоде нет.</p>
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
          note: `${compact(leader.profit)} сум · маржа ${percent(leader.margin)}`,
          icon: PackageCheck,
        }
      : null,
    low
      ? {
          p: low,
          label: "Низкий выкуп",
          note: `${percent(low.buyout)} · ${low.cancelled + low.returned} товаров не выкуплено`,
          icon: CircleX,
        }
      : null,
    economy
      ? {
          p: economy,
          label: "Проверьте экономику",
          note: `Маржа ${percent(economy.margin)} · расходы ${percent(economy.revenue ? ((economy.cost + economy.withholding + economy.tax) / economy.revenue) * 100 : null)}`,
          icon: Undo2,
        }
      : null,
  ].filter((c) => c !== null);
  if (!cards.length) return null;
  return (
    <section className="buy-insights" aria-label="Подсказки по товарам">
      {cards.map((c) => (
        <Button
          className="card buy-insight"
          key={c.label}
          onClick={() => onSelect(c.p.id)}
        >
          <span className="buy-insight-label">
            <c.icon />
            {c.label}
            <ArrowRight />
          </span>
          <strong>{c.p.title}</strong>
          <span>{c.note}</span>
        </Button>
      ))}
    </section>
  );
}
