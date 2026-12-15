/** Classify by 30-day revenue in the selected store, before other table filters.
 * The product crossing a threshold stays in the group it started in, so even
 * a single best seller is A. Zero-revenue products are always C.
 */
export function abcGroups(rows: { sku: string; revenue_30: number }[]): Map<string, "A" | "B" | "C"> {
  const revenue = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  const sorted = [...rows].sort((a, b) => revenue(b.revenue_30) - revenue(a.revenue_30) || a.sku.localeCompare(b.sku));
  const total = sorted.reduce((sum, row) => sum + revenue(row.revenue_30), 0);
  let cumulative = 0;
  return new Map(sorted.map(row => {
    const amount = revenue(row.revenue_30);
    const group = total === 0 || amount === 0 ? "C" : cumulative / total < 0.8 ? "A" : cumulative / total < 0.95 ? "B" : "C";
    cumulative += amount;
    return [row.sku, group];
  }));
}
