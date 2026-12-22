import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { BirlaChart, Tooltip } from "./ui/charts";
import { formatMessage } from "./i18n";
import { getLocale } from "./locale";
import { compact as compactNumber } from "./buyouts-data";
import { t as translate } from "./i18n";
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
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { Blocks, ChartNoAxesCombined, ExternalLink, Layers, RefreshCw, Search, ShoppingBag, Star, Store, Swords, Tag, Wallet } from "@/icons";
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
type MyStore = { id: string; name: string; slug: string | null };
type Choice = { status: "choose"; query: string; choices: Suggestion[] };

const STORAGE = "birla.competitors.shop";
const headers = { "x-birla-request": "1", "content-type": "application/json" };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { credentials: "include", signal: AbortSignal.timeout(45000), ...init, headers });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.detail || "Ошибка запроса"), { status: r.status });
  return body as T;
}

const nf = { format: (value: number) => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 0 }).format(value) };
const num = (v: number | null | undefined) => (v == null ? "—" : nf.format(v).replace(/ /g, " "));
const compact = (v: number | null | undefined) => (v == null ? "—" : Math.abs(v) >= 1e3 ? compactNumber(v) : num(v));
const pct = (v: number | null | undefined, digits = 0) =>
  v == null ? "—" : (v * 100).toFixed(digits).replace(".", ",") + "%";
const basisLabel = (r: Revenue) =>
  r.basis === "growth" ? formatMessage("по росту заказов, {0} дн.", r.window_days ?? "?") : r.basis === "lifetime" ? "среднее с регистрации" : "нет данных";
const shopUrl = (slug: string) => `https://uzum.uz/uz/shop/${slug}`;
const productUrl = (id: string) => `https://uzum.uz/uz/product/item-${id}`;

const TIP_TITLES: Record<string, (t: Tip) => [string, string]> = {
  price_high: (t) => [
    "Цена выше конкурента",
    formatMessage("{0} против {1} сум · +{2}", num(t.seller_price as number), num(t.competitor_price as number), pct(t.diff as number)),
  ],
  price_low: (t) => [
    "Есть запас по цене",
    formatMessage("{0} против {1} сум · {2}", num(t.seller_price as number), num(t.competitor_price as number), pct(t.diff as number)),
  ],
  rating_gap: (t) => [
    "Рейтинг ниже конкурента",
    formatMessage("{0} против {1}", t.seller_rating, t.competitor_rating) +
      ((t.products as Product[]).length ? formatMessage(" · слабые: {0}", (t.products as Product[]).map((p) => `${p.title} (${p.rating})`).join(", ")) : ""),
  ],
  review_rate: (t) => [
    "Мало отзывов на заказ",
    formatMessage("{0} против {1} у конкурента", pct(t.seller_rate as number, 1), pct(t.competitor_rate as number, 1)),
  ],
  assortment: (t) => [
    "Ассортимент меньше",
    formatMessage("{0} товаров против {1}", num(t.seller_products as number), num(t.competitor_products as number)),
  ],
  category_gap: (t) => [
    "Категории, где продают конкуренты, а вы — нет",
    (t.categories as { title: string | null; shops: number; products: number }[])
      .map((c) => formatMessage("{0} ({1} маг., {2} тов.)", c.title ?? "—", c.shops, c.products))
      .join(", "),
  ],
  discount: (t) => [
    "Конкурент чаще даёт скидки",
    formatMessage("{0} товаров со скидкой (в среднем {1}) против {2}", pct(t.competitor_share as number), pct(t.competitor_discount as number), pct(t.seller_share as number)),
  ],
  fbo: (t) => [
    "Конкурент быстрее доставляет (FBO)",
    formatMessage("FBO: {0} против {1} у вас", pct(t.competitor_share as number), pct(t.seller_share as number)),
  ],
  zero_reviews: (t) => ["Товары без отзывов", formatMessage("{0} товаров · {1} витрины", num(t.count as number), pct(t.share as number))],
  winning_products: (t) => [
    "Хиты конкурента, которых нет у вас",
    (t.products as Product[]).map((p) => formatMessage("{0} · {1} сум", p.title, num(p.min_price))).join("; "),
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
      <strong>{translate(p.name)}</strong>
      <span>{translate("Выручка в месяц ")}<b>{translate(num(p.revenue))}{translate(" сум")}</b>
      </span>
      <span>{translate(p.basis)}</span>
    </ChartTooltip>
  );
}
function Dot({ active, payload }: { active?: boolean; payload?: { payload: { name: string; price: number; orders: number; rating: number } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <ChartTooltip>
      <strong>{translate(p.name)}</strong>
      <span>{translate("Средний чек ")}<b>{translate(num(p.price))}{translate(" сум")}</b>
      </span>
      <span>{translate("Заказов в месяц ")}<b>{translate(num(p.orders))}</b>
      </span>
      <span>{translate("Рейтинг ")}<b>{translate(p.rating ?? "—")}</b>
      </span>
    </ChartTooltip>
  );
}

export default function CompetitorsPage() {
  // Prefill the landing search. Only a confirmed analysis should replace the saved shop.
  const [requested] = useState(() => new URLSearchParams(location.search).get("shop")?.trim().slice(0, 300));
  const [shop, setShop] = useState(() => requested ? "" : localStorage.getItem(STORAGE) || "");
  const [query, setQuery] = useState(requested || shop);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [choices, setChoices] = useState<Suggestion[]>([]);
  const [mine, setMine] = useState<MyStore[]>([]);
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

  async function analyze(value: string, refresh = false, own = false) {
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
        // One of the user's own stores with a single match by name: that is the store, open it.
        if (own && r.choices.length === 1) return analyze(shopUrl(r.choices[0].slug));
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

  useEffect(() => {
    call<{ rows: MyStore[] }>("/api/birla/competitors/mine").then((r) => {
      setMine(r.rows);
      // First visit: start from the user's own store instead of an empty search.
      const first = r.rows.find((x) => x.slug);
      if (!requested && !localStorage.getItem(STORAGE) && first?.slug) analyze(first.slug);
    }).catch(() => setMine([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
            <Heading level={1}>{translate("Конкуренты")}</Heading>
            <p>{translate("Uzum · публичные данные магазинов")}</p>
          </div>
          <div className="cmp-inline">
            <Badge tone={ok?.collection.snapshot?.status === "complete" ? "success" : "warning"}>
              {translate(ok?.collection.snapshot?.status === "complete" ? "Витрина загружена" : "Публичная витрина")}
            </Badge>
            {ok && (
              <Button className="outline" onClick={() => analyze(shop, true)} loading={loading}>
                <RefreshCw />{translate("Обновить")}</Button>
            )}
          </div>
        </div>
      </Card>
      <Card className="ui-page-filters">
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
              aria-label={translate("Ваш магазин на Uzum")}
              placeholder={translate("Название магазина или ссылка uzum.uz/uz/shop/…")}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setChoices([]); }}
            />
            {suggestions.length > 0 && (
              <div className="cmp-suggest" role="listbox">
                {suggestions.map((s) => (
                  <Button key={s.slug} variant="ghost" role="option" onClick={() => analyze(s.slug)}>
                    <Store />
                    <span>{translate(s.title ?? s.slug)}</span>
                    <small>{translate(s.observed ? "Есть сохранённые данные" : "Загрузить с Uzum")}</small>
                  </Button>
                ))}
              </div>
            )}
          </div>
          <Button className="primary" type="submit" loading={loading} disabled={!query.trim()}>{translate("Анализировать")}</Button>
        </form>
        {mine.length > 0 && (
          <div className="cmp-mine" role="group" aria-label={translate("Мои магазины")}>
            <span className="cmp-mine-label">{translate("Мои магазины")}</span>
            {mine.map((m) => (
              <Button
                key={m.id}
                size="sm"
                variant="ghost"
                className={"cmp-mine-chip" + (m.slug && m.slug === shop ? " active" : "")}
                aria-pressed={!!m.slug && m.slug === shop}
                onClick={() => analyze(m.slug ?? m.name, false, true)}
              >
                <Store aria-hidden="true" />{translate(m.name)}
              </Button>
            ))}
          </div>
        )}
        {error && <p className="cmp-error">{diagnosticText(error)}</p>}
      </Card>

      {loading && !data && <Skeleton shape="report" />}
      {choices.length > 0 && <Card className="cmp-collection">
        <Heading level={2}>{translate("Выберите магазин")}</Heading><p className="cmp-muted">{translate("Подходящие магазины на Uzum. Проверьте название и адрес.")}</p>
        {choices.map(s => <Button key={s.slug} variant="ghost" className="cmp-choice" onClick={() => analyze(shopUrl(s.slug))}>
          <Store /><span><strong>{translate(s.title ?? s.slug)}</strong><small>uzum.uz/uz/shop/{translate(s.slug)}</small></span>
        </Button>)}
      </Card>}
      {!data && !error && !loading && !choices.length && <Card className="cmp-empty">{translate("Введите название или ссылку на любой магазин Uzum")}</Card>}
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
const dateTime = (v: string) => new Date(v).toLocaleString(getLocale(), { dateStyle: "short", timeStyle: "short" });
function CollectionStatus({ collection: c }: { collection: Collection }) {
  const s = c.snapshot;
  return <Card as="section" className="cmp-collection" aria-live="polite">
    <div className="cmp-card-head">
      <Heading level={2}>{translate("Загрузка витрины")}</Heading>
      {s && <Badge tone={s.status === "complete" ? "success" : "warning"}>{translate(s.status === "complete" ? "Полная" : "Частичная")}</Badge>}
    </div>
    {s && <p>{translate(num(s.loaded))}{translate(" из ")}{translate(num(s.expected))}{translate(" позиций · ")}{translate(num(s.products))}{translate(" карточек · ")}{translate(num(s.pages))}{translate(" стр.")}{translate(s.scope.startsWith("category:") ? " · выбранная категория" : " · весь магазин")}</p>}
    {s?.status === "partial" && c.state !== "loading" && <p className="cmp-muted">{translate("Витрина загружена не полностью. Доступные товары сохранены; нажмите «Обновить», чтобы повторить загрузку.")}</p>}
    <p className="cmp-muted">{translate(c.state === "loading" && !s ? "Получаем первую страницу с Uzum. Запрос уже выполняется." : collectionLabels[c.state])}</p>
    <p className="cmp-muted">{translate(s && formatMessage("Снимок: {0}. ", dateTime(s.observed_at)))}
      {translate(c.state === "loading" ? "" : c.retry_at ? formatMessage("Повтор после {0}.", dateTime(c.retry_at)) : c.next_run ? formatMessage("Следующая попытка: {0}.", dateTime(c.next_run)) : "")}</p>
  </Card>;
}

function PublicReport({ a, onSelect }: { a: Analysis; onSelect: (slug: string) => void }) {
  const s = a.collection.snapshot!;
  const prices = a.variants.map(v => v.sell_price).filter((v): v is number => v !== null);
  return <>
    <section className="cmp-metrics" aria-label={translate("Показатели публичной витрины")}>
      <MetricCard icon={<Blocks />} name={translate("Карточки товаров")} value={num(s.products)} note={translate(a.seller.title)} />
      <MetricCard icon={<Layers />} name={translate("Варианты в витрине")} value={num(s.loaded)} note={translate("SKU и группы вариантов сохранены отдельно")} />
      <MetricCard icon={<Tag />} name={translate("Цены в выборке")} value={prices.length ? `${compact(Math.min(...prices))} – ${compact(Math.max(...prices))}` : "—"} unit={translate("сум")} note={translate("Публичная цена без оплаты картой")} />
      <MetricCard icon={<Star />} name={translate("Рейтинг магазина")} value={a.seller.rating?.toString() ?? "—"} note={translate(formatMessage("{0} отзывов", num(a.seller.reviews)))} />
    </section>
    <Card as="section" className="cmp-collection">
      <Heading level={2}>{translate("Магазины для сравнения")}</Heading>
      <p className="cmp-muted">{translate("Сходство ассортимента — предварительный подбор. Одинаковые названия ещё не подтверждают совпадение издания.")}</p>
      <div className="table-wrap"><table className="cmp-table">
        <thead><tr><th>{translate("Магазин")}</th><th>{translate("Карточек собрано")}</th><th>{translate("Рейтинг")}</th><th>{translate("Отзывы")}</th><th /></tr></thead>
        <tbody>{[{ ...a.seller }, ...a.competitors].map(shop => <tr key={shop.slug}>
          <td><a className="cmp-link" href={shopUrl(shop.slug)} target="_blank" rel="noreferrer">{translate(shop.title)} <ExternalLink /></a></td>
          <td>{translate(num(shop.listed))}</td><td>{translate(shop.rating ?? "—")}</td><td>{translate(num(shop.reviews))}</td>
          <td>{shop.slug !== a.seller.slug && <Button variant="ghost" onClick={() => onSelect(shop.slug)}>{translate("Открыть")}</Button>}</td>
        </tr>)}</tbody>
      </table></div>
    </Card>
    <Card as="section" className="cmp-collection">
      <div className="cmp-card-head"><Heading level={2}>{translate("Товары и варианты")}</Heading><Badge>{translate(num(s.loaded))}{translate(" позиций")}</Badge></div>
      <p className="cmp-muted">{translate("Одна карточка может содержать несколько SKU с разными ценами. Заказы вида «1000+» — нижняя граница; точные продажи и выручку по ней не рассчитываем.")}</p>
      <div className="table-wrap"><table className="cmp-table">
        <thead><tr><th>{translate("Товар")}</th><th>{translate("SKU / группа")}</th><th>{translate("Цена, сум")}</th><th>{translate("Рейтинг")}</th><th>{translate("Отзывы")}</th><th>{translate("Доступность")}</th></tr></thead>
        <tbody>{a.variants.map(v => <tr key={v.variant_key}>
          <td><a className="cmp-link" href={`${productUrl(v.product_id)}${v.sku_id == null ? "" : `?skuId=${v.sku_id}`}`} target="_blank" rel="noreferrer"><span className={v.title == null ? "mono" : undefined}>{translate(v.title ?? v.product_id)}</span> <ExternalLink /></a></td>
          <td className={v.sku_id != null || v.sku_group_id != null ? "ui-sku" : undefined}>{translate(v.sku_id ?? (v.sku_group_id == null ? "Не указан" : formatMessage("Группа {0}", v.sku_group_id)))}</td>
          <td>{translate(num(v.sell_price))}</td><td>{translate(v.rating ?? "—")}</td><td>{translate(num(v.reviews))}</td>
          <td>{translate(v.available == null ? "Неизвестно" : v.available ? "В наличии" : "Недоступен")}{translate(v.stock_type ? ` · ${v.stock_type}` : "")}</td>
        </tr>)}</tbody>
      </table></div>
      {s.loaded > a.variants.length && <p className="cmp-muted">{translate("Показаны первые ")}{translate(num(a.variants.length))}{translate(" из ")}{translate(num(s.loaded))}{translate(" сохранённых позиций.")}</p>}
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
    .map((s) => ({ name: s.you ? formatMessage("{0} (вы)", s.title) : s.title, revenue: s.revenue.monthly_revenue ?? 0, you: s.you, basis: basisLabel(s.revenue) }));
  const dots = group
    .filter((s) => s.avg_price && s.revenue.monthly_orders)
    .map((s) => ({ name: s.title, price: s.avg_price!, orders: s.revenue.monthly_orders!, rating: s.rating, reviews: s.reviews ?? 0, you: s.you }));
  const pie = bars.slice(0, 6).map((b) => ({ name: b.name, value: b.revenue, you: b.you }));
  const other = bars.slice(6).reduce((s, b) => s + b.revenue, 0);
  if (other) pie.push({ name: "Остальные", value: other, you: false });
  const timeline = mergeHistory(a.seller.history, m?.history ?? []);

  return (
    <>
      <section className="cmp-metrics" aria-label={translate("Основные показатели")}>
        <MetricCard icon={<Wallet />}
          name={translate("Ваша выручка в месяц")}
          value={compact(a.seller.revenue.monthly_revenue)}
          unit={translate("сум")}
          note={translate(formatMessage("Оценка · {0}", basisLabel(a.seller.revenue)))}
        />
        <MetricCard icon={<Swords />}
          name={translate("Главный конкурент")}
          value={m ? compact(m.revenue.monthly_revenue) : "—"}
          unit={translate(m ? "сум/мес" : "")}
          note={translate(m ? m.title : "Не найден")}
        />
        <MetricCard icon={<ChartNoAxesCombined />} name={translate("Ваша доля в группе")} value={pct(a.share.seller, 1)} note={translate(formatMessage("Вы и {0} конкурентов", a.competitors.length))} />
        <MetricCard icon={<ShoppingBag />}
          name={translate("Заказов в месяц")}
          value={num(a.seller.revenue.monthly_orders)}
          note={translate(m ? formatMessage("У конкурента: {0}", num(m.revenue.monthly_orders)) : "Оценка")}
        />
      </section>

      {m && (
        <Card as="section" className="cmp-main">
          <div className="cmp-card-head">
            <div>
              <Heading level={2}>{translate("Главный конкурент: ")}{translate(m.title)}</Heading>
              <a className="cmp-link" href={shopUrl(m.slug)} target="_blank" rel="noreferrer">
                uzum.uz/uz/shop/{translate(m.slug)} <ExternalLink />
              </a>
            </div>
            <Badge tone="danger">{translate("Сходство ")}{translate(pct(m.similarity.total))}</Badge>
          </div>
          <div className="cmp-main-grid">
            <div className="cmp-sim" aria-label={translate("Сходство")}>
              {(
                [
                  ["Категории", m.similarity.category],
                  ["Товары", m.similarity.text],
                  ["Цена", m.similarity.price],
                ] as const
              ).map(([label, v]) => (
                <div key={label} className="cmp-sim-row">
                  <span>{translate(label)}</span>
                  <div className="cmp-sim-bar">
                    <i style={{ width: `${Math.round(v * 100)}%` }} />
                  </div>
                  <b>{translate(pct(v))}</b>
                </div>
              ))}
            </div>
            <div className="table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>{translate("Показатель")}</th>
                    <th>{translate("Вы")}</th>
                    <th>{translate(m.title)}</th>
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
                      <td>{translate(label)}</td>
                      <td>{translate(mine)}</td>
                      <td>{translate(theirs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      )}

      <Card as="section" className="cmp-tips">
        <Heading level={2}>{translate("Как обойти конкурентов")}</Heading>
        {a.tips.length === 0 ? (
          <p className="cmp-muted">{translate("Нет рекомендаций")}</p>
        ) : (
          <ol>
            {a.tips.map((t, i) => {
              const [title, detail] = (TIP_TITLES[t.code] ?? (() => [t.code, ""]))(t);
              const [tone, label] = IMPACT[t.impact] ?? IMPACT[1];
              return (
                <li key={t.code + i}>
                  <Badge tone={tone}>{translate(label)}</Badge>
                  <div>
                    <strong>{translate(title)}</strong>
                    <span>{translate(detail)}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      <div className="cmp-charts">
        <Card as="section" className="cmp-chart">
          <Heading level={2}>{translate("Выручка в месяц, оценка")}</Heading>
          <BirlaChart variant="bar-horizontal" width="100%" height={Math.max(220, bars.length * 34)}>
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
          </BirlaChart>
        </Card>
        <Card as="section" className="cmp-chart">
          <Heading level={2}>{translate("Доля выручки в группе")}</Heading>
          <BirlaChart variant="donut" width="100%" height={260}>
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
                      <strong>{translate(payload[0].name)}</strong>
                      <span>
                        {translate(num(payload[0].value as number))}{translate(" сум · ")}{translate(pct((payload[0].value as number) / (a.share.group_monthly_revenue || 1), 1))}
                      </span>
                    </ChartTooltip>
                  ) : null
                }
              />
            </PieChart>
          </BirlaChart>
          <ul className="cmp-legend">
            {pie.map((p, i) => (
              <li key={p.name}>
                <i style={{ background: p.you ? "var(--color-chart-1)" : `var(--color-chart-${Math.min(i + 2, 7)})` }} />
                {translate(p.name)}
              </li>
            ))}
          </ul>
        </Card>
        <Card as="section" className="cmp-chart">
          <Heading level={2}>{translate("Цена и спрос")}</Heading>
          <BirlaChart variant="scatter" width="100%" height={280}>
            <ScatterChart margin={{ left: 8, right: 16, top: 8 }}>
              <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis type="number" dataKey="price" name={translate("Средний чек")} tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} />
              <YAxis type="number" dataKey="orders" name={translate("Заказов в месяц")} tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} />
              <ZAxis type="number" dataKey="reviews" range={[60, 600]} />
              <Tooltip content={<Dot />} />
              <Scatter data={dots}>
                {dots.map((d) => (
                  <Cell key={d.name} fill={d.you ? "var(--color-chart-1)" : "var(--color-chart-3)"} />
                ))}
              </Scatter>
            </ScatterChart>
          </BirlaChart>
        </Card>
        <Card as="section" className="cmp-chart">
          <Heading level={2}>{translate("Заказы во времени")}</Heading>
          {timeline.length < 2 ? (
            <p className="cmp-muted">{translate("Нужно минимум 2 наблюдения · следующее через 24 ч")}</p>
          ) : (
            <BirlaChart variant="line-multiple" width="100%" height={280}>
              <LineChart data={timeline} margin={{ left: 8, right: 16, top: 8 }}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: "var(--color-muted)" }} />
                <YAxis tickFormatter={compact} tick={{ fill: "var(--color-muted)" }} />
                <Tooltip
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <ChartTooltip>
                        <strong>{translate(label)}</strong>
                        {payload.map((p) => (
                          <span key={p.dataKey as string}>
                            {translate(p.name)} <b>{translate(num(p.value as number))}</b>
                          </span>
                        ))}
                      </ChartTooltip>
                    ) : null
                  }
                />
                <Line type="monotone" dataKey="you" name={translate("Вы")} stroke="var(--color-chart-1)" strokeWidth={2} connectNulls />
                {m && <Line type="monotone" dataKey="them" name={translate(m.title)} stroke="var(--color-chart-previous)" strokeWidth={2} connectNulls />}
              </LineChart>
            </BirlaChart>
          )}
        </Card>
      </div>

      <Card as="section" className="cmp-list">
        <Heading level={2}>{translate("Конкуренты")}</Heading>
        <div className="table-wrap">
          <table className="cmp-table">
            <thead>
              <tr>
                <th>{translate("Магазин")}</th>
                <th>{translate("Сходство")}</th>
                <th>{translate("Выручка/мес, сум")}</th>
                <th>{translate("Заказов/мес")}</th>
                <th>{translate("Средний чек")}</th>
                <th>{translate("Рейтинг")}</th>
                <th>{translate("Отзывы")}</th>
                <th>{translate("Товаров")}</th>
                <th>{translate("Основа оценки")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {a.competitors.map((c) => (
                <tr key={c.slug}>
                  <td>
                    <a className="cmp-link" href={shopUrl(c.slug)} target="_blank" rel="noreferrer">
                      {translate(c.title)}
                    </a>
                  </td>
                  <td>{translate(pct(c.similarity.total))}</td>
                  <td>{translate(num(c.revenue.monthly_revenue))}</td>
                  <td>{translate(num(c.revenue.monthly_orders))}</td>
                  <td>{translate(num(c.avg_price))}</td>
                  <td>{translate(c.rating ?? "—")}</td>
                  <td>{translate(num(c.reviews))}</td>
                  <td>{translate(num(c.total_products))}</td>
                  <td>
                    <Badge tone="warning">{translate(basisLabel(c.revenue))}</Badge>
                  </td>
                  <td>
                    <Button size="sm" variant="ghost" loading={marking === c.slug} onClick={() => markOwn(c.slug, true)}>{translate("Мой магазин")}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {a.own_shops && a.own_shops.length > 0 && (
        <Card as="section" className="cmp-list">
          <Heading level={2}>{translate("Ваши магазины")}</Heading>
          <div className="table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>{translate("Магазин")}</th>
                  <th>{translate("Выручка/мес, сум")}</th>
                  <th>{translate("Заказов/мес")}</th>
                  <th>{translate("Рейтинг")}</th>
                  <th>{translate("Товаров")}</th>
                  <th>{translate("Признак")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {a.own_shops.map((o) => (
                  <tr key={o.slug}>
                    <td>
                      <a className="cmp-link" href={shopUrl(o.slug)} target="_blank" rel="noreferrer">
                        {translate(o.title)}
                      </a>
                    </td>
                    <td>{translate(num(o.revenue.monthly_revenue))}</td>
                    <td>{translate(num(o.revenue.monthly_orders))}</td>
                    <td>{translate(o.rating ?? "—")}</td>
                    <td>{translate(num(o.total_products))}</td>
                    <td>
                      <Badge tone="neutral">{translate(o.reason === "marked" ? "Отмечен вами" : "Ваш бренд")}</Badge>
                    </td>
                    <td>
                      <Button size="sm" variant="ghost" loading={marking === o.slug} onClick={() => markOwn(o.slug, false)}>{translate("Это конкурент")}</Button>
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
          <Heading level={2}>{translate("Лучшие товары конкурента")}</Heading>
          <div className="table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>{translate("Товар")}</th>
                  <th>{translate("Цена, сум")}</th>
                  <th>{translate("Без скидки")}</th>
                  <th>{translate("Рейтинг")}</th>
                  <th>{translate("Отзывы")}</th>
                  <th>{translate("Заказов всего")}</th>
                </tr>
              </thead>
              <tbody>
                {m.top_products.map((p) => (
                  <tr key={p.id}>
                    <td className="cmp-product-cell">
                      <div className="cmp-product">
                        {p.photo && <img src={p.photo} alt="" loading="lazy" />}
                        <a className="cmp-link" href={productUrl(p.id)} target="_blank" rel="noreferrer">
                          {translate(p.title)}
                        </a>
                      </div>
                    </td>
                    <td>{translate(num(p.min_price))}</td>
                    <td>{translate(num(p.full_price))}</td>
                    <td>{translate(p.rating ?? "—")}</td>
                    <td>{translate(num(p.reviews))}</td>
                    <td>{translate(num(p.orders_counter))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <p className="cmp-coverage">{translate("Изучено магазинов: ")}{translate(num(a.coverage.shops_observed))}{translate(" из ")}{translate(num(a.coverage.shops_known))}{translate(" · кандидатов: ")}{translate(num(a.coverage.candidates))}{translate(" · выручка — оценка по публичным счётчикам Uzum")}</p>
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
