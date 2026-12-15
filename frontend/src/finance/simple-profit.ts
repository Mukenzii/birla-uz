export type ProfitInput = { cost: number | null; price: number | null; commission: number | null; tax: number | null; logistics: number | null; other: number | null };

export function parseAmount(value: string): number | null {
  if (!value.trim()) return null;
  const n = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Per-unit estimate. Rates apply to the selling price; fixed costs apply once. */
export function simpleProfit(input: ProfitInput) {
  const { cost, price, commission, tax, logistics, other } = input;
  if (Object.values(input).some(v => v === null || !Number.isFinite(v) || v < 0) || price! <= 0 || commission! > 100 || tax! > 100) return null;
  const commissionFee = price! * commission! / 100;
  const taxFee = price! * tax! / 100;
  const fees = commissionFee + taxFee + logistics! + other!;
  const profit = price! - cost! - fees;
  const retained = 1 - (commission! + tax!) / 100;
  return { commissionFee, taxFee, fees, profit, margin: profit / price!, breakEven: retained > 0 ? Math.ceil((cost! + logistics! + other!) / retained) : null };
}
