const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
let language = 'ru';
let richEditor;
const dictionaries = Object.fromEntries(['en','uz'].map(l=>[l,require('../i18n/'+l+'.json')]));
const translate = value => typeof value === 'string' ? dictionaries[language]?.[value] ?? value : value;
const cache = new Map();
const captured = [];
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = {exports:{}}; cache.set(file,module);
  const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(source,{module,exports:module.exports,require:name=>{
    if (name.endsWith('.css')) return {};
    if (name === '@tiptap/react') return {useEditor:()=>richEditor,EditorContent:()=>null};
    if (name.startsWith('@tiptap/')) return {configure:()=>({})};
    if (name === './select') return {Select:()=>null};
    if (name.endsWith('/i18n')) return {t:translate,formatMessage:(s,...args)=>translate(s).replace(/\{(\d+)\}/g,(_,i)=>args[i])};
    if (name === '@/icons') return new Proxy({}, {get:()=>()=>React.createElement('svg')});
    if (name === '@/components/ui/chart') return {ChartTooltipFrame:()=>null};
    if (name.endsWith('/skeleton')) return {Skeleton:()=>null};
    if (name.endsWith('/tooltip')) return {Tooltip:({children})=>children,TooltipProvider:({children})=>children};
    if (name.startsWith('.')) {
      let target=path.resolve(path.dirname(file),name);
      if (!path.extname(target)) target+='.tsx';
      const result=load(target);
      if (name.endsWith('/primitives')) return {...result,Button:props=>{captured.push(props);return React.createElement(result.Button,props);},Input:props=>{captured.push(props);return React.createElement(result.Input,props);}};
      return result;
    }
    return require(name);
  }});
  return module.exports;
}
const {ListingMedia}=load(path.resolve(__dirname,'../listing-media.tsx'));
const {FilePicker}=load(path.resolve(__dirname,'file-picker.tsx'));
const {StepNavigation}=load(path.resolve(__dirname,'step-navigation.tsx'));
const h=React.createElement;

for (const lang of ['ru','en','uz']) test('media controls use complete translated labels and hints: '+lang,()=>{
  language=lang;
  for (const [kind,hint] of [['video','MP4 до 3 МБ, 1080 × 1440 px'],['photo360','P3D или ZIP до 10 МБ'],['description','JPG или WebP до 3 МБ'],['certificate','JPG или PNG до 5 МБ. Для PDF загрузите скриншоты страниц.']]) {
    for (const limit of [1,3]) {
      const markup=renderToStaticMarkup(h(ListingMedia,{label:'Media',kind,value:[],limit,onChange(){},onBusy(){},onError(){}}));
      assert.ok(markup.includes(translate(limit>1?'Выбрать файлы':'Выбрать файл')));
      assert.ok(markup.includes(translate(hint)));
      if(lang!=='ru') assert.doesNotMatch(markup,/[А-Яа-яЁё]/);
    }
  }
});

test('file picker handles drops once, blocks disabled/fieldset drops, and can reselect the same file',()=>{
  let received=[]; captured.length=0;
  renderToStaticMarkup(h(FilePicker,{label:'Files',multiple:true,onFiles:files=>received.push(files)}));
  const button=captured.find(p=>p.onDrop), input=captured.find(p=>p.type==='file');
  const file={name:'fixture.png'};
  let prevented=0, stopped=0;
  const event=disabled=>({preventDefault(){prevented++},stopPropagation(){stopped++},currentTarget:{dataset:{over:'true'},matches:()=>disabled},dataTransfer:{files:[file]}});
  button.onDrop(event(false)); assert.equal(received.length,1); assert.equal(received[0][0],file);
  button.onDrop(event(true)); assert.equal(received.length,1);
  assert.equal(prevented,2);assert.equal(stopped,2);
  const target={files:[file],value:'fixture.png'};
  input.onChange({target}); assert.equal(target.value,'');
  target.value='fixture.png';input.onChange({target});assert.equal(received.length,3);
  captured.length=0;
  const html=renderToStaticMarkup(h(FilePicker,{label:'Disabled files',disabled:true,onFiles(){}}));
  assert.equal((html.match(/disabled=""/g)||[]).length,2);
});

test('wizard preserves current step semantics, button navigation and disabled steps',()=>{
  let selected;captured.length=0;
  const markup=renderToStaticMarkup(h(StepNavigation,{label:'Steps',value:'one',steps:[{value:'one',label:'One'},{value:'two',label:'Two'},{value:'three',label:'Three',disabled:true}],onChange:v=>selected=v}));
  assert.equal((markup.match(/aria-current="step"/g)||[]).length,1);
  assert.match(markup,/disabled=""/);
  captured.find(p=>p.children[1]==='Two').onClick();assert.equal(selected,'two');
});


test('gallery preserves cover ordering, removal, limits and disabled photo actions',()=>{
  language='en';
  const {ListingGallery}=load(path.resolve(__dirname,'../listing-gallery.tsx'));
  const images=['first.png','second.png'];let changed;captured.length=0;
  const markup=renderToStaticMarkup(h(ListingGallery,{images,limit:2,hint:'Photos',onChange:v=>changed=v,add(){}}));
  assert.doesNotMatch(markup,/Add photo/);
  captured.find(p=>p['aria-label']==='Set as cover 2').onClick();
  assert.deepEqual(Array.from(changed),['second.png','first.png']);
  captured.find(p=>p['aria-label']==='Remove photo 1').onClick();
  assert.deepEqual(Array.from(changed),['second.png']);
  captured.length=0;
  renderToStaticMarkup(h(ListingGallery,{images,limit:3,hint:'Photos',disabled:true,onChange(){},add(){}}));
  assert.ok(captured.filter(p=>p['aria-label']).every(p=>p.disabled));
});


for (const lang of ['ru','en','uz']) test('rich text symbols and formatting commands stay stable: '+lang,()=>{
  language=lang;
  const {RichTextField}=load(path.resolve(__dirname,'rich-text-field.tsx'));
  const active=new Set();let focused=0,runs=0,pending;
  const chain={focus(){focused++;return this},toggleBold(){pending='bold';return this},toggleItalic(){pending='italic';return this},run(){runs++;active.has(pending)?active.delete(pending):active.add(pending);return true}};
  richEditor={isActive:mark=>active.has(mark),chain:()=>chain,storage:{characterCount:{characters:()=>0}}};
  const render=()=>{captured.length=0;return renderToStaticMarkup(h(RichTextField,{label:'Description',value:'',onChange(){}}));};
  let markup=render();
  assert.match(markup,/<strong aria-hidden="true" translate="no">B<\/strong>/);
  assert.match(markup,/<em aria-hidden="true" translate="no">I<\/em>/);
  for(const [mark,label] of [['bold','Полужирный'],['italic','Курсив']]) {
    let button=captured.find(p=>p['aria-label']===translate(label));
    assert.equal(button['aria-pressed'],false);
    button.onClick();render();
    button=captured.find(p=>p['aria-label']===translate(label));
    assert.equal(button['aria-pressed'],true);
    assert.ok(active.has(mark));
    button.onClick();render();
    assert.equal(captured.find(p=>p['aria-label']===translate(label))['aria-pressed'],false);
    assert.ok(!active.has(mark));
  }
  assert.equal(focused,4);assert.equal(runs,4);
  // Generic directional labels retain their own meaning outside the toolbar.
  if(lang==='en') assert.equal(translate('К'),'To');
  if(lang==='uz') assert.equal(translate('К'),'Gacha');
});
