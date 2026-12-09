import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, MailPlus, Search, UserMinus } from "@/icons";
import { Badge, Button, Card, Field, Heading, Input } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import { api, ApiError } from "./api";
import { useSession } from "./session";
import "./settings.css";
import "./team.css";

type Role = "owner" | "editor" | "analyst";
type Member = { user_id: string; email: string; name: string; role: Role; me: boolean };
type Invite = { id: string; email: string; role: Role; expires: number };
type Team = { members: Member[]; invites: Invite[]; role: Role };
type AuditPage = { rows: { id: number; actor: string; action: string; at: string }[]; total: number; page: number; pages: number };

const ROLE_LABEL: Record<Role, string> = { owner: "Владелец", editor: "Редактор", analyst: "Аналитик" };
const ROLE_OPTIONS = (Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }));
const ACTION_LABEL: Record<string, string> = {
  "team.invited": "Приглашение отправлено",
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
  new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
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

  const owner = team?.role === "owner";
  return (
    <div className="ui-page acct-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>Команда</Heading>
            <p>{team ? `Участников: ${team.members.length}` : demo ? "Демо-режим" : "Рабочее пространство"}</p>
          </div>
          {team && <Badge tone="success">{ROLE_LABEL[team.role]}</Badge>}
          {demo && <Badge tone="warning">Только просмотр</Badge>}
        </div>
      </Card>
      {demo && (
        <Card as="section" className="acct-section">
          <div className="acct-actions">
            <Badge tone="warning">Команда доступна после входа</Badge>
            <Button variant="primary" onClick={() => session.logout()}>
              Войти
            </Button>
          </div>
        </Card>
      )}
      {!demo && <AcceptInvite onJoined={load} />}
      {error && <Card className="acct-section acct-status error">{error}</Card>}
      {team && (
        <>
          <Members team={team} onChange={load} onLeft={() => window.location.reload()} />
          {owner && <InviteForm onSent={load} />}
          {owner && team.invites.length > 0 && <Invites invites={team.invites} onChange={load} />}
          {owner && <ActivityLog />}
        </>
      )}
    </div>
  );
}

function AcceptInvite({ onJoined }: { onJoined: () => void }) {
  const token = new URLSearchParams(location.search).get("invite");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!token) return null;
  async function accept() {
    setBusy(true);
    try {
      const before = await api<{ workspaces: { id: string }[] }>("/api/me");
      await api("/api/invites/accept", { method: "POST", body: { token } });
      const after = await api<{ workspaces: { id: string }[] }>("/api/me");
      const joined = after.workspaces.find((w) => !before.workspaces.some((b) => b.id === w.id));
      history.replaceState(null, "", location.pathname);
      if (joined) {
        await api("/api/workspace", { method: "POST", body: { tenant_id: joined.id } });
        window.location.reload();
        return;
      }
      setStatus({ ok: true, text: "Приглашение принято" });
      onJoined();
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card as="section" className="acct-section team-accept">
      <div className="acct-section-head">
        <Heading level={2}>Приглашение в пространство</Heading>
        <Badge tone="warning">Ожидает</Badge>
      </div>
      <div className="acct-actions">
        <Button variant="primary" onClick={accept} loading={busy}>
          Принять приглашение
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            history.replaceState(null, "", location.pathname);
            setStatus({ ok: false, text: "Отклонено" });
          }}
        >
          Отклонить
        </Button>
        {status && <span className={status.ok ? "acct-status ok" : "acct-status error"}>{status.text}</span>}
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
        <Heading level={2}>Участники</Heading>
        {error && <span className="acct-status error" role="alert">{error}</span>}
      </div>
      <div className="acct-table-wrap">
        <table className="acct-table">
          <thead>
            <tr>
              <th>Имя</th>
              <th>Email</th>
              <th>Роль</th>
              <th aria-label="Действия" />
            </tr>
          </thead>
          <tbody>
            {team.members.map((m) => (
              <tr key={m.user_id}>
                <td>
                  {m.name} {m.me && <Badge>Вы</Badge>}
                </td>
                <td>{m.email}</td>
                <td className="acct-nowrap">
                  {owner ? (
                    <Select label="Роль" value={m.role} options={ROLE_OPTIONS} onChange={(v) => setRole(m, v)} />
                  ) : (
                    ROLE_LABEL[m.role]
                  )}
                </td>
                <td className="acct-nowrap team-row-actions">
                  {(owner || m.me) &&
                    (confirm === m.user_id ? (
                      <>
                        <Button variant="danger" onClick={() => remove(m)}>
                          {m.me ? "Да, выйти" : "Да, удалить"}
                        </Button>
                        <Button variant="outline" onClick={() => setConfirm(null)}>
                          Отмена
                        </Button>
                      </>
                    ) : (
                      <Button variant="outline" onClick={() => setConfirm(m.user_id)}>
                        <UserMinus />
                        {m.me ? "Покинуть" : "Удалить"}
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

function InviteForm({ onSent }: { onSent: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "analyst">("analyst");
  const [link, setLink] = useState<{ url: string; hours: number; email: string } | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ token: string; expires_hours: number }>("/api/invites", { method: "POST", body: { email, role } });
      setLink({ url: `${location.origin}/team?invite=${encodeURIComponent(r.token)}`, hours: r.expires_hours, email });
      setEmail("");
      setStatus(null);
      onSent();
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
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
        <Heading level={2}>Пригласить</Heading>
      </div>
      <form className="team-invite" onSubmit={submit}>
        <Field label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Segments<"editor" | "analyst">
          label="Роль"
          value={role}
          items={[
            ["analyst", "Аналитик"],
            ["editor", "Редактор"],
          ]}
          onChange={setRole}
        />
        <Button variant="primary" type="submit" loading={busy} disabled={!email.trim()}>
          <MailPlus />
          Создать приглашение
        </Button>
      </form>
      {link && (
        <div className="team-link">
          <span className="acct-muted">
            Ссылка для {link.email} · действует {link.hours} ч
          </span>
          <div className="team-link-row">
            <Input readOnly value={link.url} aria-label="Ссылка-приглашение" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="outline" onClick={copy}>
              <Copy />
              Копировать
            </Button>
          </div>
        </div>
      )}
      {status && <span className={status.ok ? "acct-status ok" : "acct-status error"}>{status.text}</span>}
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
        <Heading level={2}>Ожидают ответа</Heading>
        {error && <span className="acct-status error">{error}</span>}
      </div>
      <ul className="acct-list">
        {invites.map((i) => (
          <li key={i.id}>
            <div>
              <strong>{i.email}</strong>
              <span>
                {ROLE_LABEL[i.role]} · осталось {hoursLeft(i.expires)} ч
              </span>
            </div>
            <Button variant="outline" onClick={() => revoke(i.id)}>
              Отозвать
            </Button>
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
        <Heading level={2}>Журнал действий</Heading>
        <div className="team-search">
          <Search aria-hidden="true" />
          <Input aria-label="Поиск в журнале" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {error && <span className="acct-status error">{error}</span>}
      {data && data.rows.length === 0 && <p className="acct-muted">Нет записей</p>}
      {data && data.rows.length > 0 && (
        <>
          <div className="acct-table-wrap">
            <table className="acct-table">
              <thead>
                <tr>
                  <th>Время</th>
                  <th>Кто</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="acct-nowrap">{dateTime(r.at)}</td>
                    <td>{r.actor}</td>
                    <td>{ACTION_LABEL[r.action] ?? r.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="acct-pager">
            <span>
              {data.page + 1} / {data.pages} · {data.total} записей
            </span>
            <Button variant="outline" disabled={data.page === 0} onClick={() => setPage((p) => p - 1)}>
              Назад
            </Button>
            <Button variant="outline" disabled={data.page + 1 >= data.pages} onClick={() => setPage((p) => p + 1)}>
              Вперёд
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
