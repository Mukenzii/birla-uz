const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
function load(name) {
  const file = path.resolve(__dirname, name.endsWith('.ts') ? name : name + '.ts');
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, require: name => name.endsWith('.json')
    ? JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), name), 'utf8')) : load(path.resolve(path.dirname(file), name)) });
  cache.set(file, module.exports);
  return module.exports;
}
const { simpleProfit, parseAmount } = load('simple-profit');
const { abcGroups } = load('product-abc');
const routes = load('routes');
const features = load('features').FEATURES;
const base = { cost: 60000, price: 100000, commission: 15, tax: 4, logistics: 5000, other: 1000 };

test('profit, fees, margin and break-even match independently calculated amounts', () => {
  const r = simpleProfit(base);
  assert.equal(r.fees, 25000);
  assert.equal(r.profit, 15000);
  assert.equal(r.margin, 0.15);
  assert.equal(r.breakEven, 81482);
  assert.ok(simpleProfit({ ...base, price: r.breakEven }).profit >= 0);
  assert.ok(simpleProfit({ ...base, price: r.breakEven - 1 }).profit < 0);
});
test('invalid and missing amounts never appear as profit; zero cost is valid', () => {
  for (const value of [null, -1, NaN, Infinity]) assert.equal(simpleProfit({ ...base, cost: value }), null);
  assert.equal(simpleProfit({ ...base, price: 0 }), null);
  assert.equal(simpleProfit({ ...base, commission: 101 }), null);
  assert.equal(simpleProfit({ ...base, cost: 0 }).profit, 75000);
  assert.equal(parseAmount('32 500,50'), 32500.5);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('-10'), null);
  assert.equal(parseAmount('abc'), null);
});
test('losses and impossible break-even are explicit', () => {
  assert.ok(simpleProfit({ ...base, price: 50000 }).profit < 0);
  assert.equal(simpleProfit({ ...base, commission: 96 }).breakEven, null);
  assert.equal(simpleProfit({ ...base, commission: 100 }).breakEven, null);
});
test('ABC boundaries, no sales and a dominant product classify correctly', () => {
  const rows = [['top',80],['middle',15],['tail',5],['zero',0]].map(([sku,revenue_30])=>({sku,revenue_30}));
  const groups = abcGroups(rows);
  assert.equal(groups.get('top'), 'A');
  assert.equal(groups.get('middle'), 'B');
  assert.equal(groups.get('tail'), 'C');
  assert.equal(groups.get('zero'), 'C');
  assert.equal(abcGroups([{sku:'only',revenue_30:100}]).get('only'),'A');
  assert.equal(abcGroups([{sku:'none',revenue_30:0}]).get('none'),'C');
  assert.equal(rows[0].sku, 'top');
});
test('MVP keeps requested tools and groups related pages with restored market, forecast and team sections', () => {
  assert.equal(routes.ROUTES.filter(r => r.nav).map(r => r.page).join(','), 'overview,marketplaces,analytics,buyouts,products,reviews,calculator,planner,forecast,supply,fbs,research,market,market-shops,competitors,compare,team,subscriptions,settings');
  for (const page of ['marketplaces','forecast','team','research','market','market-shops','competitors','compare','planner','product-create','supply','fbs','calculator','stores','analytics','finance','returns','reviews']) assert.equal(routes.isPageEnabled(page),true);
  for (const page of ['abc','growth','dead-stock','losses','warehouse']) assert.equal(routes.isPageEnabled(page),false);
  assert.equal(routes.navPage('finance'),'buyouts');
  assert.equal(routes.navPage('analytics'),'analytics');
  assert.equal(routes.navPage('stores'),'settings');
  assert.equal(routes.navPage('product-create'),'products');
});
test('retired news page is absent and market research starts the market section', () => {
  assert.equal(routes.ROUTES.some(r => r.path === '/uzum-news' || r.page === 'uzum-news'), false);
  assert.equal(routes.ROUTES.find(r => r.page === 'research').section, 'Рынок Uzum');
});
test('deferred routes can be restored without deleting or rewriting their components', () => {
  features.advancedAbc = true;
  try { assert.equal(routes.isPageEnabled('abc'),true); }
  finally { features.advancedAbc = false; }
});
