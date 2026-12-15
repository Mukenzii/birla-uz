"""Birla operations: returns, warehouse (dimensional groups, paid storage, lost units), FBS/DBS orders,
orders by hour and the dashboard's to-do list. Tenant-scoped, read from the Uzum seller API sync.

Fields that only exist after the sync update (dimensional groups, paid storage, return causes, order hour,
FBS orders) are reported with a `ready` flag so the UI can say they arrive with the next sync.
"""
import json
from collections import Counter, defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException

from .analytics import stamp, today
from .db import db
from . import images, skus
from .security import current

router = APIRouter(prefix="/api/birla/ops")

STATUS = {
    "CREATED": "Новые", "PACKING": "В сборке", "PENDING_DELIVERY": "К отгрузке", "DELIVERING": "В доставке",
    "ACCEPTED_AT_DP": "В доставке", "DELIVERED": "В ПВЗ", "DELIVERED_TO_CUSTOMER_DELIVERY_POINT": "В ПВЗ",
    "COMPLETED": "Выданы", "CANCELED": "Отменены", "PENDING_CANCELLATION": "Отменены", "RETURNED": "Возвраты",
}
STATUS_ORDER = ["Новые", "В сборке", "К отгрузке", "В доставке", "В ПВЗ", "Выданы", "Отменены", "Возвраты"]
DIM = {"SMALL": "Малый", "MEDIUM": "Средний", "LARGE": "Крупный", "UNKNOWN": "Не определён"}
NO_CAUSE = "Причина не указана"
# Uzum sends most causes in Russian, some as codes.
CAUSE_CODES = {"CONTENT": "Не соответствует описанию", "PHOTO_MISMATCH": "Не совпадает с фото",
               "BAD_QUALITY": "Плохое качество", "DEFECT": "Брак", "WRONG_ITEM": "Пришёл не тот товар",
               "SIZE": "Не подошёл размер", "DAMAGED": "Повреждён"}


def _n(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _check(store, days=30):
    if len(store) > 100 or not 1 <= days <= 365:
        raise HTTPException(422, "Неверные параметры.")


def _load(tenant, kinds, store="", since=None):
    marks = ",".join("?" * len(kinds))
    out = defaultdict(list)
    with db() as c:
        names = {r["id"]: r["name"] for r in c.execute("SELECT id,name FROM stores WHERE tenant_id=?", (tenant,))}
        for r in c.execute(
                f"SELECT kind,payload FROM records WHERE tenant_id=? AND kind IN ({marks}) AND (?='' OR store_id=?)"
                " AND (kind='product' OR ? IS NULL OR day>=?)",
                (tenant, *kinds, store, store, since, since)):
            out[r["kind"]].append(json.loads(r["payload"]))
        if "order" in kinds:
            products = out["product"] if "product" in kinds else [json.loads(r[0]) for r in c.execute(
                "SELECT payload FROM records WHERE tenant_id=? AND kind='product' AND (?='' OR store_id=?)", (tenant, store, store))]
            skus.remap(out["order"], products)
    return out, names


def resolver(products):
    """Order SKU -> product SKU. `unmapped` SKUs match their card's variant (see skus.py), then fall back to a
    unique exact title match."""
    known = {p.get("sku") for p in products}
    idx = skus.index(products)
    titles = defaultdict(set)
    for p in products:
        titles[(p.get("title") or "").strip().lower()].add(p.get("sku"))

    def resolve(o):
        sku = o.get("sku")
        if sku in known:
            return sku
        variant = skus.match(sku, idx)
        if variant:
            return variant
        hit = titles.get((o.get("title") or "").strip().lower(), set())
        return next(iter(hit)) if len(hit) == 1 else sku
    return resolve


def _sum(v):
    return f"{round(v or 0):,}".replace(",", "\u00a0")


def _since(days):
    return (today() - timedelta(days=days - 1)).isoformat()


# ------------------------------------------------------------------ returns
def returns_data(tenant, days=30, store=""):
    rows, names = _load(tenant, ["order", "product"], store, _since(days * 2))
    since, prev_since = _since(days), _since(days * 2)
    cur = [o for o in rows["order"] if (o.get("day") or "") >= since]
    prev = [o for o in rows["order"] if prev_since <= (o.get("day") or "") < since]

    def totals(orders):
        ret = sum(_n(o.get("returned")) for o in orders)
        sold = sum(_n(o.get("sold")) for o in orders)
        return {"units": ret, "amount": sum(_n(o.get("returned")) * _n(o.get("price")) for o in orders),
                "orders": len({o.get("order_id") for o in orders if _n(o.get("returned"))}),
                "rate": round(ret / (ret + sold) * 100, 1) if ret + sold else None,
                "cancelled": sum(_n(o.get("cancelled")) for o in orders)}

    items, causes, by_sku = [], Counter(), defaultdict(lambda: {"returned": 0, "sold": 0, "amount": 0})
    resolve = resolver(rows["product"])
    for o in cur:
        sku = resolve(o)
        k = by_sku[sku]
        k["returned"] += _n(o.get("returned"))
        k["sold"] += _n(o.get("sold"))
        k["amount"] += _n(o.get("returned")) * _n(o.get("price"))
        k["title"] = o.get("title") or sku
        k["store"] = names.get(o.get("store_id"), o.get("store_id"))
        q = _n(o.get("returned"))
        if not q:
            continue
        cause = (o.get("return_cause") or "").strip() or NO_CAUSE
        cause = CAUSE_CODES.get(cause, cause)
        causes[cause] += q
        items.append({"id": o.get("id"), "order_id": o.get("order_id"), "sku": sku, "title": o.get("title") or sku,
                      "store": names.get(o.get("store_id"), o.get("store_id")), "qty": q, "price": _n(o.get("price")),
                      "amount": q * _n(o.get("price")), "ordered": o.get("day"), "issued": o.get("issued"), "cause": cause})
    items.sort(key=lambda r: (r["issued"] or r["ordered"] or "", r["id"] or ""), reverse=True)
    total_units = sum(causes.values())
    top = sorted(({"sku": s, **v, "rate": round(v["returned"] / (v["returned"] + v["sold"]) * 100, 1)}
                  for s, v in by_sku.items() if v["returned"]), key=lambda r: -r["returned"])[:20]
    lost = []
    for p in rows["product"]:
        miss, bad = _n(p.get("missing")), _n(p.get("defected"))
        if miss or bad:
            lost.append({"sku": p.get("sku"), "title": p.get("title"), "variant": p.get("variant"),
                         "store": names.get(p.get("store_id"), p.get("store_id")), "missing": miss, "defected": bad,
                         "price": _n(p.get("price")), "value": (miss + bad) * _n(p.get("price")),
                         "returned_total": p.get("returned_total"), "returned_pct": p.get("returned_pct")})
    lost.sort(key=lambda r: -r["value"])
    return {
        "days": days, "since": since, "today": today().isoformat(), "generated_at": stamp(),
        "totals": totals(cur), "previous": totals(prev),
        "reasons": [{"cause": c, "units": u, "share": round(u / total_units * 100, 1)} for c, u in causes.most_common()],
        "causes_ready": any("return_cause" in o for o in cur),
        "items": items[:500], "top": top, "lost": lost,
        "lost_ready": any("missing" in p for p in rows["product"]),
    }


@router.get("/returns")
def returns(days: int = 30, store: str = "", u=Depends(current)):
    _check(store, days)
    return returns_data(u["tenant_id"], days, store)


# ------------------------------------------------------------------ warehouse
def warehouse_data(tenant, store=""):
    rows, names = _load(tenant, ["product", "order"], store, _since(30))
    sold30 = Counter()
    resolve = resolver(rows["product"])
    for o in rows["order"]:
        sold30[resolve(o)] += max(0, _n(o.get("ordered")) - _n(o.get("cancelled")))
    out = []
    for p in rows["product"]:
        fbs, fbo = p.get("stock"), p.get("fbo")
        stock = _n(fbs) + _n(fbo)
        per_day = sold30[p.get("sku")] / 30
        declared, actual = p.get("dim_group"), p.get("dim_actual")
        mismatch = bool(declared and actual and declared != actual and "UNKNOWN" not in (declared, actual))
        out.append({
            "sku": p.get("sku"), "title": p.get("title"), "variant": p.get("variant"), "image": images.thumb(p.get("image")),
            "store": names.get(p.get("store_id"), p.get("store_id")), "barcode": p.get("barcode") or None,
            "stock_fbs": fbs, "stock_fbo": fbo, "stock": stock, "price": p.get("price"),
            "dim_group": declared, "dim_actual": actual, "dim_paid": p.get("dim_paid"), "mismatch": mismatch,
            "paid_storage": bool(p.get("paid_storage")), "paid_price": p.get("paid_price"), "paid_amount": p.get("paid_amount"),
            "sold_30": sold30[p.get("sku")], "days_left": round(stock / per_day, 1) if per_day > 0 else None,
            "blocked": bool(p.get("blocked")), "block_reason": p.get("block_reason"), "rank": p.get("rank"),
        })
    out.sort(key=lambda r: (-(r["paid_amount"] or 0), not r["mismatch"], -(r["stock"] or 0)))
    with db() as c:
        history = [dict(r) for r in c.execute(
            "SELECT sku,title,field,before,after,at FROM birla_dim_history WHERE tenant_id=? ORDER BY at DESC LIMIT 100", (tenant,))]
    paid = [r for r in out if r["paid_storage"] or (r["paid_amount"] or 0) > 0]
    return {
        "generated_at": stamp(), "rows": out, "history": history, "groups": DIM,
        "ready": any("dim_group" in p for p in rows["product"]),
        "totals": {
            "skus": len(out), "stock": sum(r["stock"] for r in out),
            "stock_value": sum(r["stock"] * _n(r["price"]) for r in out),
            "fbo": sum(_n(r["stock_fbo"]) for r in out), "fbs": sum(_n(r["stock_fbs"]) for r in out),
            "paid_skus": len(paid), "paid_units": sum(_n(r["stock_fbo"]) for r in paid),
            "paid_per_day": sum(_n(r["paid_amount"]) for r in paid),
            "mismatches": sum(r["mismatch"] for r in out), "blocked": sum(r["blocked"] for r in out),
            "urgent": sum(1 for r in out if r["days_left"] is not None and r["days_left"] <= 7),
        },
    }


@router.get("/warehouse")
def warehouse(store: str = "", u=Depends(current)):
    _check(store)
    return warehouse_data(u["tenant_id"], store)


# ------------------------------------------------------------------ FBS / DBS
def fbs_data(tenant, store=""):
    rows, names = _load(tenant, ["fbs"], store)
    orders = []
    for o in rows["fbs"]:
        group = STATUS.get(o.get("status"), "Другие")
        orders.append({**o, "group": group, "store": names.get(o.get("store_id"), o.get("store_id")),
                       "units": sum(_n(i.get("amount")) for i in o.get("items") or [])})
    orders.sort(key=lambda o: o.get("created") or "", reverse=True)
    counts = Counter(o["group"] for o in orders)
    schemes = Counter(o.get("scheme") or "FBS" for o in orders)
    groups = [{"group": g, "count": counts.get(g, 0)} for g in STATUS_ORDER]
    if counts.get("Другие"):
        groups.append({"group": "Другие", "count": counts["Другие"]})
    return {"generated_at": stamp(), "ready": bool(orders), "groups": groups,
            "schemes": {"FBS": schemes.get("FBS", 0), "DBS": schemes.get("DBS", 0)},
            "orders": orders[:2000], "total": len(orders)}


@router.get("/fbs")
def fbs(store: str = "", u=Depends(current)):
    _check(store)
    return fbs_data(u["tenant_id"], store)


# ------------------------------------------------------------------ orders by hour
def hours_data(tenant, days=30, store=""):
    rows, _ = _load(tenant, ["order"], store, _since(days))
    hours = [{"hour": h, "orders": 0, "units": 0, "revenue": 0} for h in range(24)]
    grid = [[0] * 24 for _ in range(7)]
    seen = set()
    timed = 0
    for o in rows["order"]:
        h = o.get("hour")
        if not isinstance(h, int) or not 0 <= h < 24:
            continue
        timed += 1
        units = max(0, _n(o.get("ordered")) - _n(o.get("cancelled")))
        b = hours[h]
        key = o.get("order_id")
        if key not in seen:
            seen.add(key)
            b["orders"] += 1
            try:
                grid[date.fromisoformat(o["day"]).weekday()][h] += 1
            except (KeyError, TypeError, ValueError):
                pass
        b["units"] += units
        b["revenue"] += units * _n(o.get("price"))
    peak = max(hours, key=lambda b: b["orders"]) if timed else None
    return {"days": days, "ready": timed > 0, "hours": hours, "weekdays": grid,
            "peak": peak["hour"] if peak and peak["orders"] else None, "orders": len(seen)}


@router.get("/hours")
def hours(days: int = 30, store: str = "", u=Depends(current)):
    _check(store, days)
    return hours_data(u["tenant_id"], days, store)


# ------------------------------------------------------------------ to-do list for the dashboard
def actions_data(tenant, store=""):
    from .telegram_bot import low_stock

    out = []
    f = fbs_data(tenant, store)
    new = [o for o in f["orders"] if o["group"] == "Новые"]
    if new:
        soon = min((o.get("accept_until") for o in new if o.get("accept_until")), default=None)
        out.append({"tone": "danger", "code": "fbs_new", "title": "Примите новые FBS-заказы",
                    "value": f"{len(new)} заказ(ов)", "deadline": soon, "page": "fbs"})
    packing = [o for o in f["orders"] if o["group"] in ("В сборке", "К отгрузке")]
    if packing:
        out.append({"tone": "warning", "code": "fbs_ship", "title": "Соберите и отгрузите заказы",
                    "value": f"{len(packing)} заказ(ов)", "page": "fbs"})
    low = [x for x in low_stock(tenant)]
    if low:
        out.append({"tone": "danger" if any(x["days"] <= 3 for x in low) else "warning", "code": "low_stock",
                    "title": "Пополните остатки", "value": f"{len(low)} SKU закончатся за 7 дней",
                    "items": [x["title"] for x in low[:3]], "page": "warehouse"})
    w = warehouse_data(tenant, store)
    t = w["totals"]
    if t["paid_per_day"]:
        out.append({"tone": "warning", "code": "paid_storage", "title": "Платное хранение",
                    "value": f"{t['paid_skus']} SKU · {_sum(t['paid_per_day'])} сум в день", "page": "warehouse"})
    if t["mismatches"]:
        out.append({"tone": "danger", "code": "dims", "title": "Габаритная группа не совпадает",
                    "value": f"{t['mismatches']} SKU · риск штрафа", "page": "warehouse"})
    if t["blocked"]:
        out.append({"tone": "danger", "code": "blocked", "title": "Заблокированные SKU",
                    "value": f"{t['blocked']} SKU", "page": "warehouse"})
    r = returns_data(tenant, 7, store)
    if r["lost"]:
        units = sum(x["missing"] + x["defected"] for x in r["lost"])
        out.append({"tone": "warning", "code": "lost", "title": "Потерянные и бракованные товары",
                    "value": f"{units} шт. · {_sum(sum(x['value'] for x in r['lost']))} сум", "page": "returns"})
    cur, prev = r["totals"], r["previous"]
    if cur["units"] >= 3 and prev["rate"] is not None and cur["rate"] is not None and cur["rate"] > prev["rate"] * 1.3:
        out.append({"tone": "warning", "code": "returns_up", "title": "Возвратов стало больше",
                    "value": f"{cur['rate']}% против {prev['rate']}% неделей ранее", "page": "returns"})
    with db() as c:
        costs = {row["sku"]: row["cost"] for row in c.execute("SELECT sku,cost FROM costs WHERE tenant_id=?", (tenant,))}
    rows, _ = _load(tenant, ["order", "product"], store, _since(30))
    resolve = resolver(rows["product"])
    profit, no_cost = defaultdict(int), set()
    for o in rows["order"]:
        sold = _n(o.get("sold"))
        if not sold:
            continue
        sku = resolve(o)
        cost = costs.get(sku, costs.get(o.get("sku")))
        if cost is None:
            no_cost.add(sku)
            continue
        profit[sku] += _n(o.get("revenue")) - _n(o.get("commission")) - _n(o.get("logistics")) - cost * sold
    losing = [s for s, v in profit.items() if v < 0]
    if losing:
        out.append({"tone": "danger", "code": "losing", "title": "Товары в минусе",
                    "value": f"{len(losing)} SKU за 30 дней", "page": "buyouts"})
    if no_cost:
        out.append({"tone": "neutral", "code": "no_cost", "title": "Укажите себестоимость",
                    "value": f"{len(no_cost)} SKU без себестоимости", "page": "products"})
    rank = {"danger": 0, "warning": 1, "neutral": 2}
    out.sort(key=lambda a: rank[a["tone"]])
    return {"generated_at": stamp(), "actions": out}


@router.get("/actions")
def actions(store: str = "", u=Depends(current)):
    _check(store)
    return actions_data(u["tenant_id"], store)
