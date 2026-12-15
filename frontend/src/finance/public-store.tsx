import { formatMessage } from "./i18n";
import { t as translate } from "./i18n";
// Public Uzum data for the seller's own store (no API key). Shared by every page.
import { useCallback, useEffect, useState } from "react";
import { Search, Store } from "@/icons";
import { Badge, Button, Input } from "./ui/primitives";
import "./public-store.css";

export const MY_STORE_KEY = "birla.competitors.shop";
const headers = { "x-birla-request": "1", "content-type": "application/json" };

export type PublicProduct = {
  id: string;
  title: string;
  photo: string | null;
  category: string | null;
  category_path: string | null;
  price: number | null;
  full_price: number | null;
  max_price: number | null;
  discount: number;
  rating: number | null;
  reviews: number | null;
  orders_counter: number | null;
  stock: number | null;
  stock_value: number | null;
  stock_type: string | null;
  est_monthly_orders: number | null;
  est_monthly_revenue: number | null;
  days_of_stock: number | null;
  observed_at: string | null;
  history: { observed_at: string; sell_price: number | null; available: number | null; reviews: number | null; orders_counter: number | null; rating: number | null }[];
};
export type PublicStore = {
  status: "ok";
  shop: {
    slug: string;
    title: string;
    url: string;
    rating: number | null;
    reviews: number | null;
    orders: number | null;
    total_products: number | null;
    registered_at: string | null;
    observed_at: string | null;
    avg_price: number | null;
    discount_share: number;
    avg_discount: number;
    revenue: {
      monthly_orders: number | null;
      monthly_revenue: number | null;
      avg_price: number | null;
      basis: "growth" | "lifetime" | null;
      months_active: number | null;
      window_days: number | null;
    };
    sections: { title: string; products: number }[];
  };
  products: PublicProduct[];
  categories: { title: string; products: number; stock: number; stock_value: number; monthly_revenue: number; reviews: number }[];
  history: { observed_at: string; orders: number | null; reviews: number | null; rating: number | null; total_products: number | null }[];
  totals: {
    products_observed: number;
    products_total: number | null;
    stock_units: number | null;
    stock_value: number | null;
    with_stock_data: number;
    avg_discount: number;
    discount_share: number;
    out_of_stock: number;
    zero_reviews: number;
  };
  generated_at: string;
};
type State =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "pending"; slug: string }
  | { kind: "error"; message: string }
  | { kind: "ok"; data: PublicStore };

/** Reads/writes the seller's store address and loads its public profile; re-polls while queued. */
export function usePublicStore() {
  const [slug, setSlugState] = useState(() => localStorage.getItem(MY_STORE_KEY) || "");
  const [state, setState] = useState<State>({ kind: slug ? "loading" : "none" });
  const load = useCallback(async (s: string) => {
    if (!s) return setState({ kind: "none" });
    setState((prev) => (prev.kind === "ok" ? prev : { kind: "loading" }));
    try {
      const r = await fetch(`/api/birla/store?shop=${encodeURIComponent(s)}`, { credentials: "include", headers });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return setState({ kind: "error", message: r.status === 401 ? "Войдите в аккаунт" : body.detail || "Ошибка" });
      if (body.status === "ok") setState({ kind: "ok", data: body });
      else setState({ kind: "pending", slug: s });
    } catch {
      setState({ kind: "error", message: "Сервер недоступен" });
    }
  }, []);
  useEffect(() => {
    load(slug);
  }, [slug, load]);
  useEffect(() => {
    if (state.kind !== "pending") return;
    const id = window.setInterval(() => load(slug), 8000);
    return () => window.clearInterval(id);
  }, [state.kind, slug, load]);
  const setSlug = useCallback(async (value: string) => {
    const v = value.trim();
    if (!v) return;
    // Queue the store page and its products so the profile fills in quickly.
    await fetch("/api/birla/competitors/analyze", {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({ shop: v }),
    }).catch(() => undefined);
    const resolved = v.startsWith("http") ? v.replace(/\/+$/, "").split("/").pop()!.toLowerCase() : v.toLowerCase();
    localStorage.setItem(MY_STORE_KEY, resolved);
    setSlugState(resolved);
  }, []);
  return { slug, setSlug, state, reload: () => load(slug) };
}

type Suggestion = { slug: string; title: string | null; orders: number | null; observed: boolean };

/** Compact "my Uzum store" picker with suggestions. */
export function StorePicker({ onPick, initial = "" }: { onPick: (slug: string) => void; initial?: string }) {
  const [q, setQ] = useState(initial);
  const [rows, setRows] = useState<Suggestion[]>([]);
  useEffect(() => {
    const v = q.trim();
    if (v.length < 2 || v === initial) return setRows([]);
    const id = window.setTimeout(async () => {
      const r = await fetch(`/api/birla/competitors/search?q=${encodeURIComponent(v)}`, { credentials: "include", headers }).catch(() => null);
      setRows(r && r.ok ? (await r.json()).rows : []);
    }, 250);
    return () => window.clearTimeout(id);
  }, [q, initial]);
  return (
    <form
      className="pub-picker"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) onPick(q.trim());
      }}
    >
      <div className="pub-picker-field">
        <Search aria-hidden="true" />
        <Input aria-label={translate("Ваш магазин на Uzum")} placeholder={translate("Ваш магазин на Uzum: ссылка или название")} value={q} onChange={(e) => setQ(e.target.value)} />
        {rows.length > 0 && (
          <div className="pub-suggest" role="listbox">
            {rows.map((s) => (
              <Button key={s.slug} variant="ghost" role="option" onClick={() => { setRows([]); setQ(s.slug); onPick(s.slug); }}>
                <Store />
                <span>{translate(s.title ?? s.slug)}</span>
                <small>{translate(s.observed ? formatMessage("{0} заказов", s.orders ?? "—") : "ещё не изучен")}</small>
              </Button>
            ))}
          </div>
        )}
      </div>
      <Button className="primary" type="submit" disabled={!q.trim()}>{translate("Выбрать")}</Button>
    </form>
  );
}

/** Status line for non-ok states; returns null when data is ready. */
export function PublicStoreStatus({ state }: { state: ReturnType<typeof usePublicStore>["state"] }) {
  if (state.kind === "ok" || state.kind === "none") return null;
  if (state.kind === "loading") return <Badge>{translate("Загрузка")}</Badge>;
  if (state.kind === "pending") return <Badge tone="warning">{translate("Магазин ")}{translate(state.slug)}{translate(" в очереди на изучение")}</Badge>;
  return <Badge tone="danger">{translate(state.message)}</Badge>;
}
