import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LogOut, ShieldCheck } from "@/icons";
import { Badge, Button, Card, Field, Heading } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import { api, ApiError } from "./api";
import { useSession } from "./session";
import { ROUTES, pathFor, type Page } from "./routes";
import "./settings.css";

// ---------------------------------------------------------------- interface preferences
// Stored on this device and applied before the first render (this module loads with the app).
export type Prefs = { landing: Page; density: "regular" | "compact"; motion: "on" | "off" };
const PREFS_KEY = "birla.prefs";
const DEFAULT_PREFS: Prefs = { landing: "overview", density: "regular", motion: "on" };
export function readPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    return {
      landing: ROUTES.some((r) => r.page === v.landing) ? v.landing : DEFAULT_PREFS.landing,
      density: v.density === "compact" ? "compact" : "regular",
      motion: v.motion === "off" ? "off" : "on",
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
function applyPrefs(p: Prefs) {
  document.documentElement.dataset.density = p.density;
  document.documentElement.dataset.motion = p.motion;
}
function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {}
  applyPrefs(p);
}
applyPrefs(readPrefs());
if (location.pathname === "/" && !location.hash) {
  const landing = readPrefs().landing;
  if (landing !== "overview") history.replaceState(null, "", pathFor(landing) + location.search);
}

const COMPETITOR_KEY = "birla.competitors.shop";
const ROLE_LABEL: Record<string, string> = { owner: "Владелец", editor: "Редактор", analyst: "Аналитик" };

type Account = {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; created_at: string; role: string; members: number };
  workspaces: { id: string; name: string; role: string }[];
  sessions: number;
};

function Status({ value }: { value: { ok: boolean; text: string } | null }) {
  if (!value) return null;
  return (
    <span className={value.ok ? "acct-status ok" : "acct-status error"} role={value.ok ? "status" : "alert"}>
      {value.text}
    </span>
  );
}
function Section({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" className="acct-section">
      <div className="acct-section-head">
        <Heading level={2}>{title}</Heading>
        {badge}
      </div>
      {children}
    </Card>
  );
}
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ошибка");

export default function SettingsPage() {
  const session = useSession();
  const demo = session.mode === "demo";
  const [account, setAccount] = useState<Account | null>(null);
  const [loadError, setLoadError] = useState("");

  async function load() {
    try {
      setAccount(await api<Account>("/api/birla/account"));
      setLoadError("");
    } catch (e) {
      setLoadError(message(e));
    }
  }
  useEffect(() => {
    if (!demo) load();
  }, [demo]);

  return (
    <div className="ui-page acct-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>Настройки</Heading>
            <p>{demo ? "Демо-режим" : account ? `${account.user.email} · ${account.workspace.name}` : "Аккаунт"}</p>
          </div>
          {demo ? (
            <Badge tone="warning">Только просмотр</Badge>
          ) : (
            account && <Badge tone="success">{ROLE_LABEL[account.workspace.role] ?? account.workspace.role}</Badge>
          )}
        </div>
      </Card>

      {demo && (
        <Section title="Демо-режим" badge={<Badge tone="warning">Демо</Badge>}>
          <div className="acct-actions">
            <Button variant="primary" onClick={() => session.logout()}>
              Войти или зарегистрироваться
            </Button>
          </div>
        </Section>
      )}
      {loadError && <Card className="acct-section acct-status error">{loadError}</Card>}
      {account && !demo && (
        <>
          <ProfileForm account={account} onSaved={load} />
          <WorkspaceForm account={account} onSaved={load} />
          <SecurityForm account={account} onSaved={load} onLogout={() => session.logout()} />
          <TelegramSection />
        </>
      )}
      <CompetitorDefault />
      <InterfacePrefs />
    </div>
  );
}

function ProfileForm({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const [name, setName] = useState(account.user.name);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/birla/account/profile", { method: "PATCH", body: { name } });
      setStatus({ ok: true, text: "Сохранено" });
      onSaved();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title="Профиль">
      <form className="acct-form" onSubmit={submit}>
        <Field label="Имя" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
        <Field label="Email" value={account.user.email} disabled readOnly />
        <div className="acct-actions">
          <Button variant="primary" type="submit" loading={busy} disabled={!name.trim() || name === account.user.name}>
            Сохранить
          </Button>
          <Status value={status} />
        </div>
      </form>
    </Section>
  );
}

function WorkspaceForm({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const owner = account.workspace.role === "owner";
  const [name, setName] = useState(account.workspace.name);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/birla/account/workspace", { method: "PATCH", body: { name } });
      setStatus({ ok: true, text: "Сохранено" });
      onSaved();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    } finally {
      setBusy(false);
    }
  }
  async function switchTo(id: string) {
    try {
      await api("/api/workspace", { method: "POST", body: { tenant_id: id } });
      window.location.reload();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    }
  }
  return (
    <Section title="Рабочее пространство" badge={<Badge>{`Участников: ${account.workspace.members}`}</Badge>}>
      <form className="acct-form" onSubmit={submit}>
        <Field
          label="Название"
          value={name}
          maxLength={100}
          required
          disabled={!owner}
          hint={owner ? undefined : "Изменяет владелец"}
          onChange={(e) => setName(e.target.value)}
        />
        {owner && (
          <div className="acct-actions">
            <Button variant="primary" type="submit" loading={busy} disabled={!name.trim() || name === account.workspace.name}>
              Сохранить
            </Button>
            <Status value={status} />
          </div>
        )}
      </form>
      {account.workspaces.length > 1 && (
        <ul className="acct-list" aria-label="Мои пространства">
          {account.workspaces.map((w) => (
            <li key={w.id}>
              <div>
                <strong>{w.name}</strong>
                <span>{ROLE_LABEL[w.role] ?? w.role}</span>
              </div>
              {w.id === account.workspace.id ? (
                <Badge tone="success">Текущее</Badge>
              ) : (
                <Button variant="outline" onClick={() => switchTo(w.id)}>
                  Перейти
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!owner && <Status value={status} />}
    </Section>
  );
}

function SecurityForm({ account, onSaved, onLogout }: { account: Account; onSaved: () => void; onLogout: () => void }) {
  const [form, setForm] = useState({ current: "", next: "", repeat: "" });
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = form.repeat.length > 0 && form.next !== form.repeat;
  const short = form.next.length > 0 && form.next.length < 12;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ ended_sessions: number }>("/api/birla/account/password", {
        method: "POST",
        body: { current: form.current, new: form.next },
      });
      setForm({ current: "", next: "", repeat: "" });
      setStatus({ ok: true, text: `Пароль изменён · завершено сеансов: ${r.ended_sessions}` });
      onSaved();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    try {
      const r = await api<{ ended_sessions: number }>("/api/birla/account/sessions/revoke-others", { method: "POST", body: {} });
      setStatus({ ok: true, text: `Завершено сеансов: ${r.ended_sessions}` });
      onSaved();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    }
  }
  return (
    <Section title="Безопасность" badge={<Badge>{`Активных сеансов: ${account.sessions}`}</Badge>}>
      <form className="acct-form" onSubmit={submit}>
        <Field
          label="Текущий пароль"
          type="password"
          autoComplete="current-password"
          value={form.current}
          required
          onChange={(e) => setForm({ ...form, current: e.target.value })}
        />
        <Field
          label="Новый пароль"
          type="password"
          autoComplete="new-password"
          value={form.next}
          minLength={12}
          required
          hint="Минимум 12 символов"
          error={short ? "Минимум 12 символов" : undefined}
          onChange={(e) => setForm({ ...form, next: e.target.value })}
        />
        <Field
          label="Повторите пароль"
          type="password"
          autoComplete="new-password"
          value={form.repeat}
          required
          error={mismatch ? "Пароли не совпадают" : undefined}
          onChange={(e) => setForm({ ...form, repeat: e.target.value })}
        />
        <div className="acct-actions">
          <Button
            variant="primary"
            type="submit"
            loading={busy}
            disabled={!form.current || form.next.length < 12 || form.next !== form.repeat}
          >
            <ShieldCheck />
            Сменить пароль
          </Button>
          <Status value={status} />
        </div>
      </form>
      <div className="acct-actions acct-divided">
        <Button variant="outline" onClick={revoke} disabled={account.sessions < 2}>
          Выйти на других устройствах
        </Button>
        <Button variant="danger" onClick={onLogout}>
          <LogOut />
          Выйти
        </Button>
      </div>
    </Section>
  );
}

function CompetitorDefault() {
  const [shop, setShop] = useState(() => localStorage.getItem(COMPETITOR_KEY) || "");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  function save(e: FormEvent) {
    e.preventDefault();
    const value = shop.trim();
    const slug = value.match(/uzum\.uz\/(?:uz|ru)\/shop\/([\w.-]+)/i)?.[1] ?? value;
    if (slug && !/^[\w.-]{1,100}$/.test(slug)) return setStatus({ ok: false, text: "Неверный адрес магазина" });
    if (slug) localStorage.setItem(COMPETITOR_KEY, slug.toLowerCase());
    else localStorage.removeItem(COMPETITOR_KEY);
    setShop(slug.toLowerCase());
    setStatus({ ok: true, text: slug ? "Сохранено" : "Очищено" });
  }
  return (
    <Section title="Конкуренты">
      <form className="acct-form" onSubmit={save}>
        <Field
          label="Мой магазин на Uzum"
          placeholder="uzum.uz/uz/shop/… или адрес"
          value={shop}
          maxLength={200}
          onChange={(e) => setShop(e.target.value)}
        />
        <div className="acct-actions">
          <Button variant="primary" type="submit">
            Сохранить
          </Button>
          <Status value={status} />
        </div>
      </form>
    </Section>
  );
}

type TelegramState = {
  configured: boolean;
  bot: string | null;
  linked: boolean;
  chat: string | null;
  prefs: Record<TelegramPref, boolean>;
};
type TelegramPref = "orders" | "statuses" | "stock" | "sync";
const TELEGRAM_PREFS: [TelegramPref, string][] = [
  ["orders", "Новые заказы"],
  ["statuses", "Выкупы, отмены и возвраты"],
  ["stock", "Заканчивающиеся товары"],
  ["sync", "Сбои синхронизации"],
];

function TelegramSection() {
  const [state, setState] = useState<TelegramState | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    try {
      const next = await api<TelegramState>("/api/birla/telegram");
      setState(next);
      if (next.linked) setLink(null);
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    }
  }
  useEffect(() => {
    load();
  }, []);
  // While a link is open, wait for the /start in Telegram (the code lives 10 minutes).
  useEffect(() => {
    if (!link) return;
    const timer = setInterval(load, 3000);
    const stop = setTimeout(() => setLink(null), 600_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [link]);

  async function run(name: string, action: () => Promise<void>) {
    setBusy(name);
    setStatus(null);
    try {
      await action();
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    } finally {
      setBusy("");
    }
  }
  const connect = () =>
    run("link", async () => {
      const r = await api<{ url: string }>("/api/birla/telegram/link", { method: "POST", body: {} });
      setLink(r.url);
      window.open(r.url, "_blank", "noopener");
    });
  const test = () =>
    run("test", async () => {
      await api("/api/birla/telegram/test", { method: "POST", body: {} });
      setStatus({ ok: true, text: "Отправлено" });
    });
  const disconnect = () =>
    run("unlink", async () => {
      setState(await api<TelegramState>("/api/birla/telegram", { method: "DELETE" }));
    });
  const toggle = (key: TelegramPref, on: boolean) =>
    run(key, async () => {
      setState(await api<TelegramState>("/api/birla/telegram/prefs", { method: "PATCH", body: { [key]: on } }));
    });

  const badge = !state ? null : !state.configured ? (
    <Badge tone="warning">Бот не настроен</Badge>
  ) : state.linked ? (
    <Badge tone="success">Подключён</Badge>
  ) : (
    <Badge>Не подключён</Badge>
  );
  return (
    <Section title="Telegram" badge={badge}>
      {state?.linked ? (
        <>
          <p className="acct-muted">
            {state.chat}
            {state.bot ? ` · @${state.bot}` : ""}
          </p>
          <div className="acct-prefs">
            {TELEGRAM_PREFS.map(([key, label]) => (
              <div className="acct-pref" key={key}>
                <span>{label}</span>
                <Segments
                  label={label}
                  value={state.prefs[key] ? "on" : "off"}
                  items={[
                    ["on", "Вкл"],
                    ["off", "Выкл"],
                  ]}
                  onChange={(v) => toggle(key, v === "on")}
                />
              </div>
            ))}
          </div>
          <div className="acct-actions">
            <Button variant="outline" onClick={test} loading={busy === "test"}>
              Тестовое сообщение
            </Button>
            <Button variant="danger" onClick={disconnect} loading={busy === "unlink"}>
              Отключить
            </Button>
            <Status value={status} />
          </div>
        </>
      ) : state?.configured ? (
        <div className="acct-actions">
          <Button variant="primary" onClick={connect} loading={busy === "link"}>
            Подключить Telegram
          </Button>
          {link && (
            <>
              <span className="acct-status">Ожидаем подтверждение в Telegram…</span>
              <a className="acct-link" href={link} target="_blank" rel="noopener noreferrer">
                Открыть @{state.bot}
              </a>
            </>
          )}
          <Status value={status} />
        </div>
      ) : (
        <Status value={status} />
      )}
    </Section>
  );
}

function InterfacePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  function update(next: Partial<Prefs>) {
    const value = { ...prefs, ...next };
    setPrefs(value);
    savePrefs(value);
  }
  return (
    <Section title="Интерфейс" badge={<Badge>Это устройство</Badge>}>
      <div className="acct-prefs">
        <div className="acct-pref">
          <span>Стартовая страница</span>
          <Select
            label="Стартовая страница"
            value={prefs.landing}
            options={ROUTES.filter((r) => r.nav).map((r) => ({ value: r.page, label: r.title }))}
            onChange={(v) => update({ landing: v as Page })}
          />
        </div>
        <div className="acct-pref">
          <span>Плотность</span>
          <Segments
            label="Плотность"
            value={prefs.density}
            items={[
              ["regular", "Обычная"],
              ["compact", "Компактная"],
            ]}
            onChange={(v) => update({ density: v })}
          />
        </div>
        <div className="acct-pref">
          <span>Анимации</span>
          <Segments
            label="Анимации"
            value={prefs.motion}
            items={[
              ["on", "Включены"],
              ["off", "Выключены"],
            ]}
            onChange={(v) => update({ motion: v })}
          />
        </div>
      </div>
    </Section>
  );
}
