import { serverMessage as diagnosticText } from "./i18n";
import { t as uiText } from "./i18n";
import { ReviewAutomation } from "./review-automation";
import { Rating } from "./ui/rating";
import { Checkbox } from "./ui/checkbox";
import { useEffect, useState } from 'react';
import { api } from './api';
import { useSession } from './session';
import { t, useLanguage } from './i18n';
import { Badge, Button, Card, Field, Heading, Input, TextareaField } from './ui/primitives';
import { Segments } from './ui/segments';
import { Select } from './ui/select';
import { exportTable, Pager, ToolState, useToolData } from './tools-shared';

type Settings = {templates: Record<string,Record<string,string>>; language: 'ru'|'uz'; include_low: boolean; posting_available: boolean};
type Review = {id:string;rating:number;product:string;text:string;draft:string;state:string};
const RATINGS=[['5',<Rating value="5" />],['4',<Rating value="4" />],['3',<Rating value="3" />],['low',<Rating value="1–2" />]] as const;
async function copyText(text:string) {
  if(navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const field=document.createElement('textarea');field.value=text;field.style.position='fixed';field.style.opacity='0';document.body.appendChild(field);field.select();
  const ok=document.execCommand('copy');field.remove();if(!ok) throw new Error('Выделите текст и скопируйте вручную.');
}
function DraftEditor({review,canEdit,onSaved}: {review:Review;canEdit:boolean;onSaved:()=>void}) {
  const [draft,setDraft]=useState(review.draft), [busy,setBusy]=useState(false), [message,setMessage]=useState('');
  async function save(){setBusy(true);try{await api(`/api/reviews/${review.id}/draft`,{method:'POST',body:{draft}});setMessage(t('Черновик сохранён. Ответ не отправлен.'));onSaved();}catch(e){setMessage(e instanceof Error?e.message:'Ошибка');}finally{setBusy(false);}}
  return <Card><div className="heading-row"><Heading level={2}>{review.product}</Heading><Badge><Rating value={review.rating} /></Badge></div><p>{review.text}</p><TextareaField label={uiText("Черновик ответа")} maxLength={3000} rows={4} value={draft} readOnly={!canEdit} onChange={e=>setDraft(e.target.value)}/><div className="tool-toolbar"><Button loading={busy} disabled={!canEdit || !draft.trim()} onClick={save}>{t('Сохранить черновик')}</Button><Button disabled={!draft.trim()} onClick={async()=>{try{await copyText(draft);setMessage(t('Скопировано. Вставьте ответ в кабинете Uzum.'));}catch(e){setMessage(e instanceof Error?e.message:'Ошибка');}}}>{t('Скопировать ответ')}</Button></div>{message&&<p role="status">{message}</p>}</Card>;
}
export default function ReviewsPage(){
  useLanguage();const session=useSession(), canEdit=['owner','editor'].includes(session.user?.role||'');
  const settingsState=useToolData<Settings>('/api/birla/tools/review-settings'), reviewState=useToolData<Review[]>('/api/reviews');
  const [settings,setSettings]=useState<Settings|null>(null), [tab,setTab]=useState('automation'), [rating,setRating]=useState('5');
  const [message,setMessage]=useState(''), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const [product,setProduct]=useState(''), [text,setText]=useState(''), [newRating,setNewRating]=useState('5'), [query,setQuery]=useState(''), [page,setPage]=useState(0);
  useEffect(()=>{if(settingsState.data)setSettings(settingsState.data);},[settingsState.data]);
  const reviews=(reviewState.data||[]).filter(r=>`${r.product} ${r.text}`.toLowerCase().includes(query.toLowerCase()));
  const current=Math.min(page,Math.max(0,Math.ceil(reviews.length/20)-1));
  async function action(fn:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить');}finally{setBusy(false);}}
  async function saveSettings(){if(settings)await api('/api/birla/tools/review-settings',{method:'PUT',body:settings});}
  async function generate(){await saveSettings();const r=await api<{created:number}>('/api/birla/tools/review-drafts',{method:'POST'});setMessage(`${t('Создано черновиков')}: ${r.created}. ${t('Ответы не отправлены.')}`);reviewState.reload();setTab('drafts');}
  return <div className="ui-page tool-page">
    <Card className="page-heading"><div className="heading-row"><div><Heading level={1}>{t('Отзывы и ответы')}</Heading><p>{t('Готовьте ответы на русском и узбекском в одном месте.')}</p></div></div>
    </Card>
    <Card className="ui-page-filters">
      <div className="tool-toolbar"><Segments label={uiText("Раздел")} value={tab} items={ [['automation','Автоответы'],['templates','Шаблоны'],['drafts','Ручные черновики']] } onChange={setTab}/></div>
    </Card>
    <ToolState {...settingsState}/>{error&&<p role="alert">{diagnosticText(error)}</p>}{message&&<p role="status">{message}</p>}
    {settings && <>{!canEdit&&<p>{t('Изменения доступны владельцу и редактору.')}</p>}
      {tab==='automation'?<ReviewAutomation owner={session.user?.role==='owner'} canEdit={canEdit}/>:tab==='templates'?<Card><div className="heading-row"><Heading level={2}>{t('Ответы по оценке')}</Heading><Segments label={uiText("Язык ответа")} value={settings.language} items={ [['ru','Русский'],['uz',"O‘zbekcha"]] } onChange={v=>setSettings({...settings,language:v})}/></div><div className="tool-toolbar"><Segments label={uiText("Оценка")} value={rating} items={RATINGS} onChange={setRating}/></div>
        <TextareaField label={uiText("Текст шаблона")} rows={5} maxLength={3000} readOnly={!canEdit} value={settings.templates[settings.language][rating]} onChange={e=>setSettings({...settings,templates:{...settings.templates,[settings.language]:{...settings.templates[settings.language],[rating]:e.target.value}}})}/>
        <div className="tool-preview"><span className="tool-muted">{t('Предпросмотр ответа')}</span><p>{settings.templates[settings.language][rating]}</p></div>
        <label className="tool-check"><Checkbox disabled={!canEdit} checked={settings.include_low} onChange={e=>setSettings({...settings,include_low:e.target.checked})}/><span>{t('Готовить черновики также для оценок')} <Rating value="1–3" /></span></label><p className="tool-muted">{t('Для негативных отзывов проверьте ситуацию и отредактируйте ответ перед отправкой.')}</p>
        <div className="tool-toolbar"><Button variant="primary" loading={busy} disabled={!canEdit} onClick={()=>action(async()=>{await saveSettings();setMessage(t('Шаблоны сохранены'));})}>{t('Сохранить шаблоны')}</Button><Button disabled={!settings.templates[settings.language][rating].trim()} onClick={()=>action(async()=>{await copyText(settings.templates[settings.language][rating]);setMessage(t('Шаблон скопирован'));})}>{t('Скопировать')}</Button></div>
      </Card>:<>
        <ToolState {...reviewState}/>
        {canEdit&&<Card><details><summary>{t('Добавить отзыв вручную')}</summary><form className="tool-form" onSubmit={e=>{e.preventDefault();action(async()=>{await api('/api/reviews',{method:'POST',body:{product,text,rating:Number(newRating)}});setProduct('');setText('');setMessage(t('Отзыв добавлен'));reviewState.reload();});}}><div className="tool-fields"><Field label={uiText("Товар")} value={product} required maxLength={300} onChange={e=>setProduct(e.target.value)}/><Select label={uiText("Оценка")} value={newRating} options={[5,4,3,2,1].map(n=>({value:String(n),label:<Rating value={n} />}))} onChange={setNewRating}/></div><TextareaField label={uiText("Текст отзыва")} value={text} required maxLength={3000} onChange={e=>setText(e.target.value)}/><Button type="submit" variant="primary" loading={busy}>{t('Добавить')}</Button></form></details></Card>}
        <Card><div className="tool-toolbar"><Input type="search" aria-label={t('Поиск отзывов')} placeholder={t('Поиск отзывов')} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/><Button disabled={!canEdit || !(reviewState.data||[]).some(r=>r.state==='new')} loading={busy} onClick={()=>action(generate)}>{t('Подготовить ответы')}</Button><Button disabled={!reviews.length} onClick={()=>action(async()=>exportTable('review-drafts',['Товар','Оценка','Отзыв','Черновик'],reviews.map(r=>[r.product,r.rating,r.text,r.draft])))}>{t('Скачать Excel')}</Button></div><p className="tool-muted">{t('Готовые и отредактированные черновики не перезаписываются. Отправка выполняется вами в кабинете Uzum.')}</p>{!reviews.length&&!reviewState.loading&&<p className="tool-empty">{t('Отзывов пока нет. Добавьте первый отзыв выше.')}</p>}</Card>
        {reviews.slice(current*20,current*20+20).map(r=><DraftEditor key={`${r.id}:${r.draft}`} review={r} canEdit={canEdit} onSaved={()=>reviewState.reload()}/>)}<Pager page={current} total={reviews.length} onChange={setPage}/>
      </>}
    </>}
  </div>;
}
