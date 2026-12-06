from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
import json, math, calendar
TZ=ZoneInfo("Asia/Tashkent")

def today():return datetime.now(TZ).date()
def stamp():return datetime.now(TZ).isoformat()
def period_range(period="weekly",start=None,end=None):
    end=date.fromisoformat(end) if end else today()
    if start:start=date.fromisoformat(start)
    elif period=="daily":start=end
    elif period=="monthly":start=end.replace(day=1)
    else:start=end-timedelta(days=end.weekday())
    if start>end or (end-start).days>365:raise ValueError("Davr 1–366 kun bo‘lishi kerak.")
    return start,end

def growth(now,old):return round((now-old)/old*100,1) if old else None
def summarize(orders,expenses,products,costs,start,end,period="custom"):
    selected=[r for r in orders if start<=r["day"]<=end]
    span=(date.fromisoformat(end)-date.fromisoformat(start)).days+1
    previous_end=date.fromisoformat(start)-timedelta(days=1)
    previous_start=previous_end-timedelta(days=span-1)
    if period=="weekly":
        previous_start=date.fromisoformat(start)-timedelta(days=7)
        previous_end=date.fromisoformat(end)-timedelta(days=7)
    elif period=="monthly":
        previous_start=date.fromisoformat(start).replace(day=1)-timedelta(days=1)
        previous_end=previous_start.replace(day=min(date.fromisoformat(end).day,previous_start.day))
        previous_start=previous_start.replace(day=1)
    previous=[r for r in orders if previous_start.isoformat()<=r["day"]<=previous_end.isoformat()]
    def sums(rows):
        out={"revenue":0,"sold":0,"ordered":0,"cancelled":0,"returned":0,"commission":0,"logistics":0,"cogs":0,"costed":0}
        for r in rows:
            for k in ("revenue","sold","ordered","cancelled","returned","commission","logistics"):out[k]+=r.get(k,0)
            if r["sku"] in costs:out["cogs"]+=costs[r["sku"]]*r["sold"];out["costed"]+=r["sold"]
        out["orders"]=len({(r["store_id"],r["order_id"]) for r in rows})
        return out
    a=sums(selected);p=sums(previous)
    a["expenses"]=sum(r["amount"] for r in expenses if start<=r["day"]<=end)
    a["financial_complete"]=all(r.get("financial_complete",True) for r in selected if r["sold"])
    a["payout"]=a["revenue"]-a["commission"]-a["logistics"] if a["financial_complete"] else None
    a["cost_coverage"]=round(100*a["costed"]/a["sold"],1) if a["sold"] else None
    a["contribution"]=a["payout"]-a["cogs"]-a["expenses"] if a["sold"] and a["costed"]==a["sold"] and a["financial_complete"] else None
    if not a["financial_complete"]:a["commission"]=None;a["logistics"]=None
    a["stock"]=sum(r["stock"] for r in products if r.get("stock") is not None)
    a["stock_unknown"]=sum(r.get("stock") is None for r in products)
    series=[]
    for offset in range(span):
        d=(date.fromisoformat(start)+timedelta(days=offset)).isoformat()
        v=sums([r for r in selected if r["day"]==d])
        series.append({"day":d,**v})
    groups=defaultdict(list)
    for r in selected:groups[r["sku"]].append(r)
    catalog={r["sku"]:r for r in products}
    rows=[]
    for sku in set(catalog)|set(groups):
        prod=catalog.get(sku,{})
        v=sums(groups[sku]);old=sums([r for r in previous if r["sku"]==sku])
        title=prod.get("title") or (groups[sku][0]["title"] if groups[sku] else sku)
        stock=prod.get("stock");pace=v["sold"]/span
        rows.append({"sku":sku,"title":title,"store_id":prod.get("store_id") or groups[sku][0]["store_id"],
          "category":prod.get("category","Kitoblar"),"price":prod.get("price"),"stock":stock,
          "cost":costs.get(sku),"sold":v["sold"],"revenue":v["revenue"],"previous":old["sold"],
          "change":growth(v["sold"],old["sold"]),"cover":round(stock/pace,1) if stock is not None and pace else None,
          "reorder":max(0,math.ceil(pace*30-(stock or 0))) if stock is not None else None,
          "series":[sum(r["sold"] for r in groups[sku] if r["day"]==d["day"]) for d in series]})
    rows.sort(key=lambda r:r["revenue"],reverse=True)
    cumulative=0
    for r in rows:
        share=cumulative/a["revenue"] if a["revenue"] else 1
        r["abc"]="A" if share<.8 else "B" if share<.95 else "C"
        cumulative+=r["revenue"]
    tasks=[]
    for r in rows:
        if r["stock"] is None: tasks.append({"title":r["title"],"sku":r["sku"],"type":"unknown","detail":"Qoldiq ma’lumoti yo‘q — nol deb yozilmaydi."})
        elif r["sold"] and r["cover"]<7: tasks.append({"title":r["title"],"sku":r["sku"],"type":"stock","detail":f'{r["cover"]} kunlik qoldiq. Tavsiya: {r["reorder"]} dona.'})
        if r["sold"] and r["cost"] is None:tasks.append({"title":r["title"],"sku":r["sku"],"type":"cost","detail":"Tannarx yo‘q. Foyda hisoboti to‘liq emas."})
    return {"metrics":a,"previous":p,"changes":{k:growth(a[k],p[k]) for k in ("revenue","sold","orders","returned")},
       "series":series,"products":rows,"orders":selected,"expenses":[r for r in expenses if start<=r["day"]<=end],
       "tasks":tasks,"period":{"start":start,"end":end,"previous_start":previous_start.isoformat(),"previous_end":previous_end.isoformat()},
       "method":"Buyurtma sanasi bo‘yicha. Tushum — qabul qilingan, qaytarilmagan dona × sotuv narxi. Foyda o‘rnida soliqdan oldingi hissa ko‘rsatiladi."}

def market_report(observations,start,end,watches=()):
    # Weekly counters are overlapping windows. Never add them across dates.
    groups=defaultdict(list)
    for r in observations:
        if r["observed_at"][:10]<=end:groups[r["product_id"]].append(r)
    rows=[]
    for pid,items in groups.items():
        items.sort(key=lambda r:r["observed_at"])
        latest=items[-1];price=latest["price"];buyers=latest.get("weekly_buyers")
        rows.append({**latest,"estimate":price*buyers if buyers is not None else None,
                     "watched":pid in watches,"observations":len(items),
                     "history":items,"stale":latest["observed_at"][:10]<end})
    shops=defaultdict(lambda:{"estimate":0,"products":0})
    for r in rows:
        shops[r["store_name"]]["estimate"]+=r["estimate"] or 0;shops[r["store_name"]]["products"]+=1
    return {"products":rows,"shops":[{"name":k,**v} for k,v in shops.items()],
      "method":"Oxirgi kuzatuvdagi haftalik xaridor × joriy narx. Bu 7 kunlik taxmin; kunlik savdo yoki tanlangan davr tushumi emas. Hisoblagichlar kunlar bo‘yicha qo‘shilmaydi.",
      "daily_available":False}
