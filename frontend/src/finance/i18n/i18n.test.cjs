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
const uz = load(path.join(__dirname, 'uz.json'));
test('interface text in the pages is wrapped for translation and has translation entries', () => {
  // Product names in the demo data and the native language name stay as they are.
  const skip = new Set(['data.ts', 'buyouts-data.ts', 'header-actions.tsx']);
  const root = path.join(__dirname, '..');
  const dictionary = JSON.parse(fs.readFileSync(path.join(__dirname, 'en.json'), 'utf8'));
  const cyr = /[А-Яа-яЁё]/, norm = (s) => s.trim().replace(/\s+/g, ' ');
  const problems = [];
  const files = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) { if (f !== 'i18n') walk(p); }
      else if (/\.tsx?$/.test(f) && !skip.has(f)) files.push(p);
    }
  })(root);
  for (const file of files) {
    const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (n) => `${path.relative(root, file)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const visit = (n) => {
      if (ts.isJsxText(n) && cyr.test(n.text)) problems.push(`${where(n)} raw JSX text «${norm(n.text)}»`);
      if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer) && cyr.test(n.initializer.text)) problems.push(`${where(n)} raw attribute «${n.initializer.text}»`);
      if (ts.isCallExpression(n) && /^(t|translate|formatMessage|uiText|uiMessage|localeMessage)$/.test(n.expression.getText(src))) {
        const a = n.arguments[0];
        if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) && cyr.test(a.text) && !(norm(a.text) in uz)) problems.push(`${where(a)} no Uzbek for «${norm(a.text)}»`);
        if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) && cyr.test(a.text) && !(norm(a.text) in dictionary)) problems.push(`${where(a)} no English for «${norm(a.text)}»`);
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  assert.deepEqual(problems, []);
});

test('legacy API errors and dynamic editor labels use the selected language', () => {
  const {serverMessage} = load(path.join(__dirname, 'index.ts'));
  for (const [lang, expected] of [['ru','Войдите в аккаунт.'], ['en','Sign in to your account.'], ['uz','Hisobga kiring.']]) {
    locale.setLanguage(lang);
    assert.equal(serverMessage('Hisobga kiring.'), expected);
    assert.equal(serverMessage('Failed to fetch'), t('Сервер недоступен'));
    const label = formatMessage('Стиль текста: {0}', t('Описание товара'));
    if (lang !== 'ru') assert.doesNotMatch(label, /\p{Script=Cyrillic}/u);
  }
  locale.setLanguage('ru');
});
test('server text with counts matches its template entry; names with numbers stay as they are', () => {
  locale.setLanguage('en');
  assert.equal(t('13 заказ(ов)'), '13 order(s)');
  assert.equal(t('1 SKU закончатся за 7 дней'), '1 SKU will run out within 7 days');
  assert.equal(t('19 SKU · 11 274 сум в день'), '19 SKU · 11 274 UZS a day');
  assert.equal(t('В сборке'), 'Packing');
  assert.equal(t('Farzand tarbiyasida 700 saboq, 1-2-3 qismlari'), 'Farzand tarbiyasida 700 saboq, 1-2-3 qismlari');
  locale.setLanguage('ru');
  assert.equal(t('13 заказ(ов)'), '13 заказ(ов)');
});
test('English and Uzbek cover the same interface keys and use Latin script', () => {
  const en = load(path.join(__dirname, 'en.json'));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(uz).sort());
  for (const [key, value] of Object.entries(en)) {
    // English dates omit the Russian year suffix.
    if (key !== "г.") assert.ok(value.trim(), key);
    assert.doesNotMatch(value, /\p{Script=Cyrillic}/u, key);
  }
});
test('Uzbek translations use Latin script and preserve all placeholders', () => {
  const slots = text => (text.match(/\{\d+\}/g) || []).sort();
  for (const [key, value] of Object.entries(uz)) {
    assert.ok(value.trim(), key);
    assert.doesNotMatch(value, /\p{Script=Cyrillic}/u, key);
    assert.deepEqual(slots(value), slots(key), key);
  }
});
test('switching to Uzbek translates UI while preserving unknown product names', () => {
  locale.setLanguage('uz');
  assert.equal(document.documentElement.lang, 'uz');
  assert.equal(formatMessage('{0} сум', '1 200'), '1 200 so‘m');
  assert.equal(t('Название товара 123'), 'Название товара 123');
  assert.equal(t('constructor'), 'constructor');
  locale.setLanguage('ru');
  assert.equal(t('сум'), 'сум');
});
test('Uzbek diagnostics keep SKU values and translate dynamic server text', () => {
  const { serverMessage } = load(path.join(__dirname, 'index.ts'));
  locale.setLanguage('uz');
  assert.equal(serverMessage('SKU-18: Тип обложки: выберите значение из списка'), 'SKU-18: Muqova turi: ro‘yxatdan qiymat tanlang');
  assert.equal(serverMessage('Максимальный размер файла: 25 МБ.'), 'Faylning maksimal hajmi: 25 MB.');
  assert.equal(serverMessage('У конкурента больше вариантов: 8 против 3.'), 'Raqibda variantlar ko‘proq: unda 8 ta, sizda 3 ta.');
  locale.setLanguage('ru');
});
test('supply tabs and stock advice follow language changes without modifying seller data', () => {
  const { reportDetail, serverMessage } = load(path.join(__dirname, 'index.ts'));
  const message = 'Закажите сейчас: остатка не хватит до поставки; Укажите себестоимость';
  for (const [lang, tab] of [['en','What to order'], ['uz','Nima buyurtma qilish kerak'], ['ru','Что заказать']]) {
    locale.setLanguage(lang);
    assert.equal(t('Что заказать'), tab);
    if (lang === 'ru') assert.equal(reportDetail(message), message);
    else {
      assert.doesNotMatch(reportDetail(message), /\p{Script=Cyrillic}/u);
      assert.doesNotMatch(serverMessage('SKU-18: Тип обложки: выберите значение из списка'), /\p{Script=Cyrillic}/u);
      assert.ok(reportDetail('Категория: Книги. Остаток: 4.').includes('Книги'));
    }
  }
});

test('Uzbek covers every catalog key and preserves placeholders', () => {
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, 'en.json')));
  const uz = JSON.parse(fs.readFileSync(path.join(__dirname, 'uz.json')));
  assert.deepEqual(Object.keys(uz).sort(), Object.keys(en).sort());
  for (const [key, value] of Object.entries(uz)) {
    assert.ok(value.trim(), key);
    assert.deepEqual([...key.matchAll(/\{\d+\}/g)].map(m => m[0]).sort(), [...value.matchAll(/\{\d+\}/g)].map(m => m[0]).sort(), key);
  }
});
test('Uzbek switches labels, numeric templates and locale without altering user text', () => {
  locale.setLanguage('uz');
  assert.equal(t('Выручка'), 'Tushum');
  assert.equal(t('Настройки'), 'Sozlamalar');
  assert.equal(formatMessage('В пути: {0} шт.', 21), 'Yo‘lda: 21 dona');
  assert.equal(t('Falaq_Nashr'), 'Falaq_Nashr');
  assert.equal(t('Письма из Корана · Подарочное издание'), 'Письма из Корана · Подарочное издание');
  assert.equal(locale.getLocale(), 'uz-UZ');
  assert.equal(document.documentElement.lang, 'uz');
  assert.equal(storage.get('birla.language'), 'uz');
  locale.setLanguage('invalid');
  assert.equal(locale.getLanguage(), 'uz');
  // A new module instance simulates reloading the browser with the saved language.
  cache.clear();
  assert.equal(load(path.join(__dirname, '../locale.ts')).getLanguage(), 'uz');
});


test('Uzbek dates use readable month and weekday names in browsers without Uzbek calendar data', () => {
  locale.setLanguage('uz');
  const date = new Date('2026-12-15T12:00:00Z');
  assert.equal(locale.dateFormatter({day:'numeric',month:'short',timeZone:'UTC'}).format(date), '15 dek');
  assert.equal(locale.dateFormatter({weekday:'long',timeZone:'UTC'}).format(date), 'seshanba');
  assert.match(locale.dateFormatter({month:'long',year:'numeric',timeZone:'UTC'}).format(date), /dekabr 2026/);
  locale.setLanguage('en');
  assert.equal(locale.dateFormatter({day:'numeric',month:'short',timeZone:'UTC'}).format(date), 'Dec 15');
});

test('product comparison translates every metric and the empty stock state', () => {
  const source = fs.readFileSync(path.join(__dirname, '../compare.tsx'), 'utf8');
  const rows = source.split('const ROWS:')[1].split('];')[0];
  const labels = Array.from(rows.matchAll(/\["([^"]+)"/g), match => match[1]);
  assert.ok(labels.length >= 13);
  assert.match(source, /<th scope="row">\{translate\(name\)\}/);
  assert.match(rows, /translate\("Нет в наличии"\)/);
  for (const lang of ['en', 'uz', 'ru']) {
    locale.setLanguage(lang);
    for (const key of [...labels, 'Нет в наличии']) {
      if (lang === 'ru') assert.equal(t(key), key);
      else assert.doesNotMatch(t(key), /[а-яё]/i, lang + ' ' + key);
    }
  }
});
