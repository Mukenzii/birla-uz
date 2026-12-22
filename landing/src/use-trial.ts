import { useEffect, useRef, useState } from "react";
import type { Lang } from "./i18n";

type Shop = {slug:string; title:string};
type Mix = {sample:number; empty:number; total:number; top:number};
type StoreDetail = {
  registered:string|null; change:{since:string;delta:number}|null;
  range:[number,number]|null; middle:[number,number]|null;
  discounted:number; comparable:number; median_discount:number|null;
  fbo:number; known_shipping:number;
  leaders:{id:string;title:string;reviews:number;min_price:number|null;rating:number|null}[];
};
export type Store = Shop & {detail?:StoreDetail; mix?:Mix; observed_at:string; rating:number|null; reviews:number|null; orders:number|null; price:number|null; total_products:number|null; listed:number};
export type Report = {
  store: Store; rivals: Store[]; estimated_30d:number|null; price_gap_pct:number|null;
  discounted:number; priced:number; no_reviews:number; reviewed_sample:number; review_change:{delta:number;since:string}|null;
  matches?:{count:number; lower:number; higher:number; examples:{
    id:string; title:string; price:number; reviews:number|null; peer:string; peer_id:string;
    peer_price:number; peer_reviews:number|null; difference:number;
  }[]};
  unreviewed?:{id:string;title:string}[];
  products:{id:string; title:string; reviews:number|null; min_price:number|null; rating:number|null}[];
};
type Trial = {
  remaining:number; reports:(Shop & {id:string})[]; report?: Report;
  plan?: Record<Lang,string[]>; pending?:boolean;
};
type ErrorCode = "busy"|"invalid"|"unavailable"|"empty"|"exhausted"|"missing"|"cookies";

export function publicLink(path:string, lang:Lang, report?:string) {
  const url = new URL(path, location.origin);
  url.searchParams.set("lang",lang);
  const ref = new URLSearchParams(location.search).get("ref");
  if (ref) url.searchParams.set("ref",ref);
  if (report) url.searchParams.set("report",report);
  return url.href;
}

async function request(path:string, body?:object) {
  const response = await fetch("/api/store-trial"+path, body ? {
    method:"POST", headers:{"X-Birla-Request":"1","Content-Type":"application/json"}, body:JSON.stringify(body),
  } : {});
  const data = await response.json();
  if (!response.ok) {
    if (["exhausted","cookies","missing"].includes(data.detail)) throw data.detail;
    throw ({404:"empty", 422:"invalid", 429:"busy"} as Record<number,string>)[response.status] || "unavailable";
  }
  return data;
}

const onReport = () => location.pathname.replace(/\/$/,"") === "/store-analysis";
const reportId = () => new URLSearchParams(location.search).get("report") || "";

export function useTrial(lang:Lang) {
  const [active,setActive] = useState(onReport);
  const [data,setData] = useState<Trial>();
  const [loading,setLoading] = useState(active);
  const [error,setError] = useState<ErrorCode>();
  const [choices,setChoices] = useState<Shop[]>([]);
  const [retryFailed,setRetryFailed] = useState(false);
  const seq = useRef(0);
  const init = useRef<Promise<Trial> | null>(null);
  const language = useRef(lang);
  language.current = lang;
  const read = (id:string):Promise<Trial> => request(id ? "?report="+encodeURIComponent(id) : "");

  useEffect(() => {
    const n = ++seq.current;

    init.current = read(active ? reportId() : "");
    init.current.then(result => {
      if (seq.current === n) { setData(result); setLoading(false); }
    }).catch(async e => {
      if (seq.current !== n) return;
      init.current = null;
      if (active) {
        setError(e === "missing" ? "missing" : "unavailable");
        setLoading(false);
        if (e === "missing") setData(await read("").catch(() => undefined));
      }
    });
  }, []);

  useEffect(() => {
    const back = () => { if (active !== onReport()) location.reload(); };
    window.addEventListener("popstate",back);
    return () => window.removeEventListener("popstate",back);
  },[active]);

  useEffect(() => {
    if (!data?.pending) return;
    const n = seq.current;
    const timer = window.setTimeout(async () => {
      try {
        const next = await read(reportId());
        if (seq.current === n) setData(next);
      } catch {
        if (seq.current === n) setData({...data,pending:false});
      }
    },2000);
    return () => window.clearTimeout(timer);
  },[data]);

  async function search(shop:string) {
    if (loading) return;
    const n = ++seq.current;
    if (!active) {
      history.pushState(null,"",publicLink("/store-analysis",lang));
      setActive(true);
    } else history.replaceState(null,"",publicLink("/store-analysis",lang));
    window.scrollTo({top:0,behavior:"instant"});
    setLoading(true); setError(undefined); setChoices([]); setRetryFailed(false);
    try {
      const state = await (init.current ?? read(""));
      if (!data) setData(state);
      const result = await request("",{shop});
      if (result.choices) setChoices(result.choices);
      else {
        history.replaceState(null,"",publicLink("/store-analysis",language.current,result.id));
        setData(await read(result.id));
      }
    } catch (e) {
      init.current = null;
      setError(typeof e === "string" ? e as ErrorCode : "unavailable");
      const next = await read("").catch(() => undefined);
      if (next) setData(next);
    } finally { if (seq.current === n) setLoading(false); }
  }

  async function retry() {
    if (!data || data.pending) return;
    setRetryFailed(false);
    setData({...data,pending:true});
    try { await request("/"+encodeURIComponent(reportId())+"/plan",{}); }
    catch { setRetryFailed(true); setData({...data,pending:false}); }
  }
  return {active,data,loading,error,choices,search,retry,retryFailed};
}

export type TrialState = ReturnType<typeof useTrial>;
