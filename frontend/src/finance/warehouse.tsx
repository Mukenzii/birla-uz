import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Package, Search } from "@/icons";
import { api, ApiError } from "./api";
import { compact } from "./buyouts-data";
import { money } from "./data";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, Heading, Input } from "./ui/primitives";
import { Segments } from "./ui/segments";
import "./warehouse.css";

type Row = {
  sku: string;
  title: string | null;
  variant: string | null;
  image: string | null;
  store: string;
  barcode: string | null;
  stock_fbs: number | null;
  stock_fbo: number | null;
  stock: number;
  price: number | null;
  dim_group: string | null;
  dim_actual: string | null;
  dim_paid: string | null;
  mismatch: boolean;
  paid_storage: boolean;
  paid_price: number | null;
  paid_amount: number | null;
  sold_30: number;
  days_left: number | null;
  blocked: boolean;
  block_reason: string | null;
};
type History = { sku: string; title: string | null; field: string; before: string | null; after: string | null; at: string };
type Warehouse = {
  rows: Row[];
  history: History[];
  groups: Record<string, string>;
  ready: boolean;
  totals: {
    skus: number;
    stock: number;
    stock_value: number;
    fbo: number;
    fbs: number;
    paid_skus: number;
    paid_units: number;
    paid_per_day: number;
    mismatches: number;
    blocked: number;
    urgent: number;
  };
};
type Tab = "all" | "paid" | "mismatch" | "blocked";
const FIELDS: Record<string, string> = { dim_group: "Заявленный", dim_actual: "Фактический", dim_paid: "Платный" };
const PAGE = 25;
const num = (v: number | null) => (v == null ? "—" : money(v));
const stamp = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}`;
const isPaid = (r: Row) => r.paid_storage || (r.paid_amount ?? 0) > 0;

export default function WarehousePage() {
  const [data, setData] = useState<Warehouse | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    let alive = true;
    setError("");
    api<Warehouse>("/api/birla/ops/warehouse")
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(e instanceof ApiError ? e.message : "Не удалось загрузить данные"));
    return () => {
      alive = false;
    };
  }, [tick]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.rows ?? []).filter(
      (r) =>
        (tab === "all" || (tab === "paid" && isPaid(r)) || (tab === "mismatch" && r.mismatch) || (tab === "blocked" && r.blocked)) &&
        (!q || [r.title, r.variant, r.sku, r.barcode].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [data, tab, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const group = (code: string | null) => (code ? (data?.groups[code] ?? code) : "—");

  const t = data?.totals;
  const ready = !!data?.ready;
  const later = "После синхронизации";
  return (
    <div className="ui-page wh-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>ВГХ и хранение</Heading>
            {t && <p>{money(t.skus)} SKU</p>}
          </div>
          {data && !ready && <Badge tone="warning">Данные ВГХ появятся после синхронизации</Badge>}
        </div>
      </Card>

      {error && (
        <Card className="wh-state">
          <AlertCircle aria-hidden="true" />
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => setTick((n) => n + 1)}>Повторить</Button>
        </Card>
      )}
      {!data && !error && <Card className="wh-state" aria-busy="true">Загрузка…</Card>}

      {data && t && (
        <>
          <div className="ui-metric-grid ui-metric-grid--three">
            <MetricCard name="Всего на складе" value={money(t.stock)} unit="шт." note={`На ${compact(t.stock_value)} сум`} />
            <MetricCard name="FBO / FBS" value={money(t.fbo)} unit="шт. FBO" note={`FBS: ${money(t.fbs)} шт.`} />
            <MetricCard
              name="Платное хранение"
              value={ready ? money(t.paid_per_day) : "—"}
              unit={ready ? "сум/день" : ""}
              note={ready ? `${money(t.paid_skus)} SKU · ${money(t.paid_units)} шт.` : later}
            />
            <MetricCard name="Расхождения ВГХ" value={ready ? money(t.mismatches) : "—"} unit={ready ? "SKU" : ""} note={ready ? "Заявлен ≠ факт" : later} />
            <MetricCard name="Заблокировано" value={ready ? money(t.blocked) : "—"} unit={ready ? "SKU" : ""} note={ready ? "Скрыты с витрины" : later} />
            <MetricCard name="Закончатся за 7 дней" value={money(t.urgent)} unit="SKU" note="По продажам за 30 дней" />
          </div>

          <Card className="wh-card">
            <div className="wh-card-head">
              <Segments<Tab>
                label="Фильтр SKU"
                value={tab}
                onChange={(v) => { setTab(v); setPage(0); }}
                items={[
                  ["all", `Все SKU · ${t.skus}`],
                  ["paid", `Платное хранение · ${t.paid_skus}`],
                  ["mismatch", `Расхождения ВГХ · ${t.mismatches}`],
                  ["blocked", `Заблокированные · ${t.blocked}`],
                ]}
              />
              <div className="wh-search">
                <Search aria-hidden="true" />
                <Input
                  aria-label="Поиск товара"
                  placeholder="Товар, SKU или штрихкод"
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setPage(0); }}
                />
              </div>
            </div>
            <div className="wh-wrap">
              <table className="wh-table">
                <thead>
                  <tr>
                    <th>Товар</th><th>Магазин</th><th>FBO</th><th>FBS</th><th>Хватит на</th><th>Габарит заявлен</th><th>Габарит факт</th><th>Хранение</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr><td colSpan={8} className="wh-muted">{query ? "Ничего не найдено" : "Нет SKU"}</td></tr>
                  ) : (
                    shown.map((r) => (
                      <tr key={r.sku}>
                        <td>
                          <div className="wh-product">
                            {r.image ? <img src={r.image} alt="" loading="lazy" /> : <span className="wh-thumb"><Package aria-hidden="true" /></span>}
                            <div className="wh-name">
                              <span>{r.title || r.sku}</span>
                              {r.variant && <small>{r.variant}</small>}
                              {r.blocked && <span title={r.block_reason ?? undefined}><Badge tone="danger">Заблокирован</Badge></span>}
                            </div>
                          </div>
                        </td>
                        <td>{r.store}</td>
                        <td>{num(r.stock_fbo)}</td>
                        <td>{num(r.stock_fbs)}</td>
                        <td>
                          {r.days_left == null ? (
                            "—"
                          ) : r.days_left <= 14 ? (
                            <Badge tone={r.days_left <= 7 ? "danger" : "warning"}>{money(Math.floor(r.days_left))} дн.</Badge>
                          ) : (
                            `${money(Math.floor(r.days_left))} дн.`
                          )}
                        </td>
                        <td>{group(r.dim_group)}</td>
                        <td>{r.mismatch ? <Badge tone="danger">{group(r.dim_actual)}</Badge> : group(r.dim_actual)}</td>
                        <td>
                          {isPaid(r) ? (
                            <div className="wh-name">
                              <Badge tone="warning">Платное</Badge>
                              <small>{num(r.paid_price)} сум/шт · {num(r.paid_amount)} сум/день</small>
                            </div>
                          ) : ready ? (
                            "Бесплатно"
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="wh-pager">
              <span>{filtered.length ? `${current * PAGE + 1}–${Math.min(filtered.length, current * PAGE + PAGE)} из ${filtered.length}` : "0"}</span>
              <Button variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>Назад</Button>
              <Button variant="outline" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Вперёд</Button>
            </div>
          </Card>

          <Card className="wh-card">
            <div className="wh-card-head"><Heading level={2}>История изменений ВГХ</Heading></div>
            {data.history.length === 0 ? (
              <div className="wh-empty">
                <Package aria-hidden="true" />
                <Badge>{ready ? "Изменений нет" : "Данные появятся после синхронизации"}</Badge>
              </div>
            ) : (
              <div className="wh-wrap">
                <table className="wh-table wh-table-history">
                  <thead>
                    <tr><th>Дата</th><th>Товар</th><th>Поле</th><th>Было → Стало</th></tr>
                  </thead>
                  <tbody>
                    {data.history.map((h, i) => (
                      <tr key={`${h.sku}-${h.field}-${h.at}-${i}`}>
                        <td>{stamp(h.at)}</td>
                        <td><div className="wh-name"><span>{h.title || h.sku}</span></div></td>
                        <td>{FIELDS[h.field] ?? h.field}</td>
                        <td>{group(h.before)} → <b>{group(h.after)}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
