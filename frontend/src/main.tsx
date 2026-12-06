import React, { useState, useEffect, useCallback, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";
import {
  BookOpen,
  LayoutDashboard,
  ShoppingBag,
  Package,
  Truck,
  Wallet,
  ChartNoAxesCombined,
  Search,
  Store,
  Settings,
  Users,
  RefreshCw,
  LogOut,
  ArrowUpRight,
  ArrowDownRight,
  Download,
  Plus,
  Globe,
  MessageSquare,
  Layers,
  Calculator,
  Eye,
  ShieldCheck,
  Clock,
  ChevronRight,
  Menu,
  AlertCircle,
  Upload,
  Star,
  Activity,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldDescription,
} from "@/components/ui/field";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ChartContainer } from "@/components/ui/chart";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import "./index.css";
import "./app.css";

import { api, num, money, short } from "@/lib/api";
import { PublicMarket, PUBLIC_PAGES } from "./market";
const sections = [
  {
    label: "BOSHQARUV",
    items: [
      ["overview", "Dashboard", LayoutDashboard],
      ["sales", "Savdo tahlili", ChartNoAxesCombined],
      ["orders", "Buyurtmalar", ShoppingBag],
      ["returns", "Qaytarishlar", RefreshCw],
      ["tasks", "Vazifalar", Activity],
    ],
  },
  {
    label: "MAHSULOT VA OMBOR",
    items: [
      ["products", "Mahsulotlar", BookOpen],
      ["inventory", "Qoldiqlar", Package],
      ["planner", "Yetkazib berish rejasi", Truck],
      ["abc", "ABC tahlil", Layers],
      ["dead", "Sust zaxira", Clock],
      ["storage", "Saqlash va o‘lcham", Package],
    ],
  },
  {
    label: "MOLIYA",
    items: [
      ["finance", "Foyda va to‘lovlar", Wallet],
      ["expenses", "Xarajatlar", Wallet],
      ["calculator", "Unit iqtisodiyoti", Calculator],
    ],
  },
  {
    label: "BOZOR TADQIQOTI",
    items: [
      ["bozor", "Bozor holati", Activity],
      ["radar", "Mahsulotlar radari", Globe],
      ["market-stores", "Do‘konlar", Store],
      ["categories", "Kategoriyalar va narx", Layers],
      ["hits", "O‘sayotgan mahsulotlar", TrendingUp],
      ["compare", "Taqqoslash", ChartNoAxesCombined],
      ["watch", "Kuzatuv ro‘yxati", Eye],
      ["seo", "SEO tekshiruvi", Search],
      ["seasonality", "Mavsumiylik", Clock],
      ["csv-market", "CSV kuzatuvlar", Upload],
    ],
  },
  {
    label: "ISH MAYDONI",
    items: [
      ["reviews", "Sharhlar", MessageSquare],
      ["connections", "Do‘konlarni ulash", Store],
      ["team", "Jamoa", Users],
      ["jobs", "Sinxronlash", RefreshCw],
      ["settings", "Sozlamalar", Settings],
    ],
  },
];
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
function Notice({ title, children }: any) {
  return (
    <Alert>
      <AlertCircle />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
function Empty({
  title = "Ma’lumot hali yo‘q",
  description = "Do‘konni ulang yoki ma’lumot import qiling.",
  action,
}: any) {
  return (
    <div className="empty">
      <Package />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
function Trend({ value, inverse = false }: any) {
  return (
    <span
      className={
        value === null
          ? "trend neutral"
          : (inverse ? value <= 0 : value >= 0)
            ? "trend positive"
            : "trend negative"
      }
    >
      {value === null ? (
        "Taqqoslash bazasi yo‘q"
      ) : (
        <>
          {value >= 0 ? <ArrowUpRight /> : <ArrowDownRight />}
          {Math.abs(value)}%
        </>
      )}
    </span>
  );
}
function DataTable({ rows, columns }: any) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [rows]);
  const slice = rows.slice(page * 20, page * 20 + 20);
  return (
    <>
      <div className="table-wrap">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((c: any) => (
                <TableHead key={c[0]}>{c[1]}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.map((r: any, i: number) => (
              <TableRow key={r.id || r.sku || r.product_id || i}>
                {columns.map((c: any) => (
                  <TableCell key={c[0]}>
                    {c[2] ? c[2](r) : String(r[c[0]] ?? "—")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {!rows.length && <Empty />}
      <div className="pagination">
        <span>{rows.length} ta yozuv</span>
        <div>
          <Button
            variant="outline"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            Oldingi
          </Button>
          <span>
            {page + 1} / {Math.max(1, Math.ceil(rows.length / 20))}
          </span>
          <Button
            variant="outline"
            disabled={(page + 1) * 20 >= rows.length}
            onClick={() => setPage(page + 1)}
          >
            Keyingi
          </Button>
        </div>
      </div>
    </>
  );
}
function exportCSV(rows: any[], name: string) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]).filter(
    (k) => !Array.isArray(rows[0][k]) && typeof rows[0][k] !== "object",
  );
  const escape = (v: any) => {
    let s = String(v ?? "");
    if (/^[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const csv = [keys, ...rows.map((r) => keys.map((k) => r[k]))]
    .map((r) => r.map(escape).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".csv";
  a.click();
  URL.revokeObjectURL(url);
}
function Auth({ onSuccess, onDemo }: any) {
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: any) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        "/auth/" + (register ? "register" : "login"),
        Object.fromEntries(new FormData(e.target)),
      );
      onSuccess();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <div className="auth-story">
        <img src="/brand/falaq-logo.png" alt="Falaq Nashr" />
        <Badge variant="secondary">FALAQ ANALYTICS</Badge>
        <h1>
          Biznesingiz.
          <br />
          Aniq raqamlar.
          <br />
          <span>To‘g‘ri qarorlar.</span>
        </h1>
        <p>
          Savdo, moliya va omborni bir joyda ko‘ring. Har bir do‘kon uchun
          tushunarli tahlil, har bir jamoa uchun alohida ish maydoni.
        </p>
        <div className="auth-points">
          <span>
            <ShieldCheck />
            Bizneslar ma’lumoti ajratilgan
          </span>
          <span>
            <RefreshCw />
            Uzum’dan avtomatik import
          </span>
          <span>
            <ChartNoAxesCombined />
            Kunlik, haftalik va oylik tahlil
          </span>
        </div>
        <small>Ozon va Wildberries — keyingi bosqich.</small>
      </div>
      <div className="auth-form">
        <Card>
          <CardHeader>
            <CardTitle>
              {register ? "Ish maydonini yarating" : "Xush kelibsiz"}
            </CardTitle>
            <CardDescription>
              {register
                ? "O‘z biznesingiz va do‘konlaringiz uchun."
                : "Falaq Analytics hisobingizga kiring."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit}>
              <FieldGroup>
                {register && (
                  <>
                    <Field>
                      <FieldLabel htmlFor="company">Biznes nomi</FieldLabel>
                      <Input
                        id="company"
                        name="company"
                        required
                        maxLength={100}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="name">Ismingiz</FieldLabel>
                      <Input id="name" name="name" required maxLength={100} />
                    </Field>
                  </>
                )}
                <Field>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">Parol</FieldLabel>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    minLength={12}
                    maxLength={128}
                    autoComplete={
                      register ? "new-password" : "current-password"
                    }
                    required
                  />
                  <FieldDescription>Kamida 12 belgi.</FieldDescription>
                </Field>
                {error && (
                  <p role="alert" className="error">
                    {error}
                  </p>
                )}
                <Button disabled={busy} type="submit">
                  {busy
                    ? "Kutilmoqda…"
                    : register
                      ? "Hisob yaratish"
                      : "Kirish"}
                  <ArrowUpRight data-icon="inline-end" />
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
          <CardFooter className="auth-footer">
            <Button variant="link" onClick={() => setRegister(!register)}>
              {register ? "Hisobim mavjud" : "Yangi biznes uchun hisob ochish"}
            </Button>
            <Button variant="outline" onClick={onDemo}>
              Demo ko‘rish
            </Button>
          </CardFooter>
        </Card>
        <p className="auth-note">
          Demo faqat sun’iy ma’lumot bilan ishlaydi. Sizning mavjud FalaqSync
          hisobingizdan alohida.
        </p>
      </div>
    </div>
  );
}
function Graph({ series, metric = "revenue", height = 280 }: any) {
  return (
    <ChartContainer
      config={{
        [metric]: {
          label: metric === "revenue" ? "Tushum" : "Sotilgan dona",
          color: "var(--primary)",
        },
      }}
      style={{ height, width: "100%" }}
    >
      <AreaChart data={series} accessibilityLayer>
        <defs>
          <linearGradient id={"fill-" + metric} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.22} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 5" />
        <XAxis
          dataKey="day"
          tickFormatter={(v) => v.slice(5)}
          axisLine={false}
          tickLine={false}
          minTickGap={25}
        />
        <YAxis
          tickFormatter={short}
          axisLine={false}
          tickLine={false}
          width={65}
        />
        <Tooltip
          formatter={(v: any) => (metric === "revenue" ? money(v) : num(v))}
          labelFormatter={(v) => String(v)}
        />
        <Area
          type="monotone"
          dataKey={metric}
          stroke="var(--primary)"
          strokeWidth={2.5}
          fill={"url(#fill-" + metric + ")"}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
function App() {
  const [user, setUser] = useState<any>(null),
    [checking, setChecking] = useState(true),
    [demo, setDemo] = useState(false),
    [page, setPage] = useState(location.hash.slice(1) || "overview"),
    [mobile, setMobile] = useState(false);
  const [data, setData] = useState<any>(null),
    [market, setMarket] = useState<any>(null),
    [period, setPeriod] = useState("weekly"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [store, setStore] = useState(""),
    [search, setSearch] = useState(""),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [extra, setExtra] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [detail, setDetail] = useState<any>(null);
  const [calc, setCalc] = useState({
    price: 80000,
    cost: 35000,
    commission: 15,
    tax: 4,
    logistics: 5000,
    other: 2000,
  });
  async function check() {
    try {
      setUser(await api("/me"));
    } catch {
      setUser(null);
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    check();
  }, []);
  const refreshId = useRef(0);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setDetail(null);
  }, [page]);
  const nav = (p: string) => {
    setPage(p);
    location.hash = p;
    setSearch("");
    setMessage("");
    setError("");
    setMobile(false);
    setDetail(null);
  };
  useEffect(() => {
    const h = () => setPage(location.hash.slice(1) || "overview");
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, []);
  const refresh = useCallback(async () => {
    if (!user && !demo) return;
    const requestId = ++refreshId.current;
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams({ period, store });
      if (period === "custom") {
        if (!from || !to) {
          setLoading(false);
          return;
        }
        q.set("start", from);
        q.set("end", to);
      }
      const r = await api((demo ? "/demo?" : "/report?") + q);
      const nextMarket = demo
        ? r.market
        : await api("/market?end=" + r.period.end);
      if (requestId !== refreshId.current) return;
      setData(r);
      setMarket(nextMarket);
    } catch (e: any) {
      if (requestId === refreshId.current) setError(e.message);
    } finally {
      if (requestId === refreshId.current) setLoading(false);
    }
  }, [user, demo, period, from, to, store]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const loadExtra = useCallback(async () => {
    setExtra([]);
    if (demo || !user) return;
    const path = (
      {
        connections: "/connections",
        jobs: "/jobs",
        team: "/team",
        settings: "/audit",
        reviews: "/reviews",
      } as any
    )[page];
    if (path)
      try {
        setExtra(await api(path));
      } catch (e: any) {
        if (page !== "settings") setError(e.message);
      }
  }, [page, user, demo]);
  useEffect(() => {
    loadExtra();
  }, [loadExtra]);
  useEffect(() => {
    if (page !== "jobs" && page !== "connections") return;
    const id = setInterval(loadExtra, 10000);
    return () => clearInterval(id);
  }, [loadExtra, page]);
  async function mutate(path: string, body: any) {
    if (demo) {
      setMessage("Demo — o‘zgarish saqlanmaydi. Hisob oching.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api(path, body);
      setMessage(
        r.token
          ? "Taklif kodi (72 soat): " + r.token
          : r.imported
            ? r.imported + " ta satr import qilindi."
            : "Saqlandi.",
      );
      await refresh();
      await loadExtra();
      return r;
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: any, path: string, convert = (x: any) => x) {
    e.preventDefault();
    const form = e.target;
    const r = await mutate(
      path,
      convert(Object.fromEntries(new FormData(form))),
    );
    if (r) form.reset();
  }
  async function upload(file: File, kind: string) {
    if (file.size > 2000000) {
      setError("CSV fayli 2 MB dan kichik bo‘lsin.");
      return;
    }
    const text = await file.text();
    await mutate("/import", { kind, csv_text: text });
  }
  const allItems = sections.flatMap((g) => g.items),
    title = String(allItems.find((i) => i[0] === page)?.[1] || "Dashboard");
  const productRows = (data?.products || []).filter((r: any) =>
    (r.title + " " + r.sku).toLowerCase().includes(search.toLowerCase()),
  );
  const marketRows = (market?.products || []).filter((r: any) =>
    (r.title + " " + r.store_name).toLowerCase().includes(search.toLowerCase()),
  );
  const exportRows =
    page === "calculator" || PUBLIC_PAGES.includes(page) ? [] : page === "orders"
      ? data?.orders || []
      : page === "returns"
        ? (data?.orders || []).filter((r: any) => r.cancelled || r.returned)
        : page === "expenses"
          ? data?.expenses || []
          : page === "tasks"
            ? data?.tasks || []
            : ["connections", "jobs", "team", "reviews", "settings"].includes(
                  page,
                )
              ? extra
              : ["csv-market", "seo", "seasonality"].includes(page)
                  ? marketRows
                  : productRows;
  const productColumns = [
    [
      "title",
      "Mahsulot",
      (r: any) => (
        <button className="title-link" onClick={() => setDetail(r)}>
          <span>{r.title}</span>
          <small>{r.sku}</small>
        </button>
      ),
    ],
    ["sold", "Sotildi", (r: any) => num(r.sold)],
    ["revenue", "Tushum", (r: any) => money(r.revenue)],
    ["stock", "FBS qoldiq", (r: any) => num(r.stock)],
    ["change", "Avvalgi davr", (r: any) => <Trend value={r.change} />],
    ["abc", "ABC", (r: any) => <Badge variant="secondary">{r.abc}</Badge>],
  ];
  function importControl(kind: string) {
    return (
      <label className="upload">
        <Upload />
        <span>CSV import</span>
        <input
          aria-label="CSV import"
          type="file"
          accept=".csv"
          disabled={busy || demo}
          onChange={(e) =>
            e.target.files?.[0] && upload(e.target.files[0], kind)
          }
        />
      </label>
    );
  }
  function side() {
    return (
      <>
        <div className="brand">
          <img src="/brand/falaq-logo.png" alt="Falaq" />
          <span>ANALYTICS</span>
        </div>
        <div className="workspace-chip">
          <Store />
          <div>
            <strong>{demo ? "Namuna biznes" : user?.tenant_name}</strong>
            <small>Uzum · {demo ? "Demo" : user?.role}</small>
          </div>
        </div>
        <nav aria-label="Asosiy navigatsiya">
          {sections.map((g) => (
            <div className="nav-group" key={g.label}>
              <p>{g.label}</p>
              {g.items.map(([id, label, Icon]: any) => (
                <button
                  key={id}
                  aria-current={page === id ? "page" : undefined}
                  className={page === id ? "nav-item active" : "nav-item"}
                  onClick={() => nav(id)}
                >
                  <Icon />
                  <span>{label}</span>
                  {page === id && <ChevronRight />}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-footer">
          <div className="avatar">{(user?.name || "D").slice(0, 1)}</div>
          <div>
            <strong>{demo ? "Demo tashrifchi" : user?.name}</strong>
            <small>{demo ? "Sun’iy ma’lumot" : user?.email}</small>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Chiqish"
            onClick={async () => {
              if (!demo) await api("/auth/logout", {});
              setUser(null);
              setDemo(false);
              setData(null);
            }}
          >
            <LogOut />
          </Button>
        </div>
      </>
    );
  }
  if (checking)
    return (
      <div className="boot">
        <Skeleton className="h-20 w-80" />
      </div>
    );
  if (!user && !demo)
    return <Auth onSuccess={check} onDemo={() => setDemo(true)} />;
  const m = data?.metrics || {};
  return (
    <div className="shell">
      <a className="skip" href="#main">
        Asosiy mazmunga o‘tish
      </a>
      <aside className="desktop-sidebar">{side()}</aside>
      <Sheet open={mobile} onOpenChange={setMobile}>
        <SheetContent side="left" className="mobile-sidebar">
          <SheetHeader>
            <SheetTitle>Menyu</SheetTitle>
          </SheetHeader>
          {side()}
        </SheetContent>
      </Sheet>
      <main id="main" className="workspace">
        <div className="mobile-bar">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setMobile(true)}
            aria-label="Menyuni ochish"
          >
            <Menu />
          </Button>
          <strong>Falaq Analytics</strong>
        </div>
        <div className="top-context">
          <span>
            <span className="status-dot" />
            Uzum Market
          </span>
          <span>
            <Clock />
            Asia/Tashkent
          </span>
          <Badge variant="outline">{demo ? "DEMO" : "ISH MAYDONI"}</Badge>
        </div>
        <header className="page-heading">
          <div>
            <p className="eyebrow">BIZNESINGIZ ANIQ RAQAMLARDA</p>
            <h1>{title}</h1>
            <p>
              {page === "overview"
                ? "Bugungi holatni tushuning. Keyingi qadamni aniq tanlang."
                : "O‘z biznesingiz uchun tahlil va boshqaruv."}
            </p>
          </div>
          <div className="heading-actions">
            <Button variant="outline" disabled={loading} onClick={refresh}>
              <RefreshCw data-icon="inline-start" />
              {loading ? "Yuklanmoqda…" : "Yangilash"}
            </Button>
            <Button
              disabled={!exportRows.length}
              onClick={() => exportCSV(exportRows, "falaq-" + page)}
            >
              <Download data-icon="inline-start" />
              Eksport
            </Button>
          </div>
        </header>
        {demo && (
          <Notice title="Namuna ma’lumotlar">
            Bu interaktiv demo. Raqamlar sun’iy, real do‘kon yoki raqobatchi
            daromadi emas.{" "}
            <Button
              variant="link"
              onClick={() => {
                setDemo(false);
                setData(null);
              }}
            >
              O‘z hisobingizni yarating
            </Button>
          </Notice>
        )}
        {error && (
          <Notice title="Amal bajarilmadi">
            <span role="alert">{error}</span>
          </Notice>
        )}
        {message && (
          <p className="feedback" role="status">
            {message}
          </p>
        )}
        {!(["calculator","connections","jobs","team","settings","reviews"].includes(page) || PUBLIC_PAGES.includes(page)) && <div className="filterbar">
          <ToggleGroup
            type="single"
            value={period}
            onValueChange={(v) => {
              if (!v) return;
              if (v === "custom" && (!from || !to)) {
                setFrom(data?.period.start || "");
                setTo(data?.period.end || "");
              }
              setPeriod(v);
            }}
            aria-label="Hisobot davri"
          >
            {[
              ["daily", "Kunlik"],
              ["weekly", "Haftalik"],
              ["monthly", "Oylik"],
              ["custom", "Boshqa davr"],
            ].map(([v, l]) => (
              <ToggleGroupItem value={v} key={v}>
                {l}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="filter-right">
            {period === "custom" && (
              <>
                <Input
                  type="date"
                  aria-label="Boshlanish sanasi"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <Input
                  type="date"
                  aria-label="Tugash sanasi"
                  value={to}
                  min={from}
                  onChange={(e) => setTo(e.target.value)}
                />
              </>
            )}
            <select
              aria-label="Do‘kon filtri"
              value={store}
              onChange={(e) => setStore(e.target.value)}
            >
              <option value="">Barcha do‘konlar</option>
              {data?.stores?.map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        }
        {data && !(["calculator","connections","jobs","team","settings","reviews"].includes(page) || PUBLIC_PAGES.includes(page)) && (
          <p className="period-caption">
            {data.period.start} — {data.period.end}{" "}
            <span>
              · Taqqoslash: {data.period.previous_start} —{" "}
              {data.period.previous_end}
            </span>
          </p>
        )}
        {PUBLIC_PAGES.includes(page) ? (
          <PublicMarket
            page={page}
            demo={demo}
            canEdit={user?.role === "owner" || user?.role === "editor"}
            nav={nav}
          />
        ) : loading ? (
          <div className="loading-grid" role="status" aria-label="Yuklanmoqda">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-36" />
            ))}
          </div>
        ) : !data ? (
          <Empty />
        ) : (
          <>
            {["overview", "sales", "finance"].includes(page) && (
              <div className="metrics">
                {[
                  ["revenue", "Savdo tushumi", Wallet],
                  ["orders", "Buyurtmalar", ShoppingBag],
                  ["sold", "Sotilgan dona", Package],
                  ["returned", "Qaytarilgan dona", RefreshCw],
                ].map(([k, label, Icon]: any) => (
                  <Card key={k}>
                    <CardHeader>
                      <div className="metric-label">
                        {label}
                        <Icon />
                      </div>
                    </CardHeader>
                    <CardContent>
                      <strong className="metric-value">
                        {!data.available
                          ? "—"
                          : k === "revenue"
                            ? money(m[k])
                            : num(m[k])}
                      </strong>
                      <Trend
                        value={data.changes[k]}
                        inverse={k === "returned"}
                      />
                      <span className="metric-foot">
                        avvalgi teng davrga nisbatan
                      </span>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
            {["overview", "sales"].includes(page) && (
              <>
                <div className="chart-layout">
                  <Panel
                    title="Savdo dinamikasi"
                    description="Tanlangan davr bo‘yicha tushum · UZS"
                    action={
                      <Badge variant="secondary">
                        {demo ? "Namuna" : "Sotuvchi ma’lumoti"}
                      </Badge>
                    }
                  >
                    {data.orders.length ? (
                      <Graph series={data.series} />
                    ) : (
                      <Empty
                        title="Hisobot tayyor emas"
                        description="Uzum’ni ulang yoki buyurtmalar CSV faylini import qiling."
                        action={
                          <Button onClick={() => nav("connections")}>
                            Do‘kon ulash
                          </Button>
                        }
                      />
                    )}
                  </Panel>
                  <Panel
                    title="E’tibor talab qiladi"
                    description={data.tasks.length + " ta tekshirish tavsiyasi"}
                  >
                    <div className="tasks-preview">
                      {data.tasks.slice(0, 3).map((t: any, i: number) => (
                        <button key={i} onClick={() => nav("tasks")}>
                          <span className="task-number">0{i + 1}</span>
                          <div>
                            <strong>{t.title}</strong>
                            <p>{t.detail}</p>
                          </div>
                          <ChevronRight />
                        </button>
                      ))}
                      {!data.tasks.length && (
                        <Empty
                          title="Hozircha vazifalar yo‘q"
                          description="Ma’lumot kelgach tavsiyalar paydo bo‘ladi."
                        />
                      )}
                    </div>
                    <Button variant="outline" onClick={() => nav("tasks")}>
                      Barcha vazifalar
                      <ArrowUpRight data-icon="inline-end" />
                    </Button>
                  </Panel>
                </div>
                <Panel
                  title="Eng yaxshi mahsulotlar"
                  description="Tushum bo‘yicha · har bir SKU alohida"
                  action={
                    <Button variant="link" onClick={() => nav("products")}>
                      Barchasini ko‘rish
                      <ArrowUpRight data-icon="inline-end" />
                    </Button>
                  }
                >
                  <DataTable
                    rows={productRows.slice(0, 8)}
                    columns={productColumns}
                  />
                </Panel>
              </>
            )}
            {[
              "products",
              "inventory",
              "abc",
              "dead",
              "planner",
              "storage",
            ].includes(page) && (
              <>
                <Panel
                  title={title}
                  description="Qoldiq — oxirgi kuzatuv. Noma’lum qiymat nol emas."
                  action={importControl("products")}
                >
                  <div className="searchbar">
                    <Search />
                    <Input
                      placeholder="Nomi yoki SKU bo‘yicha qidirish"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <DataTable
                    rows={
                      page === "dead"
                        ? productRows.filter((r: any) => !r.sold && r.stock > 0)
                        : page === "planner"
                          ? productRows.filter((r: any) => r.reorder > 0)
                          : productRows
                    }
                    columns={
                      page === "planner"
                        ? [
                            ...productColumns.slice(0, 1),
                            ["cover", "Yetish kuni", (r: any) => num(r.cover)],
                            [
                              "reorder",
                              "30 kun uchun tavsiya",
                              (r: any) => num(r.reorder),
                            ],
                            ["stock", "Hozirgi FBS"],
                          ]
                        : page === "inventory"
                          ? [
                              ...productColumns.slice(0, 1),
                              ["stock", "FBS qoldiq", (r: any) => num(r.stock)],
                              [
                                "cover",
                                "Yetish kuni",
                                (r: any) => num(r.cover),
                              ],
                              ["cost", "Tannarx", (r: any) => money(r.cost)],
                            ]
                          : productColumns
                    }
                  />
                </Panel>
                {page === "storage" && (
                  <Notice title="O‘lcham va saqlash tarifi">
                    Haqiqiy tarif yoki o‘lcham import qilinmagan. Unit
                    kalkulyatorida xarajatni qo‘lda kiriting; bu sahifa rasmiy
                    tarif hisoblamaydi.
                  </Notice>
                )}
                {page === "products" && (
                  <Panel
                    title="Tannarx kiritish"
                    description="Hozirgi davr uchun tannarx. Tarixiy tannarx versiyalash keyingi bosqichda."
                  >
                    <form
                      onSubmit={(e) =>
                        submit(e, "/costs", (r) => ({
                          ...r,
                          cost: Number(r.cost),
                        }))
                      }
                    >
                      <FieldGroup className="inline-fields">
                        <Field>
                          <FieldLabel htmlFor="sku">SKU</FieldLabel>
                          <Input name="sku" id="sku" required />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="cost">Tannarx, UZS</FieldLabel>
                          <Input
                            name="cost"
                            id="cost"
                            type="number"
                            min="0"
                            required
                          />
                        </Field>
                        <Button disabled={busy || demo}>Saqlash</Button>
                      </FieldGroup>
                    </form>
                  </Panel>
                )}
              </>
            )}
            {["orders", "returns"].includes(page) && (
              <Panel
                title={title}
                description="Buyurtma sanasi bo‘yicha · bekor qilish va qaytarish alohida"
                action={importControl("orders")}
              >
                <DataTable
                  rows={(page === "returns"
                    ? data.orders.filter((r: any) => r.returned || r.cancelled)
                    : data.orders
                  ).filter((r: any) =>
                    (r.title + " " + r.order_id)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )}
                  columns={[
                    ["order_id", "Buyurtma"],
                    ["title", "Mahsulot"],
                    ["day", "Sana"],
                    ["ordered", "Buyurtma dona"],
                    ["sold", "Sotildi"],
                    ["cancelled", "Bekor"],
                    ["returned", "Qaytdi"],
                    ["revenue", "Tushum", (r: any) => money(r.revenue)],
                  ]}
                />
              </Panel>
            )}
            {page === "tasks" && (
              <Panel
                title="Tavsiya va muammolar"
                description="Ochiq qoidalar asosida. Marketplace’da hech narsa avtomatik o‘zgarmaydi."
              >
                <DataTable
                  rows={data.tasks}
                  columns={[
                    ["title", "Mahsulot"],
                    ["sku", "SKU"],
                    ["detail", "Sabab va tavsiya"],
                  ]}
                />
              </Panel>
            )}
            {page === "finance" && (
              <>
                <Notice title="Moliyaviy ta’rif">
                  {data.method} To‘lovlar prognozi bank tasdiqlagan to‘lov emas.
                  Soliq va to‘liq buxgalteriya bu versiyaga kirmaydi.
                </Notice>
                <div className="chart-layout">
                  <Panel
                    title="Tushumdan hissagacha"
                    description="Soliqdan oldingi hisoblangan natija"
                  >
                    <div className="waterfall">
                      {[
                        ["Tushum", m.revenue],
                        [
                          "Komissiya",
                          m.commission === null ? null : -m.commission,
                        ],
                        [
                          "Logistika",
                          m.logistics === null ? null : -m.logistics,
                        ],
                        ["Tannarx", -m.cogs],
                        ["Boshqa xarajat", -m.expenses],
                        ["Soliqdan oldingi hissa", m.contribution],
                      ].map(([l, v]: any) => (
                        <div key={l}>
                          <span>{l}</span>
                          <strong>{money(v)}</strong>
                        </div>
                      ))}
                    </div>
                  </Panel>
                  <Panel
                    title="Hisobot ishonchliligi"
                    description="Noma’lum xarajat nolga teng emas"
                  >
                    <strong className="coverage-number">
                      {num(m.cost_coverage)}%
                    </strong>
                    <p>Tannarxi kiritilgan sotilgan donalar ulushi</p>
                    <Badge
                      variant={
                        m.cost_coverage === 100 ? "secondary" : "outline"
                      }
                    >
                      {m.cost_coverage === 100
                        ? "Tannarx to‘liq"
                        : "Tannarx yetishmaydi"}
                    </Badge>
                    {m.financial_complete === false && (
                      <p>
                        Komissiya yoki logistika ma’lumoti yetishmaydi. Yakuniy
                        natija hisoblanmadi.
                      </p>
                    )}
                    <p>Hisoblangan to‘lov: {money(m.payout)}</p>
                    <Button variant="outline" onClick={() => nav("products")}>
                      Tannarxni to‘ldirish
                    </Button>
                  </Panel>
                </div>
                <Panel title="Kunlik tushum">
                  <Graph series={data.series} />
                </Panel>
              </>
            )}
            {page === "expenses" && (
              <>
                <Panel
                  title="Xarajat qo‘shish"
                  description="Musbat — xarajat; manfiy — qaytim. Umumiy qo‘lda kiritilgan xarajat do‘kon filtriga kirmaydi."
                >
                  <form
                    onSubmit={(e) =>
                      submit(e, "/expenses", (r) => ({
                        ...r,
                        amount: Number(r.amount),
                      }))
                    }
                  >
                    <FieldGroup className="inline-fields">
                      <Field>
                        <FieldLabel htmlFor="eday">Sana</FieldLabel>
                        <Input id="eday" name="day" type="date" required />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="amount">Summa, UZS</FieldLabel>
                        <Input
                          id="amount"
                          name="amount"
                          type="number"
                          required
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="category">Kategoriya</FieldLabel>
                        <Input id="category" name="category" required />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="note">Izoh</FieldLabel>
                        <Input id="note" name="note" />
                      </Field>
                      <Button disabled={busy || demo}>Qo‘shish</Button>
                    </FieldGroup>
                  </form>
                </Panel>
                <Panel title="Xarajatlar reyestri">
                  <DataTable
                    rows={data.expenses}
                    columns={[
                      ["day", "Sana"],
                      ["category", "Kategoriya"],
                      ["note", "Izoh"],
                      ["amount", "Summa", (r: any) => money(r.amount)],
                    ]}
                  />
                </Panel>
              </>
            )}
            {page === "calculator" && (
              <div className="chart-layout">
                <Panel
                  title="Hisoblash parametrlari"
                  description="Bu kalkulyator marketplace narxlarini o‘zgartirmaydi."
                >
                  <FieldGroup>
                    {Object.entries({
                      price: "Sotuv narxi, UZS",
                      cost: "Tannarx, UZS",
                      commission: "Komissiya, %",
                      tax: "Soliq, %",
                      logistics: "Logistika, UZS",
                      other: "Boshqa xarajat, UZS",
                    }).map(([k, l]) => (
                      <Field key={k}>
                        <FieldLabel htmlFor={"calc-" + k}>{l}</FieldLabel>
                        <Input
                          id={"calc-" + k}
                          type="number"
                          min="0"
                          value={calc[k]}
                          onChange={(e) =>
                            setCalc({
                              ...calc,
                              [k]: Math.max(0, Number(e.target.value)),
                            })
                          }
                        />
                      </Field>
                    ))}
                  </FieldGroup>
                </Panel>
                <Panel
                  title="Bir dona natijasi"
                  description="Kiritilgan farazlar asosida"
                >
                  {(() => {
                    const profit =
                      calc.price -
                      calc.cost -
                      calc.logistics -
                      calc.other -
                      (calc.price * (calc.commission + calc.tax)) / 100;
                    return (
                      <>
                        <p>Hisoblangan foyda</p>
                        <strong className="coverage-number">
                          {money(profit)}
                        </strong>
                        <div className="waterfall">
                          <div>
                            <span>Marja</span>
                            <strong>
                              {calc.price
                                ? num(Math.round((profit / calc.price) * 100)) +
                                  "%"
                                : "—"}
                            </strong>
                          </div>
                          <div>
                            <span>ROI (tannarxga)</span>
                            <strong>
                              {calc.cost
                                ? num(Math.round((profit / calc.cost) * 100)) +
                                  "%"
                                : "—"}
                            </strong>
                          </div>
                          <div>
                            <span>Zararsizlik narxi</span>
                            <strong>
                              {calc.commission + calc.tax < 100
                                ? money(
                                    (calc.cost + calc.logistics + calc.other) /
                                      (1 - (calc.commission + calc.tax) / 100),
                                  )
                                : "—"}
                            </strong>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </Panel>
              </div>
            )}
            {["csv-market", "seo", "seasonality"].includes(page) && (
              <>
                <Notice title="Tashqi bozor ma’lumoti — taxmin">
                  {market?.method}{" "}
                  {demo
                    ? "Demo raqamlari sun’iy."
                    : "Manba: import qilingan CSV. Jonli kuzatuvlar bilan aralashtirilmaydi."}
                </Notice>
                <Panel
                  title={title}
                  description="Manba va kuzatilgan vaqt har bir yozuv bilan saqlanadi."
                  action={importControl("observations")}
                >
                  <div className="searchbar">
                    <Search />
                    <Input
                      placeholder="Mahsulot yoki do‘kon"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  {page === "seasonality" ? (
                    <Empty
                      title="Mavsumiylik uchun tarix yetarli emas"
                      description="Bir yildan ortiq taqqoslanadigan kuzatuv kerak. Sharh sanasi savdo sanasiga teng emas."
                    />
                  ) : page === "seo" ? (
                    <>
                      <FieldGroup>
                        <Field>
                          <FieldLabel htmlFor="query">
                            Tekshiriladigan ibora
                          </FieldLabel>
                          <Input
                            id="query"
                            placeholder="Masalan: o‘zbekcha kitob"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                          />
                          <FieldDescription>
                            Faqat nomda ibora mavjudligini tekshiradi. Qidiruv
                            hajmi yoki Uzum pozitsiyasi hisoblanmaydi.
                          </FieldDescription>
                        </Field>
                      </FieldGroup>
                      <DataTable
                        rows={(market?.products || []).map((r: any) => ({
                          ...r,
                          match:
                            search &&
                            r.title.toLowerCase().includes(search.toLowerCase())
                              ? "Nomda mavjud"
                              : "Nomda yo‘q",
                        }))}
                        columns={[
                          ["title", "Mahsulot"],
                          ["match", "Kontent tekshiruvi"],
                        ]}
                      />
                    </>
                  ) : (
                    <>
                      <DataTable
                        rows={marketRows}
                        columns={[
                          ["title", "Mahsulot"],
                          ["store_name", "Do‘kon"],
                          ["price", "Narx", (r: any) => money(r.price)],
                          ["weekly_buyers", "Haftalik xaridor"],
                          [
                            "estimate",
                            "Haftalik tushum taxmini",
                            (r: any) => money(r.estimate),
                          ],
                          [
                            "observed_at",
                            "Kuzatuv",
                            (r: any) => (
                              <span>
                                {r.observed_at.slice(0, 10)}
                                <small className="source-label">
                                  {r.source}
                                  {r.stale ? " · eskirgan" : ""}
                                </small>
                              </span>
                            ),
                          ],
                          [
                            "action",
                            "Amallar",
                            (r: any) => (
                              <div className="row-actions">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label="Kuzatuvga qo‘shish"
                                  onClick={() =>
                                    mutate("/watch", {
                                      product_id: r.product_id,
                                      enabled: !r.watched,
                                    })
                                  }
                                >
                                  <Star />
                                </Button>
                              </div>
                            ),
                          ],
                        ]}
                      />

                    </>
                  )}
                </Panel>
              </>
            )}
            {page === "connections" && (
              <>
                <Panel
                  title="Uzum do‘konlarini ulang"
                  description="API kaliti shifrlanadi. Har biznesning kaliti va ma’lumoti alohida."
                >
                  <form onSubmit={(e) => submit(e, "/connections")}>
                    <FieldGroup className="inline-fields">
                      <Field>
                        <FieldLabel htmlFor="conn-name">
                          Ulanish nomi
                        </FieldLabel>
                        <Input
                          id="conn-name"
                          name="name"
                          placeholder="Mening kompaniyam"
                          required
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="api-key">
                          Uzum API kaliti
                        </FieldLabel>
                        <Input
                          id="api-key"
                          name="api_key"
                          type="password"
                          autoComplete="off"
                          minLength={16}
                          required
                        />
                        <FieldDescription>
                          Kalitga ochiq do‘konlar avtomatik topiladi.
                        </FieldDescription>
                      </Field>
                      <Button disabled={busy || demo || user?.role !== "owner"}>
                        <Plus data-icon="inline-start" />
                        Ulash
                      </Button>
                    </FieldGroup>
                  </form>
                </Panel>
                <Panel
                  title="Ulanishlar"
                  description="Katalog, buyurtmalar va xarajatlar · 90 kun · har 2 soatda"
                >
                  <DataTable
                    rows={extra}
                    columns={[
                      ["name", "Ulanish"],
                      ["state", "Holat"],
                      ["last_success", "Oxirgi muvaffaqiyat"],
                      ["error", "Xato"],
                      [
                        "sync",
                        "Amal",
                        (r: any) => (
                          <Button
                            variant="outline"
                            disabled={busy || r.state === "running"}
                            onClick={() =>
                              mutate("/connections/" + r.id + "/sync", {})
                            }
                          >
                            Importni boshlash
                          </Button>
                        ),
                      ],
                    ]}
                  />
                </Panel>
                <Notice title="Marketplace chegarasi">
                  Hozir Uzum — faqat o‘qish. Ozon va Wildberries uchun
                  adapterlar keyingi bosqichda; ushbu loyiha listing yoki qoldiq
                  yozmaydi.
                </Notice>
              </>
            )}
            {page === "jobs" && (
              <Panel
                title="Import vazifalari"
                description="Serverda har 2 soatda ishlaydi. Xatoda oldingi snapshot saqlanadi."
              >
                <DataTable
                  rows={extra}
                  columns={[
                    ["state", "Holat"],
                    ["started_at", "Boshlandi"],
                    ["finished_at", "Tugadi"],
                    ["message", "Natija"],
                  ]}
                />
              </Panel>
            )}
            {page === "team" && (
              <>
                <Panel
                  title="Jamoa a’zolari"
                  description="Owner — sozlamalar; editor — tahrir; analyst — faqat ko‘rish."
                >
                  <DataTable
                    rows={extra}
                    columns={[
                      ["name", "Ism"],
                      ["email", "Email"],
                      ["role", "Huquq"],
                    ]}
                  />
                </Panel>
                <Panel
                  title="A’zo taklif qilish"
                  description="Taklif kodini kerakli odamga o‘zingiz yuboring. Avtomatik xabar yuborilmaydi."
                >
                  <form onSubmit={(e) => submit(e, "/invites")}>
                    <FieldGroup className="inline-fields">
                      <Field>
                        <FieldLabel htmlFor="invite-email">Email</FieldLabel>
                        <Input
                          id="invite-email"
                          name="email"
                          type="email"
                          required
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="role">Huquq</FieldLabel>
                        <select id="role" name="role">
                          <option value="analyst">Analyst</option>
                          <option value="editor">Editor</option>
                        </select>
                      </Field>
                      <Button disabled={busy || demo || user?.role !== "owner"}>
                        Taklif yaratish
                      </Button>
                    </FieldGroup>
                  </form>
                </Panel>
                <Panel title="Taklifni qabul qilish">
                  <form onSubmit={(e) => submit(e, "/invites/accept")}>
                    <FieldGroup className="inline-fields">
                      <Field>
                        <FieldLabel htmlFor="invite-token">
                          Taklif kodi
                        </FieldLabel>
                        <Input id="invite-token" name="token" required />
                      </Field>
                      <Button disabled={busy || demo}>Qabul qilish</Button>
                    </FieldGroup>
                  </form>
                </Panel>
              </>
            )}
            {page === "reviews" && (
              <>
                <Notice title="Sharhlarga javob — qoralama rejimi">
                  Uzum’da sharh o‘qish/yuborish yo‘li tasdiqlanmaguncha
                  avtomatik javob yoqilmaydi. Bu yerda qo‘lda sharh qo‘shib,
                  javob qoralamasini saqlash mumkin.
                </Notice>
                <Panel title="Sharh qo‘shish">
                  <form
                    onSubmit={(e) =>
                      submit(e, "/reviews", (r) => ({
                        ...r,
                        rating: Number(r.rating),
                      }))
                    }
                  >
                    <FieldGroup>
                      <div className="form-grid">
                        <Field>
                          <FieldLabel htmlFor="review-product">
                            Mahsulot
                          </FieldLabel>
                          <Input id="review-product" name="product" required />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="rating">Baho</FieldLabel>
                          <select id="rating" name="rating">
                            {[5, 4, 3, 2, 1].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      <Field>
                        <FieldLabel htmlFor="review-text">Sharh</FieldLabel>
                        <Textarea
                          id="review-text"
                          name="text"
                          required
                          maxLength={3000}
                        />
                      </Field>
                      <Button disabled={busy || demo}>Qo‘shish</Button>
                    </FieldGroup>
                  </form>
                </Panel>
                {extra.map((r) => (
                  <Panel
                    key={r.id}
                    title={r.product}
                    description={r.rating + "/5 · " + r.state}
                  >
                    <p>{r.text}</p>
                    <form
                      onSubmit={(e) => submit(e, "/reviews/" + r.id + "/draft")}
                    >
                      <FieldGroup>
                        <Field>
                          <FieldLabel htmlFor={"draft-" + r.id}>
                            Javob qoralamasi
                          </FieldLabel>
                          <Textarea
                            id={"draft-" + r.id}
                            name="draft"
                            defaultValue={r.draft}
                            maxLength={3000}
                          />
                        </Field>
                        <Button disabled={busy}>Qoralamani saqlash</Button>
                      </FieldGroup>
                    </form>
                  </Panel>
                ))}
              </>
            )}
            {page === "settings" && (
              <>
                <Panel
                  title="Ish maydoni"
                  description="Alohida bizneslar, alohida ma’lumotlar"
                >
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="space">
                        Biznesni almashtirish
                      </FieldLabel>
                      <select
                        id="space"
                        value={user?.tenant_id || ""}
                        disabled={demo}
                        onChange={async (e) => {
                          await mutate("/workspace", {
                            tenant_id: e.target.value,
                          });
                          await check();
                        }}
                      >
                        {user?.workspaces?.map((w: any) => (
                          <option value={w.id} key={w.id}>
                            {w.name} · {w.role}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </FieldGroup>
                  <p>
                    Hisobot vaqti: Asia/Tashkent · Valyuta: UZS · UI: O‘zbekcha
                  </p>
                </Panel>
                <Panel
                  title="Ma’lumot importi"
                  description="CSV andazalari docs/ papkasida. Faylning barcha satrlari tekshirilgach saqlanadi."
                >
                  <div className="import-options">
                    {["products", "orders", "observations"].map((k) => (
                      <div key={k}>
                        <strong>{k}</strong>
                        {importControl(k)}
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="Audit tarixi">
                  <DataTable
                    rows={extra}
                    columns={[
                      ["actor", "Kim"],
                      ["action", "Amal"],
                      ["at", "Vaqt"],
                    ]}
                  />
                </Panel>
              </>
            )}
          </>
        )}
        <footer className="workspace-footer">
          <span>Falaq Analytics · Mustaqil loyiha</span>
          <span>{data?.coverage || "Uzum bilan boshlang"}</span>
        </footer>
      </main>
      <Sheet open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <SheetContent className="detail-sheet">
          <SheetHeader>
            <SheetTitle>{detail?.title}</SheetTitle>
            <p>{detail?.sku}</p>
          </SheetHeader>
          {detail && (
            <div className="detail-content">
              <div className="waterfall">
                <div>
                  <span>Sotilgan dona</span>
                  <strong>{num(detail.sold)}</strong>
                </div>
                <div>
                  <span>Oldingi teng davr</span>
                  <strong>{num(detail.previous)}</strong>
                </div>
                <div>
                  <span>O‘zgarish</span>
                  <Trend value={detail.change} />
                </div>
                <div>
                  <span>Qoldiq</span>
                  <strong>{num(detail.stock)}</strong>
                </div>
              </div>
              <Graph
                series={detail.series.map((v: any, i: number) => ({
                  day: data.series[i].day,
                  sold: v,
                }))}
                metric="sold"
                height={230}
              />
              <p>
                Kunlik sotuv. Noma’lum va nol qiymatlar alohida hisoblanadi.
              </p>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
