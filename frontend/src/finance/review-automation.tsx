import { useEffect, useState } from 'react';
import { api } from './api';
import { t } from './i18n';
import { Badge, Button, Card, Field, Heading, TextareaField } from './ui/primitives';
import { Checkbox } from './ui/checkbox';
import { Switch } from './ui/switch';
import { Segments } from './ui/segments';
import { Rating } from './ui/rating';
import { ToolState, useToolData } from './tools-shared';

type Connection = {connected:boolean;login?:string;phone?:string;shops?:{id:string;name:string}[];selected?:string[];ratings?:number[];language?:'ru'|'uz';enabled?:boolean;error?:string;checked?:number};
type Review = {id:string;shop:string;product:string;rating:number;body:string;state:string;answer:string;message:string;created:number};
const endpoint='/api/birla/review-automation';
const stateLabels:Record<string,string>={rejected:'Отклонён модерацией',pending:'Ожидает ответа',sending:'Проверяется отправка',uncertain:'Нужна проверка в Uzum',answered:'Ответ уже есть',published:'Опубликован',moderation:'На модерации'};

function SellerReview({review,canEdit,refresh}:{review:Review;canEdit:boolean;refresh:()=>void}) {
  const [text,setText]=useState(review.answer),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function send(){setBusy(true);setError('');try{await api(`${endpoint}/reviews/${review.id}/reply`,{method:'POST',body:{text}});refresh();}catch(e){setError(e instanceof Error?e.message:'Ошибка');refresh();}finally{setBusy(false);}}
  return <Card><div className="heading-row"><Heading level={3}>{review.product}</Heading><Badge tone={review.state==='uncertain'?'warning':undefined}>{t(stateLabels[review.state]||review.state)}</Badge></div>
    <Rating value={review.rating}/><p>{review.body||t('Покупатель оставил только оценку')}</p>
    {review.state==='pending'?<><TextareaField label="Ответ покупателю" value={text} onChange={e=>setText(e.target.value)} readOnly={!canEdit} maxLength={3000}/><Button variant="primary" loading={busy} disabled={!canEdit||!text.trim()} onClick={send}>{t('Отправить ответ в Uzum')}</Button></>:review.answer&&<p>{review.answer}</p>}
    {review.message&&<p role="status">{t(review.message)}</p>}{error&&<p role="alert">{t(error)}</p>}
  </Card>;
}

export function ReviewAutomation({owner,canEdit}:{owner:boolean;canEdit:boolean}) {
  const connection=useToolData<Connection>(endpoint,true), inbox=useToolData<Review[]>(`${endpoint}/reviews`,true);
  const [login,setLogin]=useState(''),[password,setPassword]=useState(''),[showPassword,setShowPassword]=useState(false);
  const [selected,setSelected]=useState<string[]>([]),[ratings,setRatings]=useState<number[]>([4,5]),[language,setLanguage]=useState<'ru'|'uz'>('ru');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[reconnect,setReconnect]=useState(false),[filter,setFilter]=useState('pending');
  const saved=connection.data;
  useEffect(()=>{if(saved){setSelected(saved.selected||[]);setRatings(saved.ratings||[4,5]);setLanguage(saved.language||'ru');}},[JSON.stringify(saved?.selected),JSON.stringify(saved?.ratings),saved?.language]);
  const dirty=JSON.stringify(selected)!==JSON.stringify(saved?.selected||[])||JSON.stringify(ratings)!==JSON.stringify(saved?.ratings||[4,5])||language!==(saved?.language||'ru');
  async function act(fn:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Ошибка');}finally{setBusy(false);}}
  function refresh(){connection.reload();inbox.reload();}
  useEffect(()=>{const timer=window.setInterval(refresh,30000);return()=>window.clearInterval(timer);},[]);
  const reviews=(inbox.data||[]).filter(r=>filter==='all'||['pending','uncertain','sending','rejected'].includes(r.state));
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
      {owner&&(!saved?.connected||reconnect)&&<form className="tool-form" onSubmit={e=>{e.preventDefault();act(async()=>{try{await api(`${endpoint}/connect`,{method:'POST',body:{login,password}});setReconnect(false);setMessage('Аккаунт подключён. Выберите магазины.');refresh();}finally{setPassword('');}});}}>
        <Field label="Email или номер аккаунта Uzum" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="name@example.com / +998 90 123 45 67" value={login} onChange={e=>setLogin(e.target.value)} required/>
        <Field label="Пароль Uzum Seller" type={showPassword?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required labelAction={<Button size="sm" variant="ghost" onClick={()=>setShowPassword(!showPassword)}>{t(showPassword?'Скрыть':'Показать')}</Button>}/>
        <Button type="submit" variant="primary" loading={busy}>{t('Подключить аккаунт')}</Button>
      </form>}
      {!owner&&<p>{t('Подключение и автоответы настраивает владелец.')}</p>}
    </Card>
    {error&&<p role="alert">{t(error)}</p>}{message&&<p role="status">{t(message)}</p>}
    {saved?.connected&&<>
      <Card><div className="heading-row"><Heading level={2}>{t('Автоматические ответы')}</Heading><Switch label={t('Автоматические ответы')} checked={!!saved.enabled} disabled={!owner||busy||(!saved.enabled&&(dirty||!selected.length))} onChange={enabled=>act(async()=>{await api(`${endpoint}/enabled`,{method:'POST',body:{enabled}});setMessage(enabled?'Автоответы включены для новых отзывов.':'Автоответы приостановлены.');refresh();})}/></div>
        <p>{t('Birla проверяет отзывы каждые 5 минут и отвечает по вашим шаблонам. Автоматически обрабатываются только отзывы, оставленные после включения.')}</p>
        {saved.error&&<p role="alert">{t(saved.error)}</p>}
        <div className="ui-card-grid">
          <div><Heading level={3}>{t('Магазины')}</Heading>{saved.shops?.map(shop=><label className="tool-check" key={shop.id}><Checkbox disabled={!owner||busy} checked={selected.includes(shop.id)} onChange={e=>setSelected(e.target.checked?[...selected,shop.id].sort():selected.filter(x=>x!==shop.id))}/><span>{shop.name}</span></label>)}</div>
          <div><Heading level={3}>{t('Оценки для автоответов')}</Heading>{[5,4,3,2,1].map(r=><label className="tool-check" key={r}><Checkbox disabled={!owner||busy} checked={ratings.includes(r)} onChange={e=>setRatings(e.target.checked?[...ratings,r].sort():ratings.filter(x=>x!==r))}/><Rating value={r}/></label>)}</div>
        </div>
        <Segments label="Язык автоответа" value={language} items={ [['ru','Русский'],['uz','O‘zbekcha']] } onChange={v=>{if(owner&&!busy)setLanguage(v as 'ru'|'uz');}}/>
        <p className="tool-muted">{t('Другие оценки остаются для ручного ответа. Тексты можно изменить в разделе «Шаблоны». Изменение правил ставит автоответы на паузу.')}</p>
        <Button loading={busy} disabled={!owner||!dirty} onClick={()=>act(async()=>{await api(`${endpoint}/settings`,{method:'PUT',body:{selected,ratings,language}});setMessage('Правила сохранены. Можно включить автоответы.');refresh();})}>{t('Сохранить правила')}</Button>
        {!!saved.checked&&<p className="tool-muted">{t('Последняя проверка')}: {new Date(saved.checked*1000).toLocaleString()}</p>}
      </Card>
      <Card><div className="heading-row"><Heading level={2}>{t('Отзывы из Uzum')}</Heading><Button loading={busy} disabled={!canEdit||!saved.selected?.length||dirty} onClick={()=>act(async()=>{await api(`${endpoint}/sync`,{method:'POST'});setMessage('Отзывы обновлены.');refresh();})}>{t('Обновить отзывы')}</Button></div><Segments label="Состояние отзывов" value={filter} items={ [['pending','Нужен ответ'],['all','Все отзывы']] } onChange={setFilter}/><p>{t('Обновление списка не отправляет ответы. Отзывы с неизвестным результатом отправки проверьте в Uzum.')}</p></Card>
      <ToolState {...inbox}/>{reviews.length?reviews.map(r=><SellerReview key={`${r.id}:${r.state}`} review={r} canEdit={canEdit&&!busy} refresh={refresh}/>):<Card><p>{t('Отзывов пока нет. Нажмите «Обновить отзывы».')}</p></Card>}
    </>}
  </>;
}
