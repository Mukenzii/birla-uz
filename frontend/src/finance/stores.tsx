import { useCallback, useEffect, useState } from "react";
import { ExternalLink, KeyRound, Pencil, Power, RefreshCw, Store, Trash2 } from "@/icons";
import { api, canSyncConnection, type SyncProgress } from "./api";
import { DataStatus, SyncMeter, useSession } from "./session";
import { SHOPS } from "./data";
import { PublicStoreStatus, StorePicker, usePublicStore } from "./public-store";
import { Modal } from "./ui/dialog";
import { Badge, Button, Card, Field, Heading, Input } from "./ui/primitives";
import "./stores.css";

type ShopStat = { id: string; name: string; products: number; orders_30: number; units_30: number; revenue_30: number };
type Job = { state: string; started_at: string | number | null; finished_at: string | number | null; message: string | null } | null;
type Conn = {
  id: string;
  name: string;
  state: string;
  last_success: string | number | null;
  error: string | null;
  enabled: boolean;
  progress?: SyncProgress | null;
  next_sync: string | number | null;
  retry_until?: number;
  stores: ShopStat[];
  job: Job;
  totals: { products: number; orders_30: number; units_30: number; revenue_30: number };
};
type StoresData = { connections: Conn[]; detached: { id: string; name: string; products: number }[]; role: string };

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
function when(v: string | number | null | undefined) {
  if (v == null || v === "") return "—";
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  if (Number.isNaN(d.getTime()) || d.getFullYear() > 9999) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Tashkent",
  }).format(d);
}
const STATE: Record<string, [string, "success" | "warning" | "danger" | "neutral"]> = {
  ready: ["Подключено", "success"],
  running: ["Синхронизация…", "warning"],
  error: ["Ошибка", "danger"],
  waiting: ["Ожидание повторной попытки", "warning"],
  disabled: ["Отключено", "neutral"],
  pending: ["Ожидает", "neutral"],
};

export default function StoresPage() {
  const session = useSession();
  const live = session.mode === "live";
  return (
    <div className="ui-page sto-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <Heading level={1}>Магазины</Heading>
          <DataStatus />
        </div>
      </Card>
      <PublicStoreCard />
      {live ? <Connections /> : <DemoConnections />}
    </div>
  );
}

function PublicStoreCard() {
  const pub = usePublicStore();
  const [changing, setChanging] = useState(false);
  const st = pub.state;
  const shop = st.kind === "ok" ? st.data.shop : null;
  return (
    <Card as="section" className="sto-public">
      <div className="sto-section-head">
        <Heading level={2}>Магазин на Uzum</Heading>
        <div className="sto-inline">
          <Badge>Публичные данные Uzum</Badge>
          <PublicStoreStatus state={st} />
        </div>
      </div>
      {shop && !changing ? (
        <div className="sto-public-body">
          <div className="sto-public-name">
            <Store />
            <a className="sto-link" href={shop.url} target="_blank" rel="noreferrer">
              {shop.title} <ExternalLink />
            </a>
          </div>
          <dl className="sto-stats">
            <div>
              <dt>Рейтинг</dt>
              <dd>{shop.rating == null ? "—" : `★ ${shop.rating}`}</dd>
            </div>
            <div>
              <dt>Отзывы</dt>
              <dd>{num(shop.reviews)}</dd>
            </div>
            <div>
              <dt>Заказы</dt>
              <dd>{num(shop.orders)}</dd>
            </div>
            <div>
              <dt>Товары</dt>
              <dd>{num(shop.total_products ?? (st.kind === "ok" ? st.data.totals.products_observed : null))}</dd>
            </div>
            <div>
              <dt>Обновлено</dt>
              <dd>{when(shop.observed_at)}</dd>
            </div>
          </dl>
          <Button className="outline" onClick={() => setChanging(true)}>
            Сменить магазин
          </Button>
        </div>
      ) : (
        <div className="sto-public-pick">
          <StorePicker
            initial={pub.slug}
            onPick={async (v) => {
              await pub.setSlug(v);
              setChanging(false);
            }}
          />
          {changing && (
            <Button className="outline" onClick={() => setChanging(false)}>
              Отмена
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function DemoConnections() {
  return (
    <Card as="section" className="sto-conns">
      <div className="sto-section-head">
        <Heading level={2}>API-подключения</Heading>
        <span className="demo-badge">
          <i />
          Демо-данные
        </span>
      </div>
      <ul className="sto-list">
        {SHOPS.map((s) => (
          <li key={s} className="sto-conn">
            <div className="sto-conn-head">
              <Store />
              <strong>{s}</strong>
              <Badge tone="success">Подключено</Badge>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Connections() {
  const session = useSession();
  const [data, setData] = useState<StoresData | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<Conn | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await api<StoresData>("/api/birla/catalog/stores"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const running = !!data?.connections.some((c) => c.state === "running");
  const waiting = !!data?.connections.some((c) => c.state === "waiting");
  useEffect(() => {
    if (!running && !waiting) return;
    const id = window.setInterval(load, running ? 2000 : 15000);
    return () => window.clearInterval(id);
  }, [running, waiting, load]);
  const after = async () => {
    await load();
    session.reload();
  };
  const role = data?.role ?? session.user?.role ?? "";
  const canEdit = role === "owner" || role === "editor";
  const isOwner = role === "owner";
  return (
    <>
      <Card as="section" className="sto-conns">
        <div className="sto-section-head">
          <Heading level={2}>API-подключения</Heading>
          <Badge>{num(data?.connections.length ?? 0)}</Badge>
        </div>
        {error && <p className="form-error">{error}</p>}
        {data && data.connections.length === 0 && (
          <div className="empty-state">
            <KeyRound />
            <Heading level={3}>Нет подключений</Heading>
          </div>
        )}
        <ul className="sto-list">
          {data?.connections.map((c) => (
            <ConnectionRow
              key={c.id}
              conn={c}
              canEdit={canEdit}
              isOwner={isOwner}
              onChanged={after}
              onRemove={() => setRemoving(c)}
              onError={setError}
            />
          ))}
        </ul>
        {data && data.detached.length > 0 && (
          <div className="sto-detached">
            <Heading level={3}>Без подключения</Heading>
            <ul>
              {data.detached.map((s) => (
                <li key={s.id}>
                  <Store />
                  {s.name}
                  <small>{num(s.products)} товаров</small>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <AddConnection isOwner={isOwner} onAdded={after} />
      {removing && (
        <RemoveDialog
          conn={removing}
          onClose={() => setRemoving(null)}
          onDone={async () => {
            setRemoving(null);
            await after();
          }}
        />
      )}
    </>
  );
}

function ConnectionRow({
  conn: c,
  canEdit,
  isOwner,
  onChanged,
  onRemove,
  onError,
}: {
  conn: Conn;
  canEdit: boolean;
  isOwner: boolean;
  onChanged: () => Promise<void>;
  onRemove: () => void;
  onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [busy, setBusy] = useState<"" | "sync" | "power" | "name">("");
  const [label, tone] = STATE[c.state] ?? [c.state, "neutral"];
  const run = async (kind: "sync" | "power" | "name", fn: () => Promise<unknown>) => {
    setBusy(kind);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy("");
    }
  };
  const isRunning = c.state === "running";
  const isWaiting = c.state === "waiting";
  const hasImported = !!c.last_success;
  return (
    <li className="sto-conn">
      <div className="sto-conn-head">
        <Store />
        {editing ? (
          <form
            className="sto-rename"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              run("name", () => api(`/api/birla/catalog/connections/${c.id}`, { method: "PATCH", body: { name: name.trim() } })).then(
                () => setEditing(false),
              );
            }}
          >
            <Input
              autoFocus
              aria-label="Название подключения"
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
            />
            <Button type="submit" className="primary" loading={busy === "name"}>
              Сохранить
            </Button>
            <Button className="outline" onClick={() => setEditing(false)}>
              Отмена
            </Button>
          </form>
        ) : (
          <strong>{c.name}</strong>
        )}
        {isRunning ? <SyncMeter progress={c.progress} /> : <Badge tone={tone}>{label}</Badge>}
        <div className="sto-actions">
          {canEdit && c.enabled && !isRunning && (
            <Button
              className="outline"
              loading={busy === "sync"}
              disabled={!canSyncConnection(c)}
              title={isWaiting ? `Повторная попытка: ${when(c.next_sync)}` : undefined}
              onClick={() => run("sync", () => api(`/api/connections/${c.id}/sync`, { method: "POST" }))}
            >
              <RefreshCw />
              Синхронизировать
            </Button>
          )}
          {canEdit && !editing && (
            <Button
              className="icon-button"
              aria-label="Переименовать"
              title="Переименовать"
              onClick={() => {
                setName(c.name);
                setEditing(true);
              }}
            >
              <Pencil />
            </Button>
          )}
          {canEdit && !isRunning && (
            <Button
              className="icon-button"
              aria-label={c.enabled ? "Отключить" : "Включить"}
              title={c.enabled ? "Отключить" : "Включить"}
              loading={busy === "power"}
              onClick={() =>
                run("power", () =>
                  api(`/api/birla/catalog/connections/${c.id}`, { method: "PATCH", body: { enabled: !c.enabled } }),
                )
              }
            >
              <Power />
            </Button>
          )}
          {isOwner && !isRunning && (
            <Button className="icon-button sto-danger" aria-label="Удалить" title="Удалить" onClick={onRemove}>
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
      <dl className="sto-stats">
        <div>
          <dt>Последняя синхронизация</dt>
          <dd>{when(c.last_success)}</dd>
        </div>
        <div>
          <dt>{isWaiting ? "Повторная попытка" : "Следующая"}</dt>
          <dd>{c.enabled ? when(c.next_sync) : "—"}</dd>
        </div>
        <div>
          <dt>Товары</dt>
          <dd>{hasImported ? num(c.totals.products) : "—"}</dd>
        </div>
        <div>
          <dt>Заказы 30 дн.</dt>
          <dd>{hasImported ? num(c.totals.orders_30) : "—"}</dd>
        </div>
        <div>
          <dt>Выручка 30 дн.</dt>
          <dd>{hasImported ? `${num(c.totals.revenue_30)} сум` : "—"}</dd>
        </div>
      </dl>
      {isWaiting ? (
        <p className="sto-notice" role="status">
          Uzum временно ограничил частоту запросов. Повторная попытка — {when(c.next_sync)}.
          {hasImported ? " Показываем данные последней успешной синхронизации." : " Данные магазина ещё не загружены."}
        </p>
      ) : c.error && (
        <p className="form-error" role="alert">
          {c.error}
        </p>
      )}
      {!isWaiting && c.job?.message && c.job.message !== c.error && (
        <p className="sto-job">
          {when(c.job.started_at)} · {c.job.message}
        </p>
      )}
      {c.stores.length > 0 && (
        <div className="table-scroll sto-shops">
          <table>
            <thead>
              <tr>
                <th>Магазин</th>
                <th>ID</th>
                <th>Товары</th>
                <th>Заказы 30 дн.</th>
                <th>Шт. 30 дн.</th>
                <th>Выручка 30 дн.</th>
              </tr>
            </thead>
            <tbody>
              {c.stores.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td className="mono">{s.id}</td>
                  <td>{num(s.products)}</td>
                  <td>{num(s.orders_30)}</td>
                  <td>{num(s.units_30)}</td>
                  <td>{num(s.revenue_30)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

function AddConnection({ isOwner, onAdded }: { isOwner: boolean; onAdded: () => Promise<void> }) {
  const [name, setName] = useState("Uzum");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Card as="section" className="sto-add">
      <div className="sto-section-head">
        <Heading level={2}>Подключить API-ключ</Heading>
        <Badge>Точные продажи и выплаты</Badge>
      </div>
      {isOwner ? (
        <form
          className="sto-add-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              await api("/api/connections", { method: "POST", body: { name: name.trim(), api_key: key.trim() } });
              setKey("");
              await onAdded();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Ошибка");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Название" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
          <Field
            label="API-ключ продавца Uzum"
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            required
            minLength={16}
            autoComplete="off"
          />
          <Button type="submit" className="primary" loading={busy}>
            <KeyRound />
            Подключить
          </Button>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </form>
      ) : (
        <Badge>Только владелец</Badge>
      )}
    </Card>
  );
}

function RemoveDialog({ conn, onClose, onDone }: { conn: Conn; onClose: () => void; onDone: () => Promise<void> }) {
  const [purge, setPurge] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ok = !purge || confirm === conn.name;
  return (
    <Modal open onClose={onClose} title={`Удалить «${conn.name}»`} className="sto-modal">
      <div className="ui-segments tabs sto-purge" role="radiogroup" aria-label="Данные">
        <Button className={!purge ? "active" : ""} aria-pressed={!purge} onClick={() => setPurge(false)}>
          Сохранить данные
        </Button>
        <Button className={purge ? "active" : ""} aria-pressed={purge} onClick={() => setPurge(true)}>
          Удалить данные
        </Button>
      </div>
      <dl className="sto-stats">
        <div>
          <dt>Магазины</dt>
          <dd>{num(conn.stores.length)}</dd>
        </div>
        <div>
          <dt>Товары</dt>
          <dd>{num(conn.totals.products)}</dd>
        </div>
        <div>
          <dt>Заказы 30 дн.</dt>
          <dd>{num(conn.totals.orders_30)}</dd>
        </div>
      </dl>
      {purge && (
        <Field
          label={`Введите «${conn.name}»`}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
        />
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <Button className="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button
          variant="danger"
          className="sto-danger-button"
          disabled={!ok}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const q = purge ? `?purge=true&confirm=${encodeURIComponent(confirm)}` : "";
              await api(`/api/birla/catalog/connections/${conn.id}${q}`, { method: "DELETE" });
              await onDone();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Ошибка");
              setBusy(false);
            }
          }}
        >
          <Trash2 />
          {purge ? "Удалить с данными" : "Удалить подключение"}
        </Button>
      </div>
    </Modal>
  );
}
