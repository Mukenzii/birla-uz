import { serverMessage as diagnosticText } from "./i18n";
import { dateFormatter } from "./locale";
import { Skeleton } from "./ui/skeleton";
import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { t as translate } from "./i18n";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, Users, Search, UserMinus } from "@/icons";
import { Badge, Button, Card, Field, Heading, Input, Text } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import { api, ApiError } from "./api";
import { useSession } from "./session";
import "./settings.css";
import "./team.css";

type Role = "owner" | "editor" | "analyst";
type Member = { user_id: string; email: string; name: string; role: Role; me: boolean };
type Invite = { id: string; email: string; telegram_phone?: string; role: Role; expires: number };
type Capacity = { limit: number; members: number; pending: number };
type Team = { capacity: Capacity | null; members: Member[]; invites: Invite[]; role: Role };
type AuditPage = { rows: { id: number; actor: string; action: string; at: string }[]; total: number; page: number; pages: number };

const ROLE_LABEL: Record<Role, string> = { owner: "Владелец", editor: "Редактор", analyst: "Аналитик" };
const ROLE_OPTIONS = (Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }));
const ACTION_LABEL: Record<string, string> = {
  "team.invited": "Приглашение создано",
  "team.invite.revoked": "Приглашение отозвано",
  "team.removed": "Участник удалён",
  "team.left": "Участник вышел",
  "team.role.owner": "Роль: владелец",
  "team.role.editor": "Роль: редактор",
  "team.role.analyst": "Роль: аналитик",
  "account.profile": "Профиль изменён",
  "account.password": "Пароль изменён",
  "account.session.ended": "Сеанс завершён",
  "account.sessions.revoked": "Сеансы завершены",
  "workspace.renamed": "Пространство переименовано",
  "public.track": "Добавлено в отслеживание",
  "uzum.connection.created": "Подключён магазин Uzum",
  "uzum.sync.requested": "Запрошена синхронизация",
  "cost.updated": "Себестоимость изменена",
  "expense.created": "Добавлен расход",
  "review.manual.created": "Добавлен отзыв",
  "review.draft.saved": "Сохранён ответ на отзыв",
};
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ошибка");
const dateTime = (iso: string) =>
  dateFormatter( { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
const hoursLeft = (expires: number) => Math.max(0, Math.round((expires * 1000 - Date.now()) / 3.6e6));

export default function TeamPage() {
  const session = useSession();
  const demo = session.mode === "demo";
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setTeam(await api<Team>("/api/birla/account/team"));
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useEffect(() => {
    if (!demo) load();
  }, [demo, load]);

  useEffect(() => {
    if (!team?.capacity) return;
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    // The last seat may be released by a pending link expiring in an open tab.
    const next = Math.min(...team.invites.map((i) => i.expires * 1000));
    const timer = Number.isFinite(next)
      ? window.setTimeout(refresh, Math.max(1000, next - Date.now() + 100))
      : undefined;
    return () => {
      window.removeEventListener("focus", refresh);
      window.clearTimeout(timer);
    };
  }, [team, load]);

  const owner = team?.role === "owner";
  return (
    <div className="ui-page acct-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Команда")}</Heading>
            <p>{translate(team ? formatMessage("Участников: {0}", team.members.length) : demo ? "Демо-режим" : "Рабочее пространство")}</p>
          </div>
          {team && <Badge tone="success">{translate(ROLE_LABEL[team.role])}</Badge>}
          {demo && <Badge tone="warning">{translate("Только просмотр")}</Badge>}
        </div>
      </Card>
      {demo && (
        <Card as="section" className="acct-section">
          <div className="acct-actions">
            <Badge tone="warning">{translate("Команда доступна после входа")}</Badge>
            <Button variant="primary" onClick={() => session.logout()}>{translate("Войти")}</Button>
          </div>
        </Card>
      )}
      {!demo && <AcceptInvite />}
      {!demo && !team && !error && <Skeleton card />}
      {error && <Card className="acct-section acct-status error">{diagnosticText(error)}</Card>}
      {team && (
        <>
          <Members team={team} onChange={load} onLeft={() => window.location.reload()} />
          {owner && <InviteForm team={team} onSent={load} />}
          {owner && team.invites.length > 0 && <Invites invites={team.invites} onChange={load} />}
          {owner && <ActivityLog />}
        </>
      )}
    </div>
  );
}

function AcceptInvite() {
  const session = useSession();
  const token = new URLSearchParams(location.search).get("invite");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const attempted = useRef(false);
  useEffect(() => {
    if (token && !attempted.current) {
      attempted.current = true;
      void accept();
    }
  }, [token]);
  if (!token) return null;
  async function accept() {
    setBusy(true);
    try {
      const joined = await api<{ tenant_id: string }>("/api/invites/accept", { method: "POST", body: { token } });
      await api("/api/workspace", { method: "POST", body: { tenant_id: joined.tenant_id } });
      history.replaceState(null, "", location.pathname);
      window.location.reload();
      return;
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card as="section" className="acct-section team-accept">
      <div className="acct-section-head">
        <Heading level={2}>{translate("Приглашение в пространство")}</Heading>
        <Badge tone="warning">{translate("Ожидает")}</Badge>
      </div>
      <div className="acct-actions">
        <Button variant="primary" onClick={accept} loading={busy}>{translate("Принять приглашение")}</Button>
        <Button
          variant="outline"
          onClick={() => {
            history.replaceState(null, "", location.pathname);
            setStatus({ ok: false, text: "Отклонено" });
          }}
        >{translate("Отклонить")}</Button>
        {status && <span className={status.ok ? "acct-status ok" : "acct-status error"}>{translate(status.text)}</span>}
        {status && !status.ok && <Button variant="outline" onClick={() => session.logout()}>{translate("Войти с другим номером Telegram")}</Button>}
      </div>
    </Card>
  );
}

function Members({ team, onChange, onLeft }: { team: Team; onChange: () => void; onLeft: () => void }) {
  const owner = team.role === "owner";
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  async function setRole(m: Member, role: string) {
    if (role === m.role) return;
    try {
      await api(`/api/birla/account/team/${m.user_id}`, { method: "PATCH", body: { role } });
      setError("");
      if (m.me) return window.location.reload();
      onChange();
    } catch (e) {
      setError(message(e));
    }
  }
  async function remove(m: Member) {
    try {
      await api(`/api/birla/account/team/${m.user_id}`, { method: "DELETE" });
      setConfirm(null);
      setError("");
      if (m.me) return onLeft();
      onChange();
    } catch (e) {
      setConfirm(null);
      setError(message(e));
    }
  }
  return (
    <Card as="section" className="acct-section">
      <div className="acct-section-head">
        <Heading level={2}>{translate("Участники")}</Heading>
        {error && <span className="acct-status error" role="alert">{diagnosticText(error)}</span>}
      </div>
      <div className="acct-table-wrap">
        <table className="acct-table">
          <thead>
            <tr>
              <th>{translate("Имя")}</th>
              <th>Email</th>
              <th>{translate("Роль")}</th>
              <th aria-label={translate("Действия")} />
            </tr>
          </thead>
          <tbody>
            {team.members.map((m) => (
              <tr key={m.user_id}>
                <td>
                  {translate(m.name)} {m.me && <Badge>{translate("Вы")}</Badge>}
                </td>
                <td>{translate(m.email)}</td>
                <td className="acct-nowrap">
                  {translate(owner ? (
                    <Select label={translate("Роль")} value={m.role} options={ROLE_OPTIONS} onChange={(v) => setRole(m, v)} />
                  ) : (
                    ROLE_LABEL[m.role]
                  ))}
                </td>
                <td className="acct-nowrap team-row-actions">
                  {(owner || m.me) &&
                    (confirm === m.user_id ? (
                      <>
                        <Button variant="danger" onClick={() => remove(m)}>
                          {translate(m.me ? "Да, выйти" : "Да, удалить")}
                        </Button>
                        <Button variant="outline" onClick={() => setConfirm(null)}>{translate("Отмена")}</Button>
                      </>
                    ) : (
                      <Button variant="outline" onClick={() => setConfirm(m.user_id)}>
                        <UserMinus />
                        {translate(m.me ? "Покинуть" : "Удалить")}
                      </Button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function InviteForm({ team, onSent }: { team: Team; onSent: () => void }) {
  const seats = team.capacity;
  const full = seats && seats.members + seats.pending >= seats.limit;
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"editor" | "analyst">("analyst");
  const [link, setLink] = useState<{ id: string; url: string; hours: number; phone: string } | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (full || busy) return;
    setBusy(true);
    try {
      const r = await api<{ id: string; token: string; expires_hours: number }>("/api/invites", { method: "POST", body: { telegram_phone: phone, role } });
      setLink({ id: r.id, url: `${location.origin}/team?invite=${encodeURIComponent(r.token)}`, hours: r.expires_hours, phone });
      setPhone("");
      setStatus(null);
      onSent();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
      if (err instanceof ApiError && err.status === 409) onSent();
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setStatus({ ok: true, text: "Ссылка скопирована" });
    } catch {
      setStatus({ ok: false, text: "Скопируйте ссылку вручную" });
    }
  }
  return (
    <Card as="section" className="acct-section">
      <div className="acct-section-head">
        <Heading level={2}>{translate("Пригласить")}</Heading>
      </div>
      <div className="ui-page">
        {seats && (
          <div className="acct-actions" role="status">
            <Badge tone={full ? "warning" : "info"}>
              {formatMessage("Места в команде · {0} из {1}", seats.members + seats.pending, seats.limit)}
            </Badge>
            {seats.pending > 0 && <Text tone="muted">{formatMessage("Из них зарезервировано приглашениями · {0}", seats.pending)}</Text>}
          </div>
        )}
        {full ? (
          <div className="acct-actions">
            <Text tone="muted">{translate("Лимит сотрудников исчерпан. Освободите место или измените тариф.")}</Text>
            <Button variant="secondary" onClick={onSent}>{translate("Обновить")}</Button>
          </div>
        ) : (
          <>
            <form className="team-invite" onSubmit={submit}>
              <Field label={translate("Номер телефона в Telegram")} type="tel" placeholder="+998 90 123 45 67" required value={phone} onChange={(e) => setPhone(e.target.value)} />
              <Segments<"editor" | "analyst">
                label={translate("Роль")}
                value={role}
                items={[
                  ["analyst", "Аналитик"],
                  ["editor", "Редактор"],
                ]}
                onChange={setRole}
              />
              <Button variant="primary" type="submit" loading={busy} disabled={!phone.trim()}>
                <Users />{translate("Создать приглашение")}</Button>
            </form>
            <p className="acct-muted">{translate("Создайте ссылку и отправьте её в Telegram. Принять приглашение можно только с указанным номером.")}</p>
          </>
        )}
      </div>
      {link && team.invites.some((i) => i.id === link.id) && (
        <div className="team-link">
          <span className="acct-muted">{translate("Ссылка для ")}{translate(link.phone)}{translate(" · действует ")}{link.hours}{translate(" ч")}</span>
          <div className="team-link-row">
            <Input readOnly value={link.url} aria-label={translate("Ссылка-приглашение")} onFocus={(e) => e.currentTarget.select()} />
            <Button variant="outline" onClick={copy}>
              <Copy />{translate("Копировать")}</Button>
            <Button variant="primary" onClick={() => window.open(`https://t.me/share/url?url=${encodeURIComponent(link.url)}&text=${encodeURIComponent(translate("Приглашение в команду Birla. Войдите через Telegram и примите приглашение."))}`, "_blank", "noopener,noreferrer")}>
              {translate("Отправить в Telegram")}</Button>
          </div>
        </div>
      )}
      {status && <span className={status.ok ? "acct-status ok" : "acct-status error"}>{translate(status.text)}</span>}
    </Card>
  );
}

function Invites({ invites, onChange }: { invites: Invite[]; onChange: () => void }) {
  const [error, setError] = useState("");
  async function revoke(id: string) {
    try {
      await api(`/api/birla/account/team/invites/${id}`, { method: "DELETE" });
      onChange();
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <Card as="section" className="acct-section">
      <div className="acct-section-head">
        <Heading level={2}>{translate("Ожидают ответа")}</Heading>
        {error && <span className="acct-status error">{diagnosticText(error)}</span>}
      </div>
      <ul className="acct-list">
        {invites.map((i) => (
          <li key={i.id}>
            <div>
              <strong>{i.telegram_phone || i.email}</strong>
              <span>
                {translate(ROLE_LABEL[i.role])}{translate(" · осталось ")}{hoursLeft(i.expires)}{translate(" ч")}</span>
            </div>
            <Button variant="outline" onClick={() => revoke(i.id)}>{translate("Отозвать")}</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ActivityLog() {
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<AuditPage | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const id = window.setTimeout(() => {
      setQuery(q);
      setPage(0);
    }, 250);
    return () => window.clearTimeout(id);
  }, [q]);
  useEffect(() => {
    let live = true;
    api<AuditPage>(`/api/birla/account/audit?page=${page}&size=20&q=${encodeURIComponent(query)}`)
      .then((r) => live && (setData(r), setError("")))
      .catch((e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [page, query]);
  return (
    <Card as="section" className="acct-section">
      <div className="acct-section-head">
        <Heading level={2}>{translate("Журнал действий")}</Heading>
        <div className="team-search">
          <Search aria-hidden="true" />
          <Input aria-label={translate("Поиск в журнале")} placeholder={translate("Поиск")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {error && <span className="acct-status error">{diagnosticText(error)}</span>}
      {data && data.rows.length === 0 && <p className="acct-muted">{translate("Нет записей")}</p>}
      {data && data.rows.length > 0 && (
        <>
          <div className="acct-table-wrap">
            <table className="acct-table">
              <thead>
                <tr>
                  <th>{translate("Время")}</th>
                  <th>{translate("Кто")}</th>
                  <th>{translate("Действие")}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="acct-nowrap">{translate(dateTime(r.at))}</td>
                    <td>{translate(r.actor)}</td>
                    <td>{translate(ACTION_LABEL[r.action] ?? r.action)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="acct-pager">
            <span>
              {data.page + 1} / {data.pages} · {data.total}{translate(" записей")}</span>
            <Button variant="outline" disabled={data.page === 0} onClick={() => setPage((p) => p - 1)}>{translate("Назад")}</Button>
            <Button variant="outline" disabled={data.page + 1 >= data.pages} onClick={() => setPage((p) => p + 1)}>{translate("Вперёд")}</Button>
          </div>
        </>
      )}
    </Card>
  );
}
