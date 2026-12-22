import { useEffect, useState, type ReactNode } from "react";
import { Badge, Button, Card, Heading, NumberValue, Text } from "../../frontend/src/finance/ui/surface";
import "../../frontend/src/finance/ui/components.css";
import "../../frontend/src/finance/ui/layout.css";
import "../../frontend/src/finance/ui/skeleton.css";
import { profileCopy } from "./profile-copy";
import { sellerCopy } from "./seller-copy";
import { trialCopy } from "./trial-copy";
import { publicLink, type Report, type Store, type TrialState } from "./use-trial";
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

const itemLink = (id:string, lang:Lang) => "https://uzum.uz/"+(lang==="ru"?"ru":"uz")+"/product/item-"+encodeURIComponent(id);
type DetailProps = {lang:Lang; report:Report; num:(n:number|null)=>string; money:(n:number|null)=>string};

function PriceChecks({report:r,lang,num,money}:DetailProps) {
  const [open,setOpen] = useState(false);
  const t = sellerCopy[lang], copy = trialCopy[lang], m = r.matches;
  if (!m?.count) return null;
  const first = m.examples[0];
  const counts = [[t.lower,m.lower],[t.equal,m.count-m.lower-m.higher],[t.higher,m.higher]] as const;
  return <Card className="audit-block audit-matches">
    <div className="audit-between"><Heading>{t.pairs}</Heading><Badge tone="info">{t.pairCount} · {num(m.count)}</Badge></div>
    <div className="audit-breakdown">
      {counts.map(([label,n])=><div key={label}><b>{num(n)}</b> {label}</div>)}
    </div>
    <div className="audit-list">
      <div className="audit-row audit-labels" aria-hidden="true">
        <span>{copy.product}</span><span>{t.prices}</span><span>{t.theirs}</span><span>{t.gap}</span>
      </div>
      {m.examples.slice(0,open?m.examples.length:3).map(p=>{
        const peer = r.rivals.find(x=>x.slug===p.peer);
        return <article key={p.id+"-"+p.peer} className="audit-row">
          <div className="audit-name"><a target="_blank" rel="noreferrer" href={itemLink(p.id,lang)}>{p.title} ↗</a>
            <a className="audit-peer" target="_blank" rel="noreferrer" href={itemLink(p.peer_id,lang)}>{peer?.title || p.peer} ↗</a>
          </div>
          <div><span className="audit-caption">{t.prices}</span>{money(p.price)}
            <Text tone="muted" size="caption">{copy.reviews} · {num(p.reviews)}</Text></div>
          <div><span className="audit-caption">{t.theirs}</span>{money(p.peer_price)}
            <Text tone="muted" size="caption">{copy.reviews} · {num(p.peer_reviews)}</Text>
            {peer && <Text tone="muted" size="caption">{displayDate(peer.observed_at,lang)}</Text>}</div>
          <div><span className="audit-caption">{t.gap}</span><b>{p.difference<0?"−":p.difference>0?"+":""}{money(Math.abs(p.difference))}</b></div>
        </article>;
      })}
    </div>
    {m.examples.length>3 && <Button size="sm" variant="secondary" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?t.less:t.more+" · "+num(m.examples.length-3)}</Button>}
    <Text tone="muted" size="label">{t.check}</Text>
    <div className="audit-tip"><Text><strong>{first.title}</strong> · {first.difference<0?t.under:first.difference>0?t.over:t.level}</Text>
      <a href="#test-plan">{t.jump} →</a></div>
  </Card>;
}

function ReviewInsights({report:r,lang,num}:DetailProps) {
  const [open,setOpen] = useState(false);
  const t = sellerCopy[lang], mix = r.store.mix;
  if (!mix?.sample) return null;
  const share = mix.sample > 3 && mix.total && r.products.filter(p=>p.reviews).length >= 3;
  function benchmark(metric:"top"|"empty") {
    const values = r.rivals.flatMap(peer=>{
      const m = peer.mix;
      if (!m || !m.sample) return [];
      if (metric==="empty") return [m.empty/m.sample];
      return m.sample>3 && m.total ? [m.top/m.total] : [];
    }).sort((a,b)=>a-b);
    if (!values.length) return null;
    const mid = Math.floor(values.length/2);
    const median = (values[mid]+values[Math.floor((values.length-1)/2)])/2;
    return <Text size="label" tone="muted">{t.peer} · {num(Math.round(median*1000)/10)}%</Text>;
  }
  function metric(label:string,n:number,d:number,kind:"empty"|"top",tip:string) {
    return <article>
      <Heading level={3}>{label}</Heading>
      <div className="audit-between"><NumberValue>{num(Math.round(1000*n/d)/10)}%</NumberValue><Text tone="muted">{num(n)} / {num(d)}</Text></div>
      <div className="audit-track" aria-hidden="true"><i style={{width:(100*n/d)+"%"}}/></div>
      {benchmark(kind)}
      <Text>{tip}</Text>
    </article>;
  }
  return <Card className="audit-block">
    <Heading>{t.mix}</Heading>
    <div className="audit-insights">
      {!!share && metric(t.share,mix.top,mix.total,"top",t.protect)}
      {metric(t.coverage,mix.empty,mix.sample,"empty",mix.empty?t.improve:t.complete)}
    </div>
    {!!r.unreviewed?.length && <>
      <Button size="sm" variant="secondary" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?t.less:t.list+" · "+num(r.unreviewed.length)}</Button>
      {open && <div className="audit-empty-items">{r.unreviewed.map(p=><a href={itemLink(p.id,lang)} key={p.id} target="_blank" rel="noreferrer">{p.title || p.id} ↗</a>)}</div>}
    </>}
    <Text size="label" tone="muted">{t.sample}</Text>
  </Card>;
}

type ProfileStore = Store & {detail:NonNullable<Store["detail"]>};

function StoreProfiles({report,lang,num,money}:DetailProps) {
  const [selected,setSelected] = useState("");
  const rivals = report.rivals.filter((s):s is ProfileStore=>!!s.detail);
  const peer = rivals.find(s=>s.slug===selected) ?? rivals[0];
  const own = report.store;
  if (!own.detail) return null;
  const stores:ProfileStore[] = [{...own,detail:own.detail}];
  if (peer) stores.push(peer);
  const t = profileCopy[lang], copy = trialCopy[lang];
  const percent = (n:number)=>num(Math.round(n*10)/10)+"%";
  const share = (n:number,d:number)=>d ? <>{percent(n/d*100)} <small>({num(n)} / {num(d)})</small></> : null;
  const interval = (range:[number,number]|null)=>range && (range[0]===range[1] ? money(range[0]) : num(range[0])+" – "+money(range[1]));
  const rows:[string,(s:ProfileStore)=>ReactNode][] = [
    [t.observed,s=>displayDate(s.observed_at,lang)],
    [t.registered,s=>s.detail.registered && displayDate(s.detail.registered,lang)],
    [copy.scanned,s=>num(s.listed)+" / "+num(s.total_products)],
    [t.range,s=>interval(s.detail.range)],
    [t.middle,s=>interval(s.detail.middle)],
    [copy.price,s=>money(s.price)],
    [t.deals,s=>share(s.detail.discounted,s.detail.comparable)],
    [t.discount,s=>s.detail.median_discount!=null ? percent(s.detail.median_discount) : null],
    [t.warehouse,s=>share(s.detail.fbo,s.detail.known_shipping)],
    [copy.unrated,s=>s.mix && share(s.mix.empty,s.mix.sample)],
    [t.change,s=>{
      const c = s.detail.change;
      if (!c) return null;
      const date = displayDate(c.since,lang);
      return <>{c.delta>0?"+":""}{num(c.delta)} <small>{lang==="uz"?date+copy.since:copy.since+" "+date}</small></>;
    }],
    [copy.orders,s=>s.orders==null?null:num(s.orders)],
  ];
  const gap = own.price && peer?.price ? (own.price-peer.price)*100/peer.price : null;
  const shipping = (s:ProfileStore)=>s.detail.fbo/s.detail.known_shipping;
  const empty = (s:ProfileStore)=>s.mix && s.mix.sample ? s.mix.empty/s.mix.sample : NaN;
  const tip = peer && (shipping(peer)>shipping(stores[0])+.1 ? t.shipping :
    empty(peer)+.05<empty(stores[0]) ? t.reviews :
    gap && gap>0 ? t.expensive : gap && gap<0 ? t.cheap : t.same);
  const name = (store:Store)=>store.title || store.slug;
  return <Card className="audit-block audit-profile">
    <div className="audit-between"><Heading>{peer?t.title:name(own)}</Heading>
      {rivals.length>1 && <Text size="label" tone="muted">{t.free}</Text>}</div>
    {rivals.length>1 && <div className="audit-chips" role="group" aria-label={t.select}>
      {rivals.map(s=><Button key={s.slug} size="sm" variant={s===peer?"primary":"secondary"} aria-pressed={s===peer}
        onClick={()=>setSelected(s.slug)}>{name(s)}</Button>)}
    </div>}
    {peer && <div className="audit-tip" aria-live="polite"><Text>
      <strong>{name(peer)} · </strong>{gap!=null && Math.abs(gap)>=.05 && (gap>0?t.above:t.below).replace("{gap}",percent(Math.abs(gap)))+" "}{tip}
    </Text></div>}
    <div className="audit-profile-data" data-solo={!peer}>
      <div className="audit-profile-line audit-profile-names"><span>{copy.store}</span>
        {stores.map(s=><a key={s.slug} target="_blank" rel="noreferrer" href={shopLink(s.slug,lang)}>{name(s)} ↗</a>)}
      </div>
      {rows.map(([label,read])=>{
        const values = stores.map(read);
        if (values.every(v=>v==null)) return null;
        return <div className="audit-profile-line" key={label}>
          <span>{label}</span>
          {values.map((value,i)=><div key={stores[i].slug}><span className="audit-profile-label">{name(stores[i])} · </span>{value ?? "—"}</div>)}
        </div>;
      })}
    </div>
    <Text tone="muted" size="label">{t.note}</Text>
    <Heading level={3}>{t.leaders}</Heading>
    <div className="audit-leaders">
      {stores.map(s=><article key={s.slug}>
        <Heading level={3}>{name(s)}</Heading>
        {!s.detail.leaders.length && <Text tone="muted" size="label">{t.noReviews}</Text>}
        {s.detail.leaders.map(p=><div key={p.id}>
          <a target="_blank" rel="noreferrer" href={itemLink(p.id,lang)}>{p.title || p.id} ↗</a>
          <Text size="label" tone="muted">{money(p.min_price)} · {copy.rating} {num(p.rating||null)} · {copy.reviews} {num(p.reviews)}</Text>
        </div>)}
      </article>)}
    </div>
  </Card>;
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
    <PriceChecks lang={lang} report={r} num={num} money={money}/>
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
              {!i && <Badge tone="info">{t.you}</Badge>}
              <Text as="span" size="caption" tone="muted" className="audit-observed">{t.scanned} · {num(row.listed)} · {displayDate(row.observed_at,lang)}</Text></div>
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
    <StoreProfiles lang={lang} report={r} num={num} money={money}/>
    <ReviewInsights lang={lang} report={r} num={num} money={money}/>
    <Card className="audit-block">
      <Heading>{t.focus}</Heading>
      {r.products.length ? <>
        <div className="audit-chips">{!!r.reviewed_sample && <Badge>{t.unrated} · {num(r.no_reviews)} / {num(r.reviewed_sample)}</Badge>}
          {!!r.priced && <Badge>{t.discount} · {num(r.discounted)} / {num(r.priced)}</Badge>}
        </div>
        <div className="audit-list audit-products">
          <div className="audit-row audit-labels" aria-hidden="true"><span>{t.product}</span><span>{t.listedPrice}</span><span>{t.rating}</span><span>{t.reviews}</span></div>
          {r.products.map(p=><article key={p.id} className="audit-row">
            <div className="audit-name"><a target="_blank" rel="noreferrer" href={itemLink(p.id,lang)}>{p.title || p.id} ↗</a></div>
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
  const detail = sellerCopy[lang], pair = report.matches?.examples[0];
  const peer = pair ? report.rivals.find(x=>x.slug===pair.peer) : report.rivals[0];
  const target = pair ?? report.products.find(p=>p.reviews===0) ?? weakest ?? report.products[0];
  const steps = data.plan?.[lang] ?? (pair && peer ? [
    detail.record,detail.test.replace("{store}",()=>peer.title||peer.slug),detail.measure,
  ] : [
    report.no_reviews ? t.photo : weakest?.title ? t.quality.replace("{item}",()=>weakest.title) : t.basic,
    peer ? t.peer.replace("{store}",()=>peer.title||peer.slug) : t.solo, t.measure,
  ]);
  return <Card className="audit-block" id="test-plan" tabIndex={-1}>
    <div className="audit-between"><Heading>{t.plan}</Heading>{!data.plan && <Badge tone="info">{t.fallback}</Badge>}</div>
    {target && report.matches && <div className="audit-target">
      <Text tone="muted" size="label">{detail.target}</Text>
      <a href={itemLink(target.id,lang)} target="_blank" rel="noreferrer">{target.title || target.id} ↗</a>
      {pair && peer && <a href={itemLink(pair.peer_id,lang)} target="_blank" rel="noreferrer">{detail.compare} · {peer.title || peer.slug} ↗</a>}
    </div>}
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
        {report && !report.store.detail && <Button variant="secondary" onClick={()=>trial.search(shopLink(report.store.slug,lang))}>{sellerCopy[lang].upgrade}</Button>}
        {report && <><Figures lang={lang} report={report}/><Plan lang={lang} trial={trial}/></>}
        {data?.remaining===0 && <Card><Text>{t.exhausted}</Text></Card>}
        {(report || data?.remaining===0) && <section className="audit-cta audit-between">
          <div><Heading>{report?.matches?.count?sellerCopy[lang].cta:t.cta}</Heading><Text>{sellerCopy[lang].detail}</Text></div>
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
