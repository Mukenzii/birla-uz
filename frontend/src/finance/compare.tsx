import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { t as translate } from "./i18n";
import { formatMessage } from "./i18n";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ExternalLink, Search, Star, X } from "@/icons";
import { api } from "./api";
import { compact } from "./buyouts-data";
import { money } from "./data";
import { MY_STORE_KEY } from "./public-store";
import { Badge, Button, Card, ChartTooltip, Heading, Input, NumberValue } from "./ui/primitives";
import { Segments } from "./ui/segments";
import "./compare.css";

type Brief = {
  id: string; title: string; shop: string | null; photo: string | null; price: number | null;
  full_price: number | null; rating: number | null; reviews: number | null; stock_type: string | null;
  available: number | null; rank: number | null; url: string; match?: number;
};
type Full = Brief & {
  category_size: number; variants: number | null; reviews_30d: number | null; title_words: number;
  history: { day: string; price: number | null; reviews: number | null; rating: number | null; available: number | null }[];
};
type Tone = "success" | "warning" | "danger" | "neutral";
type Comparison = {
  mine: Full; rival: Full; tips: { tone: Tone; code: string; text: string }[];
  score: { wins: number; total: number; points: { name: string; mine: boolean | null }[] };
};

const MINE_KEY = "birla.compare.mine";
const RIVAL_KEY = "birla.compare.rival";
const num = (v: number | null | undefined) => (v == null ? "—" : money(v));
const METRICS = [["price", "Цена"], ["reviews", "Отзывы"]] as const;
const TONE: Record<Tone, string> = { success: "Плюс", warning: "Внимание", danger: "Важно", neutral: "Совет" };

function load(key: string): Brief | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v && typeof v.id === "string" ? v : null;
  } catch {
    return null;
  }
}
function save(key: string, v: Brief | null) {
  if (v) localStorage.setItem(key, JSON.stringify(v));
  else localStorage.removeItem(key);
}

/** Debounced product search across all collected products (min 2 chars). */
function useSearch(q: string) {
  const [rows, setRows] = useState<Brief[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) return setRows([]);
    let live = true;
    const id = window.setTimeout(() => {
      api<{ rows: Brief[] }>(`/api/birla/market/products?q=${encodeURIComponent(text)}`)
        .then((r) => { if (live) { setRows(r.rows); setError(""); } }, (e: Error) => live && setError(e.message));
    }, 300);
    return () => { live = false; window.clearTimeout(id); };
  }, [q]);
  return { rows, error };
}

function Option({ p, onPick }: { p: Brief; onPick?: () => void }) {
  const body = (
    <>
      {p.photo ? <img src={p.photo} alt="" loading="lazy" /> : <span className="cp-thumb" />}
      <span className="cp-option-text">
        <span className="cp-option-title">{p.title}</span>
        <small>{[p.shop, p.price != null ? formatMessage("{0} сум", num(p.price)) : null, formatMessage("{0} отз.", num(p.reviews))].filter(Boolean).join(" · ")}</small>
      </span>
      {p.match != null && <Badge tone={p.match >= 50 ? "success" : "neutral"}>{p.match}%</Badge>}
    </>
  );
  return onPick ? (
    <Button variant="text" className="cp-option" onClick={onPick}>{body}</Button>
  ) : (
    <div className="cp-option cp-option-active">{body}</div>
  );
}

function Picker({ title, value, onPick, rows, query, onQuery, placeholder, error, empty }: {
  title: string; value: Brief | null; onPick: (p: Brief | null) => void; rows: Brief[];
  query: string; onQuery: (q: string) => void; placeholder: string; error: string; empty: string | null;
}) {
  return (
    <Card as="section" className="cp-picker">
      <div className="cp-head">
        <Heading level={2}>{title}</Heading>
        {value && <Button variant="ghost" size="sm" onClick={() => onPick(null)}><X /> {translate(" Сбросить")}</Button>}
      </div>
      {value && <Option p={value} />}
      <label className="search-input">
        <Search />
        <Input type="search" aria-label={placeholder} placeholder={placeholder} value={query} onChange={(e) => onQuery(e.target.value)} />
      </label>
      {error && <p className="cp-error" role="alert">{diagnosticText(error)}</p>}
      <div className="cp-list">
        {rows.filter((p) => p.id !== value?.id).map((p) => <Option key={p.id} p={p} onPick={() => onPick(p)} />)}
        {!rows.length && !error && (empty === null ? <Skeleton shape="list" /> : <p className="cp-muted">{empty}</p>)}
      </div>
    </Card>
  );
}

type Row = [string, (p: Full) => ReactNode, ((p: Full) => number | null)?, ("high" | "low")?];
const ROWS: Row[] = [
  ["Фото", (p) => (p.photo ? <img className="cp-photo" src={p.photo} alt="" /> : "—")],
  ["Название", (p) => <a className="cp-link" href={p.url} target="_blank" rel="noreferrer">{p.title} <ExternalLink /></a>],
  ["Магазин", (p) => p.shop ?? "—"],
  ["Цена, сум", (p) => num(p.price), (p) => p.price, "low"],
  ["Цена без скидки, сум", (p) => num(p.full_price)],
  ["Рейтинг", (p) => (p.rating == null ? "—" : <><Star className="cp-star" /> {p.rating}</>), (p) => p.rating, "high"],
  ["Отзывы", (p) => num(p.reviews), (p) => p.reviews, "high"],
  ["+отзывов за 30 дней", (p) => (p.reviews_30d == null ? "—" : `+${p.reviews_30d}`), (p) => p.reviews_30d, "high"],
  ["Место в категории", (p) => (p.rank == null ? "—" : formatMessage("{0} из {1}", p.rank, num(p.category_size))), (p) => p.rank, "low"],
  ["Варианты", (p) => num(p.variants ?? 1), (p) => p.variants ?? 1, "high"],
  ["Слов в названии", (p) => num(p.title_words)],
  ["Склад FBO/FBS", (p) => p.stock_type ?? "—"],
  ["В наличии", (p) => (p.available == null ? "—" : p.available ? formatMessage("{0} шт.", num(p.available)) : translate("Нет в наличии")), (p) => p.available, "high"],
];
function better(a: number | null, b: number | null, dir: "high" | "low") {
  if (a == null || b == null || a === b) return [false, false];
  return dir === "high" ? [a > b, b > a] : [a < b, b < a];
}

export default function ComparePage() {
  const shop = localStorage.getItem(MY_STORE_KEY) || "";
  const [mine, setMineState] = useState<Brief | null>(() => load(MINE_KEY));
  const [rival, setRivalState] = useState<Brief | null>(() => load(RIVAL_KEY));
  const [own, setOwn] = useState<Brief[] | null>(null);
  const [ownError, setOwnError] = useState("");
  const [mineQuery, setMineQuery] = useState("");
  const [rivalQuery, setRivalQuery] = useState("");
  const [rivals, setRivals] = useState<Brief[]>([]);
  const [rivalsError, setRivalsError] = useState("");
  const [data, setData] = useState<Comparison | null>(null);
  const [error, setError] = useState("");
  const [metric, setMetric] = useState<"price" | "reviews">("price");
  const mineSearch = useSearch(shop ? "" : mineQuery);
  const rivalSearch = useSearch(rivalQuery);

  const setMine = (p: Brief | null) => { setMineState(p); save(MINE_KEY, p); setRivalState(null); save(RIVAL_KEY, null); };
  const setRival = (p: Brief | null) => { setRivalState(p); save(RIVAL_KEY, p); };

  useEffect(() => {
    if (!shop) return;
    api<{ rows: Brief[] }>(`/api/birla/market/products?shop=${encodeURIComponent(shop)}`)
      .then((r) => setOwn(r.rows), (e: Error) => setOwnError(e.message));
  }, [shop]);

  useEffect(() => {
    setRivals([]);
    setRivalsError("");
    if (!mine) return;
    let live = true;
    api<{ rivals: Brief[] }>(`/api/birla/market/rivals?id=${encodeURIComponent(mine.id)}`)
      .then((r) => live && setRivals(r.rivals), (e: Error) => live && setRivalsError(e.message));
    return () => { live = false; };
  }, [mine]);

  useEffect(() => {
    setData(null);
    setError("");
    if (!mine || !rival) return;
    let live = true;
    api<Comparison>(`/api/birla/market/compare?a=${encodeURIComponent(mine.id)}&b=${encodeURIComponent(rival.id)}`)
      .then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [mine, rival]);

  const mineRows = shop
    ? (own ?? []).filter((p) => p.title.toLowerCase().includes(mineQuery.trim().toLowerCase()))
    : mineSearch.rows;
  const rivalRows = (rivalQuery.trim().length >= 2 ? rivalSearch.rows : rivals).filter((p) => p.id !== mine?.id);

  const chart = useMemo(() => {
    if (!data) return [];
    const days = new Map<string, { day: string; mine?: number | null; rival?: number | null }>();
    for (const [key, p] of [["mine", data.mine], ["rival", data.rival]] as const)
      for (const h of p.history) {
        const row = days.get(h.day) ?? { day: h.day };
        row[key] = h[metric];
        days.set(h.day, row);
      }
    return [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).map((r) => ({ ...r, label: r.day.slice(8, 10) + "." + r.day.slice(5, 7) }));
  }, [data, metric]);

  return (
    <div className="ui-page cp-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>{translate("Сравнение с конкурентом")}</Heading>
            <p>{translate("Карточка против карточки · Uzum")}</p>
          </div>
          {shop && <Badge>{shop}</Badge>}
        </div>
      </Card>

      <div className="ui-card-grid cp-pickers">
        <Picker
          title={translate("Мой товар")} value={mine} onPick={setMine} rows={mineRows} query={mineQuery} onQuery={setMineQuery}
          placeholder={translate(shop ? "Фильтр по названию" : "Название или id товара")} error={shop ? ownError : mineSearch.error}
          empty={shop && !own ? null : translate(shop ? "Ничего не найдено" : "Введите минимум 2 символа")}
        />
        <Picker
          title={translate("Конкурент")} value={rival} onPick={setRival} rows={rivalRows} query={rivalQuery} onQuery={setRivalQuery}
          placeholder={translate("Название или id товара на Uzum")} error={rivalQuery.trim().length >= 2 ? rivalSearch.error : rivalsError}
          empty={translate(!mine && rivalQuery.trim().length < 2 ? "Сначала выберите свой товар" : "Нет похожих товаров")}
        />
      </div>

      {error && <Card className="cp-error" role="alert">{diagnosticText(error)}</Card>}
      {mine && rival && !data && !error && <Skeleton shape="report" />}

      {data && (
        <>
          <Card as="section" className="cp-score">
            <div>
              <Heading level={2}>{translate("Итог")}</Heading>
              <NumberValue size="md">{data.score.wins} {translate(" из ")}{data.score.total}</NumberValue>
            </div>
            <div className="cp-badges">
              {data.score.points.map((p) => <Badge key={p.name} tone={p.mine === null ? "neutral" : p.mine ? "success" : "danger"}>{translate(p.name)}</Badge>)}
            </div>
          </Card>

          <Card as="section">
            <div className="table-wrap">
              <table className="cp-table">
                <thead><tr><th>{translate("Показатель")}</th><th>{translate("Мой товар")}</th><th>{translate("Конкурент")}</th></tr></thead>
                <tbody>
                  {ROWS.map(([name, show, value, dir]) => {
                    const [a, b] = value && dir ? better(value(data.mine), value(data.rival), dir) : [false, false];
                    return (
                      <tr key={name}>
                        <th scope="row">{translate(name)}</th>
                        <td className={a ? "cp-win" : ""}>{show(data.mine)}</td>
                        <td className={b ? "cp-win" : ""}>{show(data.rival)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="ui-card-grid cp-grid">
            <Card as="section">
              <div className="cp-head">
                <Heading level={2}>{translate("История")}</Heading>
                <Segments<"price" | "reviews"> label={translate("Показатель")} value={metric} onChange={setMetric} items={METRICS} />
              </div>
              {chart.length < 2 ? <p className="cp-muted">{translate("Мало наблюдений")}</p> : (
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
                    <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} width={48} domain={["auto", "auto"]} />
                    <Tooltip
                      content={({ active, payload, label }) => active && payload?.length ? (
                        <ChartTooltip>
                          <strong>{label}</strong>
                          {payload.map((e) => <span key={String(e.dataKey)}>{e.name} <b>{num(e.value as number)}{metric === "price" ? translate(" сум") : ""}</b></span>)}
                        </ChartTooltip>
                      ) : null}
                    />
                    <Line type="monotone" dataKey="mine" name={translate("Мой товар")} stroke="var(--color-chart-1)" strokeWidth={2} dot={false} connectNulls />
                    <Line type="monotone" dataKey="rival" name={translate("Конкурент")} stroke="var(--color-chart-3)" strokeWidth={2} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              )}
              <ul className="cp-legend">
                <li><i className="cp-dot-mine" />{translate("Мой товар")}</li>
                <li><i className="cp-dot-rival" />{translate("Конкурент")}</li>
              </ul>
            </Card>

            <Card as="section">
              <Heading level={2} className="cp-title">{translate("Рекомендации")}</Heading>
              {data.tips.length ? (
                <ul className="cp-tips">
                  {data.tips.map((t) => <li key={t.code}><Badge tone={t.tone}>{translate(TONE[t.tone])}</Badge><span>{diagnosticText(t.text)}</span></li>)}
                </ul>
              ) : <p className="cp-muted">{translate("Замечаний нет")}</p>}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
