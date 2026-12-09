import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Search, Undo2 } from "@/icons";
import { api, ApiError } from "./api";
import { compact, delta, percent } from "./buyouts-data";
import { dateCell, money } from "./data";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, Heading, Input } from "./ui/primitives";
import { Segments } from "./ui/segments";
import "./returns.css";

type Totals = { units: number; amount: number; orders: number; rate: number | null; cancelled: number };
type Item = {
  order_id: string;
  title: string;
  store: string;
  qty: number;
  price: number;
  amount: number;
  ordered: string | null;
  issued: string | null;
  cause: string;
};
type Top = { sku: string; title: string; store: string; returned: number; sold: number; amount: number; rate: number };
type Lost = { title: string; variant: string | null; store: string; missing: number; defected: number; price: number; value: number };
type Returns = {
  since: string;
  today: string;
  totals: Totals;
  previous: Totals;
  reasons: { cause: string; units: number; share: number }[];
  causes_ready: boolean;
  items: Item[];
  top: Top[];
  lost: Lost[];
  lost_ready: boolean;
};
type Period = "7" | "30" | "90";
const PERIODS = [
  ["7", "7 дней"],
  ["30", "30 дней"],
  ["90", "90 дней"],
] as const;
const PAGE = 25;
const day = (d: string | null) => (d ? dateCell(d) : "—");

export default function ReturnsPage() {
  const [period, setPeriod] = useState<Period>("30");
  const [data, setData] = useState<Returns | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    api<Returns>(`/api/birla/ops/returns?days=${period}`)
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(e instanceof ApiError ? e.message : "Не удалось загрузить данные"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period, tick]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = data?.items ?? [];
    return q ? items.filter((r) => r.title.toLowerCase().includes(q) || String(r.order_id).includes(q)) : items;
  }, [data, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * PAGE, current * PAGE + PAGE);

  const t = data?.totals;
  const p = data?.previous;
  return (
    <div className="ui-page rt-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>Возвраты</Heading>
            {data && <p>{day(data.since)} — {day(data.today)}</p>}
          </div>
          <Segments<Period> label="Период" value={period} items={PERIODS} onChange={(v) => { setPeriod(v); setPage(0); }} />
        </div>
      </Card>

      {error && (
        <Card className="rt-state">
          <AlertCircle aria-hidden="true" />
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => setTick((n) => n + 1)}>Повторить</Button>
        </Card>
      )}
      {!data && !error && <Card className="rt-state" aria-busy="true">Загрузка…</Card>}

      {data && t && p && (
        <>
          <div className="ui-metric-grid" aria-busy={loading || undefined}>
            <MetricCard name="Возвраты" value={money(t.units)} unit="шт." note={`${money(t.orders)} заказов`} change={delta(t.units, p.units)} />
            <MetricCard name="Сумма возвратов" value={compact(t.amount)} unit="сум" note={`${money(t.amount)} сум`} change={delta(t.amount, p.amount)} />
            <MetricCard name="Доля возвратов" value={percent(t.rate)} note="От выкупа и возвратов" change={delta(t.rate, p.rate, true)} />
            <MetricCard name="Отмены" value={money(t.cancelled)} unit="шт." note="Отменённые единицы" change={delta(t.cancelled, p.cancelled)} />
          </div>

          <div className="ui-card-grid rt-grid">
            <Card className="rt-card">
              <div className="rt-card-head">
                <Heading level={2}>Причины возвратов</Heading>
                {!data.causes_ready && <Badge>Причины появятся после синхронизации</Badge>}
              </div>
              {data.reasons.length === 0 ? (
                <p className="rt-muted">Нет возвратов</p>
              ) : (
                <ul className="rt-reasons">
                  {data.reasons.map((r) => (
                    <li key={r.cause}>
                      <div className="rt-reason-label">
                        <span>{r.cause}</span>
                        <b>{money(r.units)} шт. · {percent(r.share)}</b>
                      </div>
                      <span className="rt-bar"><i style={{ width: `${Math.max(2, r.share)}%` }} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="rt-card">
              <div className="rt-card-head"><Heading level={2}>Чаще всего возвращают</Heading></div>
              <div className="rt-wrap">
                <table className="rt-table">
                  <thead>
                    <tr><th>Товар</th><th>Возвраты</th><th>Продано</th><th>Доля</th><th>Сумма, сум</th></tr>
                  </thead>
                  <tbody>
                    {data.top.length === 0 ? (
                      <tr><td colSpan={5} className="rt-muted">Нет возвратов</td></tr>
                    ) : (
                      data.top.slice(0, 10).map((r) => (
                        <tr key={r.sku}>
                          <td><div className="rt-name"><span>{r.title}</span><small>{r.store}</small></div></td>
                          <td>{money(r.returned)}</td>
                          <td>{money(r.sold)}</td>
                          <td><Badge tone={r.rate >= 10 ? "danger" : r.rate >= 5 ? "warning" : "neutral"}>{percent(r.rate)}</Badge></td>
                          <td>{money(r.amount)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <Card className="rt-card">
            <div className="rt-card-head"><Heading level={2}>Потерянные и брак</Heading></div>
            {!data.lost_ready || data.lost.length === 0 ? (
              <div className="rt-empty">
                <Undo2 aria-hidden="true" />
                <Badge>{data.lost_ready ? "Нет потерянных и бракованных товаров" : "Данные появятся после синхронизации"}</Badge>
              </div>
            ) : (
              <div className="rt-wrap">
                <table className="rt-table">
                  <thead>
                    <tr><th>Товар</th><th>Магазин</th><th>Потеряно</th><th>Брак</th><th>Цена, сум</th><th>Сумма, сум</th></tr>
                  </thead>
                  <tbody>
                    {data.lost.map((r, i) => (
                      <tr key={`${r.title}-${r.variant}-${i}`}>
                        <td><div className="rt-name"><span>{r.title}</span>{r.variant && <small>{r.variant}</small>}</div></td>
                        <td>{r.store}</td>
                        <td>{money(r.missing)}</td>
                        <td>{money(r.defected)}</td>
                        <td>{money(r.price)}</td>
                        <td><b>{money(r.value)}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="rt-card">
            <div className="rt-card-head">
              <Heading level={2}>Все возвраты</Heading>
              <div className="rt-search">
                <Search aria-hidden="true" />
                <Input
                  aria-label="Поиск по товару или заказу"
                  placeholder="Товар или номер заказа"
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setPage(0); }}
                />
              </div>
            </div>
            <div className="rt-wrap">
              <table className="rt-table rt-table-wide">
                <thead>
                  <tr>
                    <th>Заказ</th><th>Товар</th><th>Магазин</th><th>Кол-во</th><th>Сумма, сум</th><th>Дата заказа</th><th>Выдан</th><th>Причина</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr><td colSpan={8} className="rt-muted">{query ? "Ничего не найдено" : "Нет возвратов"}</td></tr>
                  ) : (
                    shown.map((r, i) => (
                      <tr key={`${r.order_id}-${i}`}>
                        <td>{r.order_id}</td>
                        <td><div className="rt-name"><span>{r.title}</span></div></td>
                        <td>{r.store}</td>
                        <td>{money(r.qty)}</td>
                        <td>{money(r.amount)}</td>
                        <td>{day(r.ordered)}</td>
                        <td>{day(r.issued)}</td>
                        <td className="rt-cause">{r.cause}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="rt-pager">
              <span>{filtered.length ? `${current * PAGE + 1}–${Math.min(filtered.length, current * PAGE + PAGE)} из ${filtered.length}` : "0"}</span>
              <Button variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>Назад</Button>
              <Button variant="outline" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Вперёд</Button>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
