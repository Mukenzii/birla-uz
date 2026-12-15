import { dateFormatter } from "./locale";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Calculator, ChartNoAxesCombined, Package, TrendingUp, Truck, Wallet } from "@/icons";
import { api } from "./api";
import { formatMessage, t as translate, useLanguage } from "./i18n";
import { getLocale } from "./locale";
import { demoRows, type ProductRow } from "./products";
import { useSession } from "./session";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, Field, Heading, Input, Text } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import {
  UZUM_TARIFFS, dimensionCheck, factsFromCatalog, logisticsByVolume, sensitivity, storageEstimate,
  unitEconomics, volumeLiters, type Category, type StockStatus, type UnitInput,
} from "./unit-economics";
import "./calculator.css";

type Mode = "new" | "own";
type LogisticsSource = "volume" | "fact" | "manual";
type Form = {
  mode: Mode; sku: string; name: string;
  price: string; cost: string; commissionPct: string; taxPct: string; adsPct: string;
  logisticsSource: LogisticsSource; logistics: string; factLogistics: number | null;
  length: string; width: string; height: string; category: Category; status: StockStatus; turnover: string;
  buyoutPct: string; returnCost: string; other: string; quantity: string; targetMarginPct: string; measured: string;
  filled: string[];
};

const STORAGE_KEY = "birla.calculator.v1";
const EMPTY: Form = {
  mode: "new", sku: "", name: "",
  price: "", cost: "", commissionPct: "", taxPct: "4", adsPct: "",
  logisticsSource: "volume", logistics: "", factLogistics: null,
  length: "", width: "", height: "", category: "standard", status: "new", turnover: "30",
  buyoutPct: "100", returnCost: "", other: "", quantity: "100", targetMarginPct: "20", measured: "",
  filled: [],
};
/** Illustrative values for the empty form; never presented as anyone's real product. */
const EXAMPLE: Partial<Form> = {
  name: "Пример: книга в твёрдой обложке",
  price: "89000", cost: "32000", commissionPct: "20", taxPct: "4", adsPct: "5",
  logisticsSource: "volume", length: "220", width: "150", height: "30", category: "standard", status: "new", turnover: "45",
  buyoutPct: "90", returnCost: "5250", other: "1500", quantity: "100", targetMarginPct: "20", measured: "",
};
const BUYOUT_ROWS = [100, 90, 80, 70];
const PRICE_COLUMNS = [-0.1, -0.05, 0, 0.05, 0.1];

function loadForm(): Form {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return saved && typeof saved === "object" ? { ...EMPTY, ...saved } : EMPTY;
  } catch {
    return EMPTY;
  }
}
const parse = (v: string) => {
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return v.trim() === "" || !Number.isFinite(n) ? null : n;
};
const decimals = (v: number, digits = 1) => String(Math.round(v * 10 ** digits) / 10 ** digits);

export default function CalculatorPage() {
  useLanguage();
  const session = useSession();
  const live = session.mode === "live";
  const [form, setForm] = useState<Form>(loadForm);
  const [rows, setRows] = useState<ProductRow[] | null>(null);
  const [rowsError, setRowsError] = useState("");
  const [query, setQuery] = useState("");
  const update = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch, filled: patch.filled ?? f.filled.filter((k) => !(k in patch)) }));

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(form)); } catch { /* private mode: keep in memory */ }
  }, [form]);
  useEffect(() => {
    if (form.mode !== "own") return;
    if (!live) { setRows(demoRows()); return; }
    let cancelled = false;
    api<{ rows: ProductRow[] }>("/api/birla/catalog/products")
      .then((d) => { if (!cancelled) { setRows(d.rows); setRowsError(""); } })
      .catch((e) => { if (!cancelled) setRowsError(e instanceof Error ? e.message : "Ошибка"); });
    return () => { cancelled = true; };
  }, [form.mode, live, session.generatedAt]);

  const nf = useMemo(() => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 }), [getLocale()]);
  const liters = useMemo(() => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 }), [getLocale()]);
  const sum = (v: number | null | undefined) => (v == null ? "—" : `${nf.format(Math.round(v)).replace(/\s/g, " ")} ${translate("сум")}`);
  const pct = (v: number | null | undefined, digits = 1) => (v == null ? "—" : `${new Intl.NumberFormat(getLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v * 100)}%`);

  const volume = volumeLiters(parse(form.length), parse(form.width), parse(form.height));
  const volumeFee = logisticsByVolume(volume?.billed ?? null);
  const turnover = parse(form.turnover);
  const storage = storageEstimate(volume?.billed ?? null, form.category, form.status, turnover);
  const logistics = form.logisticsSource === "volume" ? volumeFee
    : form.logisticsSource === "fact" ? form.factLogistics : parse(form.logistics);
  const input: UnitInput = {
    price: parse(form.price), cost: parse(form.cost), commissionPct: parse(form.commissionPct),
    taxPct: parse(form.taxPct), adsPct: parse(form.adsPct), logistics, storage: storage?.perUnit ?? null,
    buyoutPct: parse(form.buyoutPct), returnCost: parse(form.returnCost), other: parse(form.other),
    quantity: parse(form.quantity), targetMarginPct: parse(form.targetMarginPct),
  };
  const r = unitEconomics(input);
  const target = (input.targetMarginPct ?? 0) / 100;
  const grid = r ? sensitivity(input, [...new Set([input.buyoutPct ?? 100, ...BUYOUT_ROWS])].sort((a, b) => b - a), PRICE_COLUMNS) : [];
  const check = dimensionCheck(volume?.exact ?? null, parse(form.measured));
  const tone = (margin: number | null) => margin == null ? "neutral" : margin < 0 ? "loss" : margin < target ? "below" : "target";

  const products = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? [])
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
      .sort((a, b) => b.revenue_90 - a.revenue_90)
      .slice(0, 50);
  }, [rows, query]);
  const selected = rows?.find((p) => p.sku === form.sku) ?? null;

  function pickProduct(sku: string) {
    const row = rows?.find((p) => p.sku === sku);
    if (!row) return;
    const f = factsFromCatalog(row);
    const patch: Partial<Form> = { sku, name: row.title, factLogistics: f.logistics, length: "", width: "", height: "", measured: "" };
    const filled: string[] = [];
    if (f.price != null) { patch.price = String(f.price); filled.push("price"); }
    patch.cost = f.cost == null ? "" : String(f.cost);
    if (f.cost != null) filled.push("cost");
    if (f.commissionPct != null) { patch.commissionPct = decimals(f.commissionPct); filled.push("commissionPct"); }
    if (f.logistics != null) { patch.logisticsSource = "fact"; filled.push("logistics"); }
    else if (form.logisticsSource === "fact") patch.logisticsSource = "volume";
    if (f.buyoutPct != null) { patch.buyoutPct = decimals(f.buyoutPct); filled.push("buyoutPct"); }
    if (f.turnoverDays != null) { patch.turnover = String(f.turnoverDays); patch.status = "old"; filled.push("turnover"); }
    update({ ...patch, filled });
  }
  const fromData = (key: string) => form.filled.includes(key) ? "Из ваших заказов за 90 дней" : undefined;

  const field = (key: keyof Form, label: string, hint?: string, placeholder = "0") => (
    <Field label={label} hint={hint ?? fromData(key)} inputMode="decimal" placeholder={placeholder}
      value={String(form[key] ?? "")} onChange={(e) => update({ [key]: e.target.value } as Partial<Form>)} />
  );

  const breakdown = r ? [
    { key: "cost", label: "Себестоимость", value: r.cost },
    { key: "commission", label: "Комиссия Uzum", value: r.commission },
    { key: "logistics", label: "Логистика", value: r.logistics },
    { key: "storage", label: "Хранение", value: r.storage },
    { key: "returns", label: "Возвраты", value: r.returns },
    { key: "ads", label: "Реклама", value: r.ads },
    { key: "tax", label: "Налог", value: r.tax },
    { key: "other", label: "Прочие расходы", value: r.other },
  ].filter((x) => x.value == null || x.value > 0) : [];
  const status = r?.margin == null ? null : r.margin < 0 ? ["danger", "Убыток"] as const
    : r.margin < target ? ["warning", "Ниже целевой маржи"] as const : ["success", "Целевая маржа достигнута"] as const;

  return (
    <div className="ui-page calc-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Калькулятор")}</Heading>
            <p>{translate("Юнит-экономика товара на Uzum · расчёт на 1 выкупленную единицу")}</p>
          </div>
        </div>
      </Card>
      <Card className="ui-page-filters">
        <div className="calc-heading-actions">
          <Segments<Mode> label={translate("Режим")} value={form.mode}
            items={[["new", "Новый товар"], ["own", "Мой товар"]]}
            onChange={(mode) => mode !== form.mode && setForm({
              ...EMPTY, mode,
              taxPct: form.taxPct, adsPct: form.adsPct, returnCost: form.returnCost, other: form.other,
              quantity: form.quantity, targetMarginPct: form.targetMarginPct,
            })} />
          {form.mode === "new" && <Button variant="secondary" size="md" className="calc-head-button" onClick={() => update({ ...EMPTY, ...EXAMPLE, filled: [] })}>{translate("Пример")}</Button>}
          <Button variant="secondary" size="md" className="calc-head-button" onClick={() => setForm({ ...EMPTY, mode: form.mode })}>{translate("Сбросить")}</Button>
        </div>
      </Card>

      <section className="ui-metric-grid" aria-label={translate("Итоги на 1 шт.")}>
        <MetricCard icon={<Wallet />} name={translate("На вывод с 1 шт.")} value={r ? nf.format(Math.round(r.payout)) : "—"} unit={translate(r ? "сум" : "")}
          note={translate("После комиссии, логистики, хранения и возвратов")} />
        <MetricCard icon={<TrendingUp />} name={translate("Прибыль с 1 шт.")} value={r?.profit == null ? "—" : nf.format(Math.round(r.profit))} unit={translate(r?.profit == null ? "" : "сум")}
          note={translate(r && r.cost == null ? "Укажите себестоимость" : "После всех расходов и налога")} />
        <MetricCard icon={<ChartNoAxesCombined />} name={translate("Маржа")} value={pct(r?.margin ?? null)}
          note={translate(formatMessage("Цель: {0}%", form.targetMarginPct || "0"))} />
        <MetricCard icon={<Calculator />} name="ROI" value={pct(r?.roi ?? null, 0)} note={translate("Прибыль к себестоимости")} />
      </section>

      <div className="calc-layout">
        <Card as="section" className="calc-form">
          <Heading level={2}>{translate("Параметры")}</Heading>

          {form.mode === "own" && (
            <Group title={translate("Товар")}>
              {rowsError && <Text tone="muted" size="label">{translate(rowsError)}</Text>}
              {!rows && !rowsError && <Text tone="muted" size="label">{translate("Загружаем ваши товары…")}</Text>}
              {rows && rows.length === 0 && <Text tone="muted" size="label">{translate("Товаров пока нет. Подключите магазин или используйте режим «Новый товар».")}</Text>}
              {rows && rows.length > 0 && <>
                <Input type="search" placeholder={translate("Поиск по названию или SKU")} aria-label={translate("Поиск товара")}
                  value={query} onChange={(e) => setQuery(e.target.value)} />
                <Select label={translate("Товар")} value={form.sku} onChange={pickProduct} className="calc-product-select"
                  options={products.map((p) => ({ value: p.sku, label: `${p.title} · ${p.sku}` }))}
                  displayValue={selected ? selected.title : translate("Выберите товар")} icon={<Package />} />
                {selected && <Text tone="muted" size="caption">
                  {translate(formatMessage("Данные за 90 дней: продано {0} шт., выкуп {1}.", nf.format(selected.sold_90), pct(selected.buyout, 0)))}
                  {selected.cost == null && ` ${translate("Себестоимость не указана — введите её ниже или на странице «Товары».")}`}
                </Text>}
              </>}
            </Group>
          )}
          {form.mode === "new" && (
            <Group title={translate("Товар")}>
              <Field label={translate("Название")} placeholder={translate("Например: книга в твёрдой обложке")} value={form.name}
                onChange={(e) => update({ name: e.target.value })} />
            </Group>
          )}

          <Group title={translate("Цена и закупка")}>
            <div className="calc-fields">
              {field("price", "Цена продажи, сум")}
              {field("cost", "Себестоимость, сум", fromData("cost") ?? "Закупка и доставка до склада за 1 шт.")}
            </div>
          </Group>

          <Group title={translate("Комиссия, налог и реклама")}>
            <div className="calc-fields calc-fields-3">
              {field("commissionPct", "Комиссия, %")}
              {field("taxPct", "Налог, %", "От цены продажи")}
              {field("adsPct", "Реклама, %", "Доля от цены")}
            </div>
          </Group>

          <Group title={translate("Логистика и хранение")}>
            <Segments<LogisticsSource> label={translate("Логистика")} value={form.logisticsSource} className="calc-segments"
              items={[["volume", "По габаритам"], ...(form.factLogistics != null ? [["fact", "Факт за 90 дней"] as const] : []), ["manual", "Вручную"]]}
              onChange={(logisticsSource) => update({ logisticsSource })} />
            {form.logisticsSource === "manual" && field("logistics", "Логистика за 1 доставку, сум")}
            {form.logisticsSource === "fact" && <Text tone="muted" size="label">
              {translate(formatMessage("Средняя логистика по вашим заказам: {0} за 1 шт.", sum(form.factLogistics)))}
            </Text>}
            <div className="calc-fields calc-fields-3">
              {field("length", "Длина, мм")}
              {field("width", "Ширина, мм")}
              {field("height", "Высота, мм")}
            </div>
            <div className="calc-fields">
              <div className="ui-field">
                <span className="calc-label">{translate("Категория")}</span>
                <Select label={translate("Категория")} value={form.category} onChange={(v) => update({ category: v as Category })}
                  options={[{ value: "standard", label: "Стандартная" }, { value: "fashion", label: "Одежда и обувь" }]} />
              </div>
              {field("turnover", "Оборачиваемость, дней", fromData("turnover") ?? "Сколько дней товар лежит на складе")}
            </div>
            <Segments<StockStatus> label={translate("Статус товара")} value={form.status} className="calc-segments"
              items={[["new", "Новый сток"], ["old", "Уже на складе"]]} onChange={(status) => update({ status })} />
            {!volume && <Text tone="muted" size="caption">{translate("Укажите габариты упаковки, чтобы учесть хранение и логистику по объёму.")}</Text>}
          </Group>

          <Group title={translate("Возвраты и прочее")}>
            <div className="calc-fields calc-fields-3">
              {field("buyoutPct", "Выкуп, %", fromData("buyoutPct") ?? "Доля выкупленных из выданных")}
              {field("returnCost", "Расход на 1 возврат, сум", "Логистика возврата и др.")}
              {field("other", "Прочие расходы, сум", "Упаковка, маркировка за 1 шт.")}
            </div>
          </Group>

          <Group title={translate("Партия и цель")}>
            <div className="calc-fields">
              {field("quantity", "Партия, шт.")}
              {field("targetMarginPct", "Целевая маржа, %")}
            </div>
          </Group>
        </Card>

        <div className="calc-results">
          <Card as="section">
            <div className="calc-card-head">
              <Heading level={2}>{translate("Из чего складывается цена")}</Heading>
              {status && <Badge tone={status[0]}>{translate(status[1])}</Badge>}
            </div>
            {!r ? <Text tone="muted" size="label">{translate("Введите цену продажи, чтобы увидеть расчёт.")}</Text> : <>
              <div className="calc-stack" role="img" aria-label={translate("Доли расходов и прибыли в цене")}>
                {breakdown.filter((b) => b.value).map((b) => (
                  <span key={b.key} className={`calc-seg calc-seg-${b.key}`} style={{ flexGrow: Math.max(0, b.value!) }} title={translate(b.label)} />
                ))}
                {r.profit != null && r.profit > 0 && <span className="calc-seg calc-seg-profit" style={{ flexGrow: r.profit }} title={translate("Прибыль")} />}
              </div>
              <dl className="calc-rows">
                <Row label={translate("Цена продажи")} value={sum(r.price)} share="100%" strong />
                {breakdown.map((b) => (
                  <Row key={b.key} label={b.label} dot={b.key} value={b.value == null ? translate("не указана") : `− ${sum(b.value)}`}
                    share={b.value == null ? "" : pct(b.value / r.price)} />
                ))}
                <Row label={r.profit != null && r.profit < 0 ? "Убыток" : "Прибыль"} dot={r.profit != null && r.profit < 0 ? "loss" : "profit"}
                  value={sum(r.profit)} share={pct(r.margin)} strong />
              </dl>
            </>}
          </Card>

          <Card as="section">
            <Heading level={2}>{translate("Ориентиры цены")}</Heading>
            <dl className="calc-rows">
              <Row label={translate("Цена безубыточности")} value={sum(r?.breakEvenPrice)} note={translate("Прибыль = 0 при текущих расходах")} />
              <Row label={formatMessage("Цена для маржи {0}%", form.targetMarginPct || "0")} value={sum(r?.targetPrice)} />
              <Row label={formatMessage("Максимальная себестоимость для маржи {0}%", form.targetMarginPct || "0")} value={sum(r?.maxCost)}
                note={translate("При текущей цене продажи")} />
            </dl>
          </Card>

          {r?.batch && (
            <Card as="section">
              <Heading level={2}>{translate(formatMessage("Партия {0} шт.", nf.format(r.batch.quantity)))}</Heading>
              <dl className="calc-rows">
                <Row label={translate("Выручка")} value={sum(r.batch.revenue)} />
                <Row label={translate("На вывод")} value={sum(r.batch.payout)} />
                <Row label={translate("Вложения в закупку")} value={sum(r.batch.investment)} />
                <Row label={translate("Прибыль")} value={sum(r.batch.profit)} strong />
              </dl>
              <Text tone="muted" size="caption">{translate("Если все единицы партии будут выкуплены по текущим условиям.")}</Text>
            </Card>
          )}

          {r && (
            <Card as="section">
              <div className="calc-card-head">
                <div className="calc-card-title">
                  <Heading level={2}>{translate("Чувствительность маржи")}</Heading>
                  <Text tone="muted" size="caption">{translate("Как меняется маржа при другом выкупе и цене. Остальные параметры прежние.")}</Text>
                </div>
              </div>
              <div className="table-scroll calc-sens-scroll">
                <table className="calc-sens">
                  <thead>
                    <tr>
                      <th scope="col">{translate("Выкуп \\ цена")}</th>
                      {PRICE_COLUMNS.map((c) => <th scope="col" key={c}>{c === 0 ? translate("Текущая") : `${c > 0 ? "+" : "−"}${Math.abs(c * 100)}%`}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {grid.map((row) => (
                      <tr key={row.buyoutPct} className={row.buyoutPct === (input.buyoutPct ?? 100) ? "current" : ""}>
                        <th scope="row">{decimals(row.buyoutPct)}%</th>
                        {row.cells.map((c) => <td key={c.change} className={`calc-tone-${tone(c.margin)}`}>{pct(c.margin)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card as="section">
            <div className="calc-card-head">
              <Heading level={2}>{translate("Логистика и хранение")}</Heading>
              <Truck className="calc-head-icon" aria-hidden="true" />
            </div>
            <dl className="calc-rows">
              <Row label={translate("Объём упаковки")}
                value={volume ? `${liters.format(volume.exact)} ${translate("л")} → ${volume.billed} ${translate("л")}` : "—"}
                note={translate("Округляется вверх до целого литра")} />
              <Row label={translate("Логистика за 1 доставку")} value={sum(volumeFee)}
                note={volume ? `${nf.format(UZUM_TARIFFS.logistics.base)} + ${volume.billed - 1} × ${UZUM_TARIFFS.logistics.perExtraLiter}` : undefined} />
              <Row label={translate("Хранение в день")} value={sum(storage?.perDay)}
                note={!storage ? undefined : storage.capped ? translate("Достигнут дневной максимум")
                  : storage.tier.rate ? formatMessage("{0} сум × {1} л", storage.tier.rate, volume?.billed ?? 0)
                  : translate("Оборачиваемость до 60 дней — без оплаты")} />
              <Row label={translate("Хранение на 1 шт.")} value={sum(storage?.perUnit)}
                note={!storage || !storage.perDay ? undefined : storage.freeDays
                  ? formatMessage("{0} платных дней из {1}: первые {2} дней бесплатно", storage.chargeableDays, nf.format(turnover ?? 0), storage.freeDays)
                  : formatMessage("{0} дней на складе", storage.chargeableDays)} />
            </dl>
            <div className="calc-tiers" aria-label={translate("Тарифная сетка хранения")}>
              {UZUM_TARIFFS.storage[form.category].tiers.map((tier) => {
                const active = storage?.tier === tier;
                return (
                  <div key={tier.from} className={active ? "calc-tier active" : "calc-tier"}>
                    <span>{tier.to == null ? formatMessage("{0}+ дней", tier.from) : formatMessage("{0}–{1} дней", tier.from, tier.to)}</span>
                    <span>{tier.rate ? formatMessage("{0} сум/л в день", tier.rate) : translate("Бесплатно")}</span>
                  </div>
                );
              })}
              <Text tone="muted" size="caption">
                {translate(formatMessage("Максимум {0} в день за товар. Новый сток: первые {1} дней бесплатно.",
                  sum(UZUM_TARIFFS.storage[form.category].capPerDay), UZUM_TARIFFS.storage[form.category].freeDaysNew))}
              </Text>
            </div>
            <div className="calc-vgh">
              {field("measured", "Объём по замеру склада, л", "Проверка штрафа за несоответствие габаритов")}
              {check && (
                <Text size="label" className={check.penalty ? "calc-text-danger" : "calc-text-success"}>
                  {check.penalty
                    ? translate(formatMessage("Разница {0} — больше 30%. Возможен штраф {1}. Исправьте габариты в карточке.", pct(check.difference, 0), sum(check.penalty)))
                    : translate(formatMessage("Разница {0} — в пределах 30%, штрафа нет.", pct(check.difference, 0)))}
                </Text>
              )}
              {!volume && form.measured && <Text tone="muted" size="caption">{translate("Сначала укажите габариты упаковки.")}</Text>}
            </div>
          </Card>

          <Text tone="muted" size="caption" className="calc-note">
            {translate(formatMessage("Тарифы Uzum с {0} не сверены с официальными условиями, поэтому логистика по габаритам и хранение — оценка.",
              dateFormatter( { day: "numeric", month: "long", year: "numeric" }).format(new Date(UZUM_TARIFFS.effective + "T12:00:00Z"))))}
          </Text>
        </div>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="calc-group">
      <legend>{translate(title)}</legend>
      {children}
    </fieldset>
  );
}

function Row({ label, value, share, note, dot, strong }: { label: string; value: string; share?: string; note?: string; dot?: string; strong?: boolean }) {
  return (
    <div className={strong ? "calc-row strong" : "calc-row"}>
      <dt>
        {dot && <span className={`calc-dot calc-seg-${dot}`} aria-hidden="true" />}
        <span>{translate(label)}{note && <small>{translate(note)}</small>}</span>
      </dt>
      <dd>
        <span>{translate(value)}</span>
        {share !== undefined && <small>{translate(share)}</small>}
      </dd>
    </div>
  );
}
