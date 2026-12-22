import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "@/icons";
import { api } from "./api";
import { t, formatMessage, getLanguage, type Language } from "./i18n";
import { dateFormatter, getLocale } from "./locale";
import {
  ActionLink,
  Badge,
  Button,
  Card,
  Field,
  Heading,
  Text,
  NumberValue,
} from "./ui/primitives";
import { Skeleton } from "./ui/skeleton";
import "./subscriptions.css";

type Plan = "standard" | "business";
type Drafts = Partial<Record<Language, string>>;
type Order = {
  drafts?: Drafts;
  id: string;
  plan: Plan;
  extra: number;
  amount: number;
  discount: number;
  list_price: number;
  state: "pending" | "paid" | "cancelled";
  valid_from: number | null;
  valid_until: number | null;
  created_at: number;
};
type Summary = {
  sales: string | null;
  code: string | null;
  base: string;
  invited: number;
  converted: number;
  available: number;
  percent: number;
  admin: boolean;
  team_seat?: boolean;
  periods: {
    plan: Plan | "trial";
    valid_from: number;
    valid_until: number;
    paid: boolean;
  }[];
  extra: number;
  coworkers: Record<Plan, number>;
  plans: Record<Plan, { price: number; stores: number }>;
  orders: Order[];
};
const path = "/api/birla/subscriptions";
export const planName = (key: Plan) =>
  t(key === "business" ? "Бизнес" : "Стандарт");
export const sum = (v: number) =>
  new Intl.NumberFormat(getLocale()).format(v) + " UZS";
export const day = (seconds: number | null) =>
  seconds
    ? dateFormatter({
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Tashkent",
      }).format(new Date(seconds * 1000))
    : "—";
export type { Order };

export function Subscriptions({
  demo = false,
  referralsOnly = false,
  renewalOnly = false,
}: {
  demo?: boolean;
  referralsOnly?: boolean;
  renewalOnly?: boolean;
}) {
  const [data, setData] = useState<Summary>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [buying, setBuying] = useState<Plan>();
  const [extra, setExtra] = useState("0");

  const link = useRef<HTMLInputElement>(null);
  async function load() {
    try {
      if (demo) {
        const catalog =
          await api<Pick<Summary, "plans" | "extra" | "percent" | "coworkers">>(
            "/api/birla/plans",
          );
        setData({
          ...catalog,
          orders: [],
          base: "",
          code: null,
          invited: 0,
          converted: 0,
          available: 0,
          admin: false,
          periods: [],
          sales: null,
        });
      } else setData(await api<Summary>(path));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    // A browser can restore the pre-purchase screen when returning from Telegram.
    function resume(event: PageTransitionEvent) {
      if (event.persisted) void load();
    }
    window.addEventListener("pageshow", resume);
    return () => window.removeEventListener("pageshow", resume);
  }, [demo]);
  const awaitingPayment = data?.orders.some(order => order.state === "pending");
  useEffect(() => {
    if (!awaitingPayment || busy) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [awaitingPayment, busy, demo]);
  async function update(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function buy(plan: Plan, amount: number) {
    setBuying(plan);
    await update(async () => {
      const result = await api<{ drafts: Drafts }>(path, {
        method: "POST",
        body: { plan, extra: Number(extra), expected_amount: amount, previous_order: data?.orders[0]?.id ?? null },
      });
      const url = result.drafts[getLanguage()];
      if (url) window.location.assign(url);
    });
    setBuying(undefined);
  }
  async function copy() {
    if (!link.current) return;
    try {
      if (navigator.clipboard)
        await navigator.clipboard.writeText(link.current.value);
      else {
        link.current.select();
        if (!document.execCommand("copy")) throw Error();
      }
      setCopied(true);
    } catch {
      link.current.select();
      setError(t("Скопируйте выделенную ссылку."));
    }
  }
  if (!data)
    return error ? (
      <Card>
        <Text role="alert">{error}</Text>
        <Button variant="ghost" onClick={load}>
          {t("Повторить")}
        </Button>
      </Card>
    ) : (
      <Skeleton shape="form" card />
    );
  const pending = data.orders.find((o) => o.state === "pending");
  const paid = data.orders.filter((o) => o.state === "paid");
  const periods = data.periods.filter((p) => p.valid_until > Date.now() / 1000);
  const validExtra = /^\d{1,3}$/.test(extra) && Number(extra) <= 100;
  const url = (data.base || location.origin) + "/?ref=" + data.code;
  const referral = (
    <Card className="billing-stack">
      <div className="acct-actions">
        <Heading>{t("Пригласите друзей")}</Heading>
        <Badge tone="info">
          {formatMessage("Доступно скидок · {0}", data.available)}
        </Badge>
      </div>
      <Text tone="muted">
        {t(
          "За первую оплату каждого приглашённого вы получите скидку 10% на свою следующую подписку. За одну оплату можно использовать одну скидку.",
        )}
      </Text>
      {data.code ? (
        <div className="billing-copy">
          <Field
            ref={link}
            label={t("Ваша реферальная ссылка")}
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button variant="secondary" onClick={copy}>
            <Copy />
            {t(copied ? "Скопировано" : "Копировать ссылку")}
          </Button>
        </div>
      ) : (
        <div>
          <Button
            variant="primary"
            loading={busy}
            onClick={() =>
              update(() => api("/api/birla/referrals", { method: "POST" }))
            }
          >
            {t("Создать ссылку")}
          </Button>
        </div>
      )}
      {referralsOnly && (
        <ActionLink href="/subscriptions">{t("Подписки")}</ActionLink>
      )}
      <Text size="label" tone="muted">
        {formatMessage(
          "Регистрации · {0} / Оплатили · {1}",
          data.invited,
          data.converted,
        )}
      </Text>
    </Card>
  );
  const warning = error && (
    <Card>
      <Text role="alert">{error}</Text>
      <Button variant="ghost" onClick={load}>
        {t("Обновить")}
      </Button>
    </Card>
  );
  if (referralsOnly)
    return (
      <>
        {referral}
        {warning}
      </>
    );
  if (data.team_seat)
    return (
      <Card className="billing-stack">
        <Heading level={1}>{t("Подписки")}</Heading>
        <Text>{t("Продлить подписку может владелец магазина.")}</Text>
      </Card>
    );
  const draft = pending?.drafts?.[getLanguage()];
  return (
    <div className="ui-page acct-page">
      <Card className="billing-stack">
        <div className="acct-actions">
          <Heading level={1}>{t("Подписки")}</Heading>
          {data.admin && (
            <ActionLink href="/admin/subscriptions">
              {t("Администрирование")}
            </ActionLink>
          )}
        </div>
        {!periods.length && (
          <Text tone="muted">
            {t(
              demo
                ? "Для новых аккаунтов первые 7 дней бесплатно для одного магазина Uzum."
                : "Нет активной подписки",
            )}
          </Text>
        )}
        {periods.map((period) => {
          const order = paid.find((o) => o.valid_from === period.valid_from);
          return (
            <Text key={period.valid_from}>
              {period.plan === "trial" ? (
                formatMessage("Пробный период до {0}", day(period.valid_until))
              ) : (
                <>
                  {planName(period.plan)} · {day(period.valid_from)} –{" "}
                  {day(period.valid_until)} ·{" "}
                  {order ? sum(order.amount) : t("Назначено администратором")}
                </>
              )}
            </Text>
          );
        })}
        {demo ? (
          <ActionLink href="/subscriptions?login=1">
            {t("Войти через Telegram")}
          </ActionLink>
        ) : pending ? (
          <>
            <div className="acct-actions">
              <Badge tone="warning">{t("Ожидает подтверждения")}</Badge>
              <Text>
                {planName(pending.plan)} · {sum(pending.amount)} · №{" "}
                {pending.id}
              </Text>
            </div>
            <Text tone="muted">
              {t(
                "Отправьте сообщение в Telegram. Подписка активируется после подтверждения оплаты.",
              )}
            </Text>
            <div className="acct-actions">
              {draft && (
                <ActionLink href={draft}>{t("Открыть Telegram")}</ActionLink>
              )}
              <Button variant="secondary" onClick={load}>
                {t("Обновить")}
              </Button>
              <Button
                variant="ghost"
                loading={busy}
                onClick={() =>
                  update(() =>
                    api(path + "/" + pending.id, { method: "DELETE" }),
                  )
                }
              >
                {t("Отменить заявку")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="billing-options">
              <Field
                type="number"
                min={0}
                max={100}
                step={1}
                label={t("Дополнительные магазины")}
                hint={formatMessage("{0} за магазин", sum(data.extra))}
                value={extra}
                disabled={busy}
                onChange={(e) => setExtra(e.target.value)}
                error={
                  !validExtra ? t("Введите число от 0 до 100.") : undefined
                }
              />
              <Text tone="muted">
                {data.sales
                  ? formatMessage(
                      "В Telegram откроется чат с @{0}. Проверьте сумму и отправьте сообщение. Автоматического списания нет.",
                      data.sales,
                    )
                  : t("Покупка через Telegram пока недоступна.")}
              </Text>
            </div>
          </>
        )}
      </Card>
      {warning}
      <div className="ui-card-grid billing-plans">
        {(["standard", "business"] as const).map((plan) => {
          const selected = data.plans[plan];
          const additional = pending
            ? pending.extra
            : validExtra
              ? Number(extra)
              : 0;
          const full = selected.price + additional * data.extra;
          const discount = (pending ? pending.discount > 0 : data.available > 0)
            ? (full * data.percent) / 100
            : 0;
          const amount = full - discount;
          return (
            <Card key={plan} as="article" className="billing-stack">
              <div className="acct-actions">
                <Heading>{planName(plan)}</Heading>
                <Badge tone="info">
                  {formatMessage(
                    "Магазинов · {0}",
                    selected.stores + additional,
                  )}
                </Badge>
              </div>
              <Text tone="muted">
                {formatMessage(
                  "{0} в месяц · до {1} магазинов",
                  sum(selected.price),
                  selected.stores,
                )}
              </Text>
              {[
                t("Аналитика продаж, прибыли и остатков"),
                t("Прогноз продаж и план закупок"),
                t("Отзывы и автоматические ответы"),
                t("Отчёты и уведомления в Telegram"),
                formatMessage("До {0} сотрудников помимо владельца", data.coworkers[plan]),
              ].map((item) => (
                <Text key={item} className="billing-benefit">
                  <Check aria-hidden="true" />
                  {item}
                </Text>
              ))}
              {additional > 0 && (
                <Text>
                  {t("Дополнительные магазины")} · +
                  {sum(additional * data.extra)}
                </Text>
              )}
              {discount > 0 && (
                <Text>
                  {t("Реферальная скидка 10%")} · −{sum(discount)}
                </Text>
              )}
              <div className="acct-actions" aria-live="polite">
                <Text tone="muted">{t("Итого за месяц")}</Text>
                <NumberValue size="md">
                  {validExtra || pending ? sum(amount) : "—"}
                </NumberValue>
              </div>
              {!pending && !demo && (
                <Button
                  variant="primary"
                  disabled={busy || !data.sales || !validExtra}
                  loading={buying === plan}
                  onClick={() => buy(plan, amount)}
                >
                  {formatMessage("Купить «{0}» через Telegram", planName(plan))}
                </Button>
              )}
            </Card>
          );
        })}
      </div>
      {!demo && !renewalOnly && referral}
    </div>
  );
}
