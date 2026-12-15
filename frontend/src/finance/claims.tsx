import { serverMessage as diagnosticText } from "./i18n";
import { t as uiText } from "./i18n";
import { useState } from 'react';
import { api } from './api';
import { getLanguage, t } from './i18n';
import { Badge, Button, Card, Field, Heading } from './ui/primitives';
import { Select } from './ui/select';
import { cash } from './tools-shared';
export type Claim = {id: string; sku: string; title: string; store: string; barcode: string; missing: number; damaged: number; estimate: number; requested: number; paid: number; status: string; reference: string; note: string; created_at: string};
export const STATUSES: Record<string,string> = {draft:'Черновик',submitted:'Отправлен вручную',partial:'Частично возмещён',paid:'Возмещён',rejected:'Отказ'};
export function ClaimEditor({claim, onSaved, onClose}: {claim: Claim; onSaved: () => void; onClose: () => void}) {
  const [requested,setRequested]=useState(String(claim.requested));
  const [paid,setPaid]=useState(String(claim.paid));
  const [status,setStatus]=useState(claim.status);
  const [reference,setReference]=useState(claim.reference);
  const [note,setNote]=useState(claim.note);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);setError('');
    try { await api(`/api/birla/tools/claims/${claim.id}`,{method:'PATCH',body:{requested:Number(requested),paid:Number(paid),status,reference,note}}); onSaved(); }
    catch(e) {setError(e instanceof Error ? e.message : 'Не удалось сохранить');} finally {setBusy(false);}
  }
  function requestFile() {
    const text = getLanguage() === "en" ? `Request to investigate discrepancies

Store: ${claim.store}
Product: ${claim.title}
SKU: ${claim.sku}
Barcode: ${claim.barcode || "not specified"}
Lost: ${claim.missing}
Defective: ${claim.damaged}
Amount requested: ${requested} UZS

Please investigate these discrepancies and let us know the outcome and any compensation available.

Attachments: reports and supporting documents (attach before sending).
Note: ${note}
` : getLanguage() === "uz" ? `Tafovutlarni tekshirish bo‘yicha murojaat

Do‘kon: ${claim.store}
Mahsulot: ${claim.title}
SKU: ${claim.sku}
Shtrix-kod: ${claim.barcode || 'ko‘rsatilmagan'}
Yo‘qolgan: ${claim.missing}
Nuqsonli: ${claim.damaged}
So‘ralgan summa: ${requested} UZS

Tafovutlarni tekshirib, natijani va qoplanishi mumkin bo‘lgan summani ma’lum qilishingizni so‘raymiz.

Ilovalar: dalolatnomalar va tasdiqlovchi hujjatlar (yuborishdan oldin qo‘shing).
Izoh: ${note}
` : `Запрос на проверку расхождений\n\nМагазин: ${claim.store}\nТовар: ${claim.title}\nSKU: ${claim.sku}\nШтрихкод: ${claim.barcode || 'не указан'}\nПотеряно: ${claim.missing}\nБрак: ${claim.damaged}\nЗапрашиваемая сумма: ${requested} UZS\n\nПросим проверить указанные расхождения и сообщить результат рассмотрения и возможную сумму компенсации.\n\nПриложения: акты и подтверждающие документы (добавьте перед отправкой).\nПримечание: ${note}\n`;
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`birla-claim-${claim.sku.replace(/[^a-zA-Z0-9-]/g,'-')}.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <Card><div className="heading-row"><Heading level={2}>{claim.title}</Heading><Badge>{t(STATUSES[claim.status])}</Badge></div>
    <p className="tool-muted">{claim.store} · {claim.sku} · {t('Оценка по цене продажи')}: {cash(claim.estimate)}</p>
    <form onSubmit={save} className="tool-form"><div className="tool-fields"><Field label={uiText("Запрашиваемая сумма, сум")} type="number" min="0" max="10000000000000" step="1" required value={requested} onChange={e=>setRequested(e.target.value)}/><Field label={uiText("Подтверждённая выплата, сум")} type="number" min="0" max={requested} step="1" required value={paid} onChange={e=>setPaid(e.target.value)}/><Field label={uiText("Номер обращения")} maxLength={200} value={reference} onChange={e=>setReference(e.target.value)}/><Select label={uiText("Статус")} value={status} options={Object.entries(STATUSES).map(([value,label])=>({value,label}))} onChange={setStatus}/></div>
      <label className="tool-field">{t('Примечание')}<textarea maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <p className="tool-muted">{t('Сумму и статус вносите по ответу Uzum. Birla не отправляет обращения и не подтверждает выплаты автоматически.')}</p>
      {error && <p role="alert">{diagnosticText(error)}</p>}<div className="tool-toolbar"><Button type="submit" variant="primary" loading={busy}>{t('Сохранить')}</Button><Button onClick={requestFile}>{t('Скачать текст запроса')}</Button><Button onClick={onClose}>{t('Закрыть')}</Button></div>
    </form>
  </Card>;
}
