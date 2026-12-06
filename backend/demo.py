from datetime import timedelta
from .analytics import today
import random
def sample():
    rng=random.Random(22);now=today();products=[];orders=[]
    titles=["Qulog‘im senda, qizim!","Qur’ondan maktublar","Insoniyat yulduzlari","Ishonchli xabar","Ikki qariya","Kechir Allohim","Til sayqali","Labbay Allohim, labbay","Qalbi singanlarga","Yosh qizga nasihat","Oilaviy suhbatlar","Hayotga yangi nazar"]
    for i,title in enumerate(titles):
        products.append({"sku":f"DEMO-{i+1:03}","title":title,"store_id":"demo-1","category":"Kitoblar","price":(49+i*6)*1000,"stock":[140,38,12,0,210,18,88,64,9,122,47,None][i]})
    for offset in range(90):
        day=(now-timedelta(days=offset)).isoformat()
        for i,p in enumerate(products):
            qty=max(0,rng.randint(0,6)-i//4);cancel=1 if qty and rng.random()<.08 else 0
            returned=1 if qty>cancel and rng.random()<.05 else 0
            sold=qty-cancel-returned
            if not qty:continue
            orders.append({"id":f"demo-{offset}-{i}","order_id":f"D-{offset}-{i}","sku":p["sku"],"title":p["title"],"store_id":"demo-1","day":day,"ordered":qty,"sold":sold,"cancelled":cancel,"returned":returned,"revenue":sold*p["price"],"price":p["price"],"commission":round(sold*p["price"]*.15),"logistics":sold*3000,"status":"RETURNED" if returned else "CANCELED" if cancel else "ISSUED"})
    expenses=[{"id":f"e{i}","day":(now-timedelta(days=i*4)).isoformat(),"amount":45000+i*1000,"category":"Reklama","note":"Namuna xarajati","store_id":""} for i in range(20)]
    observations=[{"product_id":p["sku"],"title":p["title"],"store_name":["Namuna Nashr","Kitob olami","Mutolaa"][i%3],"category":"Kitoblar","price":p["price"],"weekly_buyers":18+i*11,"rating":4.6+(i%4)/10,"reviews":30+i*17,"stock":p["stock"],"observed_at":now.isoformat()+"T10:00:00+05:00","source":"demo"} for i,p in enumerate(products)]
    return products,orders,expenses,{p["sku"]:round(p["price"]*.45) for p in products[:9]},observations
