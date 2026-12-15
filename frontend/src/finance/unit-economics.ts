/* Unit economics for one product on Uzum. Pure functions only: the page renders these results.

   Everything is per one bought (kept by the buyer) unit:
     commission = price × commission%            (marketplace)
     logistics  = per delivery                   (marketplace; by volume, fact or manual)
     storage    = daily charge × chargeable days (marketplace; estimate from volume and turnover)
     returns    = return cost × (1 − buyout) / buyout   (each kept unit carries its share of returns)
     payout     = price − commission − logistics − storage − returns
     profit     = payout − ads − tax − other − cost
     margin     = profit / price,  ROI = profit / cost
   Unknown cost is not zero: profit, margin and ROI stay null until the cost is entered. */

export type Category = "standard" | "fashion";
export type StockStatus = "old" | "new";

type Tier = { from: number; to: number | null; rate: number };
type StoragePlan = { tiers: Tier[]; capPerDay: number; freeDaysNew: number };

/** Uzum FBO tariffs effective 4 May 2026. Not yet checked against Uzum's official terms,
    so the interface must label results as an estimate. */
export const UZUM_TARIFFS = {
  effective: "2026-05-04",
  verified: false,
  logistics: { base: 5250, perExtraLiter: 250 },
  storage: {
    standard: {
      tiers: [
        { from: 0, to: 60, rate: 0 },
        { from: 61, to: 180, rate: 12 },
        { from: 181, to: 360, rate: 18 },
        { from: 361, to: null, rate: 24 },
      ],
      capPerDay: 5000,
      freeDaysNew: 30,
    },
    fashion: {
      tiers: [
        { from: 0, to: 60, rate: 0 },
        { from: 61, to: 180, rate: 12 },
        { from: 181, to: 360, rate: 14 },
        { from: 361, to: null, rate: 18 },
      ],
      capPerDay: 3000,
      freeDaysNew: 60,
    },
  } satisfies Record<Category, StoragePlan>,
  dimensions: { tolerance: 0.3, penalty: 50000 },
} as const;

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Package volume in litres from millimetres, rounded up to a whole litre (minimum 1). */
export function volumeLiters(lengthMm: number | null, widthMm: number | null, heightMm: number | null) {
  if (![lengthMm, widthMm, heightMm].every((v) => finite(v) && v > 0)) return null;
  const exact = (lengthMm! * widthMm! * heightMm!) / 1_000_000;
  return { exact, billed: Math.max(1, Math.ceil(exact - 1e-9)) };
}

export function logisticsByVolume(liters: number | null) {
  if (!finite(liters) || liters <= 0) return null;
  const { base, perExtraLiter } = UZUM_TARIFFS.logistics;
  return base + perExtraLiter * (Math.max(1, liters) - 1);
}

export function storageTier(category: Category, turnoverDays: number) {
  const plan = UZUM_TARIFFS.storage[category];
  const days = Math.max(0, Math.round(turnoverDays));
  return plan.tiers.find((t) => days >= t.from && (t.to === null || days <= t.to)) ?? plan.tiers[plan.tiers.length - 1];
}

/** Storage for one unit: the daily charge set by the SKU's turnover tier, applied for the days the
    unit is expected to stay in the warehouse (≈ turnover) after any free period for new stock. */
export function storageEstimate(liters: number | null, category: Category, status: StockStatus, turnoverDays: number | null) {
  if (!finite(liters) || !finite(turnoverDays) || turnoverDays < 0) return null;
  const plan = UZUM_TARIFFS.storage[category];
  const tier = storageTier(category, turnoverDays);
  const perDay = Math.min(tier.rate * liters, plan.capPerDay);
  const freeDays = status === "new" ? plan.freeDaysNew : 0;
  const chargeableDays = Math.max(0, Math.round(turnoverDays) - freeDays);
  return { tier, perDay, freeDays, chargeableDays, perUnit: perDay * chargeableDays, capped: tier.rate * liters > plan.capPerDay };
}

/** Warehouse measured more than the card says: share of difference and the penalty, if any. */
export function dimensionCheck(cardLiters: number | null, measuredLiters: number | null) {
  if (!finite(cardLiters) || !finite(measuredLiters) || cardLiters <= 0 || measuredLiters <= 0) return null;
  const difference = (measuredLiters - cardLiters) / cardLiters;
  const { tolerance, penalty } = UZUM_TARIFFS.dimensions;
  return { difference, penalty: difference > tolerance ? penalty : 0 };
}

export type UnitInput = {
  price: number | null;
  cost: number | null;
  commissionPct: number | null;
  taxPct: number | null;
  adsPct: number | null;
  logistics: number | null;
  storage: number | null;
  buyoutPct: number | null;
  returnCost: number | null;
  other: number | null;
  quantity: number | null;
  targetMarginPct: number | null;
};

export type UnitResult = {
  price: number;
  commission: number;
  logistics: number;
  storage: number;
  returns: number;
  ads: number;
  tax: number;
  other: number;
  cost: number | null;
  payout: number;
  profit: number | null;
  margin: number | null;
  roi: number | null;
  /** Price at which profit is zero, with everything else unchanged. */
  breakEvenPrice: number | null;
  /** Price that reaches the target margin. */
  targetPrice: number | null;
  /** Highest unit cost that still reaches the target margin at the current price. */
  maxCost: number | null;
  batch: { quantity: number; revenue: number; payout: number; investment: number | null; profit: number | null } | null;
};

const pct = (v: number | null) => (finite(v) ? v / 100 : 0);
const amount = (v: number | null) => (finite(v) ? Math.max(0, v) : 0);

export function unitEconomics(input: UnitInput): UnitResult | null {
  const price = input.price;
  if (!finite(price) || price <= 0) return null;
  const buyout = finite(input.buyoutPct) ? Math.min(100, Math.max(0, input.buyoutPct)) / 100 : 1;
  const rates = pct(input.commissionPct) + pct(input.adsPct) + pct(input.taxPct);
  const logistics = amount(input.logistics);
  const storage = amount(input.storage);
  const returns = buyout > 0 ? (amount(input.returnCost) * (1 - buyout)) / buyout : 0;
  const other = amount(input.other);
  const commission = price * pct(input.commissionPct);
  const ads = price * pct(input.adsPct);
  const tax = price * pct(input.taxPct);
  const payout = price - commission - logistics - storage - returns;
  const cost = finite(input.cost) && input.cost >= 0 ? input.cost : null;
  const fixed = logistics + storage + returns + other;
  const profit = cost === null ? null : payout - ads - tax - other - cost;
  const target = pct(input.targetMarginPct);
  const breakEvenPrice = cost === null || 1 - rates <= 0 ? null : (fixed + cost) / (1 - rates);
  const targetPrice = cost === null || 1 - rates - target <= 0 ? null : (fixed + cost) / (1 - rates - target);
  const maxCost = price * (1 - rates - target) - fixed;
  const quantity = finite(input.quantity) && input.quantity > 0 ? Math.floor(input.quantity) : null;
  return {
    price, commission, logistics, storage, returns, ads, tax, other, cost, payout, profit,
    margin: profit === null ? null : profit / price,
    roi: profit === null || !cost ? null : profit / cost,
    breakEvenPrice, targetPrice,
    maxCost: maxCost > 0 ? maxCost : null,
    batch: quantity === null ? null : {
      quantity,
      revenue: price * quantity,
      payout: payout * quantity,
      investment: cost === null ? null : cost * quantity,
      profit: profit === null ? null : profit * quantity,
    },
  };
}

/** Margin for each buyout × price change pair, keeping every other input. */
export function sensitivity(input: UnitInput, buyouts: number[], priceChanges: number[]) {
  return buyouts.map((buyoutPct) => ({
    buyoutPct,
    cells: priceChanges.map((change) => {
      const r = unitEconomics({ ...input, buyoutPct, price: finite(input.price) ? input.price * (1 + change) : null });
      return { change, margin: r?.margin ?? null, profit: r?.profit ?? null };
    }),
  }));
}

export type CatalogFacts = {
  price: number | null;
  cost: number | null;
  sold_90: number;
  revenue_90: number;
  commission_90: number;
  logistics_90: number;
  buyout: number | null;
  days_left: number | null;
};

/** Values Birla knows from the seller's own orders (last 90 days); null where data is missing. */
export function factsFromCatalog(row: CatalogFacts) {
  const hasFees = row.sold_90 > 0 && row.revenue_90 > 0;
  return {
    price: row.price,
    cost: row.cost,
    commissionPct: hasFees ? (row.commission_90 / row.revenue_90) * 100 : null,
    logistics: hasFees ? row.logistics_90 / row.sold_90 : null,
    buyoutPct: row.buyout == null ? null : row.buyout * 100,
    turnoverDays: row.days_left == null ? null : Math.round(row.days_left),
  };
}
