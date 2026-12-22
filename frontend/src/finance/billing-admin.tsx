import { getLocale } from "./locale";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { t, formatMessage } from "./i18n";
import { Badge, Button, Card, Field, Heading, Text } from "./ui/primitives";
import { Modal } from "./ui/dialog";
import { Segments } from "./ui/segments";
import { Skeleton } from "./ui/skeleton";
import { MetricCard } from "./ui/metric-card";
import { type Order, day, planName, sum } from "./subscriptions";

type Person = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  telegram: string | null;
  tg_user_id: number | null;
  code: string | null;
  referrer: string | null;
  referrer_login: string | null;
  registered_at: string | null;
  verified_at: string | null;
  invited: number;
  converted: number;
  payments: number;
  plan: InitialPlan | null;
  periods: { plan: InitialPlan; valid_from: number; valid_until: number }[];
  version: string;
  valid_until: number | null;
  sessions: number;
  last_login: number | null;
  workspaces: { id: string; name: string; role: string; created_at: string }[];
};
type Payment = Order & {
  name: string;
  email: string;
  workspace: string;
  user_id: string;
  referrer: string | null;
  referrer_login: string | null;
  earned: boolean;
  notified: number | null;
  payment_ref: string | null;
  paid_at: number | null;
};
type Result<T> = {
  items: T[];
  total: number;
  page: number;
  admin_id?: string;
  counts?: { pending: number; paid: number; referred: number; revenue: number };
};
const status = {
  pending: "Ожидает подтверждения",
  paid: "Оплачено",
  cancelled: "Отменено",
};
const roles: Record<string, string> = {
  owner: "Владелец",
  analyst: "Аналитик",
  editor: "Редактор",
};
const isoDay = (date: string | null) =>
  date ? day(Date.parse(date) / 1000) : "—";
function Fact({
  title,
  value,
}: {
  title: string;
  value: string | number | null;
}) {
  return (
    <div>
      <Text size="label" tone="muted">
        {title}
      </Text>
      <Text>{value ?? "—"}</Text>
    </div>
  );
}
type InitialPlan = "trial" | Order["plan"];
const initialPlanName = (plan: InitialPlan) =>
  plan === "trial" ? t("Пробный") : planName(plan);

function DurationPicker({
  value,
  onChange,
  busy,
  extension = false,
}: {
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  extension?: boolean;
}) {
  const label = t(extension ? "Срок продления" : "Срок подписки");
  const items: [string, string][] = [
    ["1", t("1 месяц")],
    ["3", t("3 месяца")],
    ["6", t("6 месяцев")],
    ["12", t("1 год")],
  ];
  if (extension) items.push(["custom", t("Свой срок")]);
  return (
    <>
      <Text size="label">{label}</Text>
      <Segments
        label={label}
        items={items}
        value={value}
        onChange={(next) => {
          if (!busy) onChange(next);
        }}
      />
    </>
  );
}

function AddUser({
  onCreated,
  onClose,
}: {
  onCreated: (user: Pick<Person, "name" | "valid_until">) => void;
  onClose: () => void;
}) {
  const [plan, setPlan] = useState<InitialPlan>("trial");
  const [duration, setDuration] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const created = await api<Pick<Person, "name" | "valid_until">>(
        "/api/admin/users",
        {
          method: "POST",
          body: {
            name: fields.get("name"),
            phone: fields.get("phone"),
            workspace: fields.get("workspace"),
            plan,
            ...(plan !== "trial" && { months: Number(duration) }),
          },
        },
      );
      onCreated(created);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={t("Добавить пользователя")}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="billing-stack billing-new-user"
        autoComplete="off"
        onSubmit={submit}
      >
        <Field
          required
          name="name"
          maxLength={100}
          label={t("Имя пользователя")}
          disabled={busy}
        />
        <Field
          required
          type="tel"
          name="phone"
          maxLength={32}
          label={t("Номер телефона в Telegram")}
          placeholder="+998 90 123 45 67"
          hint={t("Для входа пользователь подтвердит этот номер в Telegram.")}
          disabled={busy}
        />
        <Field
          name="workspace"
          maxLength={100}
          label={t("Название магазина или компании")}
          placeholder={t("Необязательно")}
          disabled={busy}
        />
        <Text size="label">{t("Тариф")}</Text>
        <Segments<InitialPlan>
          label={t("Тариф")}
          value={plan}
          items={(["trial", "standard", "business"] as const).map(
            (p) => [p, initialPlanName(p)] as const,
          )}
          onChange={(next) => {
            if (!busy) setPlan(next);
          }}
        />
        {plan !== "trial" && (
          <DurationPicker value={duration} onChange={setDuration} busy={busy} />
        )}
        <Text size="label" tone="muted" aria-live="polite">
          {t(
            plan === "trial"
              ? "Бесплатный пробный период начнётся сразу и продлится 7 дней."
              : "Тариф начнёт действовать сразу. Оплата не регистрируется.",
          )}
        </Text>
        {error && <Text role="alert">{error}</Text>}
        <div className="admin-inline">
          <Button type="submit" variant="primary" loading={busy}>
            {t("Создать аккаунт")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Отмена")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type EditMode = "change" | "extend" | "cancel";

function ManageSubscription({
  user,
  close,
  saved,
}: {
  user: Person;
  close: () => void;
  saved: (message: string) => void;
}) {
  const [mode, setMode] = useState<EditMode>(
    user.plan && user.plan !== "trial" ? "extend" : "change",
  );
  const [duration, setDuration] = useState("1");
  const [extension, setExtension] = useState("1");
  const [plan, setPlan] = useState<InitialPlan>(user.plan ?? "trial");
  const [unit, setUnit] = useState<"months" | "days">("months");
  const [amount, setAmount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const last = user.periods.at(-1);
  const max = unit === "months" ? 120 : 3650;
  const valid =
    extension !== "custom" ||
    (/^\d+$/.test(amount) && Number(amount) > 0 && Number(amount) <= max);

  function change(next: EditMode) {
    if (busy) return;
    setError("");
    setMode(next);
  }
  async function apply() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<Pick<Person, "plan" | "valid_until">>(
        "/api/admin/users/" + encodeURIComponent(user.id) + "/subscription",
        {
          method: "POST",
          body: {
            version: user.version,
            action: mode,
            ...(mode === "extend"
              ? extension === "custom"
                ? { [unit]: Number(amount) }
                : { months: Number(extension) }
              : mode === "change"
                ? {
                    plan,
                    ...(!user.plan && plan !== "trial" && { months: Number(duration) }),
                  }
                : { confirmed: true }),
          },
        },
      );
      saved(
        result.plan
          ? formatMessage(
              "Подписка обновлена. {0} · {1} · до {2}",
              user.name,
              initialPlanName(result.plan),
              day(result.valid_until),
            )
          : formatMessage("Подписка отменена для {0}.", user.name),
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={t(
        mode === "cancel" ? "Отменить подписку?" : "Управление подпиской",
      )}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="billing-stack billing-new-user">
        <div>
          <Heading level={3}>{user.name}</Heading>
          <Text tone="muted" size="label">
            {user.phone || user.email}
          </Text>
        </div>
        {user.periods.length ? (
          user.periods.map((period, index) => (
            <Text key={period.valid_from}>
              {index === 0 ? t("Текущий тариф") : t("Следующий тариф")} ·{" "}
              {initialPlanName(period.plan)} · {day(period.valid_from)} –{" "}
              {day(period.valid_until)}
            </Text>
          ))
        ) : (
          <Text tone="muted">{t("Нет активной подписки")}</Text>
        )}
        {mode === "cancel" ? (
          <>
            <Text>
              {t(
                "Текущая подписка и все запланированные продления прекратятся сразу. Аккаунт и история оплат сохранятся. Возврата денег не будет.",
              )}
            </Text>
            {error && <Text role="alert">{error}</Text>}
            <div className="admin-inline">
              <Button variant="danger" loading={busy} onClick={apply}>
                {t("Подтвердить отмену")}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => change("change")}
              >
                {t("Назад")}
              </Button>
            </div>
          </>
        ) : (
          <>
            {user.plan && (
              <Segments<"change" | "extend">
                label={t("Действие")}
                value={mode}
                onChange={change}
                items={[
                  ["change", t("Сменить тариф")],
                  ["extend", t("Продлить")],
                ]}
              />
            )}
            {mode === "change" ? (
              <>
                <Text size="label">{t("Тариф")}</Text>
                <Segments<InitialPlan>
                  label={t("Тариф")}
                  value={plan}
                  onChange={(p) => {
                    if (!busy) setPlan(p);
                  }}
                  items={(["trial", "standard", "business"] as const).map(
                    (p) => [p, initialPlanName(p)] as const,
                  )}
                />
                {!user.plan && plan !== "trial" && (
                  <DurationPicker value={duration} onChange={setDuration} busy={busy} />
                )}
                <Text size="label" tone="muted">
                  {user.plan
                    ? t(
                        "Тариф изменится сразу. Дата окончания и следующие продления останутся прежними.",
                      )
                    : t(
                        plan === "trial"
                          ? "Бесплатный пробный период начнётся сразу и продлится 7 дней."
                          : "Тариф начнёт действовать сразу. Оплата не регистрируется.",
                      )}
                </Text>
              </>
            ) : (
              <>
                <DurationPicker
                  extension
                  value={extension}
                  onChange={setExtension}
                  busy={busy}
                />
                {extension === "custom" && (
                  <>
                    <Segments<"months" | "days">
                      label={t("Единица времени")}
                      value={unit}
                      onChange={(u) => {
                        if (!busy) setUnit(u);
                      }}
                      items={[
                        ["months", t("Месяцы")],
                        ["days", t("Дни")],
                      ]}
                    />
                    <Field
                      type="number"
                      label={t(
                        unit === "months"
                          ? "Количество месяцев"
                          : "Количество дней",
                      )}
                      min={1}
                      max={max}
                      step={1}
                      value={amount}
                      disabled={busy}
                      onChange={(e) => setAmount(e.target.value)}
                      error={
                        !valid
                          ? formatMessage("Введите целое число от 1 до {0}.", max)
                          : undefined
                      }
                    />
                  </>
                )}
                {last && (
                  <Text tone="muted" size="label">
                    {formatMessage(
                      "Продление тарифа «{0}» начнётся {1}. Оплата не регистрируется.",
                      initialPlanName(last.plan),
                      day(last.valid_until),
                    )}
                  </Text>
                )}
              </>
            )}
            {error && <Text role="alert">{error}</Text>}
            <div className="admin-inline">
              <Button
                variant="primary"
                loading={busy}
                disabled={mode === "change" ? plan === user.plan : !valid}
                onClick={apply}
              >
                {t(
                  mode === "extend"
                    ? "Продлить подписку"
                    : user.plan
                      ? "Сохранить изменения"
                      : "Назначить тариф",
                )}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={close}>
                {t("Закрыть")}
              </Button>
            </div>
            {user.plan && (
              <div>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => change("cancel")}
                >
                  {t("Отменить подписку")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function UserList({
  saved,
  rows,
  openClient,
}: {
  saved: (message: string) => void;
  rows: Person[];
  openClient: (id: string) => void;
}) {
  const [editing, edit] = useState<Person | null>(null);
  const [person, show] = useState<Person | null>(null);
  return (
    <>
      {rows.map((u) => (
        <div className="admin-connection" key={u.id}>
          <div className="admin-section-head">
            <div>
              <Heading level={3}>{u.name}</Heading>
              <Text size="label" tone="muted">
                {u.email}
              </Text>
            </div>
            <div className="admin-inline">
              <Button variant="outline" size="sm" onClick={() => edit(u)}>
                {t("Подписка")}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => show(u)}>
                {t("Подробнее")}
              </Button>
            </div>
          </div>
          <div className="billing-facts">
            <Fact title="Telegram" value={u.telegram} />
            <Fact
              title={t("Рабочие пространства")}
              value={u.workspaces.map((w) => w.name).join(", ") || "—"}
            />
            <Fact title={t("Пригласил")} value={u.referrer} />
            <Fact
              title={t("Тариф")}
              value={u.plan ? initialPlanName(u.plan) : null}
            />
            <Fact title={t("Подписка до")} value={day(u.valid_until)} />
          </div>
        </div>
      ))}
      {editing && (
        <ManageSubscription
          user={editing}
          close={() => edit(null)}
          saved={(message) => {
            edit(null);
            saved(message);
          }}
        />
      )}
      <Modal
        open={!!person}
        title={t("Пользователь")}
        onClose={() => show(null)}
      >
        {person && (
          <div className="billing-stack">
            <div className="admin-section-head">
              <Heading level={3}>{person.name}</Heading>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  show(null);
                  edit(person);
                }}
              >
                {t("Управление подпиской")}
              </Button>
            </div>
            <div className="billing-facts">
              <Fact title="ID" value={person.id} />
              <Fact title={t("Телефон")} value={person.phone} />
              <Fact
                title="Email"
                value={person.email === person.phone ? null : person.email}
              />
              <Fact title="Telegram" value={person.telegram} />
              <Fact title="Telegram ID" value={person.tg_user_id} />
              <Fact
                title={t("Номер подтверждён")}
                value={isoDay(person.verified_at)}
              />
              <Fact
                title={t("Последний вход")}
                value={day(person.last_login)}
              />
              <Fact title={t("Активные сеансы")} value={person.sessions} />
              <Fact title={t("Реферальный код")} value={person.code} />
              <Fact title={t("Пригласил")} value={person.referrer_login} />
              <Fact
                title={t("Регистрация по ссылке")}
                value={isoDay(person.registered_at)}
              />
              <Fact title={t("Приглашено")} value={person.invited} />
              <Fact title={t("Оплатили по ссылке")} value={person.converted} />
              <Fact title={t("Платежи")} value={person.payments} />
              <Fact
                title={t("Тариф")}
                value={person.plan ? initialPlanName(person.plan) : null}
              />
              <Fact title={t("Подписка до")} value={day(person.valid_until)} />
            </div>
            <Heading level={3}>{t("Рабочие пространства")}</Heading>
            {person.workspaces.map((w) => (
              <div className="admin-section-head" key={w.id}>
                <Button variant="ghost" onClick={() => openClient(w.id)}>
                  {w.name}
                </Button>
                <Text size="label">
                  {t(roles[w.role])} · {isoDay(w.created_at)}
                </Text>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}

function PaymentList({
  rows,
  reload,
  admin,
}: {
  rows: Payment[];
  reload: () => void;
  admin: string;
}) {
  const [current, choose] = useState<Payment | null>(null);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  function review(o: Payment, paid: boolean) {
    choose(o);
    setAccept(paid);
    setError("");
    setAmount("");
    setReference("");
  }
  async function decide() {
    if (!current || busy) return;
    setBusy(true);
    try {
      await api("/api/admin/subscriptions/" + current.id, {
        method: "POST",
        body: {
          paid: accept,
          amount: accept ? Number(amount) : null,
          payment_ref: reference.trim(),
        },
      });
      choose(null);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {rows.map((o) => (
        <div className="admin-connection" key={o.id}>
          <div className="admin-section-head">
            <div>
              <Heading level={3}>
                {o.name} · {o.workspace}
              </Heading>
              <Text size="label" tone="muted">
                {o.email} · № {o.id} · {day(o.created_at)}
              </Text>
            </div>
            <Badge
              tone={
                o.state === "paid"
                  ? "success"
                  : o.state === "pending"
                    ? "warning"
                    : "neutral"
              }
            >
              {t(status[o.state])}
            </Badge>
          </div>
          <div className="billing-facts">
            <Fact
              title={t("Тариф")}
              value={planName(o.plan) + (o.extra ? " + " + o.extra : "")}
            />
            <Fact title={t("К оплате")} value={sum(o.amount)} />
            <Fact title={t("Скидка")} value={sum(o.discount)} />
            <Fact
              title={t("Пригласил")}
              value={o.referrer ? o.referrer + " · " + o.referrer_login : null}
            />
            {o.state === "paid" && (
              <>
                <Fact title={t("Номер платежа")} value={o.payment_ref} />
                <Fact title={t("Дата оплаты")} value={day(o.paid_at)} />
                <Fact
                  title={t("Период подписки")}
                  value={day(o.valid_from) + " – " + day(o.valid_until)}
                />
                {o.referrer && (
                  <Fact
                    title={t("Уведомление в Telegram")}
                    value={t(
                      o.notified === 1
                        ? "Отправлено"
                        : o.notified === 0
                          ? "В очереди"
                          : "Нет подключения",
                    )}
                  />
                )}
              </>
            )}
          </div>
          {Boolean(o.earned) && (
            <Text tone="muted" size="label">
              {t("За эту оплату пригласившему начислена скидка 10%.")}
            </Text>
          )}
          {o.state === "pending" && (
            <div className="admin-inline">
              {admin === o.user_id ? (
                <Text tone="muted">
                  {t("Нельзя подтвердить собственный платёж.")}
                </Text>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => review(o, true)}
                >
                  {t("Проверить оплату")}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => review(o, false)}
              >
                {t("Отклонить")}
              </Button>
            </div>
          )}
        </div>
      ))}
      <Modal
        open={!!current}
        title={t(accept ? "Подтверждение оплаты" : "Отклонить заявку?")}
        onClose={() => {
          if (!busy) choose(null);
        }}
      >
        {current && (
          <div className="billing-stack">
            <Heading level={3}>
              {current.name} · {sum(current.amount)}
            </Heading>
            <Text>
              {current.email} · № {current.id}
            </Text>
            {accept && (
              <>
                <Text tone="muted">
                  {t(
                    "Сначала проверьте поступление денег. Подтверждение активирует подписку и начислит доступную скидку пригласившему.",
                  )}
                </Text>
                <Field
                  label={t("Номер платежа")}
                  value={reference}
                  maxLength={100}
                  autoComplete="off"
                  onChange={(e) => setReference(e.target.value)}
                />
                <Field
                  label={t("Получено, UZS")}
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </>
            )}
            {error && <Text role="alert">{error}</Text>}
            <div className="admin-inline">
              <Button
                variant={accept ? "primary" : "danger"}
                disabled={
                  accept &&
                  (reference.trim().length < 4 ||
                    Number(amount) !== current.amount)
                }
                loading={busy}
                onClick={decide}
              >
                {t(accept ? "Подтвердить оплату" : "Отклонить")}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => choose(null)}
              >
                {t("Отмена")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export function BillingAdmin({
  section,
  revision,
  refreshOverview,
  openClient,
}: {
  section: "users" | "subscriptions";
  revision: string;
  refreshOverview: () => void;
  openClient: (id: string) => void;
}) {
  const users = section === "users";
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result<Person | Payment>>();
  const [error, setError] = useState("");
  const [trigger, refresh] = useState(0);
  const reload = () => refresh((x) => x + 1);
  useEffect(() => {
    let active = true;
    setError("");
    setResult(undefined);
    const query = new URLSearchParams({
      page: String(page),
      [users ? "q" : "state"]: filter,
    });
    const timer = setTimeout(
      () =>
        api<Result<Person | Payment>>("/api/admin/" + section + "?" + query)
          .then((d) => {
            if (active) setResult(d);
          })
          .catch((e) => {
            if (active) setError(e.message);
          }),
      users ? 180 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, filter, revision, section, trigger, users]);
  const stats = result?.counts;
  function change(value: string) {
    setPage(1);
    setNotice("");
    setFilter(value);
  }
  return (
    <>
      {stats && (
        <div className="ui-metric-grid admin-metrics">
          <MetricCard
            name={t("Ожидают оплаты")}
            value={String(stats.pending)}
            note={t("Заявки")}
          />
          <MetricCard
            name={t("Оплачено")}
            value={String(stats.paid)}
            note={t("Платежи")}
          />
          <MetricCard
            name={t("По рекомендации")}
            value={String(stats.referred)}
            note={t("Платежи")}
          />
          <MetricCard
            name={t("Получено")}
            value={new Intl.NumberFormat(getLocale()).format(stats.revenue)}
            note="UZS"
          />
        </div>
      )}
      <Card className="billing-stack">
        {users ? (
          <>
            <div className="billing-copy">
              <Field
                label={t("Поиск пользователей")}
                placeholder={t("Имя, телефон, email или код")}
                type="search"
                value={filter}
                onChange={(e) => change(e.target.value)}
              />
              <Button
                variant="primary"
                onClick={() => {
                  setAdding(true);
                  setNotice("");
                }}
              >
                {t("Добавить пользователя")}
              </Button>
            </div>
            {notice && <Text role="status">{notice}</Text>}
            {adding && (
              <AddUser
                onClose={() => setAdding(false)}
                onCreated={(user) => {
                  refreshOverview();
                  setAdding(false);
                  change("");
                  setNotice(
                    formatMessage(
                      "Аккаунт создан. {0} · подписка до {1}",
                      user.name,
                      day(user.valid_until),
                    ),
                  );
                  reload();
                }}
              />
            )}
          </>
        ) : (
          <Segments
            label={t("Состояние")}
            value={filter}
            onChange={change}
            items={[
              ["", t("Все")],
              ["pending", t("Заявки")],
              ["paid", t("Оплачено")],
              ["cancelled", t("Отменено")],
            ]}
          />
        )}
        {error ? (
          <Text role="alert">{error}</Text>
        ) : !result ? (
          <Skeleton />
        ) : !result.items.length ? (
          <Text tone="muted">
            {t(users ? "Пользователи не найдены" : "Заявок пока нет")}
          </Text>
        ) : users ? (
          <UserList
            rows={result.items as Person[]}
            openClient={openClient}
            saved={(message) => {
              setNotice(message);
              refreshOverview();
              reload();
            }}
          />
        ) : (
          <PaymentList
            rows={result.items as Payment[]}
            admin={result.admin_id!}
            reload={reload}
          />
        )}
        {result && result.total > 20 && (
          <div className="admin-inline">
            <Button
              disabled={result.page === 1}
              variant="outline"
              onClick={() => setPage(result.page - 1)}
            >
              {t("Назад")}
            </Button>
            <Text>
              {formatMessage(
                "Страница {0} из {1}",
                result.page,
                Math.ceil(result.total / 20),
              )}
            </Text>
            <Button
              variant="outline"
              disabled={result.page * 20 >= result.total}
              onClick={() => setPage(result.page + 1)}
            >
              {t("Далее")}
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
