import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { t as translate, formatMessage, useLanguage } from "./i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Legend, Line, XAxis, YAxis } from "recharts";
import { AlertCircle, RefreshCw, Wand } from "@/icons";
import { api, ApiError } from "./api";
import { useSelectedShop } from "./store-scope";
import { compact, delta, percent } from "./buyouts-data";
import { dateCell, money, shortDate } from "./data";
import { BirlaChart, Tooltip } from "./ui/charts";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading } from "./ui/primitives";
import ForecastComparison, { signedMoney, signedPercent, type ForecastComparisonData } from "./forecast-comparison";
import { forecastChartRows, type ForecastChartRow } from "./forecast-chart-data";
import "./forecast.css";

type Tone = "danger" | "warning" | "success" | "neutral";
type Day = { day: string; units: number; amount: number };
type Point = { day: string; value: number; low: number; high: number; units: number };
type Sku = {
  sku: string; title: string; store: string; stock: number; fbo: number; per_day: number;
  days_left: number | null; runs_out: string | null; reorder: number; change: number | null;
};
type Advice = { tone: Tone; code: string; title: string; text: string; values: number[]; product?: string; sku?: string };
type AiItem = { title: string; text: string; tone: Tone };
type AiResult = { items: AiItem[]; generated_at: string; model: string };
type Forecast = {
  generated_at: string;
  comparison: ForecastComparisonData;
  ready: boolean;
  quality: { days: number; wape: number | null; baseline_wape: number | null; units_wape: number | null; trained_through: string | null; history_days: number; stale: boolean; stores: { id: string; name: string; history_days: number; method: string }[] };
  reference: Record<"day" | "week" | "month", { days: number; units: number; amount: number }>;

  history: Day[];
  forecast: Point[];
  totals: {
    amount_7: number; amount_30: number; amount_30_low: number; amount_30_high: number; units_30: number;
    past_amount_30: number; past_units_30: number; trend: number | null; restock: number;
  };
  skus: Sku[];
  advice: Advice[];
  ai: { configured: boolean; model: string; result: AiResult | null };
};
type Row = ForecastChartRow & { label: string };

const SHOWN = 12;
const time = (iso: string) => iso.slice(11, 16);

export default function ForecastPage() {
  const lang = useLanguage();
  const [shop] = useSelectedShop();
  const [data, setData] = useState<Forecast | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [all, setAll] = useState(false);
  const [ai, setAi] = useState<AiResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const freshAi = useRef(false);   // the Refresh button also asks ChatGPT again
  const aiRun = useRef(0);         // only the latest request may update the card

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setData(null); setAi(null); setAiBusy(false);
    setError("");
    api<Forecast>(`/api/birla/forecast?lang=${lang}&shop=${encodeURIComponent(shop)}`)
      .then((d) => {
        if (!alive) return;
        setData(d); setAi(d.ai.result); setAiError("");
        const fresh = freshAi.current;
        freshAi.current = false;
        if (d.ready && d.ai.configured && (fresh || !d.ai.result)) void askAi(fresh);
      })
      .catch((e: unknown) => alive && setError(e instanceof ApiError ? e.message : "Не удалось загрузить данные"))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; aiRun.current++; };
  }, [tick, lang, shop]);

  // Runs on its own after the forecast loads. If the same advice is already being prepared
  // (another tab, a quick reload) the server answers 409, so wait and ask again for the cached result.
  async function askAi(fresh: boolean) {
    const run = ++aiRun.current;
    setAiBusy(true);
    setAiError("");
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const result = await api<AiResult>("/api/birla/forecast/ai", { method: "POST", body: { lang, shop, fresh: fresh && attempt === 0 } });
        if (run === aiRun.current) { setAi(result); setAiBusy(false); }
        return;
      } catch (e: unknown) {
        if (run !== aiRun.current) return;
        if (e instanceof ApiError && e.status === 409 && e.message === "Совет уже готовится.") {
          await new Promise((r) => setTimeout(r, 3000));
          if (run !== aiRun.current) return;
          continue;
        }
        setAiError(e instanceof ApiError ? e.message : "ChatGPT не ответил. Попробуйте позже.");
        setAiBusy(false);
        return;
      }
    }
    if (run === aiRun.current) { setAiError("ChatGPT не ответил. Попробуйте позже."); setAiBusy(false); }
  }

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    return forecastChartRows(data).map(r => ({ ...r, label: dateCell(r.day) }));
  }, [data]);

  const t = data?.totals;
  const skus = data ? (all ? data.skus : data.skus.slice(0, SHOWN)) : [];
  const range = data?.forecast.length ? `${shortDate(data.forecast[0].day)} — ${shortDate(data.forecast[data.forecast.length - 1].day)}` : "";

  return (
    <div className="ui-page fc-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Прогноз и советы")}</Heading>
            {range && <p>{range}</p>}
          </div>
          <Button variant="outline" loading={loading} onClick={() => { freshAi.current = true; setTick((n) => n + 1); }}>
            {!loading && <RefreshCw aria-hidden="true" />}
            {translate("Обновить")}
          </Button>
        </div>
      </Card>

      {error && (
        <Card className="fc-state">
          <AlertCircle aria-hidden="true" />
          <span>{diagnosticText(error)}</span>
          <Button variant="outline" size="sm" onClick={() => setTick((n) => n + 1)}>{translate("Повторить")}</Button>
        </Card>
      )}
      {!data && !error && <Skeleton shape="report" />}
      {data && !data.ready && <><Card className="fc-state">{translate("Прогноз появится после синхронизации")}</Card><ForecastComparison data={data.comparison} /></>}

      {data && data.ready && t && (
        <>
          <div className="ui-metric-grid" aria-busy={loading || undefined}>
            <MetricCard name={translate("Заказы на 7 дней")} value={compact(t.amount_7)} unit={translate("сум")} note={formatMessage("{0} сум", money(t.amount_7))} />
            <MetricCard name={translate("Заказы на 30 дней")} value={compact(t.amount_30)} unit={translate("сум")}
              note={formatMessage("{0} — {1} сум", compact(t.amount_30_low), compact(t.amount_30_high))} change={delta(t.amount_30, t.past_amount_30)} />
            <MetricCard name={translate("Штук на 30 дней")} value={money(t.units_30)} unit={translate("шт.")}
              note={formatMessage("{0} шт. в день", money(Math.round(t.units_30 / 30)))} change={delta(t.units_30, t.past_units_30)} />
            <MetricCard name={translate("Тренд за 4 недели")} value={t.trend === null ? "—" : (t.trend > 1 ? "+" : "") + percent((t.trend - 1) * 100)}
              note={formatMessage("{0} SKU пора пополнить", t.restock)} />
          </div>

          <Card as="section" className="fc-card">
            <Heading level={2}>{translate("На чём основан прогноз")}</Heading>
            <div className="fc-result-totals">
              {(["day", "week", "month"] as const).map((period, i) => <div key={period}>
                <span>{translate(["Последний полный день", "Последние 7 дней", "Последние 30 дней"][i])}</span>
                <strong>{money(data.reference[period].units)} <small>{translate("шт.")}</small></strong>
                <span>{formatMessage("{0} сум", money(data.reference[period].amount))}</span>
              </div>)}
            </div>
            <p className="fc-muted">{formatMessage("Данные по {0} · {1} дней истории. Каждый магазин рассчитывается отдельно: количество заказов и его средняя цена. Итоги согласованы с недельным и месячным прогнозом.", data.quality.trained_through ? shortDate(data.quality.trained_through) : "—", data.quality.history_days)}</p>
            {data.quality.stores.some(s => s.method === "short_history") && <p className="fc-muted">{formatMessage("Магазинов с короткой историей: {0}. Для них сохранён базовый расчёт; точность пока ниже.", data.quality.stores.filter(s => s.method === "short_history").length)}</p>}
            {data.quality.history_days < 30 && <p className="fc-muted">{translate("Месячный итог пока включает только доступные дни.")}</p>}
            {data.quality.stale && <p className="fc-error">{translate("Данные устарели. Синхронизируйте магазины в настройках, чтобы уточнить прогноз.")}</p>}
            <p className="fc-muted">{data.quality.days >= 7 && data.quality.wape !== null
              ? formatMessage("Проверка прогноза на завтра: ошибка суммы {0}%, количества {1}% за {2} дней. Меньше — лучше. Проверка по текущей истории не гарантирует будущие продажи.", data.quality.wape.toLocaleString(lang === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 1 }), data.quality.units_wape === null ? "—" : data.quality.units_wape.toLocaleString(lang === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 1 }), data.quality.days)
              : translate("Пока мало истории для проверки точности. Диапазон показывает неопределённость прогноза.")}</p>
          </Card>

          <Card as="section" className="fc-card">
            <div className="fc-card-head">
              <Heading level={2}>{translate("Сумма заказов: факт и прогноз")}</Heading>
            </div>
            <BirlaChart variant="area-gradient" width="100%" height={300}>
              <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} minTickGap={16} />
                <YAxis tickFormatter={(v) => compact(v)} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={56} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const r = payload[0].payload as Row;
                    return (
                      <ChartTooltip>
                        <strong>{shortDate(r.day)}</strong>
                        {r.actual !== null && <span>{translate("Факт ")}<b>{money(r.actual)}{translate(" сум")}</b></span>}
                        {r.forecast !== null && <span>{translate("Прогноз ")}<b>{money(r.forecast)}{translate(" сум")}</b></span>}
                        {r.difference !== null && <span>{translate("Разница")}<b>{signedMoney(r.difference)} {translate("сум")}{r.difference_pct === null ? "" : ` · ${signedPercent(r.difference_pct)}`}</b></span>}
                        {r.generated_at && <small>{formatMessage("Прогноз от {0}", shortDate(r.generated_at.slice(0, 10)))}</small>}
                        {r.status === "no_forecast" && <small>{translate("Прогноз не сохранялся")}</small>}
                        {r.status === "in_progress" && <small>{translate("День ещё идёт")}</small>}
                        {r.status === "awaiting_sync" && <small>{translate("Ждём синхронизацию")}</small>}
                        {r.actual === null && r.band && <span>{translate("Диапазон ")}<b>{compact(r.band[0])} — {compact(r.band[1])}</b></span>}
                      </ChartTooltip>
                    );
                  }}
                />
                <Legend />
                <Area dataKey="band" name={translate("Диапазон")} type="monotone" stroke="var(--color-chart-previous)" strokeOpacity={0} legendType="none" />
                <Area dataKey="actual" name={translate("Факт")} type="monotone" stroke="var(--color-chart-1)" />
                <Line dataKey="forecast" name={translate("Прогноз")} type="monotone" stroke="var(--color-chart-3)" strokeDasharray="5 4" />
              </ComposedChart>
            </BirlaChart>
          </Card>

          <ForecastComparison data={data.comparison} />

          <div className="ui-card-grid fc-grid">
            <Card as="section" className="fc-card">
              <div className="fc-card-head">
                <Heading level={2}>{translate("Советы")}</Heading>
                <Badge>{data.advice.length}</Badge>
              </div>
              {data.advice.length === 0 ? (
                <p className="fc-muted">{translate("Всё в порядке")}</p>
              ) : (
                <ul className="fc-advice">
                  {data.advice.map((a, i) => (
                    <li key={`${a.code}-${a.sku ?? i}`}>
                      <Badge tone={a.tone}>{translate(a.title)}</Badge>
                      {a.product && <strong>{a.product}</strong>}
                      <span className="fc-advice-text">{formatMessage(a.text, ...a.values.map((v) => money(v)))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card as="section" className="fc-card">
              <div className="fc-card-head">
                <Heading level={2}><Wand aria-hidden="true" className="fc-head-icon" />{translate("Совет от ChatGPT")}</Heading>
                {!data.ai.configured && <Badge>{translate("Не подключён")}</Badge>}
              </div>
              {aiBusy && (
                <p className="fc-muted fc-busy" role="status"><span className="ui-spinner" aria-hidden="true" />{translate("ChatGPT готовит совет…")}</p>
              )}
              {aiError && !aiBusy && <p className="fc-error">{translate(aiError)}</p>}
              {ai && (
                <>
                  <ul className="fc-advice">
                    {ai.items.map((a, i) => (
                      <li key={i}>
                        <Badge tone={a.tone}>{a.title}</Badge>
                        <span className="fc-advice-text">{a.text}</span>
                      </li>
                    ))}
                  </ul>
                  {!aiBusy && <p className="fc-muted">{formatMessage("Обновлено в {0}", time(ai.generated_at))}</p>}
                </>
              )}
            </Card>
          </div>

          <Card as="section" className="fc-card">
            <div className="fc-card-head">
              <Heading level={2}>{translate("Когда закончатся товары")}</Heading>
            </div>
            <div className="fc-wrap">
              <table className="fc-table">
                <thead>
                  <tr>
                    <th>{translate("Товар")}</th><th>{translate("Остаток, шт.")}</th><th>{translate("Продажи в день")}</th>
                    <th>{translate("Хватит на")}</th><th>{translate("Закончится")}</th><th>{translate("Заказать, шт.")}</th>
                  </tr>
                </thead>
                <tbody>
                  {skus.map((s) => (
                    <tr key={s.sku}>
                      <td><div className="fc-name"><span>{s.title}</span><small>{s.store}</small></div></td>
                      <td>{money(s.stock)}</td>
                      <td>{s.per_day.toLocaleString(lang === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 1 })}</td>
                      <td>
                        {s.days_left === null ? "—" : s.stock <= 0 ? <Badge tone="danger">{translate("Нет в наличии")}</Badge> : (
                          <Badge tone={s.days_left < 7 ? "danger" : s.days_left < 14 ? "warning" : "neutral"}>
                            {formatMessage("{0} дн.", money(Math.floor(s.days_left)))}
                          </Badge>
                        )}
                      </td>
                      <td>{s.runs_out ? shortDate(s.runs_out) : "—"}</td>
                      <td><b>{s.reorder ? money(s.reorder) : "—"}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.skus.length > SHOWN && (
              <div className="fc-more">
                <Button variant="outline" onClick={() => setAll(!all)}>
                  {translate(all ? "Свернуть" : formatMessage("Показать все · {0}", data.skus.length))}
                </Button>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
