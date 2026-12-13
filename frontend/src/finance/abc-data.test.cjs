const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/abc-data.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS }}).outputText, { module: mod, exports: mod.exports });
const { abcReport } = mod.exports;
const variants = ['a','b','c','d'].map(id => ({id,title:id,variant:'',shop:id==='d'?'Second':'First'}));
const order = (sku,price,status='bought',ordered='2026-12-01') => ({ sku,price,qty:1,status,ordered });
const report = (orders, shop='all') => abcReport(orders,variants,'2026-12-01','2026-12-14',shop);
test('80/15/5 boundaries and no-sales SKU', () => {
 const r=report([order('a',80),order('b',15),order('c',5)]);
 assert.equal(r.map(x=>x.group).join(''),'ABCC');
 assert.equal(r[0].share,.8);assert.equal(r[2].cumulative,1);
});
test('dominant SKU remains A, rather than skipping the group', () => {
 const r=report([order('a',83),order('b',17)]);
 assert.equal(r[0].group,'A');assert.equal(r[1].group,'B');
});
test('excludes returns, cancellations, transit and out-of-period orders', () => {
 const r=report([order('a',10),order('a',100,'returned'),order('b',50,'cancelled'),order('c',50,'transit'),order('a',100,'bought','2026-11-30')]);
 assert.equal(r.reduce((s,x)=>s+x.revenue,0),10);assert.equal(r[0].units,1);
});
test('shop scope recalculates shares without leaking other shops', () => {
 const r=report([order('a',20),order('d',80)],'Second');
 assert.equal(r.length,1);assert.equal(r[0].sku,'d');assert.equal(r[0].share,1);assert.equal(r[0].group,'A');
});
test('zero revenue yields C and finite zero shares', () => {
 for(const r of report([])) {assert.equal(r.group,'C');assert.equal(r.share,0);}
});
test('ties are deterministic and quantities affect revenue', () => {
 const r=report([{...order('b',10),qty:2},order('a',20)]);
 assert.equal(r[0].sku,'a');assert.equal(r[1].units,2);assert.equal(r[1].revenue,20);
});
