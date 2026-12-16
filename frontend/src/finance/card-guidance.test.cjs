const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const cache=new Map();
function load(name){const file=path.resolve(__dirname,name);if(cache.has(file))return cache.get(file).exports;const module={exports:{}};cache.set(file,module);vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:p=>p==='./i18n'?{t:x=>x,formatMessage:x=>x}:load(p+'.ts')});return module.exports;}
const {emptyProduct}=load('listing-model.ts');const {emptyUzumCard}=load('uzum-card-model.ts');
const {cardGuidance,compareCard,plainText,contentSignals}=load('card-guidance.ts');
const full=()=>({...emptyProduct(),category_id:1,title:'Подробное название книги автора',title_uz:'Muallif kitobining batafsil nomi',description:'Описание '.repeat(30),description_uz:'Tavsif '.repeat(40),images:['1','2','3'],brand:'Brand',offer_id:'BOOK',price:10000,length:10,width:10,height:1,weight:100,uzum_card:{...emptyUzumCard(),ikpu:'12345678901234567'}});
test('completion is live, bounded and excludes optional fields',()=>{
 assert.equal(cardGuidance(emptyProduct()).percent,0);const p=full();assert.equal(cardGuidance(p).percent,100);p.title_uz='';assert.equal(cardGuidance(p).done,10);assert.equal(cardGuidance(p).percent,91);p.title_uz='Nom';p.brand='';p.uzum_card.no_brand=true;assert.equal(cardGuidance(p).percent,100);
});
test('empty rich text, invalid price and missing variant data are not complete',()=>{
 const p=full();p.description='<p>&nbsp;<br></p>';p.description_uz='<script>not content</script>';p.uzum_card.discount=p.price;
 assert.equal(cardGuidance(p).done,8);assert.equal(plainText(p.description),'');assert.equal(plainText('<p>&#32;&#xA0;</p>'),'');
 p.uzum_card.groups=[{values:[]}];assert.ok(cardGuidance(p).checks.filter(x=>['SKU товара','Цена продажи','Габариты и вес','ИКПУ'].includes(x.label)).every(x=>!x.done));
 p.uzum_card.variants=[{sku:'A',price:10,discount:0,ikpu:'12345678901234567',width:1,height:1,length:1,weight:1},{sku:'',price:0,discount:0,ikpu:'',width:0,height:0,length:0,weight:0}];assert.ok(cardGuidance(p).percent<100);
});
test('advice changes as content improves and duplicate photos do not count',()=>{
 const p=full();p.images=['1','1','1'];assert.ok(cardGuidance(p).tips.some(x=>x.anchor==='uc-media'));p.images=['1','2','3'];assert.equal(cardGuidance(p).tips.length,0);p.description_uz=p.description;assert.ok(cardGuidance(p).tips[0].text.includes('совпадают'));
});
const rival=()=>({id:'1',category_id:1,title:'Подробное название книги автора',description:'Описание '.repeat(30),photo_count:3,price:10000,observed_at:'2026-12-16T00:00:00Z',source:'public_page',url:'https://uzum.uz/ru/product/item-1'});
test('comparison distinguishes weaker, similar and stronger content with capped signals',()=>{
 const p=full(),b=rival();assert.equal(compareCard(p,b).verdict,'similar');p.images=[];p.description='';assert.equal(compareCard(p,b).verdict,'weaker');b.description='';b.photo_count=0;assert.equal(compareCard(full(),b).verdict,'stronger');assert.equal(contentSignals('Full descriptive title here','x'.repeat(9000),100).description,100);assert.equal(contentSignals('Full descriptive title here','x',100).photos,100);
});
test('unknown data or different categories never produce a quality verdict',()=>{
 const p=full(),b=rival();b.description=null;b.photo_count=null;assert.equal(compareCard(p,b).available,1);assert.equal(compareCard(p,b).verdict,'unknown');b.photo_count=3;b.category_id=2;assert.equal(compareCard(p,b).verdict,'unknown');b.category_id=null;assert.equal(compareCard(p,b).verdict,'unknown');
});
