// Run: node src/finance/buyouts-data.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
/** The data modules translate labels through ./i18n; here they keep the Russian source text. */
const I18N={t:(s)=>s,formatMessage:(key,...v)=>key.replace(/\{(\d+)\}/g,(_,i)=>String(v[Number(i)]))};
function load(name) {
  if(cache.has(name)) return cache.get(name);
  const module={exports:{}}; cache.set(name,module.exports);
  const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(source,{module,exports:module.exports,require:p=>p==='./i18n'?I18N:p.startsWith('./')?load(p.slice(2)):require(p),Intl,Date,Map,Set,console});
  return module.exports;
}
const d=load('buyouts-data');
const q={range:d.START_RANGE,shop:'all',search:'',sku:'all',category:'all',variant:'all',basis:'received'};
const rows=d.selectOrders(q);
test('financial and funnel totals reconcile exactly',()=>{
  const t=d.summary(rows);
  assert.equal(t.total,t.units+t.returned+t.cancelled+t.transit);
  assert.equal(t.completed,t.units+t.returned+t.cancelled);
  assert.equal(t.delivered,t.units+t.returned);
  assert.equal(t.payout,t.revenue-t.withholding);
  assert.equal(t.profit,t.payout-t.cost-t.tax);
  assert.equal(t.available+t.pending,t.payout);
  assert.equal(t.buyout,t.units/t.completed*100);
  const books=d.productRows(rows,{});
  for(const key of ['revenue','cost','withholding','tax','profit','units','returned','cancelled','transit']) assert.equal(books.reduce((a,p)=>a+p[key],0),t[key],key);
  for(const p of books) for(const key of ['profit','revenue','units']) assert.equal(p.variants.reduce((a,v)=>a+v[key],0),p[key]);
});
test('daily and calendar-week charts reconcile, including comparison periods',()=>{
  for(const weekly of [false,true])for(const metric of ['revenue','profit','units']){
    const buckets=d.chartBuckets(q,{},weekly,metric);
    assert.equal(buckets.reduce((a,b)=>a+b.current,0),d.summary(rows)[metric]);
    assert.equal(buckets.reduce((a,b)=>a+b.previous,0),d.summary(d.selectOrders(q,d.previousRange(q.range)))[metric]);
    if(weekly)for(const bucket of buckets.slice(1))assert.equal(new Date(bucket.date+'T12:00:00Z').getUTCDay(),1);
  }
});
test('shop, category, SKU and search filter the same underlying records',()=>{
  const v=d.VARIANTS[0], filtered=d.selectOrders({...q,sku:v.id,shop:v.shop,search:v.title});
  assert.ok(filtered.length);assert.ok(filtered.every(r=>r.sku===v.id));
  assert.equal(d.selectOrders({...q,search:'does-not-exist-xxx'}).length,0);
  assert.equal(d.selectOrders({...q,sku:v.id,shop:'Noma Nashr'}).length,0);
});
test('missing costs are distinct from zero and editable costs affect profit',()=>{
  const sku=rows.find(r=>r.status==='bought').sku;
  const missing=d.summary(rows,{[sku]:null});assert.ok(missing.missing>0);
  const zero=d.summary(rows,{[sku]:0});assert.equal(zero.missing,0);assert.ok(zero.profit>d.summary(rows).profit);
  const buckets=d.chartBuckets(q,{[sku]:null},false,'profit');assert.ok(buckets.some(b=>b.current===null));
});
test('date bases, presets and empty states remain consistent',()=>{
  const empty=d.summary([]);assert.equal(empty.buyout,null);assert.equal(empty.margin,null);assert.equal(empty.profit,0);
  for(const [key] of d.PRESETS){const r=d.periodPreset(key);assert.ok(r.from<=r.to);assert.ok(r.to<=d.AS_OF);assert.ok(r.from>=d.MIN_DATE);}
  for(const basis of ['received','ordered']) {const selected=d.selectOrders({...q,basis});assert.ok(selected.every(r=>d.eventDate(r,basis)>=q.range.from&&d.eventDate(r,basis)<=q.range.to));}
  const previous=d.previousRange(q.range);assert.equal(d.daysBetween(previous.from,previous.to),d.daysBetween(q.range.from,q.range.to));
  assert.ok(d.ORDERS.every(r=>!r.received||r.received<=d.AS_OF));
});
