import json, time, uuid, sqlite3
from datetime import datetime, timedelta
from collections import defaultdict
import httpx
from .db import db
from .security import cipher
from .analytics import stamp, today, TZ

BASE="https://api-seller.uzum.uz/api/seller-openapi"
class ImportFailure(Exception):pass

def get(client,path,params=None):
    for attempt in range(4):
        r=client.get(BASE+path,params=params)
        if r.status_code in (429,500,502,503,504):
            if attempt==3:raise ImportFailure(f"Uzum HTTP {r.status_code}. Keyinroq qayta uriniladi.")
            try:delay=min(30,max(1,float(r.headers.get("Retry-After",2**attempt))))
            except ValueError:delay=2**attempt
            time.sleep(delay);continue
        if r.status_code in (401,403):raise ImportFailure(f"Uzum HTTP {r.status_code}: kalit va do‘kon ruxsatlarini tekshiring.")
        if r.status_code!=200:raise ImportFailure(f"Uzum HTTP {r.status_code}.")
        try:return r.json()
        except ValueError:raise ImportFailure("Uzum javobi JSON emas.")
    raise ImportFailure("Uzum javobi olinmadi.")

def pages(client,path,params,key,total_key=None):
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
            if not ident or ident in seen:raise ImportFailure("Takror yoki ID’siz sahifa: import to‘xtatildi.")
            seen.add(ident)
        rows.extend(items)
        if total_key:
            total=body.get(total_key)
            if type(total)!=int or total<0:raise ImportFailure("Sahifalar soni yo‘q.")
            if len(rows)==total:return rows
            if not items or len(rows)>total:raise ImportFailure("Import to‘liq emas.")
        elif len(items)<100:return rows
    raise ImportFailure("Sahifalar limiti oshdi.")

def day(v):
    if isinstance(v,(int,float)):return datetime.fromtimestamp(v/1000,TZ).date().isoformat()
    return datetime.fromisoformat(str(v).replace("Z","+00:00")).astimezone(TZ).date().isoformat()

def collect(secret):
    with httpx.Client(headers={"Authorization":secret,"Accept":"application/json"},timeout=30,follow_redirects=False) as client:
        shops=get(client,"/v1/shops")
        if not isinstance(shops,list):raise ImportFailure("Do‘konlar javobi noto‘g‘ri.")
        products=[];orders=[];expenses=[]
        for shop in shops:
            sid=str(shop["id"]);aliases=defaultdict(set)
            for p in pages(client,f"/v1/product/shop/{sid}",{"filter":"ALL","sortBy":"ID","order":"ASC"},"productList","totalProductsAmount"):
                for s in p.get("skuList",[]):
                    sku=sid+":"+str(s["skuId"])
                    for alias in [s.get("skuTitle"),s.get("article"),s.get("sellerItemCode")]:
                        if alias:aliases[str(alias)].add(sku)
                    products.append({"sku":sku,"store_id":sid,"title":p.get("title") or s.get("productTitle") or sku,
                      "category":p.get("category") or "Boshqa","price":s.get("price"),"stock":s.get("quantityFbs"),
                      "fbo":s.get("quantityActive"),"barcode":str(s.get("barcode","")),"source":"uzum","observed_at":stamp()})
            start=datetime.combine(today()-timedelta(days=89),datetime.min.time(),TZ)
            end=datetime.combine(today()+timedelta(days=1),datetime.min.time(),TZ)
            params={"shopIds":sid,"dateFrom":int(start.timestamp()*1000),"dateTo":int(end.timestamp()*1000)-1}
            for r in pages(client,"/v1/finance/orders",{**params,"group":"false"},"orderItems","totalElements"):
                if str(r.get("shopId"))!=sid:raise ImportFailure("Javobdagi do‘kon ID mos emas.")
                qty=int(r["amount"]);cancel=qty if r.get("status")=="CANCELED" else int(r.get("cancelled") or 0)
                returned=int(r.get("amountReturns") or 0)
                sold=max(0,qty-cancel-returned) if r.get("dateIssued") else 0
                candidates=aliases.get(str(r.get("sellerSkuCode") or r.get("skuTitle","")),set())
                sku=next(iter(candidates)) if len(candidates)==1 else sid+":unmapped:"+str(r.get("productId"))+":"+str(r.get("skuTitle",""))
                price=r.get("sellPrice",r.get("sellerPrice"))
                if sold and price is None:raise ImportFailure("Sotilgan mahsulot narxi yo‘q.")
                orders.append({"id":sid+":"+str(r["id"]),"order_id":str(r["orderId"]),"sku":sku,"title":r.get("productTitle") or r.get("skuTitle") or sku,
                 "store_id":sid,"day":day(r["date"]),"issued":day(r["dateIssued"]) if r.get("dateIssued") else None,"ordered":qty,"sold":sold,"cancelled":cancel,"returned":returned,
                 "price":price or 0,"revenue":sold*(price or 0),"commission":r.get("commission") or 0,
                 "logistics":r.get("logisticDeliveryFee") or 0,"status":r.get("status","UNKNOWN"),
                 "financial_complete":r.get("commission") is not None and r.get("logisticDeliveryFee") is not None,
                 "source":"uzum","sku_mapped":len(candidates)==1})
            for r in pages(client,"/v1/finance/expenses",params,"payments"):
                if str(r.get("shopId"))!=sid:raise ImportFailure("Xarajat do‘koni mos emas.")
                if r.get("status") not in ("CONFIRMED","REFUNDED"):continue
                amount=abs(int(r["paymentPrice"]))
                if r.get("type")=="INCOME" or r["status"]=="REFUNDED":amount=-amount
                expenses.append({"id":"uzum:"+sid+":"+str(r["id"]),"store_id":sid,"day":day(r.get("dateService") or r["dateCreated"]),
                 "amount":amount,"category":r.get("source") or "Uzum","note":r.get("name",""),"source":"uzum"})
        return shops,products,orders,expenses

def run_sync(connection_id):
    jid=str(uuid.uuid4())
    with db() as c:
        conn=c.execute("SELECT * FROM connections WHERE id=?",(connection_id,)).fetchone()
        if not conn:return
        try:c.execute("INSERT INTO jobs VALUES(?,?,?,'running',?,NULL,NULL)",(jid,conn["tenant_id"],connection_id,stamp()))
        except sqlite3.IntegrityError:return
        c.execute("UPDATE connections SET state='running',next_run=? WHERE id=?",(time.time()+7200,connection_id))
    tenant=conn["tenant_id"]
    try:
        shops,products,orders,expenses=collect(cipher().decrypt(conn["secret"].encode()).decode())
        with db() as c:
            for shop in shops:
                sid=str(shop["id"])
                existing=c.execute("SELECT connection_id FROM stores WHERE tenant_id=? AND id=?",(tenant,sid)).fetchone()
                if existing and existing[0] is not None and existing[0]!=connection_id:raise ImportFailure("Bu do‘kon boshqa ulanishda mavjud.")
                c.execute("INSERT OR REPLACE INTO stores VALUES(?,?,?,?)",(sid,tenant,connection_id,shop["name"]))
            oldids=[r[0] for r in c.execute("SELECT id FROM stores WHERE tenant_id=? AND connection_id=?",(tenant,connection_id))]
            for sid in oldids:
                c.execute("DELETE FROM records WHERE tenant_id=? AND kind='product' AND store_id=?",(tenant,sid))
                c.execute("DELETE FROM records WHERE tenant_id=? AND kind='order' AND store_id=? AND day>=?",(tenant,sid,(today()-timedelta(days=89)).isoformat()))
                c.execute("DELETE FROM records WHERE tenant_id=? AND kind='expense' AND store_id=? AND id LIKE 'uzum:%' AND day>=?",(tenant,sid,(today()-timedelta(days=89)).isoformat()))
            for kind,items in [("product",products),("order",orders),("expense",expenses)]:
                for row in items:
                    rid=row.get("id",row.get("sku"))
                    c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?)",(tenant,kind,rid,row["store_id"],row.get("day",today().isoformat()),json.dumps(row)))
            c.execute("UPDATE connections SET state='ready',last_success=?,error=NULL WHERE id=?",(stamp(),connection_id))
            c.execute("UPDATE jobs SET state='done',finished_at=?,message=? WHERE id=?",(stamp(),f"{len(products)} SKU · {len(orders)} buyurtma satri · 90 kun",jid))
    except Exception as e:
        message=str(e) if isinstance(e,ImportFailure) else "Import bajarilmadi. Oldingi ma’lumot saqlandi."
        with db() as c:
            c.execute("UPDATE connections SET state='error',error=? WHERE id=?",(message,connection_id))
            c.execute("UPDATE jobs SET state='error',finished_at=?,message=? WHERE id=?",(stamp(),message,jid))
