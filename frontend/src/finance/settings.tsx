import { ThemePicker } from "./theme";
import { formatMessage } from "./i18n";
import { t as translate } from "./i18n";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LogOut } from "@/icons";
import { Badge, Button, Card, Field, Heading } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import { CustomCheckbox } from "./ui/controls";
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
  user: { id: string; email: string; name: string; phone: string | null };
  workspace: { id: string; name: string; created_at: string; role: string; members: number };
  workspaces: { id: string; name: string; role: string }[];
  sessions: number;
};

function Status({ value }: { value: { ok: boolean; text: string } | null }) {
  if (!value) return null;
  return (
    <span className={value.ok ? "acct-status ok" : "acct-status error"} role={value.ok ? "status" : "alert"}>
      {translate(value.text)}
    </span>
  );
}
function Section({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" className="acct-section">
      <div className="acct-section-head">
        <Heading level={2}>{translate(title)}</Heading>
        {translate(badge)}
      </div>
      {translate(children)}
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
            <Heading level={1}>{translate("Настройки")}</Heading>
            <p>{translate(demo ? "Демо-режим" : account ? `${account.user.phone ?? account.user.email} · ${account.workspace.name}` : "Аккаунт")}</p>
          </div>
          {demo ? (
            <Badge tone="warning">{translate("Только просмотр")}</Badge>
          ) : (
            account && <Badge tone="success">{translate(ROLE_LABEL[account.workspace.role] ?? account.workspace.role)}</Badge>
          )}
        </div>
      </Card>

      {demo && (
        <Section title={translate("Демо-режим")} badge={<Badge tone="warning">{translate("Демо")}</Badge>}>
          <div className="acct-actions">
            <Button variant="primary" onClick={() => session.logout()}>{translate("Войти или зарегистрироваться")}</Button>
          </div>
        </Section>
      )}
      {loadError && <Card className="acct-section acct-status error">{translate(loadError)}</Card>}
      {account && !demo && (
        <>
          <ProfileForm account={account} onSaved={load} />
          <WorkspaceForm account={account} onSaved={load} />
          <TelegramSection onLogout={() => session.logout()} />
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
    <Section title={translate("Профиль")}>
      <form className="acct-form" onSubmit={submit}>
        <Field label={translate("Имя")} value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
        <Field label={translate("Телефон")} value={account.user.phone ?? "—"} disabled readOnly />
        <div className="acct-actions">
          <Button variant="primary" type="submit" loading={busy} disabled={!name.trim() || name === account.user.name}>{translate("Сохранить")}</Button>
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
    <Section title={translate("Рабочее пространство")} badge={<Badge>{translate(formatMessage("Участников: {0}", account.workspace.members))}</Badge>}>
      <form className="acct-form" onSubmit={submit}>
        <Field
          label={translate("Название")}
          value={name}
          maxLength={100}
          required
          disabled={!owner}
          hint={owner ? undefined : "Изменяет владелец"}
          onChange={(e) => setName(e.target.value)}
        />
        {owner && (
          <div className="acct-actions">
            <Button variant="primary" type="submit" loading={busy} disabled={!name.trim() || name === account.workspace.name}>{translate("Сохранить")}</Button>
            <Status value={status} />
          </div>
        )}
      </form>
      {account.workspaces.length > 1 && (
        <ul className="acct-list" aria-label={translate("Мои пространства")}>
          {account.workspaces.map((w) => (
            <li key={w.id}>
              <div>
                <strong>{translate(w.name)}</strong>
                <span>{translate(ROLE_LABEL[w.role] ?? w.role)}</span>
              </div>
              {w.id === account.workspace.id ? (
                <Badge tone="success">{translate("Текущее")}</Badge>
              ) : (
                <Button variant="outline" onClick={() => switchTo(w.id)}>{translate("Перейти")}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!owner && <Status value={status} />}
    </Section>
  );
}

type SessionRow = { id: string; created: number | null; agent: string; current: boolean };
const sessionTime = (t: number | null) =>
  t ? new Date(t * 1000).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

function SessionsList({ onLogout }: { onLogout: () => void }) {
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const load = () =>
    api<{ sessions: SessionRow[] }>("/api/birla/account/sessions")
      .then((r) => setRows(r.sessions))
      .catch((e) => setStatus({ ok: false, text: message(e) }));
  useEffect(() => {
    load();
  }, []);
  async function end(id: string) {
    setBusy(id);
    try {
      await api(`/api/birla/account/sessions/${id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    } finally {
      setBusy("");
    }
  }
  async function endOthers() {
    setBusy("others");
    try {
      const r = await api<{ ended_sessions: number }>("/api/birla/account/sessions/revoke-others", { method: "POST", body: {} });
      setStatus({ ok: true, text: formatMessage("Завершено сеансов: {0}", r.ended_sessions) });
      await load();
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    } finally {
      setBusy("");
    }
  }
  const others = rows?.filter((r) => !r.current).length ?? 0;
  return (
    <div className="acct-sessions acct-divided">
      <Heading level={3}>{translate("Сеансы")}</Heading>
      {rows && (
        <ul className="acct-session-list">
          {rows.map((r) => (
            <li key={r.id}>
              <span>
                <b>{translate(r.agent)}</b>
                <small>{sessionTime(r.created)}</small>
              </span>
              {r.current ? (
                <Badge tone="success">{translate("Этот сеанс")}</Badge>
              ) : (
                <Button variant="outline" size="sm" onClick={() => end(r.id)} loading={busy === r.id}>
                  {translate("Завершить")}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="acct-actions">
        <Button variant="outline" onClick={endOthers} disabled={!others} loading={busy === "others"}>
          {translate("Завершить другие")}</Button>
        <Button variant="danger" onClick={onLogout}>
          <LogOut />
          {translate("Выйти")}</Button>
        <Status value={status} />
      </div>
    </div>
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
    <Section title={translate("Конкуренты")}>
      <form className="acct-form" onSubmit={save}>
        <Field
          label={translate("Мой магазин на Uzum")}
          placeholder={translate("uzum.uz/uz/shop/… или адрес")}
          value={shop}
          maxLength={200}
          onChange={(e) => setShop(e.target.value)}
        />
        <div className="acct-actions">
          <Button variant="primary" type="submit">{translate("Сохранить")}</Button>
          <Status value={status} />
        </div>
      </form>
    </Section>
  );
}

type TelegramChat = { id: string; name: string | null; linked_at: string | null; prefs: Record<string, boolean>; quiet: boolean };
type TelegramState = {
  configured: boolean;
  bot: string | null;
  linked: boolean;
  chats: TelegramChat[];
  quiet_label: string;
  kinds: { key: string; group: string; label: string }[];
  groups: { key: string; label: string }[];
};

// One login may be shared: every person connects their own Telegram and keeps their own switches.
function TelegramSection({ onLogout }: { onLogout: () => void }) {
  const [state, setState] = useState<TelegramState | null>(null);
  const [link, setLink] = useState<{ url: string; before: number } | null>(null);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    try {
      const next = await api<TelegramState>("/api/birla/telegram");
      setState(next);
      setLink((l) => (l && next.chats.length > l.before ? null : l));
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
      setLink({ url: r.url, before: state?.chats.length ?? 0 });
      window.open(r.url, "_blank", "noopener");
    });
  const chatQuery = (id: string) => `?chat=${encodeURIComponent(id)}`;
  const test = (id: string) =>
    run("test:" + id, async () => {
      await api("/api/birla/telegram/test" + chatQuery(id), { method: "POST", body: {} });
      setStatus({ ok: true, text: "Отправлено" });
    });
  const disconnect = (id: string) =>
    run("unlink:" + id, async () => {
      setState(await api<TelegramState>("/api/birla/telegram" + chatQuery(id), { method: "DELETE" }));
    });
  async function save(id: string, body: Record<string, boolean>) {
    if (!state) return;
    const before = state;
    const { quiet, ...prefs } = body;
    setState({
      ...state,
      chats: state.chats.map((c) => (c.id === id ? { ...c, prefs: { ...c.prefs, ...prefs }, quiet: quiet ?? c.quiet } : c)),
    });
    setStatus(null);
    try {
      setState(await api<TelegramState>("/api/birla/telegram/prefs" + chatQuery(id), { method: "PATCH", body }));
    } catch (e) {
      setState(before);
      setStatus({ ok: false, text: message(e) });
    }
  }

  const badge = !state ? null : !state.configured ? (
    <Badge tone="warning">{translate("Бот не настроен")}</Badge>
  ) : state.linked ? (
    <Badge tone="success">{state.chats.length > 1 ? formatMessage("Подключено: {0}", state.chats.length) : translate("Подключён")}</Badge>
  ) : (
    <Badge>{translate("Не подключён")}</Badge>
  );
  return (
    <Section title="Telegram" badge={badge}>
      {state?.chats.map((chat) => (
        <div className="acct-tg-chat" key={chat.id}>
          <p className="acct-tg-name">
            {chat.name}
            {state.bot ? <span className="acct-muted">{` · @${state.bot}`}</span> : null}
          </p>
          <div className="acct-notify-head">
            <span>
              {translate("Уведомления · ")}{state.kinds.filter((k) => chat.prefs[k.key]).length} {translate(" из ")}{state.kinds.length}
            </span>
            <span className="acct-notify-all">
              <Button variant="ghost" onClick={() => save(chat.id, Object.fromEntries(state.kinds.map((k) => [k.key, true])))}>
                {translate("Включить все")}</Button>
              <Button variant="ghost" onClick={() => save(chat.id, Object.fromEntries(state.kinds.map((k) => [k.key, false])))}>
                {translate("Выключить все")}</Button>
            </span>
          </div>
          <div className="acct-notify">
            {state.groups.map((g) => (
              <fieldset className="acct-notify-group" key={g.key}>
                <legend>{translate(g.label)}</legend>
                {state.kinds
                  .filter((k) => k.group === g.key)
                  .map((k) => (
                    <CustomCheckbox key={k.key} checked={!!chat.prefs[k.key]} onChange={(on) => save(chat.id, { [k.key]: on })}>
                      {translate(k.label)}
                    </CustomCheckbox>
                  ))}
              </fieldset>
            ))}
          </div>
          <CustomCheckbox checked={chat.quiet} onChange={(on) => save(chat.id, { quiet: on })}>
            {translate(state.quiet_label)}
          </CustomCheckbox>
          <div className="acct-actions">
            <Button variant="outline" onClick={() => test(chat.id)} loading={busy === "test:" + chat.id}>
              {translate("Тестовое сообщение")}</Button>
            <Button variant="danger" onClick={() => disconnect(chat.id)} loading={busy === "unlink:" + chat.id}>
              {translate("Отключить")}</Button>
          </div>
        </div>
      ))}
      {state?.configured ? (
        <div className="acct-actions">
          <Button variant={state.linked ? "outline" : "primary"} onClick={connect} loading={busy === "link"}>
            {translate(state.linked ? "Подключить ещё Telegram" : "Подключить Telegram")}</Button>
          {link && (
            <>
              <span className="acct-status">{translate("Ожидаем подтверждение в Telegram…")}</span>
              <a className="acct-link" href={link.url} target="_blank" rel="noopener noreferrer">
                {translate("Открыть @")}{state.bot}
              </a>
            </>
          )}
          <Status value={status} />
        </div>
      ) : (
        <Status value={status} />
      )}
      <SessionsList onLogout={onLogout} />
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
    <Section title={translate("Интерфейс")} badge={<Badge>{translate("Это устройство")}</Badge>}>
      <div className="acct-prefs">
        <div className="acct-pref">
          <span>{translate("Тема")}</span>
          <ThemePicker />
        </div>
        <div className="acct-pref">
          <span>{translate("Стартовая страница")}</span>
          <Select
            label={translate("Стартовая страница")}
            value={prefs.landing}
            options={ROUTES.filter((r) => r.nav).map((r) => ({ value: r.page, label: r.title }))}
            onChange={(v) => update({ landing: v as Page })}
          />
        </div>
        <div className="acct-pref">
          <span>{translate("Плотность")}</span>
          <Segments
            label={translate("Плотность")}
            value={prefs.density}
            items={[
              ["regular", "Обычная"],
              ["compact", "Компактная"],
            ]}
            onChange={(v) => update({ density: v })}
          />
        </div>
        <div className="acct-pref">
          <span>{translate("Анимации")}</span>
          <Segments
            label={translate("Анимации")}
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
