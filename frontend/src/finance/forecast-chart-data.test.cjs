const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const moduleBox={exports:{}};
const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,'forecast-chart-data.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext(source,{module:moduleBox,exports:moduleBox.exports,Map});
const {forecastChartRows}=moduleBox.exports;
test('old forecasts remain beside actuals; no invented bridge or today result',()=>{
 const rows=forecastChartRows({history:[{day:'2026-12-12',amount:900},{day:'2026-12-13',amount:600},{day:'2026-12-14',amount:250}],forecast:[{day:'2026-12-15',value:700,low:400,high:900}],comparison:{as_of:'2026-12-14',rows:[{day:'2026-12-13',expected:500,actual:600,difference:100,difference_pct:20,status:'complete',generated_at:'2026-12-12T12:00:00+05:00'},{day:'2026-12-14',expected:650,actual:null,difference:null,difference_pct:null,status:'in_progress'}]}});
 assert.equal(rows[0].forecast,null);assert.equal(rows[1].forecast,500);assert.equal(rows[1].actual,600);assert.equal(rows[1].difference,100);
 assert.equal(rows[2].actual,null);assert.equal(rows[2].forecast,650);assert.equal(rows[3].forecast,700);
});
test('waiting-for-sync is never converted to zero actuals',()=>{
 const rows=forecastChartRows({history:[{day:'2026-12-13',amount:0}],forecast:[],comparison:{as_of:'2026-12-14',rows:[{day:'2026-12-13',expected:500,actual:null,status:'awaiting_sync',difference:null,difference_pct:null}]}});
 assert.equal(rows[0].actual,null);assert.equal(rows[0].difference,null);
});
