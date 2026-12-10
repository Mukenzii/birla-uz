const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
const storage = new Map();
const document = {documentElement: {lang: 'ru'}};
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const module = {exports: {}};
  cache.set(file, module);
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}}).outputText;
  vm.runInNewContext(source, {module, exports: module.exports, document,
    localStorage: {getItem: key => storage.get(key), setItem: (key,value) => storage.set(key,value)},
    require: name => name.startsWith('.') ? load(path.resolve(path.dirname(file), name + (path.extname(name) ? '' : '.ts'))) : require(name),
  });
  return module.exports;
}
const locale = load(path.join(__dirname, '../locale.ts'));
const {t, formatMessage} = load(path.join(__dirname, 'index.ts'));
test('language changes notify subscribers, persist preference and update document language', () => {
  let updates=0;
  const stop=locale.subscribe(()=>updates++);
  locale.setLanguage('en');
  assert.equal(updates,1);
  assert.equal(document.documentElement.lang,'en');
  assert.equal(storage.get('birla.language'),'en');
  assert.equal(locale.getLocale(),'en-US');
  locale.setLanguage('en');
  assert.equal(updates,1);
  stop();
});
test('English interface text and explicit templates preserve product and store names', () => {
  locale.setLanguage('en');
  assert.equal(t('Выручка'),'Revenue');
  assert.equal(formatMessage('В пути: {0} шт.', 21),'In transit: 21 units');
  assert.equal(t('Письма из Корана · Подарочное издание'),'Письма из Корана · Подарочное издание');
  assert.equal(t('Falaq Nashr'),'Falaq Nashr');
  assert.equal(formatMessage('Удалить «{0}»', 'Письма из Корана'),'Delete “Письма из Корана”');
  assert.equal(t(218200000),218200000);
});
test('switching back restores Russian without changing interpolation values', () => {
  locale.setLanguage('ru');
  assert.equal(t('Выручка'),'Выручка');
  assert.equal(formatMessage('В пути: {0} шт.',21),'В пути: 21 шт.');
  assert.equal(locale.getLocale(),'ru-RU');
});
test('every translated message preserves its placeholders', () => {
  const dictionary=JSON.parse(fs.readFileSync(path.join(__dirname,'en.json'),'utf8'));
  for (const [key,value] of Object.entries(dictionary)) {
    assert.deepEqual([...key.matchAll(/\{\d+\}/g)].map(m=>m[0]).sort(),[...value.matchAll(/\{\d+\}/g)].map(m=>m[0]).sort(),key);
  }
});
test('currency wording follows the selected language in labels and templates', () => {
  locale.setLanguage('en');
  assert.equal(t('сум'), 'sum');
  assert.equal(t('Выручка, сум'), 'Revenue, sum');
  assert.equal(formatMessage('{0} сум', '1,200'), '1,200 sum');
  locale.setLanguage('ru');
  assert.equal(t('сум'), 'сум');
  assert.equal(formatMessage('{0} сум', '1 200'), '1 200 сум');
});
