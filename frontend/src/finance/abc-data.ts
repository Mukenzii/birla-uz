import type { Order, Variant } from "./buyouts-data";
export type ABCGroup = "A" | "B" | "C";
export type ABCRow = { sku: string; title: string; shop: string; units: number; revenue: number; share: number; cumulative: number; group: ABCGroup };
export function abcReport(orders: Order[], variants: Variant[], from: string, to: string, shop = "all"): ABCRow[] {
  const products = new Map<string, ABCRow>();
  for (const v of variants) if (shop === "all" || shop === v.shop) products.set(v.id, {
    sku: v.id, title: [v.title, v.variant].filter(Boolean).join(" · "), shop: v.shop,
    units: 0, revenue: 0, share: 0, cumulative: 0, group: "C",
  });
  for (const o of orders) {
    if (o.status !== "bought" || o.ordered < from || o.ordered > to || !Number.isFinite(o.qty) || !Number.isFinite(o.price) || o.qty <= 0 || o.price < 0) continue;
    const row = products.get(o.sku);
    if (row) { row.units += o.qty; row.revenue += o.qty * o.price; }
  }
  const rows = [...products.values()].sort((a, b) => b.revenue - a.revenue || a.sku.localeCompare(b.sku));
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  let running = 0;
  return rows.map((r) => {
    // Include the item crossing each boundary in the group it started in.
    const group: ABCGroup = !r.revenue ? "C" : running < total * .8 ? "A" : running < total * .95 ? "B" : "C";
    running += r.revenue;
    return { ...r, group, share: total ? r.revenue / total : 0, cumulative: total ? running / total : 0 };
  });
}
