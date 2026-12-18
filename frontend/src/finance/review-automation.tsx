import { serverMessage as diagnosticText } from "./i18n";
import { getLocale } from "./locale";
import { t as uiText } from "./i18n";
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { t } from './i18n';
import { Badge, Button, Card, Field, Heading, TextareaField } from './ui/primitives';
import { Checkbox } from './ui/checkbox';
import { Switch } from './ui/switch';
import { Segments } from './ui/segments';
import { Rating } from './ui/rating';
import { Pager, ToolState, useToolData } from './tools-shared';

type Templates = Record<'ru'|'uz',Record<string,string>>;
type Connection = {connected:boolean;login?:string;phone?:string;shops?:{id:string;name:string}[];selected?:string[];ratings?:number[];language?:'ru'|'uz';enabled?:boolean;error?:string;checked?:number;templates?:Templates;telegram_notify?:boolean;telegram_ready?:boolean;older?:boolean;older_pending?:number};
type Inbox = {items:Review[];total:number;page:number;size:number};
type Review = {id:string;shop:string;shop_name?:string;product:string;rating:number;body:string;state:string;answer:string;message:string;created:number};
const endpoint='/api/birla/review-automation';
const PAGE_SIZE=4;
const stateLabels:Record<string,string>={rejected:'Отклонён модерацией',pending:'Ожидает ответа',sending:'Проверяется отправка',uncertain:'Нужна проверка в Uzum',answered:'Ответ уже есть',published:'Опубликован',moderation:'На модерации'};

function SellerReview({review,canEdit,refresh}:{review:Review;canEdit:boolean;refresh:()=>void}) {
  const [text,setText]=useState(review.answer),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function send(){setBusy(true);setError('');try{await api(`${endpoint}/reviews/${review.id}/reply`,{method:'POST',body:{text}});refresh();}catch(e){setError(e instanceof Error?e.message:'Ошибка');refresh();}finally{setBusy(false);}}
  return <Card><div className="heading-row"><Heading level={3}>{review.product}</Heading><Badge tone={review.state==='uncertain'?'warning':undefined}>{t(stateLabels[review.state]||review.state)}</Badge></div>
    {review.shop_name&&<p className="tool-muted">{review.shop_name} · {new Date(review.created*1000).toLocaleString(getLocale())}</p>}
    <Rating value={review.rating}/><p>{review.body||t('Покупатель оставил только оценку')}</p>
    {review.state==='pending'?<><TextareaField label={uiText("Ответ покупателю")} value={text} onChange={e=>setText(e.target.value)} readOnly={!canEdit} maxLength={3000}/><Button variant="primary" loading={busy} disabled={!canEdit||!text.trim()} onClick={send}>{t('Отправить ответ в Uzum')}</Button></>:review.answer&&<p>{review.answer}</p>}
    {review.message&&<p role="status">{t(review.message)}</p>}{error&&<p role="alert">{diagnosticText(error)}</p>}
  </Card>;
}

function FocusedReview({id,canEdit}:{id:string;canEdit:boolean}) {
  const review=useToolData<Review>(`${endpoint}/reviews/${encodeURIComponent(id)}`);
  return <><Card><div className="heading-row"><Heading level={2}>{t('Отзыв')} #{id}</Heading><a href="/reviews">{t('Все отзывы')}</a></div><Button onClick={review.reload}>{t('Обновить')}</Button></Card><ToolState {...review}/>{review.data&&<SellerReview key={`${review.data.id}:${review.data.state}:${review.data.answer}`} review={review.data} canEdit={canEdit} refresh={review.reload}/>}</>;
}

function OlderReviews({owner,busy,on,count,onChange}:{owner:boolean;busy:boolean;on:boolean;count:number;onChange:(on:boolean)=>void}) {
  const [confirming,setConfirming]=useState(false);
  return <>
    <div className="heading-row"><Heading level={3}>{t('Старые отзывы')}</Heading>{on&&<Badge tone="success">{t('Включено')}</Badge>}</div>
    <p>{on?t(`Birla отвечает и на старые отзывы: до 20 за проверку каждые 10 минут, сначала новые. Осталось: ${count}.`):t(`Старых отзывов без ответа: ${count}. Они оставлены до включения автоответов. Birla может ответить на них по тем же шаблонам и правилам.`)}</p>
    {owner&&(on?<Button disabled={busy} onClick={()=>onChange(false)}>{t('Остановить ответы на старые отзывы')}</Button>
      :confirming?<div role="alert"><p>{t(`Отправить ответы на старые отзывы (${count})? Ответы публикуются в Uzum, отменить отправку нельзя.`)}</p><div className="tool-toolbar"><Button variant="primary" loading={busy} onClick={()=>{setConfirming(false);onChange(true);}}>{t('Да, ответить')}</Button><Button disabled={busy} onClick={()=>setConfirming(false)}>{t('Отмена')}</Button></div></div>
      :<Button variant="primary" disabled={busy||!count} onClick={()=>setConfirming(true)}>{t('Ответить и на старые отзывы')}</Button>)}
  </>;
}

export function ReviewAutomation(props:{owner:boolean;canEdit:boolean}) {
  const reviewId=new URLSearchParams(location.search).get('review');
  return reviewId?<FocusedReview id={reviewId} canEdit={props.canEdit}/>:<ReviewAutomationSettings {...props}/>;
}

function ReviewAutomationSettings({owner,canEdit}:{owner:boolean;canEdit:boolean}) {
  const [filter,setFilter]=useState('pending'),[page,setPage]=useState(0),listTop=useRef<HTMLDivElement>(null);
  const connection=useToolData<Connection>(endpoint,true), inbox=useToolData<Inbox>(`${endpoint}/reviews?filter=${filter}&page=${page}&size=${PAGE_SIZE}`,true);
  const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[showPassword,setShowPassword]=useState(false);
  const [selected,setSelected]=useState<string[]>([]),[ratings,setRatings]=useState<number[]>([4,5]),[language,setLanguage]=useState<'ru'|'uz'>('ru');
  const [templates,setTemplates]=useState<Templates|null>(null),[notify,setNotify]=useState(true);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[reconnect,setReconnect]=useState(false);
  const saved=connection.data;
  useEffect(()=>{if(!message)return;const timer=window.setTimeout(()=>setMessage(''),6000);return()=>window.clearTimeout(timer);},[message]);
  useEffect(()=>{if(saved){setSelected(saved.selected||[]);setRatings(saved.ratings||[4,5]);setLanguage(saved.language||'ru');}},[JSON.stringify(saved?.selected),JSON.stringify(saved?.ratings),saved?.language]);
  useEffect(()=>{if(saved?.templates)setTemplates(saved.templates);},[JSON.stringify(saved?.templates)]);
  useEffect(()=>{setNotify(saved?.telegram_notify??true);},[saved?.telegram_notify]);
  const dirty=JSON.stringify(selected)!==JSON.stringify(saved?.selected||[])||JSON.stringify(ratings)!==JSON.stringify(saved?.ratings||[4,5])||language!==(saved?.language||'ru')||JSON.stringify(templates)!==JSON.stringify(saved?.templates||null)||notify!==(saved?.telegram_notify??true);
  const templateKeys=['5','4',...(ratings.includes(3)?['3']:[]),...(ratings.some(r=>r<3)?['low']:[])];
  const templateLabels:Record<string,string>={'5':'Ответ на 5 звёзд','4':'Ответ на 4 звезды','3':'Ответ на 3 звезды',low:'Ответ на 1–2 звезды'};
  const ready=!!templates&&selected.length>0&&ratings.length>0&&ratings.every(r=>!!templates[language][r>=3?String(r):'low']?.trim());
  async function saveRules(){await api(`${endpoint}/settings`,{method:'PUT',body:{selected,ratings,language,templates,telegram_notify:notify}});}
  async function act(fn:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Ошибка');}finally{setBusy(false);}}
  function refresh(){connection.reload();inbox.reload();}
  useEffect(()=>{const timer=window.setInterval(refresh,30000);return()=>window.clearInterval(timer);},[]);
  const reviews=inbox.data?.items||[], total=inbox.data?.total||0;
  useEffect(()=>{if(inbox.data&&inbox.data.page!==page)setPage(inbox.data.page);},[inbox.data?.page]);
  function goTo(next:number){setPage(next);listTop.current?.scrollIntoView({block:'start',behavior:'smooth'});}
  return <>
    <ToolState {...connection}/>
    <Card><div className="heading-row"><Heading level={2}>{t('Аккаунт Uzum')}</Heading><Badge tone={saved?.connected?'success':undefined}>{t(saved?.connected?'Подключён':'Не подключён')}</Badge></div>
      <p>{t('Подключите свой текущий аккаунт Uzum Seller. Подойдёт владелец магазина или сотрудник с доступом к отзывам.')}</p>
      <details><summary>{t('Как подключить аккаунт')}</summary><ol>
        <li>{t('Используйте email или номер и пароль аккаунта, через который вы уже управляете магазинами в Uzum Seller.')}</li>
        <li>{t('Создавать нового сотрудника не нужно. У текущего аккаунта должен быть доступ к нужным магазинам и ответам на отзывы.')}</li>
        <li>{t('Birla проверит доступ к магазинам, чтению отзывов и отправке ответов.')}</li>
        <li>{t('Введите email или номер и пароль этого аккаунта здесь. Выберите магазины, сохраните правила и включите автоответы.')}</li>
      </ol><p>{t('Пароль используется только для входа и не сохраняется. Сессия хранится на сервере в зашифрованном виде.')}</p></details>
      {saved?.connected&&<div className="tool-toolbar"><span>{saved.login||saved.phone}</span>{owner&&<><Button disabled={busy} onClick={()=>setReconnect(!reconnect)}>{t('Подключить заново')}</Button><Button variant="danger" disabled={busy} onClick={()=>act(async()=>{await api(`${endpoint}/connection`,{method:'DELETE'});setReconnect(false);refresh();})}>{t('Отключить аккаунт')}</Button></>}</div>}
      {owner&&(!saved?.connected||reconnect)&&<form className="tool-form" onSubmit={e=>{e.preventDefault();act(async()=>{try{await api(`${endpoint}/connect`,{method:'POST',body:{login,password}});setReconnect(false);setMessage('Аккаунт Uzum подключён.');refresh();}finally{setPassword('');}});}}>
        <Field label={t("Email или номер аккаунта Uzum")} type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="name@example.com / +998 90 123 45 67" value={login} onChange={e=>setLogin(e.target.value)} required/>
        <Field label={t("Пароль Uzum Seller")} type={showPassword?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required labelAction={<Button size="sm" variant="ghost" onClick={()=>setShowPassword(!showPassword)}>{t(showPassword?'Скрыть':'Показать')}</Button>}/>
        <Button type="submit" variant="primary" loading={busy}>{t('Подключить аккаунт')}</Button>
      </form>}
      {!owner&&<p>{t('Подключение и автоответы настраивает владелец.')}</p>}
    </Card>
    {error&&<p role="alert">{diagnosticText(error)}</p>}{message&&<p role="status">{t(message)}</p>}
    {saved?.connected&&<>
      <Card><div className="heading-row"><Heading level={2}>{t('Автоматические ответы')}</Heading><Switch label={t('Автоматические ответы')} checked={!!saved.enabled} disabled={!owner||busy||(!saved.enabled&&!ready)} onChange={enabled=>act(async()=>{try{if(enabled&&dirty)await saveRules();await api(`${endpoint}/enabled`,{method:'POST',body:{enabled}});setMessage(enabled?'Автоответы включены для новых отзывов.':'Автоответы приостановлены.');}finally{refresh();}})}/></div>
        {!saved.enabled&&<p role="status">{t(!selected.length?'Выберите хотя бы один магазин.':!ratings.length?'Выберите хотя бы одну оценку.':!ready?'Заполните ответы для выбранных оценок.':dirty?'При включении сохранятся выбранные магазины, оценки и тексты ответов.':'Всё готово. Включите автоответы переключателем выше.')}</p>}
        <p>{t('Birla проверяет отзывы каждые 10 минут и отвечает по вашим шаблонам. Автоматически обрабатываются только отзывы, оставленные после включения.')}</p>
        {saved.error&&<p role="alert">{t(saved.error)}</p>}
        {saved.error&&saved.enabled&&<p role="status">{t('Автоответы включены. Следующая автоматическая проверка — через 10 минут.')}</p>}
        {saved.enabled&&<OlderReviews owner={owner} busy={busy} on={!!saved.older} count={saved.older_pending||0} onChange={on=>act(async()=>{await api(`${endpoint}/older`,{method:'POST',body:{enabled:on}});setMessage(on?'Ответы на старые отзывы запущены.':'Ответы на старые отзывы остановлены.');refresh();})}/>}
        <div className="ui-card-grid">
          <div><Heading level={3}>{t('Магазины')}</Heading>{saved.shops?.map(shop=><label className="tool-check" key={shop.id}><Checkbox disabled={!owner||busy} checked={selected.includes(shop.id)} onChange={e=>setSelected(e.target.checked?[...selected,shop.id].sort():selected.filter(x=>x!==shop.id))}/><span>{shop.name}</span></label>)}</div>
          <div><Heading level={3}>{t('Оценки для автоответов')}</Heading>{[5,4,3,2,1].map(r=><label className="tool-check" key={r}><Checkbox disabled={!owner||busy} checked={ratings.includes(r)} onChange={e=>setRatings(e.target.checked?[...ratings,r].sort():ratings.filter(x=>x!==r))}/><Rating value={r}/></label>)}</div>
        </div>
        <Segments label={t("Язык автоответа")} value={language} items={ [['ru','Русский'],['uz','O‘zbekcha']] } onChange={v=>{if(owner&&!busy)setLanguage(v as 'ru'|'uz');}}/>
        <Heading level={3}>{t('Ваши ответы покупателям')}</Heading>
        <p className="tool-muted">{t('Вставьте готовые ответы. Birla отправит сохранённый текст без изменений для выбранной оценки и языка.')}</p>
        {templates&&<div className="ui-card-grid">{templateKeys.map(key=><TextareaField key={`${language}:${key}`} label={templateLabels[key]} rows={7} maxLength={3000} readOnly={!owner||busy} value={templates[language][key]||''} onChange={e=>setTemplates({...templates,[language]:{...templates[language],[key]:e.target.value}})} hint={`${(templates[language][key]||'').length} / 3000`}/>)}</div>}
        <Heading level={3}>Telegram</Heading>
        <Switch label={t('Отправлять отзывы и ответы в Telegram')} checked={notify} disabled={!owner||busy} onChange={setNotify}/>
        <p className="tool-muted">{t('После ответа бот пришлёт отзыв покупателя и ваш текст. Нажмите «Написать свой ответ», чтобы подготовить замену, проверить её и отправить в Uzum. Изменение доступно, пока Uzum разрешает редактировать ответ.')}</p>
        {notify&&!saved.telegram_ready&&<p role="status">{t('Подключите Telegram и включите уведомления «Отзывы и ответы магазина» в настройках.')} <a href="/settings">{t('Открыть настройки')}</a></p>}
        {notify&&saved.telegram_ready&&<Badge tone="success">{t('Telegram подключён')}</Badge>}
        <p className="tool-muted">{t('Переключатель сохраняет настройки и включает автоответы. Кнопка ниже сохраняет настройки без включения и ставит текущие автоответы на паузу.')}</p>
        <Button variant="primary" loading={busy} disabled={!owner||!dirty} onClick={()=>act(async()=>{await saveRules();setMessage('Ответы и правила сохранены. Можно включить автоответы.');refresh();})}>{t('Сохранить ответы и правила')}</Button>
        {!!saved.checked&&<p className="tool-muted">{t('Последняя проверка')}: {new Date(saved.checked*1000).toLocaleString(getLocale())}</p>}
      </Card>
      <Card><div className="heading-row"><Heading level={2}>{t('Отзывы из Uzum')}</Heading><Button loading={busy} disabled={!canEdit||!saved.selected?.length||dirty} onClick={()=>act(async()=>{await api(`${endpoint}/sync`,{method:'POST'});setMessage('Отзывы обновлены.');refresh();})}>{t('Обновить отзывы')}</Button></div><Segments label={uiText("Состояние отзывов")} value={filter} items={ [['pending','Нужен ответ'],['all','Все отзывы']] } onChange={v=>{setFilter(v);setPage(0);}}/><p>{t('Обновление списка не отправляет ответы. Отзывы с неизвестным результатом отправки проверьте в Uzum.')}</p></Card>
      <div ref={listTop}/>
      <ToolState {...inbox}/>{reviews.length?<>{reviews.map(r=><SellerReview key={`${r.id}:${r.state}`} review={r} canEdit={canEdit&&!busy} refresh={refresh}/>)}{total>PAGE_SIZE&&<Pager page={inbox.data?.page??page} total={total} pageSize={PAGE_SIZE} onChange={goTo}/>}</>:inbox.loading || inbox.error ? null : <Card><p>{t('Отзывов пока нет. Нажмите «Обновить отзывы».')}</p></Card>}
    </>}
  </>;
}
