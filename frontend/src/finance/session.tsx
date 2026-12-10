import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { t as translate } from "./i18n";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { PlugZap, RefreshCw, Store } from "@/icons";
import { Button, Card, Field, Heading, Badge } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { api, ApiError, canSyncConnection, type Connection, type SyncProgress } from "./api";
import { applyFinance, type FinanceData } from "./data";
import { applyBuyouts, type BuyoutsData } from "./buyouts-data";
import "./session.css";

type Overview = {
  today: string;
  generated_at: string;
  has_data: boolean;
  connections: Connection[];
  stores: { id: string; name: string }[];
  user: { name: string; email: string; workspace: string; role: string };
  finance: Omit<FinanceData, "today">;
  buyouts: BuyoutsData;
};
export type Session = {
  mode: "demo" | "live";
  user: Overview["user"] | null;
  connections: Connection[];
  hasData: boolean;
  generatedAt: string | null;
  syncing: boolean;
  reload: () => Promise<void>;
  syncAll: () => Promise<void>;
  logout: () => Promise<void>;
};
const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext)!;
const DEMO_KEY = "birla.mode";

export function SessionRoot({
  children,
}: {
  children: (version: number) => ReactNode;
}) {
  const [phase, setPhase] = useState<"loading" | "auth" | "ready">("loading");
  const [error, setError] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [mode, setMode] = useState<"demo" | "live">("live");
  const [version, setVersion] = useState(0);
  const [connections, setConnections] = useState<Connection[]>([]);

  const load = useCallback(async () => {
    if (sessionStorage.getItem(DEMO_KEY) === "demo") {
      applyFinance("demo");
      applyBuyouts();
      setMode("demo");
      setOverview(null);
      setConnections([]);
      setPhase("ready");
      setVersion((v) => v + 1);
      return;
    }
    try {
      const d = await api<Overview>("/api/birla/overview");
      applyFinance("live", { ...d.finance, today: d.today });
      applyBuyouts(d.buyouts);
      setMode("live");
      setOverview(d);
      setConnections(d.connections);
      setError("");
      setPhase("ready");
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof ApiError && e.status !== 401 ? e.message : "");
      setPhase("auth");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const syncing = connections.some((c) => c.state === "running");
  const waiting = connections.some((c) => c.state === "waiting");
  useEffect(() => {
    if (mode !== "live" || (!syncing && !waiting)) return;
    const timer = setInterval(async () => {
      try {
        const next = await api<Connection[]>("/api/connections");
        setConnections(next);
        if (!next.some((c) => c.state === "running" || c.state === "waiting")) load();
      } catch {}
    }, syncing ? 2000 : 15000);
    return () => clearInterval(timer);
  }, [mode, syncing, waiting, load]);

  const session: Session = {
    mode,
    user: overview?.user ?? null,
    connections,
    hasData: mode === "demo" || !!overview?.has_data,
    generatedAt: overview?.generated_at ?? null,
    syncing,
    reload: load,
    syncAll: async () => {
      for (const c of connections)
        if (canSyncConnection(c))
          await api(`/api/connections/${c.id}/sync`, { method: "POST" }).catch(
            () => {},
          );
      setConnections(await api<Connection[]>("/api/connections"));
    },
    logout: async () => {
      if (mode === "demo") sessionStorage.removeItem(DEMO_KEY);
      else await api("/api/auth/logout", { method: "POST", body: {} }).catch(() => {});
      setOverview(null);
      setPhase("auth");
    },
  };

  if (phase === "loading")
    return (
      <div className="auth-shell">
        <Card className="auth-card" aria-busy="true">
          <span className="ui-spinner" aria-hidden="true" />{translate("Загрузка…")}</Card>
      </div>
    );
  if (phase === "auth")
    return (
      <AuthScreen serverError={error} onDone={load} />
    );
  return (
    <SessionContext.Provider value={session}>
      {translate(children(version))}
    </SessionContext.Provider>
  );
}

/* The demo-mode button is hidden until the demo is ready. */
function AuthScreen({ serverError, onDone }: { serverError: string; onDone: () => void }) {
  const [tab, setTab] = useState<"login" | "register">(() =>
    new URLSearchParams(location.search).has("signup") ? "register" : "login",
  );
  const [form, setForm] = useState({ email: "", password: "", name: "", company: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(tab === "login" ? "/api/auth/login" : "/api/auth/register", {
        method: "POST",
        body:
          tab === "login"
            ? { email: form.email, password: form.password }
            : {
                email: form.email,
                password: form.password,
                name: form.name || "Владелец",
                company: form.company || "Мой бизнес",
              },
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-shell">
      <Card className="auth-card">
        <img
          className="auth-logo"
          src="/brand/birla-black.svg"
          alt="Birla"
          width="365"
          height="144"
        />
        <Heading level={1}>{translate(tab === "login" ? "Вход" : "Регистрация")}</Heading>
        <Segments<"login" | "register">
          label={translate("Вход или регистрация")}
          value={tab}
          items={[
            ["login", "Вход"],
            ["register", "Регистрация"],
          ]}
          onChange={(v) => {
            setTab(v);
            setError("");
          }}
        />
        <form className="auth-form" onSubmit={submit}>
          {tab === "register" && (
            <>
              <Field label={translate("Имя")} value={form.name} onChange={set("name")} autoComplete="name" maxLength={100} />
              <Field label={translate("Компания")} value={form.company} onChange={set("company")} autoComplete="organization" maxLength={100} />
            </>
          )}
          <Field label="Email" type="email" required value={form.email} onChange={set("email")} autoComplete="email" />
          <Field
            label={translate("Пароль")}
            type="password"
            required
            minLength={12}
            maxLength={128}
            value={form.password}
            onChange={set("password")}
            autoComplete={tab === "login" ? "current-password" : "new-password"}
            hint="Минимум 12 символов"
          />
          {(error || serverError) && (
            <p className="form-error" role="alert">
              {translate(error || serverError)}
            </p>
          )}
          <Button type="submit" variant="primary" className="primary" loading={busy}>
            {translate(tab === "login" ? "Войти" : "Создать аккаунт")}
          </Button>
        </form>
      </Card>
    </div>
  );
}

const stateLabel = (c: Connection) =>
  c.state === "waiting"
    ? "Ожидание повторной попытки"
    : c.state === "running"
    ? "Синхронизация…"
    : c.state === "ready"
      ? "Подключено"
      : c.state === "error"
        ? c.error || "Ошибка"
        : "Ожидает";

const STAGE_LABEL: Record<SyncProgress["stage"], string> = {
  shops: "Магазины",
  products: "Товары",
  orders: "Заказы",
  expenses: "Расходы",
  saving: "Сохранение",
};
const count = (n: number) => new Intl.NumberFormat(getLocale()).format(n);

/** "Заказы 5 200 из 12 230 · магазин 1 из 2" */
export function syncDetail(p: SyncProgress) {
  const amount = p.total ? formatMessage("{0} из {1}", count(p.done), count(p.total)) : p.done ? count(p.done) : "";
  const shop = p.shops > 1 && p.stage !== "saving" ? formatMessage(" · магазин {0} из {1}", p.shop, p.shops) : "";
  return `${STAGE_LABEL[p.stage]}${amount ? " " + amount : ""}${shop}`;
}

export function SyncMeter({ progress }: { progress: SyncProgress | null | undefined }) {
  const pct = Math.max(1, Math.min(99, Math.round(progress?.percent ?? 0)));
  return (
    <span className="sync-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <span className="sync-meter-head">
        <b>{translate("Синхронизация ")}{translate(progress ? `${pct}%` : "…")}</b>
        {progress && <small>{translate(syncDetail(progress))}</small>}
      </span>
      <span className="sync-meter-track">
        <i style={{ width: `${progress ? pct : 4}%` }} />
      </span>
    </span>
  );
}

export function DataStatus() {
  const s = useSession();
  const waiting = s.connections.some((c) => c.state === "waiting");
  if (s.mode === "demo")
    return (
      <span className="demo-badge">
        <i />{translate("Демо-данные")}</span>
    );
  const running = s.connections.find((c) => c.state === "running");
  if (running)
    return (
      <span className="live-status">
        <SyncMeter progress={running.progress} />
      </span>
    );
  return (
    <span className="live-status">
      <Badge tone={waiting ? "warning" : s.hasData ? "info" : "neutral"}>
        {translate(waiting ? "Uzum · ожидает повтора" : s.generatedAt
            ? "Uzum · " +
              new Intl.DateTimeFormat(getLocale(), {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Asia/Tashkent",
              }).format(new Date(s.generatedAt))
            : "Uzum")}
      </Badge>
      {s.connections.length > 0 && (
        <Button
          className="icon-button"
          aria-label={translate("Синхронизировать")}
          title={translate("Синхронизировать")}
          disabled={s.syncing || !s.connections.some(canSyncConnection)}
          onClick={() => s.syncAll()}
        >
          <RefreshCw />
        </Button>
      )}
    </span>
  );
}

export function ConnectPanel() {
  const s = useSession();
  const [name, setName] = useState("Uzum");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/connections", { method: "POST", body: { name, api_key: key } });
      setKey("");
      await s.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="connect-panel">
      <div className="empty-state">
        <PlugZap />
        <Heading level={3}>
          {translate(s.connections.length ? "Нет данных магазина" : "Подключите магазин Uzum")}
        </Heading>
      </div>
      {s.connections.length > 0 && (
        <ul className="connection-list">
          {s.connections.map((c) => (
            <li key={c.id}>
              <Store />
              <strong>{translate(c.name)}</strong>
              <Badge
                tone={
                  c.state === "error"
                    ? "danger"
                    : c.state === "running" || c.state === "waiting"
                      ? "warning"
                      : c.state === "ready"
                        ? "success"
                        : "neutral"
                }
              >
                {translate(stateLabel(c))}
              </Badge>
              {c.state !== "running" && c.state !== "disabled" && (
                <Button
                  className="outline"
                  disabled={!canSyncConnection(c)}
                  onClick={async () => {
                    await api(`/api/connections/${c.id}/sync`, { method: "POST" }).catch(
                      (err) => setError(err.message),
                    );
                    s.reload();
                  }}
                >
                  <RefreshCw />{translate("Повторить")}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="connect-form" onSubmit={connect}>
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
        {error && (
          <p className="form-error" role="alert">
            {translate(error)}
          </p>
        )}
        <Button type="submit" variant="primary" className="primary" loading={busy}>{translate("Подключить")}</Button>
      </form>
    </Card>
  );
}
