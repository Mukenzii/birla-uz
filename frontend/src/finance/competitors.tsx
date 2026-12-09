import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { ExternalLink, RefreshCw, Search, Store } from "@/icons";
import { MetricCard } from "./ui/metric-card";
import { Badge, Button, Card, ChartTooltip, Heading, Input } from "./ui/primitives";
import "./competitors.css";

type Revenue = {
  monthly_orders: number | null;
  monthly_revenue: number | null;
  avg_price: number | null;
  basis: "growth" | "lifetime" | null;
  months_active: number | null;
  window_days: number | null;
};
type Similarity = { total: number; category: number; text: number; price: number; leaf: number | null };
type ShopRow = {
  slug: string;
  title: string;
  rating: number | null;
  reviews: number | null;
  orders: number | null;
  total_products: number | null;
  official: number;
  avg_price: number | null;
  listed: number;
  discount_share: number;
  avg_discount: number;
  fbo_share: number | null;
  zero_review_share: number;
  revenue: Revenue;
  similarity?: Similarity;
  threat?: number;
};
type Product = {
  id: string;
  title: string;
  min_price: number | null;
  full_price: number | null;
  rating: number | null;
  reviews: number | null;
  orders_counter: number | null;
  category: string | null;
  photo: string | null;
};
type Point = { observed_at: string; orders: number | null; reviews: number | null };
type Tip = { code: string; impact: number; competitor: string; [k: string]: unknown };
type Analysis = {
  status: "ok";
  collection: Collection;
  variants: Variant[];
  seller: ShopRow & { top_products: Product[]; history: Point[] };
  main: (ShopRow & { top_products: Product[]; history: Point[]; similarity: Similarity }) | null;
  competitors: (ShopRow & { similarity: Similarity; threat: number })[];
  own_shops?: (ShopRow & { reason: "name" | "marked" })[];
  share: { seller: number | null; group_monthly_revenue: number | null };
  tips: Tip[];
  coverage: { shops_observed: number; shops_known: number; candidates: number };
  generated_at: string;
};
type Collection = {
  state: "unknown" | "disabled" | "waiting" | "error" | "gone" | "queued" | "scheduled" | "loading";
  retry_at: string | null;
  next_run: string | null;
  snapshot: { scope: string; status: "complete" | "partial"; expected: number | null; loaded: number; products: number;
    pages: number; reason: string | null; observed_at: string; orders_lower_bound: number | null } | null;
};
type Variant = { variant_key: string; product_id: string; sku_id: number | null; sku_group_id: number | null;
  title: string | null; sell_price: number | null; full_price: number | null; rating: number | null;
  reviews: number | null; available: boolean | number | null; stock_type: string | null };
type Pending = { status: "pending" | "unknown" | "gone" | "error"; slug: string; collection: Collection };
type Suggestion = { slug: string; title: string | null; orders: number | null; observed: boolean };
type Choice = { status: "choose"; query: string; choices: Suggestion[] };

const STORAGE = "birla.competitors.shop";
const headers = { "x-falaq-request": "1", "content-type": "application/json" };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { credentials: "include", signal: AbortSignal.timeout(45000), ...init, headers });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.detail || "Ошибка запроса"), { status: r.status });
  return body as T;
}

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
function compact(v: number | null | undefined) {
  if (v == null) return "—";
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(1).replace(".", ",") + " млрд";
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace(".", ",") + " млн";
  if (Math.abs(v) >= 1e4) return Math.round(v / 1e3) + " тыс.";
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1).replace(".", ",").replace(",0", "") + " тыс.";
  return num(v);
}
const pct = (v: number | null | undefined, digits = 0) =>
  v == null ? "—" : (v * 100).toFixed(digits).replace(".", ",") + "%";
const basisLabel = (r: Revenue) =>
  r.basis === "growth" ? `по росту заказов, ${r.window_days ?? "?"} дн.` : r.basis === "lifetime" ? "среднее с регистрации" : "нет данных";
const shopUrl = (slug: string) => `https://uzum.uz/uz/shop/${slug}`;
const productUrl = (id: string) => `https://uzum.uz/uz/product/item-${id}`;

const TIP_TITLES: Record<string, (t: Tip) => [string, string]> = {
  price_high: (t) => [
    "Цена выше конкурента",
    `${num(t.seller_price as number)} против ${num(t.competitor_price as number)} сум · +${pct(t.diff as number)}`,
  ],
  price_low: (t) => [
    "Есть запас по цене",
    `${num(t.seller_price as number)} против ${num(t.competitor_price as number)} сум · ${pct(t.diff as number)}`,
  ],
  rating_gap: (t) => [
    "Рейтинг ниже конкурента",
    `${t.seller_rating} против ${t.competitor_rating}` +
      ((t.products as Product[]).length ? ` · слабые: ${(t.products as Product[]).map((p) => `${p.title} (${p.rating})`).join(", ")}` : ""),
  ],
  review_rate: (t) => [
    "Мало отзывов на заказ",
    `${pct(t.seller_rate as number, 1)} против ${pct(t.competitor_rate as number, 1)} у конкурента`,
  ],
  assortment: (t) => [
    "Ассортимент меньше",
    `${num(t.seller_products as number)} товаров против ${num(t.competitor_products as number)}`,
  ],
  category_gap: (t) => [
    "Категории, где продают конкуренты, а вы — нет",
    (t.categories as { title: string | null; shops: number; products: number }[])
      .map((c) => `${c.title ?? "—"} (${c.shops} маг., ${c.products} тов.)`)
      .join(", "),
  ],
  discount: (t) => [
    "Конкурент чаще даёт скидки",
    `${pct(t.competitor_share as number)} товаров со скидкой (в среднем ${pct(t.competitor_discount as number)}) против ${pct(t.seller_share as number)}`,
  ],
  fbo: (t) => [
    "Конкурент быстрее доставляет (FBO)",
    `FBO: ${pct(t.competitor_share as number)} против ${pct(t.seller_share as number)} у вас`,
  ],
  zero_reviews: (t) => ["Товары без отзывов", `${num(t.count as number)} товаров · ${pct(t.share as number)} витрины`],
  winning_products: (t) => [
    "Хиты конкурента, которых нет у вас",
    (t.products as Product[]).map((p) => `${p.title} · ${num(p.min_price)} сум`).join("; "),
  ],
  official: () => ["У конкурента статус официального магазина", "Оформите бренд и официальный статус"],
};
const IMPACT: Record<number, ["danger" | "warning" | "success", string]> = {
  3: ["danger", "Важно"],
  2: ["warning", "Средне"],
  1: ["success", "Можно позже"],
};

function Money({ active, payload }: { active?: boolean; payload?: { payload: { name: string; revenue: number; basis: string } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <ChartTooltip>
      <strong>{p.name}</strong>
      <span>
        Выручка в месяц <b>{num(p.revenue)} сум</b>
      </span>
      <span>{p.basis}</span>
    </ChartTooltip>
  );
}
function Dot({ active, payload }: { active?: boolean; payload?: { payload: { name: string; price: number; orders: number; rating: number } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <ChartTooltip>
      <strong>{p.name}</strong>
      <span>
        Средний чек <b>{num(p.price)} сум</b>
      </span>
      <span>
        Заказов в месяц <b>{num(p.orders)}</b>
      </span>
      <span>
        Рейтинг <b>{p.rating ?? "—"}</b>
      </span>
    </ChartTooltip>
  );
}

export default function CompetitorsPage() {
  const [shop, setShop] = useState(() => localStorage.getItem(STORAGE) || "");
  const [query, setQuery] = useState(shop);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [choices, setChoices] = useState<Suggestion[]>([]);
  const [data, setData] = useState<Analysis | Pending | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const requestId = useRef(0);

  const load = useCallback(async (slug: string) => {
    if (!slug) return;
    const id = requestId.current;
    try {
      const result = await call<Analysis | Pending>(`/api/birla/competitors?shop=${encodeURIComponent(slug)}`);
      if (id === requestId.current) setData(result);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (id === requestId.current) setError(err.status === 401 ? "Войдите в аккаунт" : err.message);
    }
  }, []);

  async function analyze(value: string, refresh = false) {
    const slug = value.trim();
    if (!slug) return;
    setSuggestions([]);
    setChoices([]);
    const id = ++requestId.current;
    window.clearInterval(timer.current);
    if (!refresh) setData(null);
    setLoading(true);
    setError("");
    try {
      const r = await call<Analysis | Pending | Choice>("/api/birla/competitors/analyze", { method: "POST", body: JSON.stringify({ shop: slug, refresh }) });
      if (id !== requestId.current) return;
      if (r.status === "choose") {
        setChoices(r.choices);
        return;
      }
      const resolved = "seller" in r ? r.seller.slug : r.slug;
      localStorage.setItem(STORAGE, resolved);
      setShop(resolved);
      setQuery(resolved);
      setData(r);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (id === requestId.current) setError(err.name === "TimeoutError" || err.name === "AbortError"
        ? "Загрузка заняла слишком много времени. Попробуйте ещё раз — повторный запрос проверит уже полученные данные."
        : err.status === 401 ? "Войдите в аккаунт" : err.message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(shop);
  }, [shop, load]);

  const [marking, setMarking] = useState("");
  async function markOwn(slug: string, mine: boolean) {
    setMarking(slug);
    setError("");
    try {
      await call("/api/birla/competitors/own", { method: "POST", body: JSON.stringify({ shop, slug, mine }) });
      await load(shop);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMarking("");
    }
  }

  // While the store page is queued, refresh until the collector has observed it.
  useEffect(() => {
    window.clearInterval(timer.current);
    if (!loading && data && ["queued", "waiting", "loading"].includes(data.collection.state)) timer.current = window.setInterval(() => load(shop), 2500);
    return () => window.clearInterval(timer.current);
  }, [data, shop, load, loading]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || q === shop) return setSuggestions([]);
    let cancelled = false;
    const id = window.setTimeout(async () => {
      try {
        const result = await call<{ rows: Suggestion[] }>(`/api/birla/competitors/search?q=${encodeURIComponent(q)}`);
        if (!cancelled) setSuggestions(result.rows);
      } catch {
        setSuggestions([]);
      }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(id); };
  }, [query, shop]);

  const ok = data && data.status === "ok" ? (data as Analysis) : null;

  return (
    <div className="cmp-page">
      <Card as="section" className="page-heading">
        <div className="heading-row">
          <div>
            <Heading level={1}>Конкуренты</Heading>
            <p>Uzum · публичные данные магазинов</p>
          </div>
          <div className="cmp-inline">
            <Badge tone={ok?.collection.snapshot?.status === "complete" ? "success" : "warning"}>
              {ok?.collection.snapshot?.status === "complete" ? "Витрина загружена" : "Публичная витрина"}
            </Badge>
            {ok && (
              <Button className="outline" onClick={() => analyze(shop, true)} loading={loading}>
                <RefreshCw />
                Обновить
              </Button>
            )}
          </div>
        </div>
        <form
          className="cmp-search"
          onSubmit={(e) => {
            e.preventDefault();
            analyze(query);
          }}
        >
          <div className="cmp-search-field">
            <Search aria-hidden="true" />
            <Input
              aria-label="Ваш магазин на Uzum"
              placeholder="Название магазина или ссылка uzum.uz/uz/shop/…"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setChoices([]); }}
            />
            {suggestions.length > 0 && (
              <div className="cmp-suggest" role="listbox">
                {suggestions.map((s) => (
                  <Button key={s.slug} variant="ghost" role="option" onClick={() => analyze(s.slug)}>
                    <Store />
                    <span>{s.title ?? s.slug}</span>
                    <small>{s.observed ? "Есть сохранённые данные" : "Загрузить с Uzum"}</small>
                  </Button>
                ))}
              </div>
            )}
          </div>
          <Button className="primary" type="submit" loading={loading} disabled={!query.trim()}>
            Анализировать
          </Button>
        </form>
        {error && <p className="cmp-error">{error}</p>}
      </Card>

      {loading && <Card className="cmp-collection" role="status"><Heading level={2}>Загружаем магазин с Uzum</Heading><p className="cmp-muted">Ищем витрину и получаем первые товары. Полный ассортимент загрузится следом.</p></Card>}
      {choices.length > 0 && <Card className="cmp-collection">
        <Heading level={2}>Выберите магазин</Heading><p className="cmp-muted">Подходящие магазины на Uzum. Проверьте название и адрес.</p>
        {choices.map(s => <Button key={s.slug} variant="ghost" className="cmp-choice" onClick={() => analyze(shopUrl(s.slug))}>
          <Store /><span><strong>{s.title ?? s.slug}</strong><small>uzum.uz/uz/shop/{s.slug}</small></span>
        </Button>)}
      </Card>}
      {!data && !error && !loading && !choices.length && <Card className="cmp-empty">Введите название или ссылку на любой магазин Uzum</Card>}
      {data && <CollectionStatus collection={data.collection} />}
      {ok && (ok.collection.snapshot ? <PublicReport a={ok} onSelect={analyze} /> : <Report a={ok} marking={marking} onMark={markOwn} />)}
    </div>
  );
}

const collectionLabels: Record<Collection["state"], string> = {
  unknown: "Магазин ещё не изучен — нажмите «Анализировать»",
  disabled: "Сбор данных приостановлен. Новые запросы пока не обрабатываются.",
  waiting: "Uzum временно ограничил запросы. Загрузка продолжится после паузы.",
  error: "Не удалось обновить витрину. Предыдущие данные сохранены; повтор запланирован.",
  gone: "Магазин не найден на Uzum.",
  queued: "Запрос в очереди на загрузку. Результат появится автоматически.",
  scheduled: "Снимок сохранён. Следующее обновление запланировано.",
  loading: "Загрузка идёт сейчас. Первые товары уже доступны; остальные страницы добавляются автоматически.",
};
const dateTime = (v: string) => new Date(v).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" });
function CollectionStatus({ collection: c }: { collection: Collection }) {
  const s = c.snapshot;
  return <Card as="section" className="cmp-collection" aria-live="polite">
    <div className="cmp-card-head">
      <Heading level={2}>Загрузка витрины</Heading>
      {s && <Badge tone={s.status === "complete" ? "success" : "warning"}>{s.status === "complete" ? "Полная" : "Частичная"}</Badge>}
    </div>
    {s && <p>{num(s.loaded)} из {num(s.expected)} позиций · {num(s.products)} карточек · {num(s.pages)} стр.
      {s.scope.startsWith("category:") ? " · выбранная категория" : " · весь магазин"}</p>}
    {s?.status === "partial" && c.state !== "loading" && <p className="cmp-muted">Витрина загружена не полностью. Доступные товары сохранены; нажмите «Обновить», чтобы повторить загрузку.</p>}
    <p className="cmp-muted">{c.state === "loading" && !s ? "Получаем первую страницу с Uzum. Запрос уже выполняется." : collectionLabels[c.state]}</p>
    <p className="cmp-muted">{s && `Снимок: ${dateTime(s.observed_at)}. `}
      {c.state === "loading" ? "" : c.retry_at ? `Повтор после ${dateTime(c.retry_at)}.` : c.next_run ? `Следующая попытка: ${dateTime(c.next_run)}.` : ""}</p>
  </Card>;
}

function PublicReport({ a, onSelect }: { a: Analysis; onSelect: (slug: string) => void }) {
  const s = a.collection.snapshot!;
  const prices = a.variants.map(v => v.sell_price).filter((v): v is number => v !== null);
  return <>
    <section className="cmp-metrics" aria-label="Показатели публичной витрины">
      <MetricCard name="Карточки товаров" value={num(s.products)} note={a.seller.title} />
      <MetricCard name="Варианты в витрине" value={num(s.loaded)} note="SKU и группы вариантов сохранены отдельно" />
      <MetricCard name="Цены в выборке" value={prices.length ? `${compact(Math.min(...prices))} – ${compact(Math.max(...prices))}` : "—"} unit="сум" note="Публичная цена без оплаты картой" />
      <MetricCard name="Рейтинг магазина" value={a.seller.rating?.toString() ?? "—"} note={`${num(a.seller.reviews)} отзывов`} />
    </section>
    <Card as="section" className="cmp-collection">
      <Heading level={2}>Магазины для сравнения</Heading>
      <p className="cmp-muted">Сходство ассортимента — предварительный подбор. Одинаковые названия ещё не подтверждают совпадение издания.</p>
      <div className="table-wrap"><table className="cmp-table">
        <thead><tr><th>Магазин</th><th>Карточек собрано</th><th>Рейтинг</th><th>Отзывы</th><th /></tr></thead>
        <tbody>{[{ ...a.seller }, ...a.competitors].map(shop => <tr key={shop.slug}>
          <td><a className="cmp-link" href={shopUrl(shop.slug)} target="_blank" rel="noreferrer">{shop.title} <ExternalLink /></a></td>
          <td>{num(shop.listed)}</td><td>{shop.rating ?? "—"}</td><td>{num(shop.reviews)}</td>
          <td>{shop.slug !== a.seller.slug && <Button variant="ghost" onClick={() => onSelect(shop.slug)}>Открыть</Button>}</td>
        </tr>)}</tbody>
      </table></div>
    </Card>
    <Card as="section" className="cmp-collection">
      <div className="cmp-card-head"><Heading level={2}>Товары и варианты</Heading><Badge>{num(s.loaded)} позиций</Badge></div>
      <p className="cmp-muted">Одна карточка может содержать несколько SKU с разными ценами. Заказы вида «1000+» — нижняя граница; точные продажи и выручку по ней не рассчитываем.</p>
      <div className="table-wrap"><table className="cmp-table">
        <thead><tr><th>Товар</th><th>SKU / группа</th><th>Цена, сум</th><th>Рейтинг</th><th>Отзывы</th><th>Доступность</th></tr></thead>
        <tbody>{a.variants.map(v => <tr key={v.variant_key}>
          <td><a className="cmp-link" href={`${productUrl(v.product_id)}${v.sku_id == null ? "" : `?skuId=${v.sku_id}`}`} target="_blank" rel="noreferrer">{v.title ?? v.product_id} <ExternalLink /></a></td>
          <td>{v.sku_id ?? (v.sku_group_id == null ? "Не указан" : `Группа ${v.sku_group_id}`)}</td>
          <td>{num(v.sell_price)}</td><td>{v.rating ?? "—"}</td><td>{num(v.reviews)}</td>
          <td>{v.available == null ? "Неизвестно" : v.available ? "В наличии" : "Недоступен"}{v.stock_type ? ` · ${v.stock_type}` : ""}</td>
        </tr>)}</tbody>
      </table></div>
      {s.loaded > a.variants.length && <p className="cmp-muted">Показаны первые {num(a.variants.length)} из {num(s.loaded)} сохранённых позиций.</p>}
    </Card>
  </>;
}

function Report({ a, marking, onMark }: { a: Analysis; marking: string; onMark: (slug: string, mine: boolean) => void }) {
  const markOwn = onMark;
  const m = a.main;
  const group = useMemo(
    () =>
      [{ ...a.seller, you: true }, ...a.competitors.map((c) => ({ ...c, you: false }))].filter(
        (s) => s.revenue.monthly_revenue != null,
      ),
    [a],
  );
  const bars = [...group]
    .sort((x, y) => (y.revenue.monthly_revenue ?? 0) - (x.revenue.monthly_revenue ?? 0))
    .map((s) => ({ name: s.you ? `${s.title} (вы)` : s.title, revenue: s.revenue.monthly_revenue ?? 0, you: s.you, basis: basisLabel(s.revenue) }));
  const dots = group
    .filter((s) => s.avg_price && s.revenue.monthly_orders)
    .map((s) => ({ name: s.title, price: s.avg_price!, orders: s.revenue.monthly_orders!, rating: s.rating, reviews: s.reviews ?? 0, you: s.you }));
  const pie = bars.slice(0, 6).map((b) => ({ name: b.name, value: b.revenue, you: b.you }));
  const other = bars.slice(6).reduce((s, b) => s + b.revenue, 0);
  if (other) pie.push({ name: "Остальные", value: other, you: false });
  const timeline = mergeHistory(a.seller.history, m?.history ?? []);

  return (
    <>
      <section className="cmp-metrics" aria-label="Основные показатели">
        <MetricCard
          name="Ваша выручка в месяц"
          value={compact(a.seller.revenue.monthly_revenue)}
          unit="сум"
          note={`Оценка · ${basisLabel(a.seller.revenue)}`}
        />
        <MetricCard
          name="Главный конкурент"
          value={m ? compact(m.revenue.monthly_revenue) : "—"}
          unit={m ? "сум/мес" : ""}
          note={m ? m.title : "Не найден"}
        />
        <MetricCard name="Ваша доля в группе" value={pct(a.share.seller, 1)} note={`Вы и ${a.competitors.length} конкурентов`} />
        <MetricCard
          name="Заказов в месяц"
          value={num(a.seller.revenue.monthly_orders)}
          note={m ? `У конкурента: ${num(m.revenue.monthly_orders)}` : "Оценка"}
        />
      </section>

      {m && (
        <Card as="section" className="cmp-main">
          <div className="cmp-card-head">
            <div>
              <Heading level={2}>Главный конкурент: {m.title}</Heading>
              <a className="cmp-link" href={shopUrl(m.slug)} target="_blank" rel="noreferrer">
                uzum.uz/uz/shop/{m.slug} <ExternalLink />
              </a>
            </div>
            <Badge tone="danger">Сходство {pct(m.similarity.total)}</Badge>
          </div>
          <div className="cmp-main-grid">
            <div className="cmp-sim" aria-label="Сходство">
              {(
                [
                  ["Категории", m.similarity.category],
                  ["Товары", m.similarity.text],
                  ["Цена", m.similarity.price],
                ] as const
              ).map(([label, v]) => (
                <div key={label} className="cmp-sim-row">
                  <span>{label}</span>
                  <div className="cmp-sim-bar">
                    <i style={{ width: `${Math.round(v * 100)}%` }} />
                  </div>
                  <b>{pct(v)}</b>
                </div>
              ))}
            </div>
            <div className="table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>Показатель</th>
                    <th>Вы</th>
                    <th>{m.title}</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Выручка в месяц, сум", num(a.seller.revenue.monthly_revenue), num(m.revenue.monthly_revenue)],
                      ["Заказов в месяц", num(a.seller.revenue.monthly_orders), num(m.revenue.monthly_orders)],
                      ["Заказов всего", num(a.seller.orders), num(m.orders)],
                      ["Средний чек, сум", num(a.seller.avg_price), num(m.avg_price)],
                      ["Рейтинг", a.seller.rating ?? "—", m.rating ?? "—"],
                      ["Отзывы", num(a.seller.reviews), num(m.reviews)],
                      ["Товаров", num(a.seller.total_products), num(m.total_products)],
                      ["Товаров со скидкой", pct(a.seller.discount_share), pct(m.discount_share)],
                      ["Доля FBO", pct(a.seller.fbo_share), pct(m.fbo_share)],
                    ] as const
                  ).map(([label, mine, theirs]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>{mine}</td>
                      <td>{theirs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}

      <Card as="section" className="cmp-tips">
        <Heading level={2}>Как обойти конкурентов</Heading>
        {a.tips.length === 0 ? (
          <p className="cmp-muted">Нет рекомендаций</p>
        ) : (
          <ol>
            {a.tips.map((t, i) => {
              const [title, detail] = (TIP_TITLES[t.code] ?? (() => [t.code, ""]))(t);
              const [tone, label] = IMPACT[t.impact] ?? IMPACT[1];
              return (
                <li key={t.code + i}>
                  <Badge tone={tone}>{label}</Badge>
                  <div>
                    <strong>{title}</strong>
                    <span>{detail}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      <div className="cmp-charts">
        <Card as="section" className="cmp-chart">
          <Heading level={2}>Выручка в месяц, оценка</Heading>
          <ResponsiveContainer width="100%" height={Math.max(220, bars.length * 34)}>
            <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 24 }}>
              <CartesianGrid horizontal={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis type="number" tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={170} tick={{ fill: "var(--color-ink)" }} axisLine={false} tickLine={false} />
              <Tooltip content={<Money />} cursor={{ fill: "var(--color-surface-hover)" }} />
              <Bar dataKey="revenue" radius={[0, 8, 8, 0]} barSize={18}>
                {bars.map((b) => (
                  <Cell key={b.name} fill={b.you ? "var(--color-chart-1)" : "var(--color-chart-3)"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card as="section" className="cmp-chart">
          <Heading level={2}>Доля выручки в группе</Heading>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={pie} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={1}>
                {pie.map((p, i) => (
                  <Cell key={p.name} fill={p.you ? "var(--color-chart-1)" : `var(--color-chart-${Math.min(i + 2, 7)})`} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <ChartTooltip>
                      <strong>{payload[0].name}</strong>
                      <span>
                        {num(payload[0].value as number)} сум · {pct((payload[0].value as number) / (a.share.group_monthly_revenue || 1), 1)}
                      </span>
                    </ChartTooltip>
                  ) : null
                }
              />
            </PieChart>
          </ResponsiveContainer>
          <ul className="cmp-legend">
            {pie.map((p, i) => (
              <li key={p.name}>
                <i style={{ background: p.you ? "var(--color-chart-1)" : `var(--color-chart-${Math.min(i + 2, 7)})` }} />
                {p.name}
              </li>
            ))}
          </ul>
        </Card>
        <Card as="section" className="cmp-chart">
          <Heading level={2}>Цена и спрос</Heading>
          <ResponsiveContainer width="100%" height={280}>
            <ScatterChart margin={{ left: 8, right: 16, top: 8 }}>
              <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis type="number" dataKey="price" name="Средний чек" tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} />
              <YAxis type="number" dataKey="orders" name="Заказов в месяц" tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} />
              <ZAxis type="number" dataKey="reviews" range={[60, 600]} />
              <Tooltip content={<Dot />} />
              <Scatter data={dots}>
                {dots.map((d) => (
                  <Cell key={d.name} fill={d.you ? "var(--color-chart-1)" : "var(--color-chart-3)"} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </Card>
        <Card as="section" className="cmp-chart">
          <Heading level={2}>Заказы во времени</Heading>
          {timeline.length < 2 ? (
            <p className="cmp-muted">Нужно минимум 2 наблюдения · следующее через 24 ч</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={timeline} margin={{ left: 8, right: 16, top: 8 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} />
                <YAxis tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} />
                <Tooltip
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <ChartTooltip>
                        <strong>{label}</strong>
                        {payload.map((p) => (
                          <span key={p.dataKey as string}>
                            {p.name} <b>{num(p.value as number)}</b>
                          </span>
                        ))}
                      </ChartTooltip>
                    ) : null
                  }
                />
                <Line type="monotone" dataKey="you" name="Вы" stroke="var(--color-chart-1)" strokeWidth={2} connectNulls />
                {m && <Line type="monotone" dataKey="them" name={m.title} stroke="var(--color-chart-previous)" strokeWidth={2} connectNulls />}
              </LineChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>

      <Card as="section" className="cmp-list">
        <Heading level={2}>Конкуренты</Heading>
        <div className="table-wrap">
          <table className="cmp-table">
            <thead>
              <tr>
                <th>Магазин</th>
                <th>Сходство</th>
                <th>Выручка/мес, сум</th>
                <th>Заказов/мес</th>
                <th>Средний чек</th>
                <th>Рейтинг</th>
                <th>Отзывы</th>
                <th>Товаров</th>
                <th>Основа оценки</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {a.competitors.map((c) => (
                <tr key={c.slug}>
                  <td>
                    <a className="cmp-link" href={shopUrl(c.slug)} target="_blank" rel="noreferrer">
                      {c.title}
                    </a>
                  </td>
                  <td>{pct(c.similarity.total)}</td>
                  <td>{num(c.revenue.monthly_revenue)}</td>
                  <td>{num(c.revenue.monthly_orders)}</td>
                  <td>{num(c.avg_price)}</td>
                  <td>{c.rating ?? "—"}</td>
                  <td>{num(c.reviews)}</td>
                  <td>{num(c.total_products)}</td>
                  <td>
                    <Badge tone="warning">{basisLabel(c.revenue)}</Badge>
                  </td>
                  <td>
                    <Button size="sm" variant="ghost" loading={marking === c.slug} onClick={() => markOwn(c.slug, true)}>
                      Мой магазин
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {a.own_shops && a.own_shops.length > 0 && (
        <Card as="section" className="cmp-list">
          <Heading level={2}>Ваши магазины</Heading>
          <div className="table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th>Выручка/мес, сум</th>
                  <th>Заказов/мес</th>
                  <th>Рейтинг</th>
                  <th>Товаров</th>
                  <th>Признак</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {a.own_shops.map((o) => (
                  <tr key={o.slug}>
                    <td>
                      <a className="cmp-link" href={shopUrl(o.slug)} target="_blank" rel="noreferrer">
                        {o.title}
                      </a>
                    </td>
                    <td>{num(o.revenue.monthly_revenue)}</td>
                    <td>{num(o.revenue.monthly_orders)}</td>
                    <td>{o.rating ?? "—"}</td>
                    <td>{num(o.total_products)}</td>
                    <td>
                      <Badge tone="neutral">{o.reason === "marked" ? "Отмечен вами" : "Ваш бренд"}</Badge>
                    </td>
                    <td>
                      <Button size="sm" variant="ghost" loading={marking === o.slug} onClick={() => markOwn(o.slug, false)}>
                        Это конкурент
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {m && m.top_products.length > 0 && (
        <Card as="section" className="cmp-list">
          <Heading level={2}>Лучшие товары конкурента</Heading>
          <div className="table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Товар</th>
                  <th>Цена, сум</th>
                  <th>Без скидки</th>
                  <th>Рейтинг</th>
                  <th>Отзывы</th>
                  <th>Заказов всего</th>
                </tr>
              </thead>
              <tbody>
                {m.top_products.map((p) => (
                  <tr key={p.id}>
                    <td className="cmp-product-cell">
                      <div className="cmp-product">
                        {p.photo && <img src={p.photo} alt="" loading="lazy" />}
                        <a className="cmp-link" href={productUrl(p.id)} target="_blank" rel="noreferrer">
                          {p.title}
                        </a>
                      </div>
                    </td>
                    <td>{num(p.min_price)}</td>
                    <td>{num(p.full_price)}</td>
                    <td>{p.rating ?? "—"}</td>
                    <td>{num(p.reviews)}</td>
                    <td>{num(p.orders_counter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <p className="cmp-coverage">
        Изучено магазинов: {num(a.coverage.shops_observed)} из {num(a.coverage.shops_known)} · кандидатов: {num(a.coverage.candidates)} · выручка — оценка по публичным счётчикам Uzum
      </p>
    </>
  );
}

function mergeHistory(mine: Point[], theirs: Point[]) {
  const rows = new Map<string, { label: string; you?: number | null; them?: number | null }>();
  const label = (iso: string) => iso.slice(8, 10) + "." + iso.slice(5, 7) + " " + iso.slice(11, 16);
  for (const p of mine) rows.set(p.observed_at.slice(0, 13), { ...(rows.get(p.observed_at.slice(0, 13)) ?? { label: label(p.observed_at) }), you: p.orders });
  for (const p of theirs) rows.set(p.observed_at.slice(0, 13), { ...(rows.get(p.observed_at.slice(0, 13)) ?? { label: label(p.observed_at) }), them: p.orders });
  return [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
}
