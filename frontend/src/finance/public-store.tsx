import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { t as translate } from "./i18n";
// Public Uzum data for the seller's own store (no API key). Shared by every page.
import { useCallback, useEffect, useState } from "react";
import { Badge } from "./ui/primitives";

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

/** Reads the seller's store address and loads its public profile; re-polls while queued. */
export function usePublicStore() {
  const [slug] = useState(() => localStorage.getItem(MY_STORE_KEY) || "");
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
  return { state };
}

/** Status line for non-ok states; returns null when data is ready. */
export function PublicStoreStatus({ state }: { state: ReturnType<typeof usePublicStore>["state"] }) {
  if (state.kind === "ok" || state.kind === "none") return null;
  if (state.kind === "loading") return <Skeleton shape="line" />;
  if (state.kind === "pending") return <Badge tone="warning">{translate("Магазин ")}{translate(state.slug)}{translate(" в очереди на изучение")}</Badge>;
  return <Badge tone="danger">{diagnosticText(state.message)}</Badge>;
}
