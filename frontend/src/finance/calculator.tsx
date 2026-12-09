// Calculators: unit economics per product and Uzum logistics/storage by package volume.
// Pure arithmetic in the browser; rows and tariffs persist in localStorage. Product prefill uses the catalog API.
import { useEffect, useMemo, useState } from "react";
import { Calculator, Copy, Plus, Trash2 } from "@/icons";
import { Badge, Button, Card, Field, Heading, NumberValue } from "./ui/primitives";
import { Segments } from "./ui/segments";
import { Select } from "./ui/select";
import { api } from "./api";
import { money } from "./data";
import { useSession } from "./session";
import "./calculator.css";

type Row = {
  id: string;
  name: string;
  price: number;
  qty: number;
  cost: number;
  commission: number;
  tax: number;
  logistics: number;
  other: number;
};
type CatalogRow = {
  sku: string;
  title: string;
  store: string;
  price: number | null;
  cost: number | null;
  sold_90: number;
  revenue_90: number;
  commission_90: number;
  logistics_90: number;
};
type Tariffs = { base: number; perLiter: number; freeDays: number; t1: number; t2: number; t3: number; cap: number };

const ROWS_KEY = "birla.calc.rows";
const TARIFF_KEY = "birla.calc.tariffs";
const DIMS_KEY = "birla.calc.dims";
const DEFAULT_TARIFFS: Tariffs = { base: 5250, perLiter: 250, freeDays: 60, t1: 12, t2: 14, t3: 18, cap: 3000 };
const blank = (): Row => ({
  id: Math.random().toString(36).slice(2),
  name: "",
  price: 0,
  qty: 1,
  cost: 0,
  commission: 0,
  tax: 4,
  logistics: 0,
  other: 0,
});
const read = <T,>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
};
const num = (v: string) => {
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : `${v.toFixed(1).replace(".", ",")}%`);

export function unit(r: Row) {
  const revenue = r.price * r.qty;
  const commission = (revenue * r.commission) / 100;
  const logistics = r.logistics * r.qty;
  const tax = (revenue * r.tax) / 100;
  const payout = revenue - commission - logistics;
  const profit = payout - r.cost * r.qty - tax - r.other * r.qty;
  const invested = (r.cost + r.logistics + r.other) * r.qty;
  const share = 1 - (r.commission + r.tax) / 100;
  return {
    revenue,
    commission,
    logistics,
    tax,
    payout,
    profit,
    perUnit: r.qty ? profit / r.qty : 0,
    margin: revenue ? (profit / revenue) * 100 : null,
    roi: invested ? (profit / invested) * 100 : null,
    breakeven: share > 0 ? (r.cost + r.logistics + r.other) / share : null,
  };
}

export function volume(l: number, w: number, h: number, days: number, t: Tariffs) {
  const exact = (l * w * h) / 1_000_000;
  const liters = Math.max(1, Math.ceil(exact - 1e-9));
  const logistics = t.base + t.perLiter * (liters - 1);
  const rate = (d: number) => (d <= t.freeDays ? 0 : d <= 180 ? t.t1 : d <= 360 ? t.t2 : t.t3);
  const perDay = (d: number) => Math.min(t.cap, liters * rate(d));
  let storage = 0;
  for (let d = 1; d <= days; d++) storage += perDay(d);
  return { exact, liters, logistics, today: perDay(days), storage, total: logistics + storage };
}

function UnitTab({ live }: { live: boolean }) {
  const [rows, setRows] = useState<Row[]>(() => {
    const saved = read<Row[]>(ROWS_KEY, []);
    return saved.length ? saved : [blank()];
  });
  const [active, setActive] = useState(rows[0].id);
  const [catalog, setCatalog] = useState<CatalogRow[]>([]);
  useEffect(() => localStorage.setItem(ROWS_KEY, JSON.stringify(rows)), [rows]);
  useEffect(() => {
    if (!live) return;
    api<{ rows: CatalogRow[] }>("/api/birla/catalog/products")
      .then((r) => setCatalog(r.rows))
      .catch(() => setCatalog([]));
  }, [live]);
  const row = rows.find((r) => r.id === active) || rows[0];
  const res = unit(row);
  const set = (patch: Partial<Row>) => setRows((all) => all.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
  const fill = (sku: string) => {
    const p = catalog.find((c) => c.sku === sku);
    if (!p) return;
    set({
      name: p.title,
      price: p.price || 0,
      cost: p.cost || 0,
      commission: p.revenue_90 ? Math.round((p.commission_90 / p.revenue_90) * 1000) / 10 : row.commission,
      logistics: p.sold_90 ? Math.round(p.logistics_90 / p.sold_90) : row.logistics,
    });
  };
  const field = (label: string, key: keyof Row, unitLabel?: string) => (
    <Field
      label={unitLabel ? `${label}, ${unitLabel}` : label}
      inputMode="decimal"
      value={row[key] === 0 ? "" : String(row[key])}
      placeholder="0"
      onChange={(e) => set({ [key]: num(e.target.value) } as Partial<Row>)}
    />
  );
  const totals = rows.reduce(
    (a, r) => {
      const u = unit(r);
      return { revenue: a.revenue + u.revenue, payout: a.payout + u.payout, profit: a.profit + u.profit };
    },
    { revenue: 0, payout: 0, profit: 0 },
  );
  const tone = res.margin === null ? "neutral" : res.margin < 0 ? "danger" : res.margin < 15 ? "warning" : "success";
  return (
    <>
      <div className="ui-card-grid uc-grid">
        <Card as="section" className="uc-form">
          <div className="uc-head">
            <Heading level={2}>Расчёт</Heading>
            {catalog.length > 0 && (
              <Select
                label="Заполнить из товара"
                value=""
                onChange={fill}
                options={catalog.map((c) => ({ value: c.sku, label: `${c.title} · ${c.store}` }))}
              />
            )}
          </div>
          <Field label="Название товара" value={row.name} onChange={(e) => set({ name: e.target.value })} />
          <div className="uc-fields">
            {field("Цена продажи", "price", "сум")}
            {field("Количество", "qty", "шт.")}
            {field("Себестоимость", "cost", "сум")}
            {field("Комиссия", "commission", "%")}
            {field("Налог", "tax", "%")}
            {field("Логистика за 1 шт.", "logistics", "сум")}
            {field("Прочие расходы за 1 шт.", "other", "сум")}
          </div>
          <div className="uc-actions">
            <Button variant="outline" size="sm" onClick={() => {
              const copy = { ...row, id: blank().id, name: row.name ? row.name + " (копия)" : "" };
              setRows((all) => [...all, copy]);
              setActive(copy.id);
            }}>
              <Copy /> Дублировать
            </Button>
            <Button variant="outline" size="sm" onClick={() => set({ ...blank(), id: row.id })}>
              Очистить
            </Button>
          </div>
        </Card>
        <Card as="section" className="uc-result" aria-live="polite">
          <Heading level={2}>Результат</Heading>
          <div className="uc-metrics">
            <div><span>К выводу</span><NumberValue unit="сум" size="md">{money(Math.round(res.payout))}</NumberValue></div>
            <div><span>Чистая прибыль</span><NumberValue unit="сум" size="md">{money(Math.round(res.profit))}</NumberValue></div>
            <div><span>Комиссия</span><NumberValue unit="сум" size="sm">{money(Math.round(res.commission))}</NumberValue></div>
            <div><span>Логистика</span><NumberValue unit="сум" size="sm">{money(Math.round(res.logistics))}</NumberValue></div>
            <div><span>Налог</span><NumberValue unit="сум" size="sm">{money(Math.round(res.tax))}</NumberValue></div>
            <div><span>Прибыль за 1 шт.</span><NumberValue unit="сум" size="sm">{money(Math.round(res.perUnit))}</NumberValue></div>
          </div>
          <div className="uc-badges">
            <Badge tone={tone}>Маржа {pct(res.margin)}</Badge>
            <Badge tone={res.roi !== null && res.roi < 0 ? "danger" : "neutral"}>ROI {pct(res.roi)}</Badge>
            <Badge tone="neutral">
              Безубыточная цена {res.breakeven === null ? "—" : `${money(Math.ceil(res.breakeven))} сум`}
            </Badge>
          </div>
        </Card>
      </div>
      <Card as="section">
        <div className="uc-head">
          <Heading level={2}>Мои расчёты</Heading>
          <Button variant="primary" size="sm" onClick={() => {
            const r = blank();
            setRows((all) => [...all, r]);
            setActive(r.id);
          }}>
            <Plus /> Добавить товар
          </Button>
        </div>
        <div className="uc-table-wrap">
          <table className="uc-table">
            <thead>
              <tr>
                <th>Товар</th>
                <th>Цена</th>
                <th>Шт.</th>
                <th>Выручка</th>
                <th>К выводу</th>
                <th>Прибыль</th>
                <th>Маржа</th>
                <th>ROI</th>
                <th aria-label="Действия" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const u = unit(r);
                return (
                  <tr key={r.id} className={r.id === row.id ? "active" : ""}>
                    <td>
                      <Button variant="text" onClick={() => setActive(r.id)}>
                        {r.name || "Без названия"}
                      </Button>
                    </td>
                    <td>{money(r.price)}</td>
                    <td>{money(r.qty)}</td>
                    <td>{money(Math.round(u.revenue))}</td>
                    <td>{money(Math.round(u.payout))}</td>
                    <td className={u.profit < 0 ? "uc-neg" : ""}>{money(Math.round(u.profit))}</td>
                    <td>{pct(u.margin)}</td>
                    <td>{pct(u.roi)}</td>
                    <td>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Удалить расчёт"
                        disabled={rows.length === 1}
                        onClick={() => {
                          const rest = rows.filter((x) => x.id !== r.id);
                          setRows(rest);
                          if (r.id === row.id) setActive(rest[0].id);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Итого</td>
                <td />
                <td />
                <td>{money(Math.round(totals.revenue))}</td>
                <td>{money(Math.round(totals.payout))}</td>
                <td className={totals.profit < 0 ? "uc-neg" : ""}>{money(Math.round(totals.profit))}</td>
                <td>{pct(totals.revenue ? (totals.profit / totals.revenue) * 100 : null)}</td>
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </>
  );
}

function VolumeTab() {
  const [dims, setDims] = useState(() => read(DIMS_KEY, { l: 310, w: 200, h: 130, days: 90 }));
  const [t, setT] = useState<Tariffs>(() => ({ ...DEFAULT_TARIFFS, ...read<Partial<Tariffs>>(TARIFF_KEY, {}) }));
  useEffect(() => localStorage.setItem(DIMS_KEY, JSON.stringify(dims)), [dims]);
  useEffect(() => localStorage.setItem(TARIFF_KEY, JSON.stringify(t)), [t]);
  const r = useMemo(() => volume(dims.l, dims.w, dims.h, dims.days, t), [dims, t]);
  const tiers = [
    { label: `0–${t.freeDays} дн.`, rate: 0 },
    { label: `${t.freeDays + 1}–180 дн.`, rate: t.t1 },
    { label: "181–360 дн.", rate: t.t2 },
    { label: "361+ дн.", rate: t.t3 },
  ];
  const tierNow = dims.days <= t.freeDays ? 0 : dims.days <= 180 ? 1 : dims.days <= 360 ? 2 : 3;
  const dim = (label: string, key: "l" | "w" | "h" | "days") => (
    <Field
      label={label}
      inputMode="numeric"
      value={dims[key] ? String(dims[key]) : ""}
      placeholder="0"
      onChange={(e) => setDims({ ...dims, [key]: Math.min(key === "days" ? 1000 : 5000, num(e.target.value)) })}
    />
  );
  const tariff = (label: string, key: keyof Tariffs) => (
    <Field
      label={label}
      inputMode="numeric"
      value={String(t[key])}
      onChange={(e) => setT({ ...t, [key]: num(e.target.value) })}
    />
  );
  return (
    <div className="ui-card-grid uc-grid">
      <div className="ui-page">
        <Card as="section">
          <Heading level={2}>Размеры упаковки</Heading>
          <div className="uc-fields uc-fields-3">
            {dim("Длина, мм", "l")}
            {dim("Ширина, мм", "w")}
            {dim("Высота, мм", "h")}
          </div>
          <div className="uc-volume">
            <span>Объём</span>
            <NumberValue unit="л" size="md">
              {r.exact.toFixed(2).replace(".", ",")} → {r.liters}
            </NumberValue>
          </div>
          <div className="uc-fields">{dim("Срок хранения (оборачиваемость), дней", "days")}</div>
        </Card>
        <Card as="section">
          <Heading level={2}>Тарифы</Heading>
          <div className="uc-fields uc-fields-3">
            {tariff("Логистика за 1 л, сум", "base")}
            {tariff("Каждый следующий литр, сум", "perLiter")}
            {tariff("Бесплатно, дней", "freeDays")}
            {tariff(`${t.freeDays + 1}–180 дн., сум/л/день`, "t1")}
            {tariff("181–360 дн., сум/л/день", "t2")}
            {tariff("361+ дн., сум/л/день", "t3")}
            {tariff("Максимум в день, сум/шт.", "cap")}
          </div>
          <div className="uc-actions">
            <Button variant="outline" size="sm" onClick={() => setT(DEFAULT_TARIFFS)}>
              Сбросить тарифы
            </Button>
          </div>
        </Card>
      </div>
      <Card as="section" className="uc-result" aria-live="polite">
        <Heading level={2}>Результат за 1 шт.</Heading>
        <div className="uc-metrics">
          <div><span>Логистика за доставку</span><NumberValue unit="сум" size="md">{money(r.logistics)}</NumberValue></div>
          <div><span>Хранение в день</span><NumberValue unit="сум" size="md">{money(r.today)}</NumberValue></div>
          <div><span>Хранение за {dims.days} дн.</span><NumberValue unit="сум" size="sm">{money(r.storage)}</NumberValue></div>
          <div><span>Итого</span><NumberValue unit="сум" size="sm">{money(r.total)}</NumberValue></div>
        </div>
        <table className="uc-table uc-tiers">
          <thead>
            <tr>
              <th>Срок</th>
              <th>Сум/л/день</th>
              <th>За 1 шт./день</th>
            </tr>
          </thead>
          <tbody>
            {tiers.map((x, i) => (
              <tr key={x.label} className={i === tierNow ? "active" : ""}>
                <td>
                  {x.label} {i === tierNow && <Badge tone="warning">Вы здесь</Badge>}
                </td>
                <td>{x.rate ? money(x.rate) : "бесплатно"}</td>
                <td>{money(Math.min(t.cap, x.rate * r.liters))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export default function CalculatorPage() {
  const session = useSession();
  const [tab, setTab] = useState<"unit" | "volume">("unit");
  return (
    <div className="ui-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>
              <Calculator aria-hidden="true" className="uc-title-icon" /> Калькулятор
            </Heading>
            <p>Юнит-экономика и логистика</p>
          </div>
          <Segments<"unit" | "volume">
            label="Калькулятор"
            tabs
            panelId="calc-panel"
            value={tab}
            onChange={setTab}
            items={[
              ["unit", "Юнит-экономика"],
              ["volume", "Литраж и хранение"],
            ]}
          />
        </div>
      </Card>
      <div id="calc-panel" role="tabpanel" aria-labelledby={`${tab}-tab`} className="ui-page">
        {tab === "unit" ? <UnitTab live={session.mode === "live"} /> : <VolumeTab />}
      </div>
    </div>
  );
}
