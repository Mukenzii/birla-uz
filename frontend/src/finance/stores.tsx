import { dateFormatter } from "./locale";
import { Rating } from "./ui/rating";
import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { t as translate } from "./i18n";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, KeyRound, Pencil, Power, RefreshCw, Store, Trash2 } from "@/icons";
import { api, canSyncConnection, type SyncProgress } from "./api";
import { DataStatus, SyncBanner, SyncMeter, useSession } from "./session";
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

const nf = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
function when(v: string | number | null | undefined) {
  if (v == null || v === "") return "—";
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  if (Number.isNaN(d.getTime()) || d.getFullYear() > 9999) return "—";
  return dateFormatter( {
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
          <Heading level={1}>{translate("Магазины")}</Heading>
          <DataStatus banner />
        </div>
        <SyncBanner />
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
        <Heading level={2}>{translate("Магазин на Uzum")}</Heading>
        <div className="sto-inline">
          <Badge>{translate("Публичные данные Uzum")}</Badge>
          <PublicStoreStatus state={st} />
        </div>
      </div>
      {shop && !changing ? (
        <div className="sto-public-body">
          <div className="sto-public-name">
            <Store />
            <a className="sto-link" href={shop.url} target="_blank" rel="noreferrer">
              {translate(shop.title)} <ExternalLink />
            </a>
          </div>
          <dl className="sto-stats">
            <div>
              <dt>{translate("Рейтинг")}</dt>
              <dd>{shop.rating == null ? "—" : <Rating value={shop.rating} />}</dd>
            </div>
            <div>
              <dt>{translate("Отзывы")}</dt>
              <dd>{translate(num(shop.reviews))}</dd>
            </div>
            <div>
              <dt>{translate("Заказы")}</dt>
              <dd>{translate(num(shop.orders))}</dd>
            </div>
            <div>
              <dt>{translate("Товары")}</dt>
              <dd>{translate(num(shop.total_products ?? (st.kind === "ok" ? st.data.totals.products_observed : null)))}</dd>
            </div>
            <div>
              <dt>{translate("Обновлено")}</dt>
              <dd>{translate(when(shop.observed_at))}</dd>
            </div>
          </dl>
          <Button className="outline" onClick={() => setChanging(true)}>{translate("Сменить магазин")}</Button>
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
            <Button className="outline" onClick={() => setChanging(false)}>{translate("Отмена")}</Button>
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
        <Heading level={2}>{translate("API-подключения")}</Heading>
        <span className="demo-badge">
          <i />{translate("Демо-данные")}</span>
      </div>
      <ul className="sto-list">
        {SHOPS.map((s) => (
          <li key={s} className="sto-conn">
            <div className="sto-conn-head">
              <Store />
              <strong>{translate(s)}</strong>
              <Badge tone="success">{translate("Подключено")}</Badge>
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
          <Heading level={2}>{translate("API-подключения")}</Heading>
          <Badge>{translate(num(data?.connections.length ?? 0))}</Badge>
        </div>
        {error && <p className="form-error">{translate(error)}</p>}
        {data && data.connections.length === 0 && (
          <div className="empty-state">
            <KeyRound />
            <Heading level={3}>{translate("Нет подключений")}</Heading>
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
            <Heading level={3}>{translate("Без подключения")}</Heading>
            <ul>
              {data.detached.map((s) => (
                <li key={s.id}>
                  <Store />
                  {translate(s.name)}
                  <small>{translate(num(s.products))}{translate(" товаров")}</small>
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
              aria-label={translate("Название подключения")}
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
            />
            <Button type="submit" className="primary" loading={busy === "name"}>{translate("Сохранить")}</Button>
            <Button className="outline" onClick={() => setEditing(false)}>{translate("Отмена")}</Button>
          </form>
        ) : (
          <strong>{translate(c.name)}</strong>
        )}
        {isRunning ? <SyncMeter progress={c.progress} lastSuccess={c.last_success} /> : <Badge tone={tone}>{translate(label)}</Badge>}
        <div className="sto-actions">
          {canEdit && c.enabled && !isRunning && (
            <Button
              className="outline"
              loading={busy === "sync"}
              disabled={!canSyncConnection(c)}
              title={translate(isWaiting ? formatMessage("Повторная попытка: {0}", when(c.next_sync)) : undefined)}
              onClick={() => run("sync", () => api(`/api/connections/${c.id}/sync`, { method: "POST" }))}
            >
              <RefreshCw />{translate("Синхронизировать")}</Button>
          )}
          {canEdit && !editing && (
            <Button
              className="icon-button"
              aria-label={translate("Переименовать")}
              title={translate("Переименовать")}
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
              aria-label={translate(c.enabled ? "Отключить" : "Включить")}
              title={translate(c.enabled ? "Отключить" : "Включить")}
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
            <Button className="icon-button sto-danger" aria-label={translate("Удалить")} title={translate("Удалить")} onClick={onRemove}>
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
      <dl className="sto-stats">
        <div>
          <dt>{translate("Последняя синхронизация")}</dt>
          <dd>{translate(when(c.last_success))}</dd>
        </div>
        <div>
          <dt>{translate(isWaiting ? "Повторная попытка" : "Следующая")}</dt>
          <dd>{translate(c.enabled ? when(c.next_sync) : "—")}</dd>
        </div>
        <div>
          <dt>{translate("Товары")}</dt>
          <dd>{translate(hasImported ? num(c.totals.products) : "—")}</dd>
        </div>
        <div>
          <dt>{translate("Заказы 30 дн.")}</dt>
          <dd>{translate(hasImported ? num(c.totals.orders_30) : "—")}</dd>
        </div>
        <div>
          <dt>{translate("Выручка 30 дн.")}</dt>
          <dd>{translate(hasImported ? formatMessage("{0} сум", num(c.totals.revenue_30)) : "—")}</dd>
        </div>
      </dl>
      {isWaiting ? (
        <p className="sto-notice" role="status">{translate("Uzum временно ограничил частоту запросов. Повторная попытка — ")}{translate(when(c.next_sync))}.
          {translate(hasImported ? " Показываем данные последней успешной синхронизации." : " Данные магазина ещё не загружены.")}
        </p>
      ) : c.error && (
        <p className="form-error" role="alert">
          {translate(c.error)}
        </p>
      )}
      {!isWaiting && c.job?.message && c.job.message !== c.error && (
        <p className="sto-job">
          {translate(when(c.job.started_at))} · {translate(c.job.message)}
        </p>
      )}
      {c.stores.length > 0 && (
        <div className="table-scroll sto-shops">
          <table>
            <thead>
              <tr>
                <th>{translate("Магазин")}</th>
                <th>ID</th>
                <th>{translate("Товары")}</th>
                <th>{translate("Заказы 30 дн.")}</th>
                <th>{translate("Шт. 30 дн.")}</th>
                <th>{translate("Выручка 30 дн.")}</th>
              </tr>
            </thead>
            <tbody>
              {c.stores.map((s) => (
                <tr key={s.id}>
                  <td>{translate(s.name)}</td>
                  <td className="mono">{translate(s.id)}</td>
                  <td>{translate(num(s.products))}</td>
                  <td>{translate(num(s.orders_30))}</td>
                  <td>{translate(num(s.units_30))}</td>
                  <td>{translate(num(s.revenue_30))}</td>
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
        <Heading level={2}>{translate("Подключить API-ключ")}</Heading>
        <Badge>{translate("Точные продажи и выплаты")}</Badge>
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
          <Field label={translate("Название")} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
          <Field
            label={translate("API-ключ продавца Uzum")}
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            required
            minLength={16}
            autoComplete="off"
          />
          <Button type="submit" className="primary" loading={busy}>
            <KeyRound />{translate("Подключить")}</Button>
          {error && (
            <p className="form-error" role="alert">
              {translate(error)}
            </p>
          )}
        </form>
      ) : (
        <Badge>{translate("Только владелец")}</Badge>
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
    <Modal open onClose={onClose} title={translate(formatMessage("Удалить «{0}»", conn.name))} className="sto-modal">
      <div className="ui-segments tabs sto-purge" role="radiogroup" aria-label={translate("Данные")}>
        <Button className={!purge ? "active" : ""} aria-pressed={!purge} onClick={() => setPurge(false)}>{translate("Сохранить данные")}</Button>
        <Button className={purge ? "active" : ""} aria-pressed={purge} onClick={() => setPurge(true)}>{translate("Удалить данные")}</Button>
      </div>
      <dl className="sto-stats">
        <div>
          <dt>{translate("Магазины")}</dt>
          <dd>{translate(num(conn.stores.length))}</dd>
        </div>
        <div>
          <dt>{translate("Товары")}</dt>
          <dd>{translate(num(conn.totals.products))}</dd>
        </div>
        <div>
          <dt>{translate("Заказы 30 дн.")}</dt>
          <dd>{translate(num(conn.totals.orders_30))}</dd>
        </div>
      </dl>
      {purge && (
        <Field
          label={translate(formatMessage("Введите «{0}»", conn.name))}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
        />
      )}
      {error && (
        <p className="form-error" role="alert">
          {translate(error)}
        </p>
      )}
      <div className="modal-actions">
        <Button className="outline" onClick={onClose}>{translate("Отмена")}</Button>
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
          {translate(purge ? "Удалить с данными" : "Удалить подключение")}
        </Button>
      </div>
    </Modal>
  );
}
