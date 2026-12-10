import csv, io, json, math, os, re, secrets, sqlite3, threading, time, uuid
from datetime import date
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, Depends, HTTPException, Request, Response, BackgroundTasks
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from .db import db, init, ROOT
from .security import current, permit, digest, password_hash, verify, rate_limit, cipher
from .analytics import period_range, summarize, market_report, stamp, today
from .uzum import run_sync
from .demo import sample
from . import collector, public_market
from . import birla_api

def uid():return str(uuid.uuid4())
def log(c,u,action):c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",(u["tenant_id"],u["email"],action,stamp()))
def records(tenant,kind,store=""):
    with db() as c:
        return [json.loads(r[0]) for r in c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind=? AND (?='' OR store_id=?)",(tenant,kind,store,store))]
def scheduler(stop):
    while not stop.wait(15):
        with db() as c:ids=[r[0] for r in c.execute("SELECT id FROM connections WHERE next_run<? AND state NOT IN ('running','disabled')",(time.time(),))]
        for i in ids:
            if stop.is_set():return
            run_sync(i)

@asynccontextmanager
async def lifespan(app):
    init();cipher()
    with db() as c:
        c.execute("UPDATE jobs SET state='error',message='Server qayta ishga tushdi. Qayta uriniladi.',finished_at=? WHERE state='running'",(stamp(),))
        c.execute("UPDATE connections SET state='error',next_run=0 WHERE state='running'")
    stop=threading.Event()
    if os.getenv("FALAQ_SCHEDULER","1")=="1":threading.Thread(target=scheduler,args=(stop,),daemon=True).start()
    if os.getenv("FALAQ_COLLECTOR","1")!="0":threading.Thread(target=collector.worker,args=(stop,),daemon=True).start()
    yield
    stop.set()
app=FastAPI(title="Falaq Analytics",lifespan=lifespan)
app.include_router(birla_api.router)
from . import competitors_api
app.include_router(competitors_api.router)
from . import birla_insights, birla_catalog, birla_account
app.include_router(birla_insights.router)
app.include_router(birla_catalog.router)
app.include_router(birla_account.router)
from . import birla_store
app.include_router(birla_store.router)
from . import admin_api
app.include_router(admin_api.router)

@app.middleware("http")
async def guards(request,call_next):
    if request.url.path.startswith("/api"):
        if int(request.headers.get("content-length","0"))>3_000_000:return JSONResponse({"detail":"Fayl juda katta."},413)
        if request.method not in ("GET","HEAD","OPTIONS"):
            origin=request.headers.get("origin")
            default="http://127.0.0.1:8877" if os.getenv("FALAQ_ENV")=="production" else "http://127.0.0.1:8877,http://127.0.0.1:5178"
            allowed={o.strip() for o in os.getenv("FALAQ_ORIGIN",default).split(",") if o.strip()}
            if origin and origin not in allowed:return JSONResponse({"detail":"Origin rad etildi."},403)
            if request.headers.get("x-falaq-request")!="1":return JSONResponse({"detail":"So‘rov tasdig‘i yo‘q."},403)
    response=await call_next(request)
    response.headers["X-Content-Type-Options"]="nosniff"
    response.headers["X-Frame-Options"]="DENY"
    response.headers["Referrer-Policy"]="same-origin"
    if request.url.path.startswith("/api"):response.headers["Cache-Control"]="no-store"
    return response

class Auth(BaseModel):
    email:str=Field(min_length=5,max_length=254)
    password:str=Field(min_length=12,max_length=128)
    name:str=Field(default="Admin",min_length=1,max_length=100)
    company:str=Field(default="Mening biznesim",min_length=1,max_length=100)

class Lead(BaseModel):
    contact:str=Field(min_length=3,max_length=100)
    shop:str=Field(default="",max_length=300)
    shops:Literal["","1","2-3","4+"]=""
    platforms:list[str]=Field(default_factory=list,max_length=8)

def email_valid(email):
    email=email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",email):raise HTTPException(422,"Email noto‘g‘ri.")
    return email

def session(response,user,tenant):
    token=secrets.token_urlsafe(32)
    with db() as c:c.execute("INSERT INTO sessions VALUES(?,?,?,?)",(digest(token),user,tenant,time.time()+86400*7))
    response.set_cookie("falaq_session",token,httponly=True,secure=os.getenv("FALAQ_ENV")=="production",samesite="lax",max_age=86400*7,path="/")

@app.post("/api/auth/register")
def register(a:Auth,request:Request,response:Response):
    rate_limit(request.client.host);email=email_valid(a.email);user=uid();tenant=uid()
    try:
        with db() as c:
            c.execute("INSERT INTO users VALUES(?,?,?,?)",(user,email,password_hash(a.password),a.name.strip()))
            c.execute("INSERT INTO tenants VALUES(?,?,?)",(tenant,a.company.strip(),stamp()))
            c.execute("INSERT INTO members VALUES(?,?,'owner')",(tenant,user))
    except sqlite3.IntegrityError:raise HTTPException(409,"Bu email bilan hisob mavjud.")
    session(response,user,tenant);return {"ok":True}

@app.post("/api/leads")
def lead(a:Lead,request:Request):
    """Landing «Подключим вместе» request; the team follows up by phone or Telegram."""
    rate_limit(request.client.host)
    platforms=",".join(p.strip()[:40] for p in a.platforms if p.strip())
    with db() as c:c.execute("INSERT INTO leads VALUES(?,?,?,?,?,?)",(uid(),stamp(),a.contact.strip(),a.shop.strip(),a.shops,platforms))
    return {"ok":True}

@app.post("/api/auth/login")
def login(a:Auth,request:Request,response:Response):
    rate_limit(request.client.host)
    with db() as c:
        user=c.execute("SELECT * FROM users WHERE email=?",(email_valid(a.email),)).fetchone()
        # Always perform password work to reduce account enumeration timing.
        stored=user["password"] if user else password_hash("unknown-account-password")
        valid=verify(a.password,stored)
        if not user or not valid:raise HTTPException(401,"Email yoki parol noto‘g‘ri.")
        tenant=c.execute("SELECT tenant_id FROM members WHERE user_id=? ORDER BY rowid LIMIT 1",(user["id"],)).fetchone()[0]
    session(response,user["id"],tenant);return {"ok":True}

@app.post("/api/auth/logout")
def logout(request:Request,response:Response):
    with db() as c:c.execute("DELETE FROM sessions WHERE token=?",(digest(request.cookies.get("falaq_session","")),))
    response.delete_cookie("falaq_session");return {"ok":True}

@app.get("/api/me")
def me(u=Depends(current)):
    with db() as c:spaces=[dict(r) for r in c.execute("SELECT t.id,t.name,m.role FROM tenants t JOIN members m ON m.tenant_id=t.id WHERE m.user_id=?",(u["user_id"],))]
    return {**u,"workspaces":spaces}

class Workspace(BaseModel):tenant_id:str
@app.post("/api/workspace")
def workspace(a:Workspace,request:Request,u=Depends(current)):
    with db() as c:
        if not c.execute("SELECT 1 FROM members WHERE tenant_id=? AND user_id=?",(a.tenant_id,u["user_id"])).fetchone():raise HTTPException(403,"Ruxsat yo‘q.")
        c.execute("UPDATE sessions SET tenant_id=? WHERE token=?",(a.tenant_id,digest(request.cookies["falaq_session"])))
    return {"ok":True}

@app.get("/api/report")
def report(period="weekly",start:str|None=None,end:str|None=None,store="",u=Depends(current)):
    try:s,e=period_range(period,start,end)
    except ValueError:raise HTTPException(422,"Sana oralig‘i noto‘g‘ri.")
    t=u["tenant_id"]
    with db() as c:
        costs={r["sku"]:r["cost"] for r in c.execute("SELECT * FROM costs WHERE tenant_id=?",(t,))}
        stores=[dict(r) for r in c.execute("SELECT id,name FROM stores WHERE tenant_id=?",(t,))]
        conns=[dict(r) for r in c.execute("SELECT name,state,last_success,error FROM connections WHERE tenant_id=?",(t,))]
    out=summarize(records(t,"order",store),records(t,"expense",store),records(t,"product",store),costs,s.isoformat(),e.isoformat(),period)
    return {**out,"stores":stores,"connections":conns,"demo":False,"available": bool(records(t,"order",store)) or any(c["last_success"] for c in conns), "coverage":"Uzum: oxirgi 90 kun; oldingi import tarixi saqlanadi. CSV: faqat import qilingan satrlar."}

@app.get("/api/demo")
def demo(period="weekly",start:str|None=None,end:str|None=None):
    try:s,e=period_range(period,start,end)
    except ValueError:raise HTTPException(422,"Sana noto‘g‘ri.")
    p,o,x,c,m=sample()
    return {**summarize(o,x,p,c,s.isoformat(),e.isoformat(),period),"stores":[{"id":"demo-1","name":"Namuna do‘kon"}],"connections":[],"demo":True,"available":True,"coverage":"Sun’iy namuna. Haqiqiy do‘kon ma’lumoti emas.","market":market_report(m,s.isoformat(),e.isoformat())}

class Connection(BaseModel):
    name:str=Field(min_length=1,max_length=100)
    api_key:str=Field(min_length=16,max_length=4096)
@app.get("/api/connections")
def connections(u=Depends(current)):
    with db() as c:return [dict(r)|{"progress":json.loads(r["progress"]) if r["progress"] else None} for r in c.execute("SELECT id,name,state,last_success,error,next_run,progress,retry_until FROM connections WHERE tenant_id=?",(u["tenant_id"],))]
@app.post("/api/connections")
def connect(a:Connection,bg:BackgroundTasks,u=Depends(current)):
    permit(u,("owner",));cid=uid()
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,next_run) VALUES(?,?,?,?,?)",(cid,u["tenant_id"],a.name,cipher().encrypt(a.api_key.strip().encode()).decode(),time.time()+7200))
        log(c,u,"uzum.connection.created")
    bg.add_task(run_sync,cid)
    return {"id":cid,"ok":True}
@app.post("/api/connections/{cid}/sync")
def sync(cid:str,bg:BackgroundTasks,u=Depends(current)):
    permit(u)
    with db() as c:
        r=c.execute("SELECT state,retry_until FROM connections WHERE id=? AND tenant_id=?",(cid,u["tenant_id"])).fetchone()
        if not r:raise HTTPException(404,"Ulanish topilmadi.")
        if r["state"]=="running":raise HTTPException(409,"Import davom etmoqda.")
        if r["state"]=="disabled":raise HTTPException(409,"Ulanish o'chirilgan.")
        remaining = math.ceil(r["retry_until"] - time.time())
        if remaining > 0:
            raise HTTPException(429, "Uzum ограничил частоту запросов. Дождитесь автоматической повторной попытки.",
                                headers={"Retry-After": str(remaining)})
        log(c,u,"uzum.sync.requested")
    bg.add_task(run_sync,cid);return {"ok":True}
@app.get("/api/jobs")
def jobs(u=Depends(current)):
    with db() as c:return [dict(r) for r in c.execute("SELECT * FROM jobs WHERE tenant_id=? ORDER BY started_at DESC LIMIT 100",(u["tenant_id"],))]

class Cost(BaseModel):
    sku:str=Field(min_length=1,max_length=300)
    cost:int=Field(ge=0,le=10**12)
@app.post("/api/costs")
def cost(a:Cost,u=Depends(current)):
    permit(u)
    with db() as c:
        c.execute("INSERT OR REPLACE INTO costs VALUES(?,?,?)",(u["tenant_id"],a.sku,a.cost));log(c,u,"cost.updated")
    return {"ok":True}

class Expense(BaseModel):
    day:date
    amount:int=Field(ge=-10**12,le=10**12)
    category:str=Field(min_length=1,max_length=100)
    note:str=Field(default="",max_length=500)
@app.post("/api/expenses")
def expense(a:Expense,u=Depends(current)):
    permit(u);r=a.model_dump(mode="json");r.update(id="manual:"+uid(),store_id="",source="manual")
    with db() as c:
        c.execute("INSERT INTO records VALUES(?,?,?,?,?,?)",(u["tenant_id"],"expense",r["id"],"",r["day"],json.dumps(r)));log(c,u,"expense.created")
    return {"ok":True}

class CSVImport(BaseModel):
    kind:Literal["observations","orders","products"]
    csv_text:str=Field(min_length=1,max_length=2_000_000)
def integer(row,key,nullable=False):
    v=row.get(key,"")
    if nullable and v=="":return None
    try:n=int(v)
    except (ValueError,TypeError):raise ValueError(key+" butun son bo‘lishi kerak")
    if n<0 or n>10**12:raise ValueError(key+" noto‘g‘ri")
    return n

@app.post("/api/import")
def import_csv(a:CSVImport,u=Depends(current)):
    permit(u)
    try:
        source=list(csv.DictReader(io.StringIO(a.csv_text)))
        if not source or len(source)>10000:raise ValueError("1–10000 satr kerak.")
        rows=[]
        for r in source:
            if a.kind=="observations":
                for k in ("product_id","title","store_name","observed_at","source"):
                    if not r.get(k):raise ValueError(k+" kerak")
                from datetime import datetime
                observed=datetime.fromisoformat(r["observed_at"])
                if observed.tzinfo is None:raise ValueError("observed_at vaqt mintaqasini o‘z ichiga olsin")
                r.update(price=integer(r,"price"),weekly_buyers=integer(r,"weekly_buyers",True),stock=integer(r,"stock",True))
                rid=r["product_id"]+":"+r["observed_at"];kind="observation";day=observed.date().isoformat();sid=""
            elif a.kind=="products":
                for k in ("sku","title","store_id"):
                    if not r.get(k):raise ValueError(k+" kerak")
                r.update(price=integer(r,"price"),stock=integer(r,"stock",True),source="csv")
                rid=r["sku"];kind="product";day=today().isoformat();sid=r["store_id"]
            else:
                for k in ("id","sku","title","store_id","order_id","day"):
                    if not r.get(k):raise ValueError(k+" kerak")
                day=date.fromisoformat(r["day"]).isoformat()
                for k in ("ordered","sold","cancelled","returned","price","commission","logistics"):r[k]=integer(r,k)
                if r["sold"]+r["cancelled"]+r["returned"]>r["ordered"]:raise ValueError("Sonlar buyurtmadan oshdi.")
                r["revenue"]=r["sold"]*r["price"];r["source"]="csv";rid="csv:"+r["id"];kind="order";sid=r["store_id"]
            rows.append((u["tenant_id"],kind,rid,sid,day,json.dumps(r)))
    except (ValueError,KeyError,TypeError) as e:raise HTTPException(422,str(e))
    with db() as c:
        c.executemany("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)",rows)
        for row in rows:
            if row[3]:c.execute("INSERT OR IGNORE INTO stores VALUES(?,?,?,?)",(row[3],u["tenant_id"],None,row[3]))
        log(c,u,"csv.import."+a.kind)
    return {"imported":len(rows)}

@app.get("/api/market")
def market(end:str|None=None,u=Depends(current)):
    end=end or today().isoformat()
    with db() as c:watches=[r[0] for r in c.execute("SELECT product_id FROM watches WHERE tenant_id=?",(u["tenant_id"],))]
    return market_report(records(u["tenant_id"],"observation"),"",end,watches)
class Watch(BaseModel):product_id:str=Field(min_length=1,max_length=200);enabled:bool
@app.post("/api/watch")
def watch(a:Watch,u=Depends(current)):
    permit(u)
    with db() as c:
        if a.enabled:c.execute("INSERT OR IGNORE INTO watches VALUES(?,?)",(u["tenant_id"],a.product_id))
        else:c.execute("DELETE FROM watches WHERE tenant_id=? AND product_id=?",(u["tenant_id"],a.product_id))
    return {"ok":True}

# ---- Shared public-market dataset (public Uzum pages only; identical for every business)
def platform_admin(u):
    admins={e.strip().lower() for e in os.getenv("FALAQ_PLATFORM_ADMINS","").split(",") if e.strip()}
    if admins:return u["email"].lower() in admins
    return os.getenv("FALAQ_ENV")!="production" and u["role"]=="owner"
def tenant_watches(tenant):
    with db() as c:return [r[0] for r in c.execute("SELECT product_id FROM watches WHERE tenant_id=?",(tenant,))]

@app.get("/api/public/status")
def public_status(u=Depends(current)):
    return {**public_market.status(),"can_control":platform_admin(u)}
@app.get("/api/public/shops")
def public_shops(q:str="",sort:str="orders",page:int=0,size:int=25,official:bool|None=None,u=Depends(current)):
    out=public_market.shops(q,sort,page,size,official);w=set(tenant_watches(u["tenant_id"]))
    for r in out["rows"]:r["watched"]="shop:"+r["slug"] in w
    return out
@app.get("/api/public/shops/{slug}")
def public_shop(slug:str,u=Depends(current)):
    r=public_market.shop(slug.lower())
    if not r:raise HTTPException(404,"Do‘kon hali kuzatilmagan.")
    r["watched"]="shop:"+r["slug"] in tenant_watches(u["tenant_id"]);return r
@app.get("/api/public/products")
def public_products(q:str="",sort:str="reviews",page:int=0,size:int=25,shop:str="",category:int|None=None,u=Depends(current)):
    out=public_market.products(q,sort,page,size,shop.lower(),category);w=set(tenant_watches(u["tenant_id"]))
    for r in out["rows"]:r["watched"]="product:"+r["id"] in w
    return out
@app.get("/api/public/products/{pid}")
def public_product(pid:str,u=Depends(current)):
    r=public_market.product(pid)
    if not r:raise HTTPException(404,"Mahsulot hali kuzatilmagan.")
    r["watched"]="product:"+r["id"] in tenant_watches(u["tenant_id"]);return r
@app.get("/api/public/categories")
def public_categories(u=Depends(current)):return public_market.categories()
@app.get("/api/public/rising")
def public_rising(u=Depends(current)):return public_market.rising()
@app.get("/api/public/watch")
def public_watch(u=Depends(current)):return public_market.watched(tenant_watches(u["tenant_id"]))

class CollectorAction(BaseModel):action:Literal["start","pause"]
@app.post("/api/public/collector")
def public_collector(a:CollectorAction,u=Depends(current)):
    if not platform_admin(u):raise HTTPException(403,"Faqat platforma administratori.")
    with db() as c:
        collector.set_flag(c,"enabled","1" if a.action=="start" else "0")
        if a.action=="start":collector.set_flag(c,"paused_reason",None);collector.set_flag(c,"hold_until",0);collector.set_flag(c,"schema_streak",0)
        else:collector.set_flag(c,"paused_reason","Qo‘lda to‘xtatildi")
        log(c,u,"public.collector."+a.action)
    return {"ok":True}

class Track(BaseModel):url:str=Field(min_length=10,max_length=500)
@app.post("/api/public/track")
def public_track(a:Track,u=Depends(current)):
    permit(u)
    hit=collector.canonical(a.url)
    if not hit:raise HTTPException(422,"Faqat uzum.uz do‘kon yoki mahsulot havolasi.")
    kind,entity,url=hit
    with db() as c:
        used=c.execute("SELECT COUNT(*) FROM audit WHERE tenant_id=? AND action='public.track' AND at>=?",(u["tenant_id"],today().isoformat())).fetchone()[0]
        if used>=200:raise HTTPException(429,"Bugungi navbat limiti tugadi.")
        collector.enqueue(c,kind,entity,url,priority=1,source="manual",due=time.time())
        c.execute("INSERT OR IGNORE INTO watches VALUES(?,?)",(u["tenant_id"],kind+":"+entity))
        log(c,u,"public.track")
    return {"ok":True,"kind":kind,"id":entity}

@app.get("/api/team")
def team(u=Depends(current)):
    with db() as c:return [dict(r) for r in c.execute("SELECT u.email,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=?",(u["tenant_id"],))]
class Invite(BaseModel):email:str;role:Literal["editor","analyst"]="analyst"
@app.post("/api/invites")
def invite(a:Invite,u=Depends(current)):
    permit(u,("owner",));token=secrets.token_urlsafe(32)
    with db() as c:
        c.execute("INSERT INTO invites VALUES(?,?,?,?,?,0)",(digest(token),u["tenant_id"],email_valid(a.email),a.role,time.time()+86400*3))
        log(c,u,"team.invited")
    return {"token":token,"expires_hours":72}
class Accept(BaseModel):token:str=Field(max_length=200)
@app.post("/api/invites/accept")
def accept(a:Accept,u=Depends(current)):
    with db() as c:
        r=c.execute("SELECT * FROM invites WHERE token=? AND expires>? AND used=0",(digest(a.token),time.time())).fetchone()
        if not r or r["email"]!=u["email"]:raise HTTPException(403,"Taklif yaroqsiz yoki boshqa email uchun.")
        c.execute("INSERT OR IGNORE INTO members VALUES(?,?,?)",(r["tenant_id"],u["user_id"],r["role"]))
        c.execute("UPDATE invites SET used=1 WHERE token=?",(digest(a.token),))
    return {"ok":True}
@app.get("/api/audit")
def audit(u=Depends(current)):
    permit(u,("owner",))
    with db() as c:return [dict(r) for r in c.execute("SELECT actor,action,at FROM audit WHERE tenant_id=? ORDER BY id DESC LIMIT 100",(u["tenant_id"],))]
@app.get("/api/reviews")
def reviews(u=Depends(current)):
    with db() as c:return [dict(r) for r in c.execute("SELECT id,rating,product,text,draft,state FROM reviews WHERE tenant_id=?",(u["tenant_id"],))]
class Review(BaseModel):
    product:str=Field(min_length=1,max_length=300)
    text:str=Field(min_length=1,max_length=3000)
    rating:int=Field(ge=1,le=5)
@app.post("/api/reviews")
def add_review(a:Review,u=Depends(current)):
    permit(u)
    with db() as c:c.execute("INSERT INTO reviews(id,tenant_id,rating,product,text) VALUES(?,?,?,?,?)",(uid(),u["tenant_id"],a.rating,a.product,a.text));log(c,u,"review.manual.created")
    return {"ok":True}
class Draft(BaseModel):draft:str=Field(max_length=3000)
@app.post("/api/reviews/{rid}/draft")
def draft(rid:str,a:Draft,u=Depends(current)):
    permit(u)
    with db() as c:
        result=c.execute("UPDATE reviews SET draft=?,state='draft' WHERE id=? AND tenant_id=?",(a.draft,rid,u["tenant_id"]))
        if not result.rowcount:raise HTTPException(404,"Sharh topilmadi.")
        log(c,u,"review.draft.saved")
    return {"ok":True}
@app.get("/api/health")
def health():return {"status":"ok","service":"falaq-analytics"}
DIST=ROOT/"frontend/dist"
if DIST.exists():
    app.mount("/assets",StaticFiles(directory=DIST/"assets"),name="assets")
    app.mount("/brand",StaticFiles(directory=DIST/"brand"),name="brand")
    if (DIST/"fonts").exists():app.mount("/fonts",StaticFiles(directory=DIST/"fonts"),name="fonts")
    @app.get("/{path:path}")
    def spa(path:str):
        if path.startswith("api/"):raise HTTPException(404,"Not found")
        return FileResponse(DIST/"index.html")
