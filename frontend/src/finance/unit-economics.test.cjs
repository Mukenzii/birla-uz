// Run: node src/finance/unit-economics.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function load(name) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, name + '.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, require, Math, Number });
  return module.exports;
}
const u = load('unit-economics');
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: ${actual} ≠ ${expected}`);
const base = {
  price: 165000, cost: 85000, commissionPct: 18, taxPct: 4, adsPct: 0, logistics: 12000, storage: 0,
  buyoutPct: 100, returnCost: 0, other: 7000, quantity: 12, targetMarginPct: 20,
};

test('matches a hand-checked example per unit and per batch', () => {
  const r = u.unitEconomics(base);
  assert.equal(r.commission, 29700);
  assert.equal(r.tax, 6600);
  assert.equal(r.payout, 165000 - 29700 - 12000);
  assert.equal(r.profit, 24700);
  close(r.margin, 24700 / 165000, 'margin');
  close(r.roi, 24700 / 85000, 'roi');
  assert.equal(r.batch.profit, 296400);
  assert.equal(r.batch.revenue, 1980000);
  assert.equal(r.batch.investment, 1020000);
});

test('unknown cost is not zero: profit, margin, ROI and price targets stay empty', () => {
  const r = u.unitEconomics({ ...base, cost: null });
  assert.equal(r.profit, null);
  assert.equal(r.margin, null);
  assert.equal(r.roi, null);
  assert.equal(r.breakEvenPrice, null);
  assert.equal(r.targetPrice, null);
  assert.equal(r.batch.investment, null);
  assert.equal(r.payout, 165000 - 29700 - 12000);
  assert.equal(u.unitEconomics({ ...base, price: null }), null);
});

test('reverse calculations return the price and cost they promise', () => {
  const r = u.unitEconomics(base);
  close(u.unitEconomics({ ...base, price: r.breakEvenPrice }).profit, 0, 'break-even profit');
  close(u.unitEconomics({ ...base, price: r.targetPrice }).margin, 0.2, 'target margin');
  close(u.unitEconomics({ ...base, cost: r.maxCost }).margin, 0.2, 'max cost margin');
});

test('each kept unit carries its share of return costs', () => {
  const r = u.unitEconomics({ ...base, buyoutPct: 80, returnCost: 10000 });
  close(r.returns, 2500, 'returns');
  assert.equal(r.profit, 24700 - 2500);
  assert.equal(u.unitEconomics({ ...base, buyoutPct: 0, returnCost: 10000 }).returns, 0);
});

test('volume and logistics follow the tariff examples', () => {
  const cases = [[[150, 100, 40], 1, 5250], [[310, 200, 130], 9, 7250], [[400, 350, 200], 28, 12000], [[560, 400, 340], 77, 24250]];
  for (const [[l, w, h], liters, fee] of cases) {
    const v = u.volumeLiters(l, w, h);
    assert.equal(v.billed, liters, `${l}×${w}×${h}`);
    assert.equal(u.logisticsByVolume(v.billed), fee);
  }
  assert.equal(u.volumeLiters(310, null, 130), null);
});

test('storage uses the turnover tier, free period for new stock and the daily cap', () => {
  assert.equal(u.storageEstimate(9, 'standard', 'old', 45).perUnit, 0);
  const old = u.storageEstimate(9, 'standard', 'old', 90);
  assert.equal(old.perDay, 108);
  assert.equal(old.perUnit, 108 * 90);
  assert.equal(u.storageEstimate(9, 'fashion', 'old', 200).perDay, 126);
  assert.equal(u.storageEstimate(9, 'standard', 'old', 400).perDay, 216);
  const fresh = u.storageEstimate(9, 'standard', 'new', 90);
  assert.equal(fresh.chargeableDays, 60);
  assert.equal(fresh.perUnit, 108 * 60);
  const big = u.storageEstimate(500, 'standard', 'old', 400);
  assert.equal(big.perDay, 5000);
  assert.equal(big.capped, true);
  assert.equal(u.storageEstimate(500, 'fashion', 'old', 400).perDay, 3000);
});

test('dimension check flags differences above 30 percent', () => {
  close(u.dimensionCheck(50, 60).difference, 0.2, 'difference');
  assert.equal(u.dimensionCheck(50, 60).penalty, 0);
  assert.equal(u.dimensionCheck(50, 75).penalty, 50000);
  assert.equal(u.dimensionCheck(null, 75), null);
});

test('catalog facts become calculator inputs only where data exists', () => {
  const f = u.factsFromCatalog({ price: 50000, cost: null, sold_90: 10, revenue_90: 500000, commission_90: 90000, logistics_90: 60000, buyout: 0.85, days_left: 42.4 });
  close(f.commissionPct, 18, 'commission');
  assert.equal(f.logistics, 6000);
  close(f.buyoutPct, 85, 'buyout');
  assert.equal(f.turnoverDays, 42);
  assert.equal(f.cost, null);
  const empty = u.factsFromCatalog({ price: 50000, cost: 20000, sold_90: 0, revenue_90: 0, commission_90: 0, logistics_90: 0, buyout: null, days_left: null });
  assert.equal(empty.commissionPct, null);
  assert.equal(empty.logistics, null);
});

test('sensitivity grid recalculates margin for every buyout and price pair', () => {
  const grid = u.sensitivity({ ...base, returnCost: 10000 }, [100, 80], [-0.1, 0, 0.1]);
  assert.equal(grid.length, 2);
  close(grid[0].cells[1].margin, 24700 / 165000, 'base cell');
  assert.ok(grid[1].cells[1].margin < grid[0].cells[1].margin);
  assert.ok(grid[0].cells[2].margin > grid[0].cells[1].margin);
});
