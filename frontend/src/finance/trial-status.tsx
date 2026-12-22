import { RisingDust } from "./rising-dust";
import { pricingCopy } from "../../../landing/src/pricing-copy";
import { Check, Clock } from "@/icons";
import { t, formatMessage, useLanguage } from "./i18n";
import { dateFormatter } from "./locale";
import { Button, Card, Heading, Text } from "./ui/primitives";
import type { Access } from "./subscription-gate";
import "../../../landing/src/raised-button.css";
import "./trial-status.css";

const DAY = 86400;
type Trial = { days: number; duration: number; date: string };

export function trialStatus(access: Access | null): Trial | null {
  if (!access?.allowed || !access.can_manage || !access.trial_until || access.valid_until !== access.trial_until) return null;
  return {
    duration: access.trial_days,
    days: Math.max(1, Math.ceil((access.trial_until - access.now) / DAY)),
    date: dateFormatter({ day: "numeric", month: "long", timeZone: "Asia/Tashkent" }).format(new Date(access.trial_until * 1000)),
  };
}

type Props = { trial: Trial; choose: () => void };
function remainingDays(days: number) {
  return days === 1 ? t("Остался 1 день") : days < 5
    ? formatMessage("Осталось {0} дня", days) : formatMessage("Осталось {0} дней", days);
}

export function TrialMeter({trial, choose}: Props) {
  const {days} = trial;
  return <Button variant="text" className="trial-meter" onClick={choose}>
    <Text as="span" size="caption" tone="muted">{t("Пробный период")}</Text>
    <span>{remainingDays(days)}</span>
    <span aria-hidden="true" className="trial-track">
      <span style={{width: Math.min(days * 100 / trial.duration, 100) + "%"}} />
    </span>
  </Button>;
}

export function TrialNotice({trial, choose}: Props) {
  return <div className="trial-notice">
    <span className="trial-clock"><Clock size={20} aria-hidden="true" /></span>
    <div>
      <Heading level={2}>{remainingDays(trial.days)}</Heading>
      <Text size="label" tone="muted">{formatMessage("Пробный период закончится {0}", trial.date)}</Text>
    </div>
    <Button className="head-btn raised-btn" variant="primary" size="md" onClick={choose}>{t("Выбрать тариф")}</Button>
  </div>;
}

export function TrialEnd({choose, trial}: { choose?: () => void; trial: boolean }) {
  const { all, features } = pricingCopy[useLanguage()];
  return <div className="ui-page trial-end">
    <Card className="trial-summary">
      <RisingDust />
      <div>
        <img className="trial-diamond" src="/brand/trial-diamond.svg" alt="" width="56" height="56" />
        <Heading level={1}>{t(trial ? "Пробный период закончился" : "Срок подписки истёк")}</Heading>
        <Text tone="muted">{choose ? t("Данные магазина сохранены. Выберите тариф, чтобы продолжить работу в Birla без повторного подключения магазина") : t("Попросите владельца рабочего пространства продлить подписку")}</Text>
      </div>
      {choose && <Button className="head-btn raised-btn" variant="primary" size="lg" onClick={choose}>{t("Выбрать тариф")}</Button>}
    </Card>
    <Card className="trial-benefits">
      <Heading>{all}</Heading>
      <ul>
        {features.map(([title, detail]) => (
          <li key={title}>
            <Check size={20} aria-hidden="true" />
            <div>
              <Heading level={3}>{title}</Heading>
              <Text size="label" tone="muted">{detail}</Text>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  </div>;
}
