const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
function loadModel() {
 const module = {exports:{}};
 const source = ts.transpileModule(fs.readFileSync(path.join(__dirname,'uzum-card-model.ts'),'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 // Business-rule assertions use the Russian source locale; catalog behavior has
 // its own three-language tests. Resolve imports as the Vite build does.
 vm.runInNewContext(source,{module,exports:module.exports,require:name => name==='./i18n' ? {t: value => value, formatMessage:(key,...values)=>key.replace(/\{(\d+)\}/g,(_,i)=>String(values[Number(i)]))} : require(name)});
 return module.exports;
}
(async()=>{
 const {emptyUzumCard, makeVariants, uzumExportRows}=loadModel();
 const p={offer_id:'BOOK',price:100,weight:300,length:22,width:15,height:3,uzum_card:{...emptyUzumCard(),groups:[{id:'cover',kind:'custom',name:{ru:'Обложка',uz:'Muqova'},values:[{id:'a',ru:'Мягкая',uz:'Yumshoq'},{id:'b',ru:'Твёрдая',uz:'Qattiq'}]}]}};
 const rows=makeVariants(p); assert.equal(rows.length,2); assert.equal(rows[0].length,220);
 p.uzum_card.variants=rows; rows[1].price=200;
 p.uzum_card.groups[0].values.shift();
 const remaining=makeVariants(p); assert.equal(remaining[0].price,200); assert.equal(remaining[0].name,'Твёрдая');
 assert(uzumExportRows(p).some(row=>row[0].includes('Твёрдая') && row[1]===200));
 p.uzum_card.groups[0].values=[]; assert.throws(()=>makeVariants(p),/значения/);
 console.log('Uzum variants: dimension conversion, stable identity, saved prices and export passed');
})();
