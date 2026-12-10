import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import {
  AlertCircle,
  Eye,
  Globe,
  Package,
  Pause,
  Play,
  Plus,
  Search,
  Star,
  Store,
  Activity,
  X,
} from "@/icons";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ChartContainer } from "@/components/ui/chart";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { api, num, money, short, when } from "@/lib/api";

export const PUBLIC_PAGES = [
  "bozor",
  "radar",
  "market-stores",
  "categories",
  "hits",
  "compare",
  "watch",
];

type Column = [string, string, ((r: any) => React.ReactNode)?];

function Panel({ title, description, children, action }: any) {
  return (
    <Card>
      <CardHeader>
        <div className="panel-heading">
          <div>
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {action}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function EmptyState({ title, action }: any) {
  return (
    <div className="empty">
      <Package />
      <h3>{title}</h3>
      {action}
    </div>
  );
}

function Rows({ rows, columns, rowKey }: { rows: any[]; columns: Column[]; rowKey: (r: any) => string }) {
  return (
    <div className="table-wrap market-table">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c[0]}>{c[1]}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={rowKey(r)}>
              {columns.map((c) => (
                <TableCell key={c[0]}>
                  {c[2] ? c[2](r) : String(r[c[0]] ?? "—")}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Pager({ total, page, size, onPage }: any) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="pagination">
      <span>{num(total)} ta yozuv</span>
      <div>
        <Button variant="outline" disabled={!page} onClick={() => onPage(page - 1)}>
          Oldingi
        </Button>
        <span>
          {page + 1} / {num(pages)}
        </span>
        <Button variant="outline" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
          Keyingi
        </Button>
      </div>
    </div>
  );
}

function Kind({ estimate }: { estimate?: boolean }) {
  return estimate ? (
    <Badge variant="outline" className="kind-estimate">Taxmin</Badge>
  ) : (
    <Badge variant="secondary">Kuzatilgan</Badge>
  );
}

function Trendline({ series, metric, label, format = num }: any) {
  if (series.length < 2)
    return <EmptyState title="Tarix uchun kamida 2 ta kuzatuv kerak" />;
  return (
    <ChartContainer
      config={{ [metric]: { label, color: "var(--primary)" } }}
      style={{ height: 220, width: "100%" }}
    >
      <AreaChart data={series} accessibilityLayer>
        <CartesianGrid vertical={false} strokeDasharray="3 5" />
        <XAxis
          dataKey="observed_at"
          tickFormatter={(v) => String(v).slice(5, 10)}
          axisLine={false}
          tickLine={false}
          minTickGap={25}
        />
        <YAxis tickFormatter={short} axisLine={false} tickLine={false} width={65} domain={["auto", "auto"]} />
        <Tooltip formatter={(v: any) => format(v)} labelFormatter={(v) => when(v)} />
        <Area
          type="stepAfter"
          dataKey={metric}
          stroke="var(--primary)"
          strokeWidth={2.5}
          fill="var(--primary)"
          fillOpacity={0.08}
          connectNulls={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

const sourceLabel = (s: string) =>
  s === "product_page" ? "Mahsulot sahifasi" : s === "shop_listing" ? "Do‘kon ro‘yxati" : s;

function usePaged(path: string | null, params: Record<string, any>) {
  const [state, setState] = useState<any>(null);
  const [error, setError] = useState("");
  const seq = useRef(0);
  const key = JSON.stringify(params);
  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    setError("");
    try {
      const q = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== "" && v !== null && v !== undefined) as any,
      );
      const r = await api(path + "?" + q);
      if (id === seq.current) setState(r);
    } catch (e: any) {
      if (id === seq.current) setError(e.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key]);
  useEffect(() => {
    load();
  }, [load]);
  return { data: state, error, reload: load };
}

export function PublicMarket({ page, demo, canEdit, nav }: any) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("");
  const [pageNo, setPageNo] = useState(0);
  const [shopDetail, setShopDetail] = useState<any>(null);
  const [productDetail, setProductDetail] = useState<any>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("birla-compare") || localStorage.getItem("falaq-compare") || "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem("birla-compare", JSON.stringify(compare));
  }, [compare]);
  useEffect(() => {
    setQ("");
    setQuery("");
    setSort("");
    setPageNo(0);
    setMessage("");
    setError("");
  }, [page]);
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q);
      setPageNo(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const status = usePaged(demo ? null : "/public/status", { page });
  const shops = usePaged(!demo && page === "market-stores" ? "/public/shops" : null, {
    q: query,
    sort: sort || "orders",
    page: pageNo,
    size: 25,
  });
  const products = usePaged(!demo && page === "radar" ? "/public/products" : null, {
    q: query,
    sort: sort || "reviews",
    page: pageNo,
    size: 25,
  });
  const categories = usePaged(!demo && page === "categories" ? "/public/categories" : null, {});
  const rising = usePaged(!demo && page === "hits" ? "/public/rising" : null, {});
  const watched = usePaged(!demo && page === "watch" ? "/public/watch" : null, {});
  const [compared, setCompared] = useState<any[]>([]);

  useEffect(() => {
    if (page !== "bozor" || demo) return;
    const id = setInterval(status.reload, 15000);
    return () => clearInterval(id);
  }, [page, demo, status.reload]);

  useEffect(() => {
    if (page !== "compare" || demo) return;
    Promise.all(compare.map((s) => api("/public/shops/" + encodeURIComponent(s)).catch(() => null))).then((r) =>
      setCompared(r.filter(Boolean)),
    );
  }, [page, demo, compare]);

  async function act(path: string, body: any, done: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(path, body);
      setMessage(done);
      status.reload();
      shops.reload();
      products.reload();
      watched.reload();
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function openShop(slug: string) {
    try {
      setShopDetail(await api("/public/shops/" + encodeURIComponent(slug)));
    } catch (e: any) {
      setError(e.message);
    }
  }
  async function openProduct(id: string) {
    try {
      setProductDetail(await api("/public/products/" + encodeURIComponent(id)));
    } catch (e: any) {
      setError(e.message);
    }
  }
  async function toggleWatch(key: string, on: boolean) {
    if (!(await act("/watch", { product_id: key, enabled: on }, on ? "Kuzatuvga qo‘shildi." : "Kuzatuvdan olindi."))) return;
    if (productDetail && key === "product:" + productDetail.id) setProductDetail({ ...productDetail, watched: on });
    if (shopDetail && key === "shop:" + shopDetail.slug) setShopDetail({ ...shopDetail, watched: on });
  }

  if (demo)
    return (
      <EmptyState
        title="Jonli bozor ma’lumoti faqat hisob bilan"
        action={<Button onClick={() => nav("overview")}>Demo dashboard</Button>}
      />
    );

  const s = status.data;
  const shopTitle = (r: any) => (
    <button className="title-link" onClick={() => openShop(r.slug)}>
      <span>{r.title || r.slug}</span>
      <small>{r.slug}</small>
    </button>
  );
  const productTitle = (r: any) => (
    <button className="title-link" onClick={() => openProduct(r.id)}>
      <span>{r.title || r.id}</span>
      <small>
        {r.shop_title || r.shop_slug || ""} · #{r.id}
      </small>
    </button>
  );
  const watchButton = (key: string, on: boolean) => (
    <Button
      variant={on ? "secondary" : "ghost"}
      size="icon"
      aria-label={on ? "Kuzatuvdan olish" : "Kuzatuvga qo‘shish"}
      aria-pressed={on}
      disabled={busy || !canEdit}
      onClick={() => toggleWatch(key, !on)}
    >
      <Star className={on ? "star-on" : ""} />
    </Button>
  );
  const shopColumns: Column[] = [
    ["title", "Do‘kon", shopTitle],
    ["orders", "Buyurtmalar hisoblagichi", (r) => num(r.orders)],
    ["orders_per_day", "Buyurtma / kun", (r) => (r.orders_per_day === null ? "—" : num(r.orders_per_day))],
    [
      "revenue_per_day_est",
      "Tushum / kun",
      (r) =>
        r.revenue_per_day_est === null ? (
          "—"
        ) : (
          <span className="estimate-cell">
            {money(r.revenue_per_day_est)}
            <Kind estimate />
          </span>
        ),
    ],
    ["rating", "Reyting", (r) => r.rating ?? "—"],
    ["reviews", "Sharhlar", (r) => num(r.reviews)],
    ["total_products", "Mahsulotlar", (r) => num(r.total_products)],
    ["observed_at", "Kuzatuv", (r) => <span className="nowrap">{when(r.observed_at)}</span>],
    [
      "actions",
      "",
      (r) => (
        <div className="row-actions">
          <Button
            variant={compare.includes(r.slug) ? "secondary" : "outline"}
            size="sm"
            onClick={() =>
              setCompare((c) =>
                c.includes(r.slug) ? c.filter((x) => x !== r.slug) : [...c, r.slug].slice(-4),
              )
            }
          >
            {compare.includes(r.slug) ? "Tanlangan" : "Taqqoslash"}
          </Button>
          {watchButton("shop:" + r.slug, r.watched)}
        </div>
      ),
    ],
  ];
  const productColumns: Column[] = [
    ["title", "Mahsulot", productTitle],
    ["min_price", "Narx", (r) => money(r.min_price)],
    ["full_price", "Chegirmasiz", (r) => money(r.full_price)],
    ["rating", "Reyting", (r) => r.rating ?? "—"],
    ["reviews", "Sharhlar", (r) => num(r.reviews)],
    ["orders_counter", "Buyurtmalar (ommaviy)", (r) => (r.orders_counter === null ? "—" : num(r.orders_counter) + "+")],
    ["available", "Mavjud (ommaviy)", (r) => num(r.available)],
    ["category", "Kategoriya", (r) => r.category || "—"],
    [
      "observed_at",
      "Kuzatuv",
      (r) => (
        <span className="nowrap">
          {when(r.observed_at)}
          <small className="source-label">{sourceLabel(r.source)}</small>
        </span>
      ),
    ],
    ["actions", "", (r) => watchButton("product:" + r.id, r.watched)],
  ];

  const search = (placeholder: string, sorts: [string, string][]) => (
    <div className="market-tools">
      <div className="searchbar">
        <Search />
        <Input placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <select aria-label="Saralash" value={sort || sorts[0][0]} onChange={(e) => { setSort(e.target.value); setPageNo(0); }}>
        {sorts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );

  const feedback = (
    <>
      {(error || status.error) && (
        <Alert>
          <AlertCircle />
          <AlertTitle>Amal bajarilmadi</AlertTitle>
          <AlertDescription>
            <span role="alert">{error || status.error}</span>
          </AlertDescription>
        </Alert>
      )}
      {message && (
        <p className="feedback" role="status">
          {message}
        </p>
      )}
    </>
  );

  const coverage =
    s && s.shops.discovered
      ? Math.round((1000 * s.shops.observed) / s.shops.discovered) / 10
      : null;
  const state = !s
    ? null
    : s.enabled
      ? s.hold_until
        ? ["Kutish", "warn"]
        : ["Ishlamoqda", "ok"]
      : ["To‘xtatilgan", "off"];

  return (
    <>
      {feedback}
      {page === "bozor" && (
        <>
          {!s ? (
            <div className="loading-grid" role="status" aria-label="Yuklanmoqda">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-36" />
              ))}
            </div>
          ) : (
            <>
              <div className="metrics">
                {[
                  ["Do‘konlar kuzatilgan", num(s.shops.observed), "topilgan: " + num(s.shops.discovered) + (coverage !== null ? " · " + coverage + "%" : ""), Store],
                  ["Mahsulot sahifalari", num(s.products.page_observed), "topilgan: " + num(s.products.discovered), Package],
                  ["Do‘kon ro‘yxatidagi mahsulotlar", num(s.products.listing_observed), "narx · reyting · sharh", Globe],
                  ["Tushum taxmini bor do‘konlar", num(s.shops.with_estimate), "kamida 2 ta kuzatuv", Activity],
                ].map(([label, value, foot, Icon]: any) => (
                  <Card key={label}>
                    <CardHeader>
                      <div className="metric-label">
                        {label}
                        <Icon />
                      </div>
                    </CardHeader>
                    <CardContent>
                      <strong className="metric-value">{value}</strong>
                      <span className="metric-foot">{foot}</span>
                    </CardContent>
                  </Card>
                ))}
              </div>
              <div className="market-grid">
                <Panel
                  title="Yig‘uvchi"
                  action={
                    <span className={"collector-state " + state![1]}>
                      <span className="status-dot" />
                      {state![0]}
                    </span>
                  }
                >
                  <dl className="facts">
                    <div>
                      <dt>Oxirgi muvaffaqiyat</dt>
                      <dd>{when(s.last_success)}</dd>
                    </div>
                    <div>
                      <dt>Navbatda (do‘kon / mahsulot)</dt>
                      <dd>
                        {num(s.shops.due)} / {num(s.products.due)}
                      </dd>
                    </div>
                    <div>
                      <dt>Sitemap (do‘konlar)</dt>
                      <dd>
                        {num(s.sitemaps.shops?.done ?? 0)} / {num(s.sitemaps.shops?.total ?? 0)}
                      </dd>
                    </div>
                    <div>
                      <dt>Sitemap (mahsulotlar)</dt>
                      <dd>
                        {num(s.sitemaps.products?.done ?? 0)} / {num(s.sitemaps.products?.total ?? 0)}
                      </dd>
                    </div>
                    <div>
                      <dt>Tezlik</dt>
                      <dd>1 so‘rov / {s.interval_seconds} s</dd>
                    </div>
                    <div>
                      <dt>Xatolar (do‘kon / mahsulot)</dt>
                      <dd>
                        {num(s.shops.errors)} / {num(s.products.errors)}
                      </dd>
                    </div>
                    {s.hold_until && (
                      <div>
                        <dt>Qayta urinish</dt>
                        <dd>{when(s.hold_until * 1000)}</dd>
                      </div>
                    )}
                    {s.paused_reason && !s.enabled && (
                      <div className="wide">
                        <dt>Sabab</dt>
                        <dd>{s.paused_reason}</dd>
                      </div>
                    )}
                    {s.last_error && (
                      <div className="wide">
                        <dt>Oxirgi xato</dt>
                        <dd className="mono">{s.last_error}</dd>
                      </div>
                    )}
                    {!s.worker && (
                      <div className="wide">
                        <dt>Server</dt>
                        <dd>BIRLA_COLLECTOR=0</dd>
                      </div>
                    )}
                  </dl>
                  {s.can_control && (
                    <div className="row-actions">
                      {s.enabled ? (
                        <Button variant="outline" disabled={busy} onClick={() => act("/public/collector", { action: "pause" }, "Yig‘uvchi to‘xtatildi.")}>
                          <Pause data-icon="inline-start" />
                          To‘xtatish
                        </Button>
                      ) : (
                        <Button disabled={busy} onClick={() => act("/public/collector", { action: "start" }, "Yig‘uvchi ishga tushdi.")}>
                          <Play data-icon="inline-start" />
                          Ishga tushirish
                        </Button>
                      )}
                    </div>
                  )}
                </Panel>
                <Panel title="Do‘kon yoki mahsulotni navbatga qo‘shish">
                  <form
                    className="track-form"
                    onSubmit={async (e: any) => {
                      e.preventDefault();
                      const url = new FormData(e.target).get("url");
                      if (await act("/public/track", { url }, "Navbatga qo‘shildi va kuzatuvga olindi.")) e.target.reset();
                    }}
                  >
                    <Input
                      name="url"
                      type="url"
                      aria-label="Uzum havolasi"
                      placeholder="https://uzum.uz/uz/shop/…"
                      required
                      maxLength={500}
                    />
                    <Button disabled={busy || !canEdit}>
                      <Plus data-icon="inline-start" />
                      Qo‘shish
                    </Button>
                  </form>
                </Panel>
              </div>
              {s.recent_errors.length > 0 && (
                <Panel title="Oxirgi xatolar">
                  <Rows
                    rows={s.recent_errors}
                    rowKey={(r) => r.kind + r.entity_id}
                    columns={[
                      ["kind", "Tur", (r) => (r.kind === "shop" ? "Do‘kon" : "Mahsulot")],
                      ["entity_id", "ID"],
                      ["last_error", "Xato", (r) => <span className="mono">{r.last_error}</span>],
                      ["attempts", "Urinish"],
                    ]}
                  />
                </Panel>
              )}
            </>
          )}
        </>
      )}

      {page === "market-stores" && (
        <Panel title="Do‘konlar" action={<Kind />}>
          {search("Do‘kon nomi yoki havolasi", [
            ["orders", "Buyurtmalar hisoblagichi"],
            ["orders_per_day", "Buyurtma / kun"],
            ["revenue", "Tushum taxmini / kun"],
            ["reviews", "Sharhlar"],
            ["rating", "Reyting"],
            ["products", "Mahsulotlar"],
            ["observed", "Kuzatuv vaqti"],
          ])}
          {shops.data ? (
            <>
              <Rows rows={shops.data.rows} columns={shopColumns} rowKey={(r) => r.slug} />
              {!shops.data.rows.length && (
                <EmptyState
                  title={query ? "Topilmadi" : "Hali kuzatilgan do‘kon yo‘q"}
                  action={!query && <Button variant="outline" onClick={() => nav("bozor")}>Bozor holati</Button>}
                />
              )}
              <Pager total={shops.data.total} page={shops.data.page} size={shops.data.size} onPage={setPageNo} />
            </>
          ) : (
            <Skeleton className="h-64" />
          )}
        </Panel>
      )}

      {page === "radar" && (
        <Panel title="Mahsulotlar radari" action={<Kind />}>
          {search("Mahsulot nomi", [
            ["reviews", "Sharhlar"],
            ["price", "Narx: qimmatdan"],
            ["price_asc", "Narx: arzondan"],
            ["rating", "Reyting"],
            ["orders", "Buyurtmalar (ommaviy)"],
            ["observed", "Kuzatuv vaqti"],
          ])}
          {products.data ? (
            <>
              <Rows rows={products.data.rows} columns={productColumns} rowKey={(r) => r.id} />
              {!products.data.rows.length && (
                <EmptyState title={query ? "Topilmadi" : "Hali kuzatilgan mahsulot yo‘q"} />
              )}
              <Pager total={products.data.total} page={products.data.page} size={products.data.size} onPage={setPageNo} />
            </>
          ) : (
            <Skeleton className="h-64" />
          )}
        </Panel>
      )}

      {page === "categories" && categories.data && (
        <>
          <Panel title="Bo‘limlar" description="Do‘kon sahifalaridagi mahsulot soni">
            <Rows
              rows={categories.data.sections}
              rowKey={(r) => String(r.id)}
              columns={[
                ["title", "Bo‘lim"],
                ["shops", "Do‘konlar", (r) => num(r.shops)],
                ["products", "Mahsulotlar", (r) => num(r.products)],
              ]}
            />
            {!categories.data.sections.length && <EmptyState title="Hali kuzatuv yo‘q" />}
          </Panel>
          <Panel title="Kategoriyalar va narx" description="Mahsulot sahifalaridan">
            <Rows
              rows={categories.data.leaves}
              rowKey={(r) => String(r.id)}
              columns={[
                ["title", "Kategoriya", (r) => (
                  <span className="title-link static">
                    <span>{r.title}</span>
                    <small>{r.path}</small>
                  </span>
                )],
                ["products", "Mahsulotlar", (r) => num(r.products)],
                ["shops", "Do‘konlar", (r) => num(r.shops)],
                ["min_price", "Min narx", (r) => money(r.min_price)],
                ["avg_price", "O‘rtacha narx", (r) => money(r.avg_price)],
                ["max_price", "Maks narx", (r) => money(r.max_price)],
                ["reviews", "Sharhlar", (r) => num(r.reviews)],
              ]}
            />
            {!categories.data.leaves.length && <EmptyState title="Hali mahsulot sahifasi kuzatilmagan" />}
          </Panel>
        </>
      )}

      {page === "hits" && rising.data && (
        <>
          <Panel title="O‘sayotgan do‘konlar" action={<Kind estimate />}>
            <Rows
              rows={rising.data.shops}
              rowKey={(r) => r.slug}
              columns={[
                ["title", "Do‘kon", shopTitle],
                ["orders_delta", "Buyurtma o‘sishi", (r) => "+" + num(r.orders_delta)],
                ["window_days", "Oraliq, kun", (r) => num(r.window_days)],
                ["orders_per_day", "Buyurtma / kun", (r) => num(r.orders_per_day)],
                ["revenue_per_day_est", "Tushum / kun", (r) => money(r.revenue_per_day_est)],
              ]}
            />
            {!rising.data.shops.length && <EmptyState title="Taqqoslanadigan kuzatuv hali yo‘q" />}
          </Panel>
          <Panel title="Sharhlari tez o‘sayotgan mahsulotlar" action={<Kind />}>
            <Rows
              rows={rising.data.products}
              rowKey={(r) => r.id}
              columns={[
                ["title", "Mahsulot", productTitle],
                ["reviews", "Sharhlar", (r) => num(r.reviews)],
                ["reviews_delta", "O‘sish", (r) => "+" + num(r.reviews_delta)],
                ["window_days", "Oraliq, kun", (r) => num(r.window_days)],
                ["reviews_per_day", "Sharh / kun", (r) => num(r.reviews_per_day)],
                ["sell_price", "Narx", (r) => money(r.sell_price)],
              ]}
            />
            {!rising.data.products.length && <EmptyState title="Taqqoslanadigan kuzatuv hali yo‘q" />}
          </Panel>
        </>
      )}

      {page === "compare" && (
        <Panel
          title="Do‘konlarni taqqoslash"
          action={compare.length > 0 && <Button variant="outline" onClick={() => setCompare([])}>Tozalash</Button>}
        >
          {compared.length ? (
            <div className="table-wrap">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ko‘rsatkich</TableHead>
                    {compared.map((c) => (
                      <TableHead key={c.slug}>
                        <span className="compare-head">
                          {c.title}
                          <Button variant="ghost" size="icon" aria-label="Olib tashlash" onClick={() => setCompare((x) => x.filter((y) => y !== c.slug))}>
                            <X />
                          </Button>
                        </span>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {([
                    ["Buyurtmalar hisoblagichi", (c: any) => num(c.orders)],
                    ["Buyurtma / kun", (c: any) => num(c.orders_per_day)],
                    ["Tushum / kun (taxmin)", (c: any) => money(c.revenue_per_day_est)],
                    ["Ro‘yxatdagi median narx", (c: any) => money(c.median_price)],
                    ["Reyting", (c: any) => c.rating ?? "—"],
                    ["Sharhlar", (c: any) => num(c.reviews)],
                    ["Mahsulotlar", (c: any) => num(c.total_products)],
                    ["Rasmiy", (c: any) => (c.official ? "Ha" : "Yo‘q")],
                    ["Ro‘yxatdan o‘tgan", (c: any) => when(c.registered_at)],
                    ["Kuzatuv", (c: any) => when(c.observed_at)],
                  ] as [string, (c: any) => React.ReactNode][]).map(([label, f]) => (
                    <TableRow key={label}>
                      <TableCell>{label}</TableCell>
                      {compared.map((c) => (
                        <TableCell key={c.slug}>{f(c)}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              title="Do‘kon tanlanmagan"
              action={<Button onClick={() => nav("market-stores")}>Do‘konlardan tanlash</Button>}
            />
          )}
        </Panel>
      )}

      {page === "watch" && watched.data && (
        <>
          <Panel title="Kuzatilayotgan do‘konlar">
            <Rows
              rows={watched.data.shops}
              rowKey={(r) => r.slug}
              columns={[
                ["title", "Do‘kon", shopTitle],
                ["orders", "Buyurtmalar hisoblagichi", (r) => num(r.orders)],
                ["orders_per_day", "Buyurtma / kun", (r) => num(r.orders_per_day)],
                ["revenue_per_day_est", "Tushum / kun (taxmin)", (r) => money(r.revenue_per_day_est)],
                ["observed_at", "Kuzatuv", (r) => when(r.observed_at)],
                ["actions", "", (r) => watchButton("shop:" + r.slug, true)],
              ]}
            />
            {!watched.data.shops.length && <EmptyState title="Ro‘yxat bo‘sh" action={<Button variant="outline" onClick={() => nav("market-stores")}><Eye data-icon="inline-start" />Do‘konlar</Button>} />}
          </Panel>
          <Panel title="Kuzatilayotgan mahsulotlar">
            <Rows
              rows={watched.data.products}
              rowKey={(r) => r.id}
              columns={[
                ["title", "Mahsulot", productTitle],
                ["min_price", "Narx", (r) => money(r.min_price)],
                ["reviews", "Sharhlar", (r) => num(r.reviews)],
                ["available", "Mavjud (ommaviy)", (r) => num(r.available)],
                ["observed_at", "Kuzatuv", (r) => when(r.observed_at)],
                ["actions", "", (r) => watchButton("product:" + r.id, true)],
              ]}
            />
            {!watched.data.products.length && <EmptyState title="Ro‘yxat bo‘sh" action={<Button variant="outline" onClick={() => nav("radar")}><Eye data-icon="inline-start" />Radar</Button>} />}
          </Panel>
        </>
      )}

      <Sheet open={!!shopDetail} onOpenChange={(o) => !o && setShopDetail(null)}>
        <SheetContent className="detail-sheet">
          <SheetHeader>
            <SheetTitle>{shopDetail?.title}</SheetTitle>
            <p>
              uzum.uz/uz/shop/{shopDetail?.slug} {shopDetail?.official ? "· Rasmiy" : ""}
            </p>
          </SheetHeader>
          {shopDetail && (
            <div className="detail-content">
              <div className="waterfall">
                <div>
                  <span>Buyurtmalar hisoblagichi</span>
                  <strong>{num(shopDetail.orders)}</strong>
                </div>
                <div>
                  <span>Buyurtma / kun</span>
                  <strong>{num(shopDetail.orders_per_day)}</strong>
                </div>
                <div>
                  <span>Tushum / kun <Kind estimate /></span>
                  <strong>{money(shopDetail.revenue_per_day_est)}</strong>
                </div>
                <div>
                  <span>Reyting · sharhlar</span>
                  <strong>
                    {shopDetail.rating ?? "—"} · {num(shopDetail.reviews)}
                  </strong>
                </div>
              </div>
              <h3 className="sheet-subtitle">Buyurtmalar hisoblagichi tarixi</h3>
              <Trendline series={shopDetail.history} metric="orders" label="Buyurtmalar" />
              <p>
                {shopDetail.history.length} ta kuzatuv · oxirgisi {when(shopDetail.observed_at)}
              </p>
              <h3 className="sheet-subtitle">Mahsulotlar ({num(shopDetail.products.length)} / {num(shopDetail.total_products)})</h3>
              <Rows
                rows={shopDetail.products}
                rowKey={(r) => r.id}
                columns={[
                  ["title", "Mahsulot", (r) => (
                    <button className="title-link" onClick={() => openProduct(r.id)}>
                      <span>{r.title}</span>
                      <small>{r.stock_type || ""}</small>
                    </button>
                  )],
                  ["min_price", "Narx", (r) => money(r.min_price)],
                  ["reviews", "Sharhlar", (r) => num(r.reviews)],
                ]}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={!!productDetail} onOpenChange={(o) => !o && setProductDetail(null)}>
        <SheetContent className="detail-sheet">
          <SheetHeader>
            <SheetTitle>{productDetail?.title}</SheetTitle>
            <p>
              #{productDetail?.id} · {productDetail?.shop_title || productDetail?.shop_slug || ""}
            </p>
          </SheetHeader>
          {productDetail && (
            <div className="detail-content">
              <div className="waterfall">
                <div>
                  <span>Narx</span>
                  <strong>
                    {money(productDetail.min_price)}
                    {productDetail.max_price && productDetail.max_price !== productDetail.min_price ? " – " + money(productDetail.max_price) : ""}
                  </strong>
                </div>
                <div>
                  <span>Reyting · sharhlar</span>
                  <strong>
                    {productDetail.rating ?? "—"} · {num(productDetail.reviews)}
                  </strong>
                </div>
                <div>
                  <span>Buyurtmalar (ommaviy)</span>
                  <strong>{productDetail.orders_counter === null ? "—" : num(productDetail.orders_counter) + "+"}</strong>
                </div>
                <div>
                  <span>Mavjud (ommaviy)</span>
                  <strong>{num(productDetail.available)}</strong>
                </div>
              </div>
              {productDetail.category_path && <p>{productDetail.category_path}</p>}
              <h3 className="sheet-subtitle">Narx tarixi</h3>
              <Trendline series={productDetail.history} metric="sell_price" label="Narx" format={money} />
              <p>{productDetail.history.length} ta kuzatuv</p>
              {productDetail.skus.length > 0 && (
                <>
                  <h3 className="sheet-subtitle">SKU</h3>
                  <Rows
                    rows={productDetail.skus}
                    rowKey={(r) => String(r.id)}
                    columns={[
                      ["label", "Variant", (r) => r.label || "#" + r.id],
                      ["sell_price", "Narx", (r) => money(r.sell_price)],
                      ["card_price", "Karta bilan", (r) => money(r.card_price)],
                      ["full_price", "Chegirmasiz", (r) => money(r.full_price)],
                      ["available", "Mavjud", (r) => num(r.available)],
                    ]}
                  />
                </>
              )}
              <div className="row-actions">
                {watchButton("product:" + productDetail.id, productDetail.watched)}
                {productDetail.shop_observed && (
                  <Button variant="outline" onClick={() => { setProductDetail(null); openShop(productDetail.shop_slug); }}>
                    <Store data-icon="inline-start" />
                    Do‘kon
                  </Button>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
