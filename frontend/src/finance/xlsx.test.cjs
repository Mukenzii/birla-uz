// Run: node src/finance/xlsx.test.cjs  (set XLSX_SAMPLE=/path/file.xlsx to also save a sample workbook)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
/** Report builders translate through ./i18n; here they keep the Russian source text. */
const I18N = { t: (s) => s, formatMessage: (key, ...v) => key.replace(/\{(\d+)\}/g, (_, i) => String(v[Number(i)])) };
function load(name) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, name + '.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, require: (n) => (n === './i18n' ? I18N : require(n)), Math, Number, TextEncoder, Uint8Array, Uint32Array, DataView, ArrayBuffer, Date, JSON, Map, Set, String, Object, Array });
  return module.exports;
}
const x = load('xlsx');
const report = load('analytics-report');
const buyouts = load('buyouts-report');

/** Reads a stored ZIP back: name → text. */
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {};
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true), nameLen = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLen));
    out[name] = new TextDecoder().decode(bytes.subarray(at + 30 + nameLen, at + 30 + nameLen + size));
    at += 30 + nameLen + size;
  }
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50, 'end of central directory');
  return out;
}
const cellsOf = (sheet) => sheet.rows.map((r) => (Array.isArray(r) ? r : r.cells));
const textOf = (c) => (c && typeof c === 'object' ? c.v : c);

const totals = { revenue: 300000, orders: 12, units: 8, returned: 1, cancelled: 2, transit: 1, buyout: 72.7 };
const product = (sku, group, variant, revenue, abc, profit = 1000) => ({
  sku, group, title: 'Kitob & <Do‘st>', variant, shop: 'Falaq_Nashr', category: 'Romanlar', abc, revenue,
  share: revenue / 300000, units: 2, orders: 3, returned: 0, cancelled: 1, previous: revenue / 2, profit,
});
const input = {
  period: '01.12 — 10.12 2026', shop: 'Все магазины', generated: '10.12.2026, 12:00', granularity: 'day',
  totals, previous: { ...totals, revenue: 250000 },
  trend: [
    { ...totals, label: '01.12', from: '2026-12-01', to: '2026-12-01', revenue: 100000 },
    { ...totals, label: '02.12', from: '2026-12-02', to: '2026-12-02', revenue: 200000 },
  ],
  products: [
    product('129279:unmapped:1:BOOK-A', 'b1', 'Yashil', 150000, 'A'),
    product('129279:unmapped:1:BOOK-B', 'b1', 'Qizil', 100000, 'A', null),
    product('129279:777', 'b2', '', 50000, 'C'),
  ],
  categories: [{ name: 'Romanlar', revenue: 300000, units: 6 }],
  filtered: false,
};

test('column names and CRC', () => {
  assert.deepEqual([0, 25, 26, 51, 52].map(x.colName), ['A', 'Z', 'AA', 'AZ', 'BA']);
  const files = unzip(x.zip([['a.txt', 'hello']]));
  assert.equal(files['a.txt'], 'hello');
  const bytes = x.zip([['a.txt', 'hello']]);
  assert.equal(new DataView(bytes.buffer).getUint32(14, true), 0x3610a686);
});

test('analytics report: summary, trend with formulas, grouped products', () => {
  const [summary, trend, products] = report.analyticsReport(input);
  assert.deepEqual([summary.name, trend.name, products.name], ['Итог', 'По дням', 'Товары']);
  const s = cellsOf(summary);
  assert.equal(textOf(s[1][1]), 'Birla · Аналитика');
  assert.ok(s.some((r) => textOf(r[1]) === 'ВЫРУЧКА, СУМ' && textOf(r[2]) === 'ЗАКАЗЫ'));
  const abc = s.findIndex((r) => textOf(r[1]) === 'ABC-АНАЛИЗ');
  const cat = s.findIndex((r) => textOf(r[1]) === 'КАТЕГОРИИ');
  assert.ok(cat > 0 && abc > cat, 'ABC comes after categories');
  const list = JSON.parse(JSON.stringify(s.slice(abc + 2).map((r) => [textOf(r[1]), textOf(r[2]), r[3] && r[3].v])));
  assert.deepEqual(list.slice(0, 3), [['A — 80% выручки', '2 SKU', 250000], ['Kitob & <Do‘st> · Yashil', 'BOOK-A', 150000], ['Kitob & <Do‘st> · Qizil', 'BOOK-B', 100000]]);
  assert.deepEqual(list.slice(3, 6), [['B — следующие 15%', '0 SKU', 0], ['C — остальные', '1 SKU', 50000], ['Kitob & <Do‘st>', '777', 50000]]);
  const t = cellsOf(trend);
  assert.equal(textOf(t[1][0]), '01.12.2026');
  assert.equal(t.at(-1)[1].f, 'SUM(B2:B3)');
  assert.equal(t.at(-1)[7].v, 0.727);
  const p = cellsOf(products);
  assert.equal(products.filterRow, 1);
  assert.equal(textOf(p[1][0]), 'Kitob & <Do‘st>'); // group row
  assert.equal(textOf(p[1][1]), '2 вар.');
  assert.equal(p[1][5].v, 250000);
  assert.equal(textOf(p[1][14]), '—'); // a variant without cost → no group profit
  assert.equal(textOf(p[2][0]), '↳ Yashil');
  assert.equal(textOf(p[2][1]), 'BOOK-A');
  assert.equal(textOf(p[4][0]), 'Kitob & <Do‘st>'); // single-variant book is one plain row
  assert.equal(textOf(p.at(-1)[0]), 'Итого · 3 SKU');
  assert.equal(p.at(-1)[5].v, 300000);
});

test('workbook XML: escaped text, styles, filter names, frozen panes', () => {
  const files = unzip(x.zip(x.workbookFiles(report.analyticsReport(input))));
  assert.ok(files['xl/workbook.xml'].includes('<sheet name="Итог"'));
  assert.ok(files['xl/workbook.xml'].includes("'Товары'!$A$1:$O$6"));
  const sheet3 = files['xl/worksheets/sheet3.xml'];
  assert.ok(sheet3.includes('Kitob &amp; &lt;Do‘st&gt;'));
  assert.ok(sheet3.includes('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>'));
  assert.ok(sheet3.includes('<autoFilter ref="A1:O6"/>'));
  assert.ok(files['xl/worksheets/sheet2.xml'].includes('<f>SUM(B2:B3)</f><v>300000</v>'));
  assert.ok(files['xl/styles.xml'].includes('formatCode="+0.0%;[Red]-0.0%;0.0%"'));
  assert.ok(!/[\u0000-\u0008]/.test(sheet3));
  if (process.env.XLSX_SAMPLE) fs.writeFileSync(process.env.XLSX_SAMPLE, x.zip(x.workbookFiles(report.analyticsReport(input))));
});

test('sheet names are cleaned and unique', () => {
  const files = unzip(x.zip(x.workbookFiles([{ name: 'A/B: very long name for a sheet, over 31', rows: [] }, { name: 'a/b: very long name for a sheet, over 31', rows: [] }])));
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(names.length, 2);
  assert.ok(names.every((n) => n.length <= 31 && !/[/:]/.test(n)));
  assert.notEqual(names[0].toLowerCase(), names[1].toLowerCase());
});

test('buyouts report: money flow and product totals', () => {
  const m = { revenue: 1000, units: 10, orders: 9, delivered: 11, returned: 1, cancelled: 2, transit: 0, buyout: 76.9, commission: 200,
    logistics: 50, promotion: 10, storage: 5, other: 5, withholding: 270, payout: 730, cost: 400, tax: 10, profit: 320, missing: 0, margin: 32 };
  const s = cellsOf(buyouts.buyoutsSummary(m, { period: 'p', basis: 'дате заказа', shop: 'Все магазины', filters: '', demo: false }));
  const row = (label) => s.find((r) => String(textOf(r[1])).trim() === label);
  assert.equal(row('Комиссия Uzum')[2].v, -200);
  assert.equal(row('Комиссия Uzum')[3].v, 0.2);
  assert.equal(row('Выплата Uzum')[2].v, 730);
  assert.equal(row('Чистая прибыль')[2].v, 320);
  const p = cellsOf(buyouts.buyoutsProducts([{ ...m, id: 'b1', title: 'Kitob', shop: 'S', variants: [{ ...m, id: 'x:1', variant: 'A' }, { ...m, id: 'x:2', variant: 'B', missing: 1 }] }], m));
  assert.equal(textOf(p[1][0]), 'Kitob');
  assert.equal(textOf(p[3][0]), '↳ B');
  assert.equal(textOf(p[3][15]), '—'); // no cost → no profit
  assert.equal(textOf(p.at(-1)[0]), 'Итого · 1 товаров');
});
