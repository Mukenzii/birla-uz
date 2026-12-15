import { useEffect, useState } from "react";
import { Calculator, ChartNoAxesCombined, Wallet, TrendingUp } from "@/icons";
import { t, useLanguage } from "./i18n";
import { getLocale } from "./locale";
import { Badge, Button, Card, Field, Heading, Text } from "./ui/primitives";
import { MetricCard } from "./ui/metric-card";
import { parseAmount, simpleProfit } from "./simple-profit";
import "./calculator.css";

const KEY = "birla.calculator.simple.v1";
const EMPTY = { cost: "", price: "", commission: "0", tax: "0", logistics: "0", other: "0" };
type Form = typeof EMPTY;
function load(): Form {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    return Object.fromEntries(Object.entries(EMPTY).map(([key, value]) => [key, typeof saved?.[key] === "string" ? saved[key] : value])) as Form;
  } catch { return EMPTY; }
}

export default function SimpleCalculator() {
  useLanguage();
  const [form, setForm] = useState(load);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(form)); } catch { /* memory-only in private mode */ } }, [form]);
  const input = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, parseAmount(value)])) as Parameters<typeof simpleProfit>[0];
  const result = simpleProfit(input);
  const nf = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 });
  const money = (value: number | null | undefined) => value == null ? "—" : nf.format(value);
  const hasFees = [input.commission, input.tax, input.logistics, input.other].some(n => n != null && n > 0);
  const field = (key: keyof Form, label: string, percent = false) => {
    const invalid = form[key].trim() !== "" && (input[key] === null || (percent && input[key]! > 100) || (key === "price" && input.price === 0));
    return <Field label={t(label)} inputMode="decimal" value={form[key]} placeholder="0"
      aria-invalid={invalid || undefined} hint={invalid ? t(percent ? "Введите число от 0 до 100." : "Введите корректную сумму.") : undefined}
      onChange={e => setForm(previous => ({ ...previous, [key]: e.target.value }))} />;
  };
  return <div className="ui-page calc-page">
    <Card as="section" className="page-heading">
      <div className="heading-row"><div><Heading level={1}>{t("Калькулятор прибыли")}</Heading><p>{t("Себестоимость и цена продажи — результат сразу, на одну единицу товара.")}</p></div>
        <Button variant="secondary" onClick={() => setForm({ ...EMPTY })}>{t("Сбросить")}</Button>
      </div>
    </Card>
    <Card as="section" className="calc-form">
      <div className="calc-fields">
        {field("cost", "Себестоимость, сум")}
        {field("price", "Цена продажи, сум")}
      </div>
      <details className="calc-fee-settings">
        <summary>{t("Комиссия и расходы")} · {result ? `${money(result.fees)} ${t("сум / шт.")}` : t("Настроить")}</summary>
        <Text tone="muted">{t("Укажите комиссию вашей категории и расходы. Эти значения сохраняются на этом устройстве.")}</Text>
        <div className="calc-fields">
          {field("commission", "Комиссия маркетплейса, %", true)}
          {field("tax", "Налог с продажи, %", true)}
          {field("logistics", "Логистика за единицу, сум")}
          {field("other", "Другие расходы за единицу, сум")}
        </div>
      </details>
      {!hasFees && <Text tone="muted">{t("Комиссия и расходы пока равны нулю. Добавьте их для точного расчёта.")}</Text>}
    </Card>
    <section className="ui-metric-grid" aria-label={t("Результат расчёта")}>
      <MetricCard icon={<Wallet />} name={t("Все расходы без себестоимости")} value={money(result?.fees)} unit={t("сум")}
        note={t("Комиссия, налог, логистика и другие расходы")} />
      <MetricCard icon={<TrendingUp />} name={t("Прибыль с 1 шт.")} value={money(result?.profit)} unit={t("сум")}
        note={t("Цена продажи минус себестоимость и расходы")} />
      <MetricCard icon={<ChartNoAxesCombined />} name={t("Маржа")} value={result ? `${new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(result.margin * 100)}%` : "—"}
        note={t("Доля прибыли в цене продажи")} />
      <MetricCard icon={<Calculator />} name={t("Цена без убытка")} value={money(result?.breakEven)} unit={t("сум")}
        note={t(result && result.breakEven === null ? "При таких процентах расходы не окупаются" : "Минимальная цена, покрывающая все расходы")} />
    </section>
    <Card as="section" className="calc-form">
      <div role="status" aria-live="polite">
        {result ? <Badge tone={result.profit < 0 ? "danger" : result.profit > 0 ? "success" : "neutral"}>{t(result.profit < 0 ? "Продажа в убыток" : result.profit > 0 ? "Продажа с прибылью" : "Без прибыли и убытка")}</Badge>
          : <Text tone="muted">{t("Введите себестоимость и цену продажи, чтобы увидеть результат.")}</Text>}
      </div>
      {result && <dl className="calc-rows">
        {([["Комиссия маркетплейса", result.commissionFee], ["Налог", result.taxFee], ["Логистика", input.logistics], ["Прочие расходы", input.other]] as const).map(([label, value]) =>
          <div className="calc-row" key={label}><dt>{t(label)}</dt><dd>{money(value)} {t("сум")}</dd></div>)}
      </dl>}
      <Text tone="muted" size="label">{t("Оценка по указанным расходам. Возвраты, хранение и реклама учитываются только если вы добавили их в другие расходы.")}</Text>
    </Card>
  </div>;
}
