// Regression checks for the shadcn/Birla adapter without a browser or test dependencies.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const R = require('recharts');
const captured = [];
const moduleShim = { exports: {} };
const source = ts.transpileModule(fs.readFileSync(__dirname + '/charts.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
vm.runInNewContext(source, { module: moduleShim, exports: moduleShim.exports,
  require: name => name === '../i18n' ? { t: s => s, useLanguage: () => "ru" } : name.endsWith('.css') ? {} : name === '@/components/ui/chart' ? {
    ChartContainer: props => { captured.push(props); return null; },
    ChartLegendContent: () => null, ChartTooltip: R.Tooltip,
  } : require(name),
});
const { BirlaChart, hasChartValues } = moduleShim.exports;
const h = React.createElement;
const adapt = chart => { captured.length = 0; renderToStaticMarkup(h(BirlaChart, { height: 280 }, chart)); return captured[0]; };
const node = (output, type) => React.Children.toArray(output.children.props.children).find(n => n.type === type);

test('null gaps, zeros, negative profit and source data survive chart migration', () => {
  const data = [{ value: 100 }, { value: null }, { value: 0 }, { value: -20 }];
  const out = adapt(h(R.AreaChart, { data }, h(R.Area, { dataKey: 'value' })));
  assert.equal(out.children.props.data, data);
  assert.equal(out.children.props.accessibilityLayer, true);
  assert.equal(node(out, R.Area).props.connectNulls, false);
  assert.equal(node(out, R.Area).props.isAnimationActive, false);
});
test('stacked payouts retain custom boundary shape, zero estimates and stack identity', () => {
  const shape = h(R.Rectangle, { radius: 0 });
  const data = [{ confirmed: 100, estimated: 0 }, { confirmed: 0, estimated: 30 }];
  const out = adapt(h(R.BarChart, { data },
    h(R.Bar, { dataKey: 'confirmed', stackId: 'payout', shape, radius: 0 }),
    h(R.Bar, { dataKey: 'estimated', stackId: 'payout', radius: [5, 5, 0, 0] })));
  const bars = React.Children.toArray(out.children.props.children).filter(n => n.type === R.Bar);
  assert.equal(bars[0].props.shape, shape);
  assert.equal(bars[0].props.radius, 0);
  assert.ok(bars.every(b => b.props.stackId === 'payout'));
  assert.equal(out.children.props.data, data);
});
test('area gradients have unique IDs across charts and each fill resolves', () => {
  captured.length = 0;
  const chart = h(R.AreaChart, { data: [{ revenue: 10 }] }, h(R.Area, { dataKey: 'revenue' }));
  renderToStaticMarkup(h('div', null, h(BirlaChart, null, chart), h(BirlaChart, null, chart)));
  assert.notEqual(captured[0].id, captured[1].id);
  for (const out of captured) {
    const defs = node(out, 'defs');
    const gradient = React.Children.toArray(defs.props.children)[0];
    assert.equal(node(out, R.Area).props.fill, `url(#${gradient.props.id})`);
  }
});
test('series toggles preserve the clicked data key and custom tooltip contents', () => {
  let selected;
  const content = () => null;
  const out = adapt(h(R.ComposedChart, { data: [{ revenue: 10 }] }, h(R.Bar, { dataKey: 'revenue', name: 'Выручка' }),
    h(R.Legend, { onClick: entry => { selected = entry.dataKey; } }), h(R.Tooltip, { content })));
  const legend = node(out, R.Legend).props.content({ payload: [] });
  legend.props.onSelect({ dataKey: 'revenue' });
  assert.equal(selected, 'revenue');
  assert.equal(node(out, R.Tooltip).props.content, content);
  assert.equal(out.config.revenue.label, 'Выручка');
});

test('missing chart values render a status instead of axes and product names', () => {
  const chart = h(R.BarChart, { data: [{ name: 'A', revenue: null }, { name: 'B' }] },
    h(R.Bar, { dataKey: 'revenue' }));
  assert.equal(hasChartValues(chart), false);
  captured.length = 0;
  const markup = renderToStaticMarkup(h(BirlaChart, { emptyMessage: 'Revenue unavailable' }, chart));
  assert.match(markup, /role="status"/);
  assert.match(markup, /Revenue unavailable/);
  assert.equal(captured.length, 0);
});
test('real zero and negative values are not mistaken for missing data', () => {
  for (const value of [0, -10, 10]) {
    assert.equal(hasChartValues(h(R.AreaChart, { data: [{ value }] }, h(R.Area, { dataKey: 'value' }))), true);
  }
  const scatter = rows => h(R.ScatterChart, null, h(R.XAxis, { dataKey: 'x' }),
    h(R.YAxis, { dataKey: 'y' }), h(R.Scatter, { data: rows }));
  assert.equal(hasChartValues(scatter([{ x: 20, y: null }])), false);
  assert.equal(hasChartValues(scatter([{ x: 0, y: 0 }])), true);
});
