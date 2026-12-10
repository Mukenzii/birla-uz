"""Birla frontend data: the tenant's own Uzum records reshaped for the Finance and Buyouts pages.

Only records synced from the seller API (backend/uzum.py) or imported by the tenant are used.
Fields Uzum does not provide stay null; nothing here is synthetic.

Payout forecast (next 14 days, Asia/Tashkent):
  * confirmed: order rows with sold units (Uzum set dateIssued). Amount = revenue - commission - logistics.
    Expected payout date = issue date + HOLD_DAYS. If the record carries no issue date
    (current uzum.collect does not store it), the order date + DELIVERY_DAYS stands in for it.
    Dates already in the past are treated as paid and left out.
  * estimated: units still open (ordered - sold - cancelled - returned) on non-cancelled rows.
    Amount = open units x price x buyout_rate x (1 - fee_ratio), expected at
    order date + DELIVERY_DAYS + HOLD_DAYS, never earlier than today.
  * buyout_rate = sold / (sold + returned + cancelled) over the synced window (units);
    fee_ratio = (commission + logistics) / revenue over sold rows with complete fees.
    Without observed data either value is null and no estimate is made.
"""
import json
import os
from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException

from .analytics import stamp, today
from .db import db
from . import skus
from .security import current

router = APIRouter(prefix="/api/birla")

HOLD_DAYS = int(os.getenv("BIRLA_PAYOUT_HOLD_DAYS", "10"))
DELIVERY_DAYS = int(os.getenv("BIRLA_DELIVERY_DAYS", "3"))
HORIZON = 14


def _num(v):
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _day(v):
    try:
        return date.fromisoformat(str(v)[:10])
    except (TypeError, ValueError):
        return None


def _rates(orders):
    sold = sum(_num(r.get("sold")) for r in orders)
    done = sold + sum(_num(r.get("returned")) + _num(r.get("cancelled")) for r in orders)
    paid = [r for r in orders if _num(r.get("sold")) and r.get("financial_complete", True)]
    revenue = sum(_num(r.get("revenue")) for r in paid)
    fees = sum(_num(r.get("commission")) + _num(r.get("logistics")) for r in paid)
    buyout = sold / done if done else None
    fee_ratio = min(1.0, fees / revenue) if revenue else None
    return buyout, fee_ratio


def _open_units(r):
    if r.get("status") == "CANCELED":
        return 0
    return max(0, _num(r.get("ordered")) - _num(r.get("sold")) - _num(r.get("cancelled")) - _num(r.get("returned")))


def build(tenant, store=""):
    with db() as c:
        stores = {r["id"]: r["name"] for r in c.execute("SELECT id,name FROM stores WHERE tenant_id=?", (tenant,))}
        conns = [dict(r) | {"progress": json.loads(r["progress"]) if r["progress"] else None} for r in c.execute(
            "SELECT id,name,state,last_success,error,progress,retry_until FROM connections WHERE tenant_id=?", (tenant,))]
        costs = {r["sku"]: r["cost"] for r in c.execute("SELECT sku,cost FROM costs WHERE tenant_id=?", (tenant,))}
        rows = defaultdict(list)
        for r in c.execute(
                "SELECT kind,payload FROM records WHERE tenant_id=? AND kind IN ('order','expense','product') AND (?='' OR store_id=?)",
                (tenant, store, store)):
            rows[r["kind"]].append(json.loads(r["payload"]))
    orders, expenses, products = rows["order"], rows["expense"], rows["product"]
    skus.remap(orders, products)
    name = lambda sid: stores.get(str(sid)) or (str(sid) if sid else "Без магазина")
    now = today()
    horizon_end = now + timedelta(days=HORIZON - 1)
    buyout, fee_ratio = _rates(orders)

    sales = []
    for r in orders:
        qty = _num(r.get("ordered")) - _num(r.get("cancelled"))
        if qty <= 0:
            continue
        sold = _num(r.get("sold"))
        cost = costs.get(r.get("sku"))
        sales.append({
            "id": str(r.get("order_id") or r.get("id")), "created": r.get("day"),
            "received": r.get("issued") or "", "sku": r.get("sku"), "title": r.get("title") or r.get("sku"),
            "qty": qty, "price": _num(r.get("price")), "cost": cost,
            "payout": (_num(r.get("revenue")) - _num(r.get("commission")) - _num(r.get("logistics"))) if sold else None,
            "commission": _num(r.get("commission")), "logistics": _num(r.get("logistics")),
            "returned": _num(r.get("returned")) > 0, "shop": name(r.get("store_id")),
        })
    sales.sort(key=lambda s: (s["created"] or "", s["id"]), reverse=True)

    expense_rows = []
    for r in expenses:
        amount = _num(r.get("amount"))
        expense_rows.append({
            "id": str(r.get("id")), "paid": r.get("day"), "serviceDate": r.get("day"),
            "title": r.get("note") or r.get("category") or "Операция", "kind": "Возврат" if amount < 0 else "Оплата",
            "shop": name(r.get("store_id")) if r.get("store_id") else "Все магазины", "amount": abs(amount),
            "source": r.get("category") or "Uzum Market", "status": "Проведено",
        })
    expense_rows.sort(key=lambda e: (e["paid"] or "", e["id"]), reverse=True)

    forecast = defaultdict(lambda: [0, 0])
    transit = defaultdict(lambda: {"amount": 0, "units": 0})
    for r in orders:
        shop, ordered_on = name(r.get("store_id")), _day(r.get("day"))
        if not ordered_on:
            continue
        if _num(r.get("sold")):
            base = _day(r.get("issued")) or ordered_on + timedelta(days=DELIVERY_DAYS)
            due = base + timedelta(days=HOLD_DAYS)
            if now <= due <= horizon_end:
                forecast[(due.isoformat(), shop)][0] += _num(r.get("revenue")) - _num(r.get("commission")) - _num(r.get("logistics"))
        open_units = _open_units(r)
        if open_units:
            gross = open_units * _num(r.get("price"))
            for key in (shop, "all"):
                transit[key]["amount"] += gross
                transit[key]["units"] += open_units
            if buyout is not None and fee_ratio is not None:
                due = max(now, ordered_on + timedelta(days=DELIVERY_DAYS + HOLD_DAYS))
                if due <= horizon_end:
                    forecast[(due.isoformat(), shop)][1] += round(gross * buyout * (1 - fee_ratio))

    variants, seen = [], set()
    for p in products:
        sku = p.get("sku")
        if not sku or sku in seen:
            continue
        seen.add(sku)
        title = p.get("title") or sku
        variants.append({"id": sku, "bookId": "p:" + title.strip().lower(), "title": title,
                         # the seller's variant code ("Fotiman", "toplam2") names it among the card's SKUs
                         "variant": str(p.get("variant") or "").strip() or "SKU " + str(sku).split(":")[-1],
                         "shop": name(p.get("store_id")),
                         "category": p.get("category") or "Без категории", "price": _num(p.get("price")),
                         "cost": costs.get(sku)})
    buy_orders = []
    for r in orders:
        sku = r.get("sku")
        if sku and sku not in seen:
            seen.add(sku)
            title = r.get("title") or sku
            variants.append({"id": sku, "bookId": "p:" + title.strip().lower(), "title": title,
                             "variant": "SKU " + str(sku).split(":")[-1], "shop": name(r.get("store_id")),
                             "category": "Без категории", "price": _num(r.get("price")), "cost": costs.get(sku)})
        parts = [("bought", _num(r.get("sold"))), ("returned", _num(r.get("returned"))),
                 ("cancelled", _num(r.get("cancelled"))), ("transit", _open_units(r))]
        for status, qty in parts:
            if qty <= 0:
                continue
            buy_orders.append({
                "id": f"{r.get('id')}:{status}", "sku": sku, "ordered": r.get("day"),
                "received": r.get("issued") if status in ("bought", "returned") else None,
                "status": status, "qty": qty, "price": _num(r.get("price")), "reason": "",
                "commission": _num(r.get("commission")) if status == "bought" else 0,
                "logistics": _num(r.get("logistics")) if status == "bought" else 0,
            })

    days = sorted(o["ordered"] for o in buy_orders if o["ordered"])
    data_start = days[0] if days else (now - timedelta(days=89)).isoformat()
    return {
        "mode": "live", "today": now.isoformat(), "generated_at": stamp(),
        "stores": [{"id": k, "name": v} for k, v in stores.items()],
        "connections": conns,
        "has_data": bool(orders or expenses or products),
        "finance": {
            "shops": sorted({s["shop"] for s in sales} | set(stores.values())),
            "sources": sorted({e["source"] for e in expense_rows}),
            "sales": sales, "expenses": expense_rows,
            "forecast": [{"date": d, "shop": s, "confirmed": v[0], "estimated": v[1]}
                         for (d, s), v in sorted(forecast.items())],
            "transit": {k: {**v, "buyout": round(buyout * 100, 1) if buyout is not None else None}
                        for k, v in transit.items()},
            "assumptions": {"hold_days": HOLD_DAYS, "delivery_days": DELIVERY_DAYS,
                            "buyout_rate": buyout, "fee_ratio": fee_ratio},
        },
        "buyouts": {"as_of": now.isoformat(), "data_start": data_start, "variants": variants, "orders": buy_orders},
    }


@router.get("/overview")
def overview(store: str = "", u=Depends(current)):
    if len(store) > 100:
        raise HTTPException(422, "Магазин указан неверно.")
    out = build(u["tenant_id"], store)
    out["user"] = {"name": u["name"], "email": u["email"], "workspace": u["tenant_name"], "role": u["role"]}
    return out
