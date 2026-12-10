"""Birla catalog: the tenant's own products (from the Uzum seller API sync) and store connections.

Products join three tenant-scoped sources:
  * records kind 'product'  (sku, title, category, price, FBS stock, FBO stock, barcode)
  * records kind 'order'    (last 90 days: ordered / sold / returned / cancelled, revenue, fees)
  * costs                   (unit cost the seller entered)
Derived per SKU (90-day window unless the name says 30):
  buyout = sold / (sold + returned + cancelled) units, null without finished units;
  profit = revenue - commission - logistics - cost * sold (null while cost is missing);
  margin = profit / revenue; days_left = (FBS + FBO stock) / (sold_30 / 30), null without sales.
Public rating/reviews come from the shared public-market tables, matched by exact product title
(the seller API sync stores no Uzum product id), so the match is labelled as such.

Connections: list with per-store stats and the latest sync job, rename, disable/enable and remove.
Tokens are never read back or returned.
"""
import json
import time
from collections import defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .analytics import stamp, today
from .db import db
from . import skus
from .security import current, permit

router = APIRouter(prefix="/api/birla/catalog")
DISABLED_NEXT_RUN = 1e18


def _int(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _stores(c, tenant):
    return {r["id"]: r["name"] for r in c.execute("SELECT id,name FROM stores WHERE tenant_id=?", (tenant,))}


def _public(c, titles):
    """Exact-title match against observed public product pages/listings (case-insensitive)."""
    out = {}
    wanted = {t.strip().lower() for t in titles if t}
    if not wanted:
        return out
    items = list(wanted)
    for i in range(0, len(items), 500):
        chunk = items[i:i + 500]
        marks = ",".join("?" * len(chunk))
        for r in c.execute(
                f"""SELECT id,title,rating,reviews,orders_counter,shop_title FROM pub_products
                    WHERE status='ok' AND lower(trim(title)) IN ({marks})
                    ORDER BY reviews IS NULL, reviews DESC""", chunk):
            key = r["title"].strip().lower()
            out.setdefault(key, {"id": r["id"], "rating": r["rating"], "reviews": r["reviews"],
                                 "orders": r["orders_counter"], "shop": r["shop_title"],
                                 "url": f"https://uzum.uz/uz/product/item-{r['id']}", "match": "title"})
    return out


def _order_stats(orders, since30):
    s = defaultdict(lambda: defaultdict(int))
    for o in orders:
        k = s[o.get("sku")]
        sold, price = _int(o.get("sold")), _int(o.get("price"))
        revenue = _int(o.get("revenue")) or sold * price
        k["ordered_90"] += _int(o.get("ordered"))
        k["sold_90"] += sold
        k["returned_90"] += _int(o.get("returned"))
        k["cancelled_90"] += _int(o.get("cancelled"))
        k["revenue_90"] += revenue
        if sold:
            k["commission_90"] += _int(o.get("commission"))
            k["logistics_90"] += _int(o.get("logistics"))
        if (o.get("day") or "") >= since30:
            k["ordered_30"] += _int(o.get("ordered"))
            k["sold_30"] += sold
            k["revenue_30"] += revenue
    return s


def _row(p, stats, cost, stores, public):
    fbs, fbo = p.get("stock"), p.get("fbo")
    stock = (_int(fbs) + _int(fbo)) if (fbs is not None or fbo is not None) else None
    sold, ret, can = stats["sold_90"], stats["returned_90"], stats["cancelled_90"]
    finished = sold + ret + can
    revenue = stats["revenue_90"]
    fees = stats["commission_90"] + stats["logistics_90"]
    profit = revenue - fees - cost * sold if cost is not None else None
    per_day = stats["sold_30"] / 30
    return {
        "sku": p["sku"], "store_id": p.get("store_id"), "store": stores.get(p.get("store_id"), p.get("store_id")),
        "title": p.get("title") or p["sku"], "category": p.get("category") or "—", "barcode": p.get("barcode") or None,
        "price": p.get("price"), "stock_fbs": fbs, "stock_fbo": fbo, "stock": stock, "cost": cost,
        "ordered_30": stats["ordered_30"], "sold_30": stats["sold_30"], "revenue_30": stats["revenue_30"],
        "ordered_90": stats["ordered_90"], "sold_90": sold, "returned_90": ret, "cancelled_90": can,
        "revenue_90": revenue, "commission_90": stats["commission_90"], "logistics_90": stats["logistics_90"],
        "buyout": round(sold / finished, 4) if finished else None,
        "profit_90": profit, "margin": round(profit / revenue, 4) if profit is not None and revenue else None,
        "days_left": round(stock / per_day, 1) if stock is not None and per_day > 0 else None,
        "observed_at": p.get("observed_at"),
        "public": public.get((p.get("title") or "").strip().lower()),
    }


def _load(tenant, store=""):
    since90 = (today() - timedelta(days=89)).isoformat()
    since30 = (today() - timedelta(days=29)).isoformat()
    with db() as c:
        stores = _stores(c, tenant)
        products = [json.loads(r[0]) for r in c.execute(
            "SELECT payload FROM records WHERE tenant_id=? AND kind='product' AND (?='' OR store_id=?)",
            (tenant, store, store))]
        orders = [json.loads(r[0]) for r in c.execute(
            "SELECT payload FROM records WHERE tenant_id=? AND kind='order' AND day>=? AND (?='' OR store_id=?)",
            (tenant, since90, store, store))]
        costs = {r["sku"]: r["cost"] for r in c.execute("SELECT sku,cost FROM costs WHERE tenant_id=?", (tenant,))}
        public = _public(c, [p.get("title") for p in products])
    skus.remap(orders, products)
    return stores, products, orders, costs, public, since30


@router.get("/products")
def products(store: str = "", u=Depends(current)):
    stores, prods, orders, costs, public, since30 = _load(u["tenant_id"], store)
    stats = _order_stats(orders, since30)
    rows = [_row(p, stats[p["sku"]], costs.get(p["sku"]), stores, public) for p in prods if p.get("sku")]
    rows.sort(key=lambda r: (-r["revenue_90"], r["title"]))
    return {"today": today().isoformat(), "generated_at": stamp(),
            "stores": [{"id": k, "name": v} for k, v in stores.items()], "rows": rows}


@router.get("/product")
def product(sku: str, u=Depends(current)):
    t = u["tenant_id"]
    with db() as c:
        rec = c.execute("SELECT payload FROM records WHERE tenant_id=? AND kind='product' AND id=?", (t, sku)).fetchone()
    if not rec:
        raise HTTPException(404, "Товар не найден.")
    p = json.loads(rec[0])
    stores, _, orders, costs, _, since30 = _load(t, p.get("store_id") or "")
    with db() as c:
        public = _public(c, [p.get("title")])
    mine = [o for o in orders if o.get("sku") == sku]
    row = _row(p, _order_stats(mine, since30)[sku], costs.get(sku), stores, public)
    start = today() - timedelta(days=89)
    daily = {(start + timedelta(days=i)).isoformat(): {"ordered": 0, "sold": 0, "returned": 0, "cancelled": 0,
                                                       "revenue": 0} for i in range(90)}
    for o in mine:
        d = daily.get(o.get("day"))
        if d is None:
            continue
        d["ordered"] += _int(o.get("ordered"))
        d["sold"] += _int(o.get("sold"))
        d["returned"] += _int(o.get("returned"))
        d["cancelled"] += _int(o.get("cancelled"))
        d["revenue"] += _int(o.get("revenue"))
    recent = sorted(mine, key=lambda o: o.get("day") or "", reverse=True)[:30]
    return {**row, "daily": [{"day": k, **v} for k, v in daily.items()],
            "orders": [{k: o.get(k) for k in ("order_id", "day", "issued", "ordered", "sold", "returned", "cancelled",
                                               "price", "revenue", "commission", "logistics", "status")}
                       for o in recent]}


# ------------------------------------------------------------------ connections
@router.get("/stores")
def stores(u=Depends(current)):
    t = u["tenant_id"]
    since30 = (today() - timedelta(days=29)).isoformat()
    with db() as c:
        conns = [dict(r) for r in c.execute(
            "SELECT id,name,state,last_success,error,next_run,progress,retry_until FROM connections WHERE tenant_id=? ORDER BY rowid", (t,))]
        by_conn = defaultdict(list)
        for r in c.execute("SELECT id,name,connection_id FROM stores WHERE tenant_id=?", (t,)):
            by_conn[r["connection_id"]].append({"id": r["id"], "name": r["name"]})
        product_counts = {r[0]: r[1] for r in c.execute(
            "SELECT store_id,COUNT(*) FROM records WHERE tenant_id=? AND kind='product' GROUP BY store_id", (t,))}
        order_stats = defaultdict(lambda: {"orders": set(), "units": 0, "revenue": 0})
        for r in c.execute("SELECT store_id,payload FROM records WHERE tenant_id=? AND kind='order' AND day>=?",
                           (t, since30)):
            o, s = json.loads(r["payload"]), order_stats[r["store_id"]]
            s["orders"].add(o.get("order_id"))
            s["units"] += _int(o.get("ordered"))
            s["revenue"] += _int(o.get("revenue"))
        jobs = {}
        for r in c.execute("SELECT connection_id,state,started_at,finished_at,message FROM jobs WHERE tenant_id=? "
                           "ORDER BY started_at DESC", (t,)):
            jobs.setdefault(r["connection_id"], dict(r))
    out = []
    for conn in conns:
        shops = []
        for s in by_conn.get(conn["id"], []):
            st = order_stats.get(s["id"])
            shops.append({**s, "products": product_counts.get(s["id"], 0),
                          "orders_30": len(st["orders"]) if st else 0, "units_30": st["units"] if st else 0,
                          "revenue_30": st["revenue"] if st else 0})
        out.append({**{k: conn[k] for k in ("id", "name", "state", "last_success", "error", "retry_until")},
                    "enabled": conn["state"] != "disabled",
                    "progress": json.loads(conn["progress"]) if conn["progress"] else None,
                    "next_sync": None if conn["state"] == "disabled" or not conn["next_run"] else conn["next_run"],
                    "stores": shops, "job": jobs.get(conn["id"]),
                    "totals": {k: sum(s[k] for s in shops) for k in ("products", "orders_30", "units_30", "revenue_30")}})
    orphans = [{"id": s["id"], "name": s["name"], "products": product_counts.get(s["id"], 0)}
               for s in by_conn.get(None, [])]
    return {"connections": out, "detached": orphans, "role": u["role"], "generated_at": stamp()}


class ConnectionPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    enabled: bool | None = None


def _conn(c, tenant, cid):
    r = c.execute("SELECT id,name,state,last_success,retry_until FROM connections WHERE id=? AND tenant_id=?", (cid, tenant)).fetchone()
    if not r:
        raise HTTPException(404, "Подключение не найдено.")
    return r


def _audit(c, u, action):
    c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)", (u["tenant_id"], u["email"], action, stamp()))


@router.patch("/connections/{cid}")
def patch_connection(cid: str, a: ConnectionPatch, u=Depends(current)):
    permit(u)
    with db() as c:
        r = _conn(c, u["tenant_id"], cid)
        if a.name is not None:
            c.execute("UPDATE connections SET name=? WHERE id=? AND tenant_id=?", (a.name.strip(), cid, u["tenant_id"]))
            _audit(c, u, "uzum.connection.renamed")
        if a.enabled is not None:
            if r["state"] == "running":
                raise HTTPException(409, "Идёт синхронизация.")
            if a.enabled:
                waiting = r["retry_until"] > time.time()
                state = "waiting" if waiting else "ready" if r["last_success"] else "pending"
                c.execute("UPDATE connections SET state=?,next_run=? WHERE id=? AND tenant_id=?",
                          (state, r["retry_until"] if waiting else time.time(), cid, u["tenant_id"]))
                _audit(c, u, "uzum.connection.enabled")
            else:
                c.execute("UPDATE connections SET state='disabled',next_run=? WHERE id=? AND tenant_id=?",
                          (DISABLED_NEXT_RUN, cid, u["tenant_id"]))
                _audit(c, u, "uzum.connection.disabled")
    return {"ok": True}


@router.delete("/connections/{cid}")
def delete_connection(cid: str, purge: bool = False, confirm: str = "", u=Depends(current)):
    """Remove a connection (owner only). With purge=true and confirm equal to the connection name,
    the synced products, orders and Uzum expenses of its stores are deleted too; otherwise kept."""
    permit(u, ("owner",))
    t = u["tenant_id"]
    with db() as c:
        r = _conn(c, t, cid)
        if r["state"] == "running":
            raise HTTPException(409, "Идёт синхронизация.")
        if purge and confirm.strip() != r["name"]:
            raise HTTPException(422, "Для удаления данных введите название подключения.")
        sids = [x[0] for x in c.execute("SELECT id FROM stores WHERE tenant_id=? AND connection_id=?", (t, cid))]
        removed = 0
        if purge:
            for sid in sids:
                removed += c.execute("DELETE FROM records WHERE tenant_id=? AND store_id=? AND "
                                     "(kind IN ('product','order') OR (kind='expense' AND id LIKE 'uzum:%'))",
                                     (t, sid)).rowcount
            c.execute("DELETE FROM stores WHERE tenant_id=? AND connection_id=?", (t, cid))
        else:
            c.execute("UPDATE stores SET connection_id=NULL WHERE tenant_id=? AND connection_id=?", (t, cid))
        c.execute("DELETE FROM jobs WHERE tenant_id=? AND connection_id=?", (t, cid))
        c.execute("DELETE FROM connections WHERE id=? AND tenant_id=?", (cid, t))
        _audit(c, u, "uzum.connection.removed" + (".purged" if purge else ""))
    return {"ok": True, "stores": len(sids), "records_removed": removed}
