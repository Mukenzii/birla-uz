import { useEffect, type ReactNode } from "react";
import { Badge, Button, Card, Heading, NumberValue, Text } from "../../frontend/src/finance/ui/surface";
import "../../frontend/src/finance/ui/components.css";
import "../../frontend/src/finance/ui/layout.css";
import "../../frontend/src/finance/ui/skeleton.css";
import { trialCopy } from "./trial-copy";
import { publicLink, type Report, type TrialState } from "./use-trial";
import type { Lang } from "./i18n";
import "./store-analysis.css";

type Props = {lang:Lang; trial:TrialState};
const shopLink = (slug:string, lang:Lang) => "https://uzum.uz/"+(lang==="ru"?"ru":"uz")+"/shop/"+encodeURIComponent(slug);

function displayDate(value:string, lang:Lang) {
  const date = new Date(value);
  if (!value || isNaN(date.valueOf())) return "";
  if (lang === "uz") {
    const months = ["yanvar","fevral","mart","aprel","may","iyun","iyul","avgust","sentabr","oktabr","noyabr","dekabr"];
    const local = new Date(date.getTime()+5*3600000);
    return local.getUTCDate()+"-"+months[local.getUTCMonth()]+" "+local.getUTCFullYear();
  }
  return date.toLocaleDateString(lang,{day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Tashkent"});
}

function Figures({lang, report:r}:{lang:Lang; report:Report}) {
  const t = trialCopy[lang], s = r.store;
  const fmt = new Intl.NumberFormat(lang === "uz" ? "ru-RU" : lang,{maximumFractionDigits:2});
  const num = (value:number|null) => value == null ? "—" : fmt.format(value);
  const money = (value:number|null) => value == null ? "—" : num(value)+" "+t.sum;
  const gap = r.price_gap_pct;
  const rows = [s,...r.rivals];
  const max = Math.max(1,...rows.map(x=>x.price||0));
  const change = r.review_change, since = change && displayDate(change.since,lang);
  const reviewNote = change ? (change.delta>0?"+":"")+num(change.delta)+" "+
    (lang==="uz" ? since+t.since : t.since+" "+since) : t.count;
  const metrics = [
    [t.products,num(s.total_products),t.scanned+" · "+num(s.listed)],
    [t.rating,num(s.rating || null),t.outOf],
    [t.reviews,num(s.reviews),reviewNote],
    [t.price,money(s.price),t.total],
  ];
  return <>
    <div className="ui-metric-grid">
      {metrics.map(([name,value,note])=><Card as="article" key={name} className="ui-metric">
        <Heading>{name}</Heading><NumberValue>{value}</NumberValue><p className="ui-metric-note">{note}</p>
      </Card>)}
    </div>
    {(s.orders != null || r.estimated_30d != null) && <Card className="audit-block">
      {s.orders != null && <Text>{t.orders} · <b>{num(s.orders)}</b></Text>}
      {r.estimated_30d != null && <><Text>{t.estimate} · <b>{money(r.estimated_30d)}</b></Text>
        <Text tone="muted" size="label">{t.basis}</Text></>}
    </Card>}
    <Card className="audit-block">
      <Heading>{t.rivals}</Heading>
      {!r.rivals.length ? <Text tone="muted">{t.none}</Text> : <>
        {gap != null && <Text className="audit-gap">{gap === 0 ? t.same : <><b>{num(Math.abs(gap))}%</b> {gap>0?t.above:t.below}</>}</Text>}
        <div className="audit-list">
          <div className="audit-row audit-labels" aria-hidden="true"><span>{t.store}</span><span>{t.price}</span><span>{t.products}</span><span>{t.rating}</span><span>{t.reviews}</span></div>
          {rows.map((row,i)=><article className="audit-row" key={row.slug}>
            <div className="audit-name"><a href={shopLink(row.slug,lang)} target="_blank" rel="noreferrer">{row.title || row.slug} ↗</a>
              {!i && <Badge tone="info">{t.you}</Badge>}</div>
            <div><span className="audit-caption">{t.price}</span>{money(row.price)}
              {row.price != null && <div className="audit-track" aria-hidden="true"><i style={{width:(100*row.price/max)+"%"}} /></div>}</div>
            <div><span className="audit-caption">{t.products}</span>{num(row.total_products)}</div>
            <div><span className="audit-caption">{t.rating}</span>{num(row.rating || null)}</div>
            <div><span className="audit-caption">{t.reviews}</span>{num(row.reviews)}</div>
          </article>)}
        </div>
        <Text tone="muted" size="label">{t.method}</Text>
      </>}
    </Card>
    <Card className="audit-block">
      <Heading>{t.focus}</Heading>
      {r.products.length ? <>
        <div className="audit-chips">{!!r.reviewed_sample && <Badge>{t.unrated} · {num(r.no_reviews)} / {num(r.reviewed_sample)}</Badge>}
          {!!r.priced && <Badge>{t.discount} · {num(r.discounted)} / {num(r.priced)}</Badge>}
        </div>
        <div className="audit-list audit-products">
          <div className="audit-row audit-labels" aria-hidden="true"><span>{t.product}</span><span>{t.listedPrice}</span><span>{t.rating}</span><span>{t.reviews}</span></div>
          {r.products.map(p=><article key={p.id} className="audit-row">
            <div className="audit-name"><a target="_blank" rel="noreferrer" href={"https://uzum.uz/"+(lang==="ru"?"ru":"uz")+"/product/item-"+encodeURIComponent(p.id)}>{p.title || p.id} ↗</a></div>
            <div><span className="audit-caption">{t.listedPrice}</span>{money(p.min_price)}</div>
            <div><span className="audit-caption">{t.rating}</span>{num(p.rating || null)}</div>
            <div><span className="audit-caption">{t.reviews}</span>{num(p.reviews)}</div>
          </article>)}
        </div>
      </> : <Text tone="muted">{t.incomplete}</Text>}
    </Card>
  </>;
}

function Plan({lang,trial}:Props) {
  const t = trialCopy[lang], data = trial.data!, report = data.report!;
  const weakest = report.products.filter(p=>p.rating && p.reviews && p.rating < 5).sort((a,b)=>a.rating!-b.rating!)[0];
  const peer = report.rivals[0];
  const steps = data.plan?.[lang] ?? [
    weakest?.title ? t.quality.replace("{item}",()=>weakest.title) : report.no_reviews ? t.photo : t.basic,
    peer ? t.peer.replace("{store}",()=>peer.title||peer.slug) : t.solo, t.measure,
  ];
  return <Card className="audit-block">
    <div className="audit-between"><Heading>{t.plan}</Heading><Badge tone="info">{data.plan?"OpenAI":t.fallback}</Badge></div>
    <ol className="audit-plan">{steps.map((text,i)=><li key={i}><Heading level={3}>{t.days[i]}</Heading><Text>{text}</Text></li>)}</ol>
    <div aria-live="polite">
      {data.pending ? <Text tone="muted" size="label">{t.pending}</Text> : !data.plan &&
        <div className="audit-chips"><Button variant="outline" size="sm" onClick={trial.retry}>{t.retry}</Button>
          {trial.retryFailed && <Text size="label" tone="muted">{t.later}</Text>}</div>}
    </div>
  </Card>;
}

export function StoreAnalysis({lang,trial,login,form,language}:{login:string;form:ReactNode;language:ReactNode} & Props) {
  const t=trialCopy[lang], {data,loading,choices,error}=trial;
  useEffect(() => {
    if (!loading && document.activeElement === document.body) {
      document.querySelector<HTMLElement>(".audit-title h1")?.focus({preventScroll:true});
    }
  },[loading]);
  const report = loading ? undefined : data?.report;
  const store = report?.store;
  const home = publicLink(import.meta.env.DEV?"/":"/landing/",lang);
  const date = store && displayDate(store.observed_at,lang);
  return <div className="store-audit">
    <header className="audit-head">
      <div className="hero-canvas" aria-hidden="true" />
      <div className="audit-limit">
        <div className="audit-between">
          <a href={home} aria-label={t.home}><img src={import.meta.env.BASE_URL+"assets/birla-white.svg"} alt="Birla" width={80} /></a>
          {language}
        </div>
        <div className="audit-between audit-title">
          <div><p>{store?t.title:"Uzum Market"}</p><Heading level={1} tabIndex={-1}>{store?.title || store?.slug || t.title}</Heading></div>
          {data && <span className="audit-quota">{t.left} · {data.remaining} / 3</span>}
        </div>
        {store && <p>{t.source}{date && " · "+date}</p>}
        {!loading && !report && data?.remaining!==0 && !choices.length && <div className="audit-query">{form}<p>{t.intro}</p></div>}
      </div>
    </header>
    <main className="audit-limit ui-page">
      {loading ? <Card className="audit-block" role="status"><Heading>{t.checking}</Heading>
        <span className="birla-sk sk-rows" aria-hidden="true"><i/><i/><i/></span></Card> : <>
        {error && error!=="exhausted" && <Card role="alert"><Text>{t[error]}</Text></Card>}
        {!!choices.length && <Card className="audit-block"><Heading>{t.choose}</Heading>
          {choices.map(c=><Button key={c.slug} variant="secondary" onClick={()=>trial.search(shopLink(c.slug,lang))}>{c.title} · {c.slug}</Button>)}
          <a href={publicLink("/store-analysis",lang)}>{t.again}</a></Card>}
        {report && <><Figures lang={lang} report={report}/><Plan lang={lang} trial={trial}/></>}
        {data?.remaining===0 && <Card><Text>{t.exhausted}</Text></Card>}
        {(report || data?.remaining===0) && <section className="audit-cta audit-between">
          <div><Heading>{t.cta}</Heading><Text>{t.detail}</Text></div>
          <div><a className="head-btn solid" href={login}>{t.action}</a><Text size="caption">{t.noCard}</Text></div>
        </section>}
        {!!data?.reports.length && <Card className="audit-block"><div className="audit-between"><Heading>{t.recent}</Heading>
          {data.remaining>0 && report && <a href={publicLink("/store-analysis",lang)}>{t.again} →</a>}</div>
          <div className="audit-chips">{data.reports.map(r=><a className="audit-history" aria-current={store?.slug===r.slug?"page":undefined}
            key={r.id} href={publicLink("/store-analysis",lang,r.id)}>{r.title||r.slug}</a>)}</div></Card>}
      </>}
      <a className="audit-home" href={home}>← {t.home}</a>
    </main>
  </div>;
}
