import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { t as translate } from "./i18n";
import { formatMessage } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, RefreshCw, Search, Truck } from "@/icons";
import { api, ApiError, type Connection } from "./api";
import { money } from "./data";
import { Badge, Button, Card, Heading, Input } from "./ui/primitives";
import { Segments } from "./ui/segments";
import "./fbs.css";

type Order = {
  order_id: string;
  store: string;
  group: string;
  status: string;
  scheme: string;
  created: string | null;
  accept_until: string | null;
  deliver_until: string | null;
  price: number;
  units: number;
  items: { title: string; sku: string | null; amount: number; price: number | null }[];
  invoice: string | null;
  cancel_reason: string | null;
};
type Fbs = {
  groups: { group: string; count: number }[];
  schemes: { FBS: number; DBS: number };
  orders: Order[];
  total: number;
  ready: boolean;
};
type Scheme = "all" | "FBS" | "DBS";
type Tone = "neutral" | "success" | "warning" | "danger";
const PAGE = 25;
const HOUR = 3600_000;
const ACTIVE = new Set(["Новые", "В сборке", "К отгрузке", "В доставке"]);
const STATUS_TONE: Record<string, Tone> = {
  Новые: "warning",
  "В сборке": "warning",
  "К отгрузке": "warning",
  "В ПВЗ": "success",
  Выданы: "success",
  Отменены: "danger",
  Возвраты: "danger",
};
const stamp = (s: string | null) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}` : "—");

function Deadline({ label, at, live }: { label: string; at: string | null; live: boolean }) {
  if (!at) return null;
  const left = new Date(at).getTime() - Date.now();
  const tone: Tone | null = !live || Number.isNaN(left) ? null : left < 0 ? "danger" : left < 24 * HOUR ? "warning" : null;
  return (
    <div className="fbs-deadline">
      <small>{label}</small>
      {tone ? <Badge tone={tone}>{stamp(at)}</Badge> : <span>{stamp(at)}</span>}
    </div>
  );
}

export default function FbsPage() {
  const [data, setData] = useState<Fbs | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [scheme, setScheme] = useState<Scheme>("all");
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    api<Fbs>("/api/birla/ops/fbs")
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(e instanceof ApiError ? e.message : "Не удалось загрузить данные"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [tick]);

  /** Refresh fetches new orders from Uzum, then reloads the page data. */
  async function refresh() {
    setSyncing(true);
    setError("");
    try {
      const list = await api<Connection[]>("/api/connections");
      for (const c of list) {
        if (c.state === "running" || c.state === "disabled") continue;
        await api(`/api/connections/${c.id}/sync`, { method: "POST" }).catch((e: unknown) => {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
        });
      }
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const now = await api<Connection[]>("/api/connections");
        if (i > 0 && !now.some((c) => c.state === "running")) break;
      }
    } catch (e: unknown) {
      setError(e instanceof ApiError ? e.message : "Не удалось загрузить данные");
    } finally {
      setSyncing(false);
      setTick((n) => n + 1);
    }
  }

  const byScheme = useMemo(
    () => (data?.orders ?? []).filter((o) => scheme === "all" || (o.scheme || "FBS") === scheme),
    [data, scheme],
  );
  const tabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of byScheme) counts.set(o.group, (counts.get(o.group) ?? 0) + 1);
    return [
      ["all", formatMessage("Все · {0}", byScheme.length)] as const,
      ...(data?.groups ?? []).map((g) => [g.group, `${translate(g.group)} · ${counts.get(g.group) ?? 0}`] as const),
    ];
  }, [data, byScheme]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return byScheme.filter(
      (o) =>
        (tab === "all" || o.group === tab) &&
        (!q || String(o.order_id).includes(q) || o.items.some((i) => i.title.toLowerCase().includes(q))),
    );
  }, [byScheme, tab, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const reset = () => setPage(0);

  return (
    <div className="ui-page fbs-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("FBS/DBS заказы")}</Heading>
            {data?.ready && <p>{money(data.total)} {translate(" заказов")}</p>}
          </div>
          <div className="fbs-inline">
            <Button variant="outline" loading={loading || syncing} onClick={refresh}>
              {!(loading || syncing) && <RefreshCw aria-hidden="true" />}
              {translate("Обновить")}</Button>
          </div>
        </div>
      </Card>
      <Card className="ui-page-filters">
        <div className="toolbar">
          <Segments<Scheme>
            label={translate("Схема")}
            value={scheme}
            onChange={(v) => { setScheme(v); reset(); }}
            items={[
              ["all", "Все"],
              ["FBS", `FBS · ${data?.schemes.FBS ?? 0}`],
              ["DBS", `DBS · ${data?.schemes.DBS ?? 0}`],
            ]}
          />
        </div>
      </Card>

      {error && (
        <Card className="fbs-state">
          <AlertCircle aria-hidden="true" />
          <span>{diagnosticText(error)}</span>
        </Card>
      )}
      {!data && !error && <Skeleton shape="report" />}

      {data && !data.ready && (
        <Card className="fbs-empty">
          <Truck aria-hidden="true" />
          <Badge>{translate("Заказы появятся после синхронизации")}</Badge>
        </Card>
      )}

      {data?.ready && (
        <Card className="fbs-card">
          <div className="fbs-card-head">
            <Segments<string> label={translate("Статус")} value={tab} items={tabs} onChange={(v) => { setTab(v); reset(); }} />
            <div className="fbs-search">
              <Search aria-hidden="true" />
              <Input
                aria-label={translate("Поиск по заказу или товару")}
                placeholder={translate("Номер заказа или товар")}
                value={query}
                onChange={(e) => { setQuery(e.target.value); reset(); }}
              />
            </div>
          </div>
          <div className="fbs-wrap">
            <table className="fbs-table">
              <thead>
                <tr>
                  <th>{translate("Заказ")}</th><th>{translate("Создан")}</th><th>{translate("Товары")}</th><th>{translate("Шт.")}</th><th>{translate("Сумма, сум")}</th><th>{translate("Сроки")}</th><th>{translate("Статус")}</th><th>{translate("Накладная")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr><td colSpan={8} className="fbs-muted">{query ? "Ничего не найдено" : "Нет заказов"}</td></tr>
                ) : (
                  shown.map((o) => {
                    const live = ACTIVE.has(o.group);
                    return (
                      <tr key={`${o.store}-${o.order_id}`}>
                        <td>
                          <div className="fbs-stack">
                            <span>{o.order_id}</span>
                            <small>{o.store} · {o.scheme || "FBS"}</small>
                          </div>
                        </td>
                        <td>{stamp(o.created)}</td>
                        <td>
                          <ul className="fbs-items">
                            {o.items.map((i, n) => (
                              <li key={`${i.sku}-${n}`}>{i.title} <b>× {money(i.amount)}</b></li>
                            ))}
                          </ul>
                        </td>
                        <td>{money(o.units)}</td>
                        <td>{money(o.price)}</td>
                        <td>
                          <div className="fbs-stack">
                            <Deadline label={translate("Принять до")} at={o.accept_until} live={live && o.group === "Новые"} />
                            <Deadline label={translate("Доставить до")} at={o.deliver_until} live={live} />
                            {!o.accept_until && !o.deliver_until && "—"}
                          </div>
                        </td>
                        <td>
                          <div className="fbs-stack">
                            <Badge tone={STATUS_TONE[o.group] ?? "neutral"}>{translate(o.group)}</Badge>
                            {o.cancel_reason && <small>{o.cancel_reason}</small>}
                          </div>
                        </td>
                        <td>{o.invoice || "—"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="fbs-pager">
            <span>{filtered.length ? formatMessage("{0}–{1} из {2}", current * PAGE + 1, Math.min(filtered.length, current * PAGE + PAGE), filtered.length) : "0"}</span>
            <Button variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>{translate("Назад")}</Button>
            <Button variant="outline" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>{translate("Вперёд")}</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
