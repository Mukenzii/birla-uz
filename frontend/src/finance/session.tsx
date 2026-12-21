import { serverMessage as diagnosticText } from "./i18n";
import { dateFormatter } from "./locale";
import { PageSkeleton } from "./ui/skeleton";
import { ThemePicker } from "./theme";
import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { t as translate } from "./i18n";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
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
    if (["invite", "ref"].some(key => new URLSearchParams(location.search).has(key))) sessionStorage.removeItem(DEMO_KEY);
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

  if (phase === "loading") return <PageSkeleton shell />;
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
export function AuthScreen({ serverError, onDone }: { serverError: string; onDone: () => void }) {
  const [login, setLogin] = useState<{ nonce: string; bot_url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const done = useRef(onDone);
  done.current = onDone;

  const params = new URLSearchParams(location.search);
  const invitation = location.pathname.startsWith("/admin") ? null : params.get("invite");
  const referral = invitation || location.pathname.startsWith("/admin") ? null : params.get("ref");
  const autoStarted = useRef(false);

  function openTelegram(botUrl: string) {
    const url = new URL(botUrl);
    const params = new URLSearchParams({ domain: url.pathname.slice(1) });
    const start = url.searchParams.get("start");
    if (start) params.set("start", start);
    // Use the registered app handler in this tab; keep Birla open to poll for approval.
    window.location.href = `tg://resolve?${params}`;
  }

  async function start() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ nonce: string; bot_url: string }>("/api/auth/telegram/start", { method: "POST", body: { invite: invitation, referral } });
      setLogin(r);
      openTelegram(r.bot_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (invitation && !autoStarted.current) {
      autoStarted.current = true;
      void start();
    }
  }, [invitation]);

  // Wait for the confirmation in Telegram.
  useEffect(() => {
    if (!login) return;
    let stopped = false;
    const tick = async () => {
      try {
        const r = await api<{ status: "waiting" | "ok" | "expired" | "cancelled"; invited?: boolean }>("/api/auth/telegram/poll", {
          method: "POST",
          body: { nonce: login.nonce },
        });
        if (stopped) return;
        if (r.status === "ok") {
          if (r.invited) history.replaceState(null, "", "/team");
          else if (referral) history.replaceState(null, "", "/subscriptions");
          window.dispatchEvent(new Event("birla:access-check"));
          return done.current();
        }
        if (r.status === "waiting") return void setTimeout(tick, 2000);
        setLogin(null);
        setError(r.status === "expired" ? "Время вышло" : "Вход отменён");
      } catch (err) {
        if (stopped) return;
        setLogin(null);
        setError(err instanceof Error ? err.message : "Ошибка");
      }
    };
    const first = setTimeout(tick, 2000);
    return () => {
      stopped = true;
      clearTimeout(first);
    };
  }, [login]);

  return (
    <div className="auth-shell">
      <Card className="auth-card">
        <img className="auth-logo" src="/brand/birla-black.svg" alt="Birla" width="365" height="144" />
        <Heading level={1}>{translate("Вход")}</Heading>
        {referral && <p>{translate("Вы перешли по реферальной ссылке. Она действует при создании нового аккаунта.")}</p>}
        {login ? (
          <>
            <p className="auth-wait" role="status">
              <RefreshCw />
              {translate("Ожидаем подтверждение в Telegram")}
            </p>
            <Button variant="primary" className="primary" onClick={() => openTelegram(login.bot_url)}>
              {translate("Открыть Telegram")}
            </Button>
            <Button variant="ghost" onClick={() => setLogin(null)}>
              {translate("Отмена")}
            </Button>
          </>
        ) : (
          <Button variant="primary" className="primary" onClick={start} loading={busy}>
            {translate("Войти через Telegram")}
          </Button>
        )}
        {(error || serverError) && (
          <p className="form-error" role="alert">
            {translate(error || serverError)}
          </p>
        )}
        <ThemePicker />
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
  fbs: "FBS-заказы",
  saving: "Сохранение",
};
const count = (n: number) => new Intl.NumberFormat(getLocale()).format(n);

/** "Заказы 5 200 из 12 230 · магазин 1 из 2". Each piece is translated on its own, so the line never mixes languages. */
export function syncDetail(p: SyncProgress) {
  const amount = p.total ? formatMessage("{0} из {1}", count(p.done), count(p.total)) : p.done ? count(p.done) : "";
  const shop = p.shops > 1 && p.stage !== "saving" ? " · " + formatMessage("магазин {0} из {1}", p.shop, p.shops) : "";
  return `${translate(STAGE_LABEL[p.stage])}${amount ? " " + amount : ""}${shop}`;
}

const syncPercent = (p: SyncProgress | null | undefined) => (p ? Math.max(1, Math.min(99, Math.round(p.percent ?? 0))) : null);

/** Wide banner above the overview while Uzum data loads: a spinning sync icon, the current stage and a bar that fills up.
    Without progress yet, the bar runs as an indeterminate stripe. */
export function SyncBannerView({ progress, title, detail, note, percent, animated = true }: {
  progress?: SyncProgress | null;
  title?: string;
  detail?: string;
  note?: string;
  percent?: number;
  animated?: boolean;
}) {
  const pct = percent === undefined ? syncPercent(progress) : Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <section className={`sync-banner${animated ? "" : " is-stopped"}`} aria-label={translate("Синхронизация данных")}>
      <span className="sync-banner-icon" aria-hidden="true">
        <RefreshCw />
      </span>
      <div className="sync-banner-body">
        <div className="sync-banner-head">
          <b>{title ?? translate("Идёт синхронизация с\u00a0Uzum")}</b>
          <span className="sync-banner-pct">{pct === null ? "…" : `${pct}%`}</span>
        </div>
        <p>
          {detail ?? (progress ? syncDetail(progress) : translate("Готовим загрузку…"))}
          <span className="sync-banner-note">{note ?? translate("Цифры обновятся, когда загрузка закончится.")}</span>
        </p>
        <span
          className={`sync-banner-track${pct === null ? " is-waiting" : ""}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
          aria-label={translate("Синхронизация данных")}
        >
          <i style={pct === null ? undefined : { width: `${pct}%` }} />
        </span>
      </div>
    </section>
  );
}

/** Made-up progress that loops from 0 to 99%, for previews of the banner without a real Uzum sync. */
const DEMO_STAGES: SyncProgress["stage"][] = ["shops", "products", "orders", "expenses", "saving"];
export function useDemoSyncProgress(enabled = true): SyncProgress | null {
  const [percent, setPercent] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setPercent((p) => (p >= 99 ? 0 : p + 3)), 900);
    return () => clearInterval(id);
  }, [enabled]);
  if (percent === 0) return null;
  const step = Math.floor(percent / 20);
  return { stage: DEMO_STAGES[Math.min(DEMO_STAGES.length - 1, step)], shop: Math.min(5, step + 1), shops: 5, done: percent * 410, total: 41_000, percent, at: "" };
}

/* Local development only: open a page with ?sync-preview to see the banner with demo progress. */
const SYNC_PREVIEW = import.meta.env.DEV && new URLSearchParams(location.search).has("sync-preview");

/** A connection's first import (all history). Routine updates read only recent days and stay quiet. */
const firstLoad = (c: { last_success?: string | number | null; progress?: SyncProgress | null }) =>
  c.progress?.mode ? c.progress.mode === "full" : !c.last_success;

/** Shows the banner only while one of the workspace's connections runs its first, full import. */
export function SyncBanner() {
  const s = useSession();
  const demo = useDemoSyncProgress(SYNC_PREVIEW);
  if (SYNC_PREVIEW) return <SyncBannerView progress={demo} />;
  if (s.mode === "demo") return null;
  const running = s.connections.find((c) => c.state === "running" && firstLoad(c));
  return running ? <SyncBannerView progress={running.progress} /> : null;
}

/** `lastSuccess` tells a connection's first import (no earlier success) from a routine update before progress names it. */
export function SyncMeter({ progress, lastSuccess = null }: { progress: SyncProgress | null | undefined; lastSuccess?: string | number | null }) {
  const pct = Math.max(1, Math.min(99, Math.round(progress?.percent ?? 0)));
  // Only a connection's first load is a big, orange event; routine updates stay quiet.
  const first = firstLoad({ progress, last_success: lastSuccess });
  return (
    <span className={first ? "sync-meter" : "sync-meter quiet"} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <span className="sync-meter-head">
        <b>{translate(first ? "Первая загрузка " : "Обновление ")}{progress ? `${pct}%` : "…"}</b>
        {progress && <small>{syncDetail(progress)}</small>}
      </span>
      <span className="sync-meter-track">
        <i style={{ width: `${progress ? pct : 4}%` }} />
      </span>
    </span>
  );
}

/** Data source badge for page headings. With `banner`, the page shows SyncBanner instead, so the compact meter is left out. */
export function DataStatus({ banner = false }: { banner?: boolean } = {}) {
  const s = useSession();
  const waiting = s.connections.some((c) => c.state === "waiting");
  if (s.mode === "demo")
    return (
      <span className="demo-badge">
        <i />{translate("Демо-данные")}</span>
    );
  const running = s.connections.find((c) => c.state === "running");
  if (running && banner && firstLoad(running)) return null;
  if (running)
    return (
      <span className="live-status">
        <SyncMeter progress={running.progress} lastSuccess={running.last_success} />
      </span>
    );
  return (
    <span className="live-status">
      <Badge tone={waiting ? "warning" : s.hasData ? "info" : "neutral"}>
        {translate(waiting ? "Uzum · ожидает повтора" : s.generatedAt
            ? "Uzum · " +
              dateFormatter( {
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
            {diagnosticText(error)}
          </p>
        )}
        <Button type="submit" variant="primary" className="primary" loading={busy}>{translate("Подключить")}</Button>
      </form>
    </Card>
  );
}
