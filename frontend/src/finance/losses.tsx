import { serverMessage as diagnosticText } from "./i18n";
import { t as uiText } from "./i18n";
import { Checkbox } from "./ui/checkbox";
import { useState } from 'react';
import { api } from './api';
import { useSelectedShop } from './store-scope';
import { StoreSelect } from './controls';
import { DataStatus, useSession } from './session';
import { Badge, Button, Card, Heading, Input } from './ui/primitives';
import { MetricCard } from './ui/metric-card';
import { Segments } from './ui/segments';
import { t, useLanguage } from './i18n';
import { ClaimEditor, STATUSES, type Claim } from './claims';
import { cash, number, exportTable, Pager, ToolState, useToolData } from './tools-shared';

type Item = {sku: string; title: string; store: string; barcode: string; missing: number; damaged: number; price: number; estimate: number; claim_id: string | null};
type Report = {items: Item[]; claims: Claim[]; ready: boolean};
export default function LossesPage() {
  useLanguage();
  const session=useSession(), canEdit=['owner','editor'].includes(session.user?.role || '');
  const [shop,setShop]=useSelectedShop();
  const state=useToolData<Report>(`/api/birla/tools/losses?shop=${encodeURIComponent(shop)}`);
  const [tab,setTab]=useState('losses'), [query,setQuery]=useState(''), [page,setPage]=useState(0);
  const [selected,setSelected]=useState<string[]>([]), [editing,setEditing]=useState<string | null>(null);
  const [busy,setBusy]=useState(false), [message,setMessage]=useState(''), [error,setError]=useState('');
  const items=state.data?.items || [], claims=state.data?.claims || [];
  const matches=(r: {sku:string;title:string;store:string;barcode:string}) => `${r.sku} ${r.title} ${r.store} ${r.barcode}`.toLowerCase().includes(query.toLowerCase());
  const visibleItems=items.filter(matches), visibleClaims=claims.filter(matches);
  const count=tab==='losses' ? visibleItems.length : visibleClaims.length;
  const current=Math.min(page,Math.max(0,Math.ceil(count/20)-1));
  const eligible=visibleItems.filter(r=>!r.claim_id), chosen=eligible.filter(r=>selected.includes(r.sku));
  const active=claims.filter(r=>['submitted','partial','paid'].includes(r.status));
  const claim=claims.find(r=>r.id===editing);
  async function create() {
    setBusy(true);setError('');
    try {const result=await api<{created:number}>('/api/birla/tools/claims',{method:'POST',body:{skus:chosen.map(r=>r.sku)}});setMessage(`${t('Создано черновиков')}: ${result.created}`);setTab('claims');setSelected([]);setPage(0);state.reload();}
    catch(e){setError(e instanceof Error ? e.message : 'Не удалось сохранить');}finally{setBusy(false);}
  }
  function download() {
    try {
      if(tab==='losses') exportTable('losses',['Товар','SKU','Штрихкод','Магазин','Потеряно','Брак','Цена продажи','Оценка по цене продажи'],visibleItems.map(r=>[r.title,r.sku,r.barcode,r.store,r.missing,r.damaged,r.price,r.estimate]));
      else exportTable('compensation',['Товар','SKU','Магазин','Статус','Запрошено','Получено','Номер обращения'],visibleClaims.map(r=>[r.title,r.sku,r.store,t(STATUSES[r.status]),r.requested,r.paid,r.reference]));
      setError('');
    }catch{setError('Не удалось создать файл. Попробуйте ещё раз.');}
  }
  return <div className="ui-page tool-page">
    <Card className="page-heading"><div className="heading-row"><div><Heading level={1}>{t('Потери и компенсации')}</Heading><p>{t('Проверьте расхождения и доведите запрос до возмещения.')}</p></div><Button variant="primary" disabled={!count} onClick={download}>{t('Скачать Excel')}</Button></div><DataStatus banner/>
    </Card>
    <Card className="ui-page-filters">
      <div className="tool-toolbar"><Segments label={uiText("Раздел")} value={tab} items={ [['losses','Потери'],['claims','Компенсации']] } onChange={v=>{setTab(v);setPage(0);setEditing(null);}}/><StoreSelect value={shop} onChange={v=>{setShop(v);setPage(0);setSelected([]);setEditing(null);}}/></div>
    </Card>
    <ToolState {...state}/>{error && <p role="alert">{diagnosticText(error)}</p>}{message && <p role="status">{message}</p>}
    {state.data && <>
      <div className="ui-metric-grid ui-metric-grid--three">{tab==='losses' ? <><MetricCard name={uiText("Потеряно и брак")} value={number(items.reduce((s,r)=>s+r.missing+r.damaged,0))} unit={uiText("шт.")} note={`${items.length} SKU`}/><MetricCard name={uiText("Оценка по цене продажи")} value={number(items.reduce((s,r)=>s+r.estimate,0))} unit={uiText("сум")} note={uiText("Не гарантированная сумма компенсации")}/><MetricCard name={uiText("Без запроса")} value={number(items.filter(r=>!r.claim_id).length)} note={uiText("Выберите товары и подготовьте черновик")}/></> : <><MetricCard name={uiText("Запрошено")} value={number(active.reduce((s,r)=>s+r.requested,0))} unit={uiText("сум")} note={uiText("Без черновиков и отказов")}/><MetricCard name={uiText("Получено")} value={number(claims.reduce((s,r)=>s+r.paid,0))} unit={uiText("сум")} note={uiText("Выплаты, которые вы подтвердили")}/><MetricCard name={uiText("Ожидается")} value={number(active.reduce((s,r)=>s+r.requested-r.paid,0))} unit={uiText("сум")} note={uiText("По вашему реестру обращений")}/></>}</div>
      {claim && canEdit && <ClaimEditor key={claim.id} claim={claim} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setMessage(t('Сохранено'));state.reload();}}/>}
      <Card><div className="tool-toolbar"><Heading level={2}>{t(tab==='losses'?'Текущие расхождения':'Реестр обращений')}</Heading><Input type="search" aria-label={t('Поиск по названию или SKU')} placeholder={t('Поиск по названию или SKU')} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></div>
        <p className="tool-muted">{t(tab==='losses'?'Текущий снимок Uzum: потерянные и бракованные единицы. Это не история всех потерь и не решение о компенсации.':'Запросы хранятся в Birla. Отправьте подготовленный текст и документы через кабинет Uzum, затем обновите статус здесь.')}</p>
        {!canEdit && <p className="tool-muted">{t('Изменения доступны владельцу и редактору.')}</p>}
        {tab==='losses' && canEdit && <div className="tool-toolbar"><label className="tool-check"><Checkbox checked={eligible.length>0 && chosen.length===eligible.length} disabled={!eligible.length} onChange={e=>setSelected(e.target.checked?eligible.map(r=>r.sku):[])}/>{t('Выбрать все найденные')}</label><Button disabled={!chosen.length || chosen.length>100} loading={busy} onClick={create}>{t('Подготовить запрос')} · {chosen.length}</Button>{chosen.length>100 && <span>{t('Выберите не более 100 товаров.')}</span>}</div>}
        {!count ? <p className="tool-empty">{t(tab==='claims'?'Обращений пока нет. Подготовьте запрос из вкладки «Потери».':state.data.ready?'По выбранным условиям потерь нет.':'Данные о потерях ещё не загружены.')}</p> : <div className="tool-scroll"><table className="tool-table"><thead><tr>{(tab==='losses'?['Выбор','Товар','Потеряно','Брак','Оценка по цене продажи','Запрос']:['Товар','Статус','Запрошено','Получено','Действие']).map(x=><th key={x}>{t(x)}</th>)}</tr></thead><tbody>
          {tab==='losses'?visibleItems.slice(current*20,current*20+20).map(r=><tr key={r.sku}><td><Checkbox aria-label={`${t('Выбрать')} ${r.title}`} disabled={!canEdit || !!r.claim_id} checked={chosen.some(x=>x.sku===r.sku)} onChange={e=>setSelected(e.target.checked?[...selected,r.sku]:selected.filter(s=>s!==r.sku))}/></td><td><strong>{r.title}</strong><small>{r.store} · {r.sku}<br/>{r.barcode}</small></td><td>{number(r.missing)}</td><td>{number(r.damaged)}</td><td>{cash(r.estimate)}</td><td>{r.claim_id?<Button variant="text" onClick={()=>{setTab('claims');setEditing(r.claim_id);}}>{t('Открыть запрос')}</Button>:'—'}</td></tr>):visibleClaims.slice(current*20,current*20+20).map(r=><tr key={r.id}><td><strong>{r.title}</strong><small>{r.store} · {r.sku}</small></td><td><Badge tone={r.status==='paid'?'success':'neutral'}>{t(STATUSES[r.status])}</Badge></td><td>{cash(r.requested)}</td><td>{cash(r.paid)}</td><td><Button disabled={!canEdit} onClick={()=>setEditing(r.id)}>{t('Открыть')}</Button></td></tr>)}
        </tbody></table></div>}<Pager page={current} total={count} onChange={setPage}/>
      </Card>
    </>}
  </div>;
}
