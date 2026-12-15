import { t as localize } from "./i18n";
import { useState } from 'react';
import { useSelectedShop } from './store-scope';
import { StoreSelect } from './controls';
import { DataStatus } from './session';
import { Badge, Button, Card, Heading, Input } from './ui/primitives';
import { MetricCard } from './ui/metric-card';
import { Segments } from './ui/segments';
import { t, useLanguage } from './i18n';
import { cash, number, exportTable, Pager, ToolState, useToolData } from './tools-shared';

type Row = {sku: string; title: string; variant: string; store: string; stock: number; sold: number; sold_total: number | null; revenue: number; group: string; capital: number | null; storage: number | null};
type Report = {rows: Row[]; since: string; to: string; orders_from: string | null};
export default function DeadStockPage() {
  useLanguage();
  const [shop, setShop] = useSelectedShop();
  const [days, setDays] = useState('30');
  const [filter, setFilter] = useState('unsold');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [exportError, setExportError] = useState('');
  const state = useToolData<Report>(`/api/birla/tools/dead-stock?days=${days}&shop=${encodeURIComponent(shop)}`);
  const rows = (state.data?.rows || []).filter(r => filter === 'unsold' ? r.sold === 0 : r.group === 'C');
  const filtered = rows.filter(r => `${r.title} ${r.sku} ${r.store}`.toLowerCase().includes(query.toLowerCase()));
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / 20) - 1));
  const unknown = rows.filter(r => r.capital == null).length;
  const capital = rows.reduce((sum, r) => sum + (r.capital || 0), 0);
  const missingStorage = rows.some(r => r.storage == null);
  function download() {
    try { exportTable('dead-stock', ['Товар', 'SKU', 'Магазин', 'ABC', 'Остаток', 'Продано за период', 'Продано всего', 'Выручка', 'Замороженный капитал', 'Хранение в день'], filtered.map(r => [r.title, r.sku, r.store, r.group, r.stock, r.sold, r.sold_total, r.revenue, r.capital, r.storage])); setExportError(''); }
    catch { setExportError('Не удалось создать файл. Попробуйте ещё раз.'); }
  }
  return <div className="ui-page tool-page">
    <Card className="page-heading"><div className="heading-row"><div><Heading level={1}>{t('Неликвиды')}</Heading><p>{t('Найдите товары, в которых задержались деньги.')}</p></div><Button variant="primary" disabled={!filtered.length} onClick={download}>{t('Скачать Excel')}</Button></div><DataStatus banner />
    </Card>
    <Card className="ui-page-filters">
      <div className="tool-toolbar"><Segments label={localize("Период")} value={days} items={ [['30','30 дней'],['60','60 дней'],['90','90 дней']] } onChange={v => {setDays(v);setPage(0);}}/><StoreSelect value={shop} onChange={v => {setShop(v);setPage(0);}}/></div>
      {state.data && <p className="tool-muted">{state.data.since} — {state.data.to} · {t('Считаем выкупленные товары по дате заказа.')}</p>}
    </Card>
    <ToolState {...state}/>
    {exportError && <p role="alert">{t(exportError)}</p>}
    {state.data && <>
      {(!state.data.orders_from || state.data.orders_from > state.data.since) && <Card><p>{t('История продаж может быть неполной. Проверьте период синхронизации перед решением о закупке.')}</p></Card>}
      <div className="ui-metric-grid ui-metric-grid--three"><MetricCard name={localize("Товаров с остатком")} value={number(rows.length)} note={`${number(rows.reduce((s,r)=>s+r.stock,0))} ${t('шт.')}`}/><MetricCard name={localize("Замороженный капитал")} value={unknown === rows.length && rows.length ? '—' : number(capital)} unit={localize("сум")} note={unknown ? `${t('Без себестоимости')}: ${unknown} SKU` : 'Остаток × себестоимость'}/><MetricCard name={localize("Хранение в день")} value={number(rows.reduce((s,r)=>s+(r.storage || 0),0))} unit={localize("сум")} note={missingStorage ? 'Известная часть: не все ставки загружены' : 'По данным Uzum'}/></div>
      <Card><div className="tool-toolbar"><Segments label={localize("Товары")} value={filter} items={ [['unsold','Без продаж'],['c','Группа C']] } onChange={v => {setFilter(v);setPage(0);}}/><Input type="search" aria-label={t('Поиск по названию или SKU')} placeholder={t('Поиск по названию или SKU')} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></div>
        <p className="tool-muted">{t(filter === 'unsold' ? 'Есть остаток, но нет выкупов за выбранный период.' : 'Товары с небольшим вкладом в выручку и положительным остатком.')}</p>
        {!filtered.length ? <p className="tool-empty">{t('По выбранным условиям товаров нет.')}</p> : <div className="tool-scroll"><table className="tool-table"><thead><tr>{['Товар','ABC','Остаток','Продано за период','Замороженный капитал','Хранение в день'].map(x=><th key={x}>{t(x)}</th>)}</tr></thead><tbody>{filtered.slice(current*20,current*20+20).map(r=><tr key={r.sku}><td><strong>{r.title}</strong><small>{r.store} · {r.sku}</small></td><td><Badge>{r.group}</Badge></td><td>{number(r.stock)}</td><td>{number(r.sold)}</td><td>{cash(r.capital)}</td><td>{cash(r.storage)}</td></tr>)}</tbody></table></div>}
        <Pager page={current} total={filtered.length} onChange={setPage}/>
      </Card>
      <Card><details><summary>{t('Как использовать отчёт')}</summary><p>{t('Сначала проверьте карточку, цену и наличие спроса. Нулевая продажа за период сама по себе не означает, что товар нужно выводить. Для новых товаров и неполной истории выводы предварительные.')}</p><p>{t('Группа C рассчитывается по выручке выбранного магазина за период. Капитал учитывает только известную себестоимость; выручка не подменяет вложенные деньги.')}</p></details></Card>
    </>}
  </div>;
}
