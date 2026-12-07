"""Public store profile for Birla: everything Uzum shows publicly about one store, no seller API key.

Exact sales, payouts, commissions and buyouts are private (Uzum Seller API). From public pages we get:
store counters (orders, reviews, rating, product count, registration date), every observed product's
price, pre-discount price, rating, reviews, order counter, stock available and category.

Estimates (always labelled as such):
- store monthly orders / revenue: competitors.revenue_estimate (counter growth, else lifetime average);
- product monthly orders: store monthly orders split by weight = product order counter (else reviews + 1);
- product monthly revenue: estimated monthly orders * current price;
- stock value: available units * current price.
"""
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException

from . import competitors
from .db import db
from .security import current

router = APIRouter(prefix="/api/birla/store")


def profile(shop: str) -> dict:
    slug = competitors.normalize_shop(shop)
    if not slug:
        return {"status": "invalid"}
    with db() as c:
        prof = competitors.load_profiles(c, [slug]).get(slug)
        if not prof:
            target = c.execute("SELECT status FROM pub_targets WHERE kind='shop' AND entity_id=?", (slug,)).fetchone()
            return {"status": "pending" if target and target["status"] in ("pending", "ok") else
                    (target["status"] if target else "unknown"), "slug": slug}
        ids = [p["id"] for p in prof["products"]]
        hist = defaultdict(list)
        if ids:
            marks = ",".join("?" * len(ids))
            for r in c.execute(f"""SELECT product_id,observed_at,sell_price,full_price,available,rating,reviews,orders_counter
                                   FROM pub_product_obs WHERE product_id IN ({marks}) ORDER BY observed_at""", ids):
                hist[r["product_id"]].append({k: r[k] for k in ("observed_at", "sell_price", "full_price", "available",
                                                                 "rating", "reviews", "orders_counter")})
        extra = {r["id"]: dict(r) for r in c.execute(
            f"SELECT id,category_path,available,max_price,observed_at FROM pub_products WHERE id IN ({marks})", ids)} if ids else {}
        shop_hist = [dict(r) for r in c.execute(
            "SELECT observed_at,orders,reviews,rating,total_products,median_price FROM pub_shop_obs WHERE slug=? ORDER BY observed_at",
            (slug,))]
    rev = prof["revenue"]
    weights = {p["id"]: (p["orders_counter"] if p["orders_counter"] else (p["reviews"] or 0) + 1) for p in prof["products"]}
    total_w = sum(weights.values()) or 1
    products, cats = [], defaultdict(lambda: {"products": 0, "stock": 0, "stock_value": 0, "monthly_revenue": 0,
                                              "reviews": 0})
    for p in prof["products"]:
        x = extra.get(p["id"], {})
        price = p["min_price"]
        share = weights[p["id"]] / total_w
        m_orders = rev["monthly_orders"] * share if rev["monthly_orders"] is not None else None
        stock = x.get("available")
        row = {
            "id": p["id"], "title": p["title"], "photo": p["photo"], "category": p["category"],
            "category_path": x.get("category_path"), "price": price, "full_price": p["full_price"],
            "max_price": x.get("max_price"),
            "discount": round(1 - price / p["full_price"], 3) if price and p["full_price"] and p["full_price"] > price else 0,
            "rating": p["rating"], "reviews": p["reviews"], "orders_counter": p["orders_counter"], "stock": stock,
            "stock_value": stock * price if stock is not None and price else None, "stock_type": p["stock_type"],
            "est_monthly_orders": round(m_orders, 1) if m_orders is not None else None,
            "est_monthly_revenue": round(m_orders * price) if m_orders is not None and price else None,
            "days_of_stock": round(stock / (m_orders / 30), 1) if stock is not None and m_orders else None,
            "observed_at": x.get("observed_at"), "source": p["source"], "history": hist.get(p["id"], []),
        }
        products.append(row)
        cat = cats[p["category"] or "Без категории"]
        cat["products"] += 1
        cat["stock"] += stock or 0
        cat["stock_value"] += row["stock_value"] or 0
        cat["monthly_revenue"] += row["est_monthly_revenue"] or 0
        cat["reviews"] += p["reviews"] or 0
    products.sort(key=lambda r: -(r["est_monthly_revenue"] or 0))
    stocked = [r for r in products if r["stock"] is not None]
    return {
        "status": "ok",
        "shop": competitors.shop_row(prof) | {"sections": list(prof["sections"].values()),
                                              "url": f"https://uzum.uz/uz/shop/{slug}"},
        "products": products,
        "categories": sorted(({"title": k, **v} for k, v in cats.items()), key=lambda r: -r["monthly_revenue"]),
        "history": shop_hist,
        "totals": {
            "products_observed": len(products),
            "products_total": prof.get("total_products"),
            "stock_units": sum(r["stock"] for r in stocked) if stocked else None,
            "stock_value": sum(r["stock_value"] or 0 for r in stocked) if stocked else None,
            "with_stock_data": len(stocked),
            "avg_discount": prof["avg_discount"],
            "discount_share": prof["discount_share"],
            "out_of_stock": sum(1 for r in stocked if r["stock"] == 0),
            "zero_reviews": sum(1 for r in products if not r["reviews"]),
        },
        "generated_at": competitors.collector.iso(),
    }


@router.get("")
def get_store(shop: str, u=Depends(current)):
    out = profile(shop)
    if out["status"] == "invalid":
        raise HTTPException(422, "Укажите магазин Uzum: ссылку uzum.uz/uz/shop/... или его адрес.")
    return out
