import json, os, time, uuid, sqlite3, logging
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from collections import defaultdict
import httpx
from .db import db
from . import images, skus
from .security import cipher
from .analytics import stamp, today, TZ
from . import telegram_bot

BASE="https://api-seller.uzum.uz/api/seller-openapi"
class ImportFailure(Exception):pass

RATE_LIMIT_MESSAGE = "Uzum временно ограничил частоту запросов. Синхронизация повторится автоматически после паузы."
DEFAULT_RATE_LIMIT_DELAY = 15 * 60
# Uzum rate-limits each key with a token bucket: X-RateLimit-Replenish-Rate
# tokens per second, X-RateLimit-Burst-Capacity at most (2 and 2 as of Dec 2026).
# Space requests to stay under it. The full 90 days are read once, on a
# connection's first sync (and for a shop that joins it later). After that a
# sync reads only the days since the last success plus an overlap, and once a
# day the last two weeks are re-read for late returns and cancellations.
DEFAULT_RATE = 2.0
RATE_MARGIN = 1.25
BURST_RETRIES = 3
NETWORK_RETRIES = 3
FULL_DAYS = 90
RECENT_DAYS = 14
OVERLAP_DAYS = 2
# /v1/finance/expenses has no total and repeats rows after 2 000 (page 20), so
# it is read in date windows small enough to stay under that.
EXPENSE_WINDOW_DAYS = 10
FULL_EVERY = 24 * 3600  # how often the 14-day re-check runs (column: last_full)
# Between syncs. A quick sync is ~20 requests, so this stays far under the
# daily budget while keeping Telegram order alerts close to real time.
SYNC_EVERY = int(os.getenv("BIRLA_SYNC_MINUTES", "30")) * 60
log = logging.getLogger("uvicorn.error")
LAST_LIMITS = {}

def limit_headers(headers):
    return {k: v for k, v in headers.items() if "ratelimit" in k.lower() or k.lower() == "retry-after"}

def header_rate(headers):
    try: rate = float(headers.get("X-RateLimit-Replenish-Rate"))
    except (TypeError, ValueError): return None
    return rate if 0 < rate < 1000 else None

def pace(client):
    """Wait so this client sends at most the key's replenish rate (with a margin)."""
    now = time.monotonic()
    wait = getattr(client, "_birla_next", 0) - now
    if wait > 0: time.sleep(wait); now += wait
    client._birla_next = now + RATE_MARGIN / getattr(client, "_birla_rate", DEFAULT_RATE)

class RateLimited(ImportFailure):
    def __init__(self, retry_until):
        super().__init__(RATE_LIMIT_MESSAGE)
        self.retry_until = retry_until

def retry_deadline(value, now=None):
    """Honor Retry-After (seconds or HTTP date), without a short-delay cap."""
    now = time.time() if now is None else now
    if value:
        value = value.strip()
        if value.isascii() and value.isdigit():
            try:
                seconds = int(value)
                deadline = now + seconds
                # Keep the deadline representable as a date in the UI/database.
                if deadline <= 253402300799:
                    return max(now + 1, deadline)
            except (ValueError, OverflowError):
                pass
        else:
            try:
                date = parsedate_to_datetime(value)
                if date.tzinfo is None:
                    date = date.replace(tzinfo=timezone.utc)
                return max(now + 1, date.timestamp())
            except (ValueError, TypeError, OverflowError):
                pass
    return now + DEFAULT_RATE_LIMIT_DELAY

def get(client,path,params=None):
    bursts=0
    for attempt in range(4+BURST_RETRIES):
        pace(client)
        try:r=client.get(BASE+path,params=params)
        except httpx.TransportError as e:
            # A dropped connection or a slow answer: retry a few times before failing the sync.
            network=getattr(client,"_birla_network",0)+1;client._birla_network=network
            if network>NETWORK_RETRIES:raise
            log.warning("Uzum %s on %s · retry %s/%s",type(e).__name__,path,network,NETWORK_RETRIES)
            time.sleep(2**network);continue
        client._birla_network=0
        limits=limit_headers(r.headers)
        if limits:LAST_LIMITS.clear();LAST_LIMITS.update(limits)
        rate=header_rate(r.headers)
        if rate:client._birla_rate=rate
        if r.status_code == 429:
            # Server log only: the reason Uzum gave, never the key or the user-facing error.
            log.warning("Uzum 429 on %s · limits=%s · body=%s", path, limits or "none", r.text[:300].replace("\n"," "))
            # A per-second bucket refills in about a second: slow down and retry
            # in place. Only a Retry-After (or repeated refusals) defers the sync.
            if rate and not r.headers.get("Retry-After") and bursts<BURST_RETRIES:
                bursts+=1;client._birla_next=time.monotonic()+RATE_MARGIN*(bursts+1)/rate;continue
            # Return control to the scheduler instead of occupying the worker or
            # sending another request before Uzum's cooldown has ended.
            raise RateLimited(retry_deadline(r.headers.get("Retry-After")))
        if r.status_code in (500,502,503,504):
            if attempt-bursts>=3:raise ImportFailure(f"Uzum HTTP {r.status_code}. Keyinroq qayta uriniladi.")
            try:delay=min(30,max(1,float(r.headers.get("Retry-After",2**attempt))))
            except ValueError:delay=2**attempt
            time.sleep(delay);continue
        if r.status_code in (401,403):raise ImportFailure(f"Uzum HTTP {r.status_code}: kalit va do‘kon ruxsatlarini tekshiring.")
        if r.status_code!=200:raise ImportFailure(f"Uzum HTTP {r.status_code}.")
        try:return r.json()
        except ValueError:raise ImportFailure("Uzum javobi JSON emas.")
    raise ImportFailure("Uzum javobi olinmadi.")

class PageShift(ImportFailure):pass

def pages(client,path,params,key,total_key=None,on_page=None,restarts=2):
    """All pages of a list. If the list shifts while it is read (new orders push rows to the next page,
    so an id repeats), read it again from the first page, up to `restarts` times."""
    for attempt in range(restarts+1):
        try:return _pages(client,path,params,key,total_key,on_page)
        except PageShift:
            if attempt==restarts:raise
            log.warning("Uzum list shifted on %s · reading again from page 0 (%s/%s)",path,attempt+1,restarts)

def _pages(client,path,params,key,total_key=None,on_page=None):
    rows=[];seen=set()
    for page in range(1000):
        body=get(client,path,{**params,"page":page,"size":100})
        if key=="payments":
            if body.get("error") or body.get("errors"):raise ImportFailure("Xarajat javobida xato.")
            items=body.get("payload",{}).get(key)
        else:items=body.get(key)
        if not isinstance(items,list):raise ImportFailure("Kutilmagan javob: oldingi ma’lumot saqlanadi.")
        for item in items:
            ident=str(item.get("id",item.get("productId","")))
            if not ident or ident in seen:
                log.warning("Uzum page check failed on %s page %s · %s id=%s · rows so far %s · total %s",
                            path,page,"repeated" if ident else "missing",ident or "-",len(rows),body.get(total_key) if total_key else "-")
                if ident:raise PageShift("Takror yoki ID’siz sahifa: import to‘xtatildi.")
                raise ImportFailure("Takror yoki ID’siz sahifa: import to‘xtatildi.")
            seen.add(ident)
        rows.extend(items)
        if total_key:
            total=body.get(total_key)
            if type(total)!=int or total<0:raise ImportFailure("Sahifalar soni yo‘q.")
            if on_page:on_page(len(rows),total)
            if len(rows)==total:return rows
            if not items or len(rows)>total:raise ImportFailure("Import to‘liq emas.")
        elif on_page:on_page(len(rows),None)
        if not total_key and len(items)<100:return rows
    raise ImportFailure("Sahifalar limiti oshdi.")

def split_cancel(status,issued,qty,cancelled,returns):
    """(cancelled, returned) units. Uzum also fills amountReturns on CANCELED lines that never reached the buyer:
    those are cancellations. Only units the buyer received (dateIssued set) count as returns."""
    if status=="CANCELED":
        units=max(qty,returns,cancelled)
        return (0,units) if issued else (units,0)
    return cancelled,(returns if issued else 0)

def day(v):
    if isinstance(v,(int,float)):return datetime.fromtimestamp(v/1000,TZ).date().isoformat()
    return datetime.fromisoformat(str(v).replace("Z","+00:00")).astimezone(TZ).date().isoformat()

# Share of one shop's import taken by each step (orders are by far the most pages).
STAGES={"products":(0.0,0.15),"orders":(0.15,0.85),"expenses":(0.85,0.95),"fbs":(0.95,1.0)}
FBS_PAGE=50
FBS_STATUSES=("CREATED","PACKING","PENDING_DELIVERY","DELIVERING","DELIVERED","ACCEPTED_AT_DP",
              "DELIVERED_TO_CUSTOMER_DELIVERY_POINT","COMPLETED","CANCELED","PENDING_CANCELLATION","RETURNED")
# Orders being packed or delivered can be weeks old: FBS is always read at least this far back.
FBS_ACTIVE_DAYS=21

def when(v):
    """Uzum dates arrive as ISO strings, seconds or milliseconds: local ISO time, or None."""
    if v in (None,""):return None
    try:
        if isinstance(v,str) and v.strip().lstrip("-").isdigit():v=int(v)
        if isinstance(v,(int,float)):return datetime.fromtimestamp(v/1000 if v>1e11 else v,TZ).isoformat(timespec="minutes")
        return datetime.fromisoformat(str(v).replace("Z","+00:00")).astimezone(TZ).isoformat(timespec="minutes")
    except (ValueError,OverflowError,OSError):return None

def hour(v):
    t=when(v)
    return int(t[11:13]) if t else None

def group(v):
    """Dimensional group: a plain string or {group,title}."""
    if isinstance(v,dict):return v.get("group") or v.get("title")
    return v or None

def fbs_orders(client,shop_ids,start,end,report=None,shop=0):
    """FBS/DBS orders created in the window, for one or more shops. Uzum answers one status per
    request (without `status` it returns only CREATED), so every status is read; `shopIds` takes
    all shops at once and each order names its shop. Customer name, phone and address are never kept."""
    ids=[str(shop_ids)] if isinstance(shop_ids,(str,int)) else [str(x) for x in shop_ids]
    out=[];seen=set()
    for status in FBS_STATUSES:
      for page in range(400):
        body=get(client,"/v2/fbs/orders",{"shopIds":",".join(ids),"status":status,"dateFrom":int(start.timestamp()),
                 "dateTo":int(end.timestamp())-1,"page":page,"size":FBS_PAGE})
        payload=body.get("payload") if isinstance(body,dict) else None
        items=payload.get("orders") if isinstance(payload,dict) else None
        total=payload.get("totalAmount") if isinstance(payload,dict) else None
        if not isinstance(items,list):raise ImportFailure("FBS javobi noto‘g‘ri.")
        for o in items:
            oid=str(o["id"]) if o.get("id") is not None else ""
            sid=str(o["shopId"]) if o.get("shopId") is not None else (ids[0] if len(ids)==1 else "")
            if not oid or sid not in ids or (sid,oid) in seen:continue
            seen.add((sid,oid))
            created=when(o.get("dateCreated"))
            out.append({"id":"fbs:"+sid+":"+oid,"order_id":oid,"store_id":sid,"day":(created or today().isoformat())[:10],
              "created":created,"status":o.get("status") or status,"scheme":o.get("scheme") or "FBS","price":o.get("price") or 0,
              "accept_until":when(o.get("acceptUntil")),"deliver_until":when(o.get("deliverUntil")),
              "delivered":when(o.get("deliveryDate") or o.get("deliveredToDeliveryPointDate")),"completed":when(o.get("completedDate")),
              "cancelled":when(o.get("dateCancelled")),"returned":when(o.get("returnDate")),"cancel_reason":o.get("cancelReason"),
              "invoice":o.get("invoiceNumber"),
              "items":[{"title":i.get("productTitle") or i.get("title") or i.get("skuTitle") or "—","sku":i.get("skuTitle") or i.get("sellerSkuCode"),
                        "amount":i.get("amount") or 1,"price":i.get("sellerPrice") or i.get("price")} for i in (o.get("orderItems") or []) if isinstance(i,dict)],
              "source":"uzum"})
        if report:report("fbs",shop,len(out),None)
        if not items or (type(total)==int and (page+1)*FBS_PAGE>=total) or len(items)<FBS_PAGE:break
    return out

class Progress:
    """Writes the running import's stage and percent to connections.progress, at most once a second."""
    def __init__(self,connection_id):
        self.cid=connection_id;self.last=0.0;self.shops=1;self.mode="full"
    def __call__(self,stage,shop=0,done=0,total=None,force=False):
        if stage in STAGES:
            lo,hi=STAGES[stage]
            part=min(1.0,done/total) if total else (0.5 if done else 0.0)
            percent=(shop+lo+(hi-lo)*part)/max(1,self.shops)*95
        else:percent={"shops":1,"saving":97}.get(stage,0)
        now=time.monotonic()
        if not force and now-self.last<1:return
        self.last=now
        state={"stage":stage,"shop":shop+1,"shops":self.shops,"done":done,"total":total,"percent":round(percent,1),"mode":self.mode,"at":stamp()}
        with db() as c:c.execute("UPDATE connections SET progress=? WHERE id=?",(json.dumps(state),self.cid))

def collect(secret,report=None,days=FULL_DAYS,known=None):
    """Shops, products and the last `days` of orders, expenses and FBS orders. A shop missing
    from `known` (ids already synced on this connection) gets the full history instead."""
    report=report or (lambda *a,**k:None)
    with httpx.Client(headers={"Authorization":secret,"Accept":"application/json"},timeout=30,follow_redirects=False) as client:
        shops=get(client,"/v1/shops")
        if not isinstance(shops,list):raise ImportFailure("Do‘konlar javobi noto‘g‘ri.")
        if hasattr(report,"shops"):report.shops=max(1,len(shops))
        report("shops",force=True)
        products=[];orders=[];expenses=[];fbs={"rows":[],"shops":[]};windows={}
        for i,shop in enumerate(shops):
            sid=str(shop["id"]);aliases=defaultdict(set);by_product=defaultdict(set);variants=defaultdict(list)
            windows[sid]=span=days if known is None or sid in known else FULL_DAYS
            for p in pages(client,f"/v1/product/shop/{sid}",{"filter":"ALL","sortBy":"ID","order":"ASC"},"productList","totalProductsAmount",
                     on_page=lambda d,t:report("products",i,d,t)):
                for s in p.get("skuList",[]):
                    sku=sid+":"+str(s["skuId"])
                    for alias in [s.get("skuTitle"),s.get("article"),s.get("sellerItemCode")]:
                        if alias:aliases[str(alias)].add(sku)
                    if p.get("productId") is not None:
                        by_product[str(p["productId"])].add(sku);variants[str(p["productId"])].append((sku,str(s.get("skuTitle") or s.get("characteristics") or "")))
                    block=s.get("skuBlockReason") or {}
                    products.append({"sku":sku,"store_id":sid,"title":p.get("title") or s.get("productTitle") or sku,
                      "category":p.get("category") or "Boshqa","price":s.get("price"),"stock":s.get("quantityFbs"),
                      "fbo":s.get("quantityActive"),"barcode":str(s.get("barcode","")),"source":"uzum","observed_at":stamp(),
                      "product_id":p.get("productId"),"variant":s.get("skuTitle") or s.get("characteristics"),"article":s.get("article"),
                      "image":images.thumb(s.get("previewImage") or p.get("previewImg") or p.get("image")),
                      "status":(p.get("status") or {}).get("value") if isinstance(p.get("status"),dict) else p.get("status"),
                      "blocked":bool(s.get("blocked")),"block_reason":s.get("blockingReason") or block.get("title") or block.get("message"),
                      "rank":(s.get("rankInfo") or {}).get("rank"),"sold_total":s.get("quantitySold"),"returned_total":s.get("quantityReturned"),
                      "returned_pct":s.get("returnedPercentage"),"missing":s.get("quantityMissing"),"defected":s.get("quantityDefected"),
                      "pending":s.get("quantityPending"),"dim_group":group(s.get("dimensionalGroup")),"dim_actual":group(s.get("actualDimensionalGroup")),
                      "dim_paid":group(s.get("paidStorageDimensionalGroup")),"paid_storage":bool(s.get("pstorage")),
                      "paid_price":s.get("paidStoragePriceItem"),"paid_amount":s.get("paidStorageAmount"),
                      "purchase_price":s.get("purchasePrice"),"commission":s.get("commission") if s.get("commission") is not None else p.get("commission"),
                      "avg_sales":s.get("avgdsales")})
            start=datetime.combine(today()-timedelta(days=span-1),datetime.min.time(),TZ)
            end=datetime.combine(today()+timedelta(days=1),datetime.min.time(),TZ)
            params={"shopIds":sid,"dateFrom":int(start.timestamp()*1000),"dateTo":int(end.timestamp()*1000)-1}
            for r in pages(client,"/v1/finance/orders",{**params,"group":"false"},"orderItems","totalElements",
                     on_page=lambda d,t:report("orders",i,d,t)):
                if str(r.get("shopId"))!=sid:raise ImportFailure("Javobdagi do‘kon ID mos emas.")
                qty=int(r["amount"]);cancel,returned=split_cancel(r.get("status"),bool(r.get("dateIssued")),qty,
                    int(r.get("cancelled") or 0),int(r.get("amountReturns") or 0))
                qty=max(qty,cancel+returned)  # CANCELED lines arrive with amount 0: the order still happened
                sold=max(0,qty-cancel-returned) if r.get("dateIssued") else 0
                candidates=aliases.get(str(r.get("sellerSkuCode") or r.get("skuTitle","")),set())
                if len(candidates)!=1:candidates=by_product.get(str(r.get("productId")),set())  # one-SKU product: safe match
                if len(candidates)!=1:  # several variants: the order code ends with the variant ("FALAQ1-X-Fotiman" -> "Fotiman")
                    hit=skus.variant_of(r.get("sellerSkuCode") or r.get("skuTitle",""),variants.get(str(r.get("productId")),[]))
                    candidates={hit} if hit else candidates
                sku=next(iter(candidates)) if len(candidates)==1 else sid+":unmapped:"+str(r.get("productId"))+":"+str(r.get("skuTitle",""))
                price=r.get("sellPrice",r.get("sellerPrice"))
                if sold and price is None:raise ImportFailure("Sotilgan mahsulot narxi yo‘q.")
                orders.append({"id":sid+":"+str(r["id"]),"order_id":str(r["orderId"]),"sku":sku,"title":r.get("productTitle") or r.get("skuTitle") or sku,
                 "store_id":sid,"day":day(r["date"]),"hour":hour(r["date"]),"return_cause":r.get("returnCause") or None,"issued":day(r["dateIssued"]) if r.get("dateIssued") else None,"ordered":qty,"sold":sold,"cancelled":cancel,"returned":returned,
                 "price":price or 0,"revenue":sold*(price or 0),"commission":r.get("commission") or 0,
                 "logistics":r.get("logisticDeliveryFee") or 0,"status":r.get("status","UNKNOWN"),
                 "financial_complete":r.get("commission") is not None and r.get("logisticDeliveryFee") is not None,
                 "source":"uzum","sku_mapped":len(candidates)==1})
            got=set();cursor=start
            while cursor<end:
              upto=min(end,cursor+timedelta(days=EXPENSE_WINDOW_DAYS))
              window={"shopIds":sid,"dateFrom":int(cursor.timestamp()*1000),"dateTo":int(upto.timestamp()*1000)-1}
              cursor=upto
              for r in pages(client,"/v1/finance/expenses",window,"payments",on_page=lambda d,t:report("expenses",i,len(got)+d,None)):
                if str(r.get("id")) in got:continue
                got.add(str(r.get("id")))
                if str(r.get("shopId"))!=sid:raise ImportFailure("Xarajat do‘koni mos emas.")
                if r.get("status") not in ("CONFIRMED","REFUNDED"):continue
                amount=abs(int(r["paymentPrice"]))
                if r.get("type")=="INCOME" or r["status"]=="REFUNDED":amount=-amount
                expenses.append({"id":"uzum:"+sid+":"+str(r["id"]),"store_id":sid,"day":day(r.get("dateService") or r["dateCreated"]),
                 "amount":amount,"category":r.get("source") or "Uzum","note":r.get("name",""),"source":"uzum"})
        if shops:
            ids=[str(x["id"]) for x in shops];span=max(FBS_ACTIVE_DAYS,*windows.values())
            since=datetime.combine(today()-timedelta(days=span-1),datetime.min.time(),TZ)
            until=datetime.combine(today()+timedelta(days=1),datetime.min.time(),TZ)
            try:fbs["rows"]=fbs_orders(client,ids,since,until,report,len(shops)-1);fbs["shops"]=ids;fbs["days"]=span
            except RateLimited:raise
            except ImportFailure as e:log.warning("Uzum FBS orders skipped: %s",e)
        if LAST_LIMITS:log.info("Uzum sync finished · %s days · limits=%s",days,dict(LAST_LIMITS))
        return shops,products,orders,expenses,fbs,windows

def sync_window(conn,now=None):
    """(mode, days) for the next sync of a connection row."""
    now=time.time() if now is None else now
    if not conn["last_success"]:return "full",FULL_DAYS
    if now-(conn["last_full"] or 0)>=FULL_EVERY:return "recheck",RECENT_DAYS
    try:last=datetime.fromisoformat(conn["last_success"]).astimezone(TZ).date()
    except ValueError:return "recheck",RECENT_DAYS
    return "quick",max(OVERLAP_DAYS,min(FULL_DAYS,(today()-last).days+OVERLAP_DAYS))

def dim_changes(c,tenant,store_ids,products):
    """Record dimensional-group changes against the previous sync (first sight is not a change)."""
    if not store_ids:return
    marks=",".join("?"*len(store_ids))
    old={}
    for (payload,) in c.execute(f"SELECT payload FROM records WHERE tenant_id=? AND kind='product' AND store_id IN ({marks})",(tenant,*store_ids)):
        p=json.loads(payload);old[p.get("sku")]=p
    for p in products:
        before=old.get(p["sku"])
        if not before:continue
        for field in ("dim_group","dim_actual","dim_paid"):
            if field in before and before.get(field) and p.get(field) and before.get(field)!=p.get(field):
                c.execute("INSERT INTO birla_dim_history(tenant_id,sku,title,field,before,after,at) VALUES(?,?,?,?,?,?,?)",
                          (tenant,p["sku"],p.get("title"),field,before.get(field),p.get(field),stamp()))

def run_sync(connection_id):
    jid=str(uuid.uuid4())
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        conn=c.execute("SELECT * FROM connections WHERE id=?",(connection_id,)).fetchone()
        if not conn:return
        if conn["state"] in ("running", "disabled") or conn["retry_until"] > time.time():return
        try:c.execute("INSERT INTO jobs VALUES(?,?,?,'running',?,NULL,NULL)",(jid,conn["tenant_id"],connection_id,stamp()))
        except sqlite3.IntegrityError:return
        c.execute("UPDATE connections SET state='running',error=NULL,progress=NULL,next_run=? WHERE id=?",(time.time()+SYNC_EVERY,connection_id))
    tenant=conn["tenant_id"];was_failing=conn["state"]=="error"
    try:
        report=Progress(connection_id)
        mode,days=sync_window(conn)
        report.mode=mode
        with db() as c:known={r[0] for r in c.execute("SELECT id FROM stores WHERE tenant_id=? AND connection_id=?",(conn["tenant_id"],connection_id))}
        result=collect(cipher().decrypt(conn["secret"].encode()).decode(),report,days,known=known if mode!="full" else None)
        shops,products,orders,expenses=result[:4]
        fbs=result[4] if len(result)>4 else {"rows":[],"shops":[]}
        windows=result[5] if len(result)>5 else {}
        report("saving",len(shops)-1,len(orders),len(orders),force=True)
        with db() as c:
            before=telegram_bot.snapshot(c,tenant)
            for shop in shops:
                sid=str(shop["id"])
                existing=c.execute("SELECT connection_id FROM stores WHERE tenant_id=? AND id=?",(tenant,sid)).fetchone()
                if existing and existing[0] is not None and existing[0]!=connection_id:raise ImportFailure("Bu do‘kon boshqa ulanishda mavjud.")
                c.execute("INSERT OR REPLACE INTO stores VALUES(?,?,?,?)",(sid,tenant,connection_id,shop["name"]))
            oldids=[r[0] for r in c.execute("SELECT id FROM stores WHERE tenant_id=? AND connection_id=?",(tenant,connection_id))]
            dim_changes(c,tenant,oldids,products)
            for sid in oldids:
                since=(today()-timedelta(days=windows.get(sid,days)-1)).isoformat()
                c.execute("DELETE FROM records WHERE tenant_id=? AND kind='product' AND store_id=?",(tenant,sid))
                c.execute("DELETE FROM records WHERE tenant_id=? AND kind='order' AND store_id=? AND day>=?",(tenant,sid,since))
                c.execute("DELETE FROM records WHERE tenant_id=? AND kind='expense' AND store_id=? AND id LIKE 'uzum:%' AND day>=?",(tenant,sid,since))
                if sid in fbs["shops"]:
                    fbs_since=(today()-timedelta(days=fbs.get("days",windows.get(sid,days))-1)).isoformat()
                    c.execute("DELETE FROM records WHERE tenant_id=? AND kind='fbs' AND store_id=? AND day>=?",(tenant,sid,fbs_since))
            for kind,items in [("product",products),("order",orders),("expense",expenses),("fbs",fbs["rows"])]:
                for row in items:
                    rid=row.get("id",row.get("sku"))
                    c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)",(tenant,kind,rid,row["store_id"],row.get("day",today().isoformat()),json.dumps(row)))
            c.execute("UPDATE connections SET state='ready',last_success=?,error=NULL,progress=NULL,retry_until=0 WHERE id=?",(stamp(),connection_id))
            if mode!="quick":c.execute("UPDATE connections SET last_full=? WHERE id=?",(time.time(),connection_id))
            c.execute("UPDATE jobs SET state='done',finished_at=?,message=? WHERE id=?",(stamp(),f"{len(products)} SKU · {len(orders)} buyurtma satri · {days} kun",jid))
        # A shop's first import is history, not new orders: keep it out of the Telegram alerts.
        fresh=[o for o in orders if mode=="full" or o.get("store_id") in known]
        telegram_bot.run_safely(telegram_bot.sync_alerts,tenant,before,fresh)
        telegram_bot.run_safely(telegram_bot.sync_state,tenant,False,was_failing=was_failing)
        from . import birla_forecast
        try:
            birla_forecast.capture_forecasts(tenant)
        except Exception:
            log.exception("Forecast history capture failed after sync")
        birla_forecast.prepare_soon(tenant)  # fresh data: have ChatGPT advice ready before the page is opened
    except RateLimited as e:
        with db() as c:
            c.execute("UPDATE connections SET state='waiting',error=?,progress=NULL,retry_until=?,next_run=? WHERE id=?",
                      (str(e),e.retry_until,e.retry_until,connection_id))
            c.execute("UPDATE jobs SET state='waiting',finished_at=?,message=? WHERE id=?",(stamp(),str(e),jid))
    except Exception as e:
        message=str(e) if isinstance(e,ImportFailure) else "Import bajarilmadi. Oldingi ma’lumot saqlandi."
        log.exception("Uzum sync failed · %s",type(e).__name__)
        with db() as c:
            c.execute("UPDATE connections SET state='error',error=?,progress=NULL WHERE id=?",(message,connection_id))
            c.execute("UPDATE jobs SET state='error',finished_at=?,message=? WHERE id=?",(stamp(),message,jid))
        telegram_bot.run_safely(telegram_bot.sync_state,tenant,True,message,was_failing)
