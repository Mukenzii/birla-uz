import { serverMessage as diagnosticText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useSession } from './session';
import { Button, Card, Heading } from './ui/primitives';
import { t } from './i18n';
import { getLocale } from './locale';
import { downloadXlsx, tableSheet } from './xlsx';
import './tools.css';

export function useToolData<T>(path: string, keepPrevious = false) {
  const { mode } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const previousPath = useRef<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!keepPrevious && previousPath.current !== path) setData(null);
    previousPath.current = path;
    setError(''); setLoading(true);
    if (mode === 'demo') { setLoading(false); return; }
    api<T>(path).then(d => alive && setData(d)).catch(e => alive && setError(e.message)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [path, tick, mode, keepPrevious]);
  return { data, error, loading, reload: () => setTick(v => v + 1), demo: mode === 'demo' };
}
export function ToolState({ loading, data, error, demo, reload }: { data?: unknown; loading: boolean; error: string; demo: boolean; reload: () => void }) {
  return loading ? (data == null ? <Skeleton card /> : null) : error ? <Card><p role="alert">{diagnosticText(error)}</p><Button onClick={reload}>{t('Повторить')}</Button></Card> : demo ? <Card><Heading level={2}>{t('Подключите магазин')}</Heading><p>{t('Этот раздел работает с данными вашего магазина после входа.')}</p></Card> : null;
}
export const number = (value: number | null | undefined) => value == null ? '—' : new Intl.NumberFormat(getLocale(), {maximumFractionDigits: 0}).format(value);
export const cash = (value: number | null | undefined) => value == null ? '—' : `${number(value)} ${t('сум')}`;
export function exportTable(name: string, head: string[], rows: (string | number | null)[][], title?: string) {
  const titles: Record<string, string> = {'review-drafts':'Ручные черновики', losses:'Потери', compensation:'Компенсации', 'cargo-volume':'Объём груза', 'dead-stock':'Неликвиды'};
  downloadXlsx([tableSheet({name: 'Отчёт', title: title || titles[name] || 'Отчёт', head: head.map(t), rows})], `birla-${name}.xlsx`);
}
export function Pager({page, total, onChange, pageSize = 20}: {page: number; total: number; onChange: (page: number) => void; pageSize?: number}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <div className="tool-pager"><span>{page + 1} / {pages}</span><Button disabled={!page} onClick={() => onChange(page - 1)}>{t('Назад')}</Button><Button disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>{t('Вперёд')}</Button></div>;
}
