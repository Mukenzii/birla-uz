const assert = require('node:assert/strict');
(async()=>{
 const {emptyUzumCard, makeVariants, uzumExportRows}=await import('./uzum-card-model.ts');
 const p={offer_id:'BOOK',price:100,weight:300,length:22,width:15,height:3,uzum_card:{...emptyUzumCard(),groups:[{id:'cover',kind:'custom',name:{ru:'Обложка',uz:'Muqova'},values:[{id:'a',ru:'Мягкая',uz:'Yumshoq'},{id:'b',ru:'Твёрдая',uz:'Qattiq'}]}]}};
 const rows=makeVariants(p); assert.equal(rows.length,2); assert.equal(rows[0].length,220);
 p.uzum_card.variants=rows; rows[1].price=200;
 p.uzum_card.groups[0].values.shift();
 const remaining=makeVariants(p); assert.equal(remaining[0].price,200); assert.equal(remaining[0].name,'Твёрдая');
 assert(uzumExportRows(p).some(row=>row[0].includes('Твёрдая') && row[1]===200));
 p.uzum_card.groups[0].values=[]; assert.throws(()=>makeVariants(p),/значения/);
 console.log('Uzum variants: dimension conversion, stable identity, saved prices and export passed');
})();
