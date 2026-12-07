"""Read-side of the shared public-market dataset. Server-side paging only."""
import json
import os

from .collector import get_flag, now
from .db import db

PAGE_MAX = 100
SHOP_SORTS = {
    "orders": "orders DESC", "orders_per_day": "orders_per_day IS NULL, orders_per_day DESC",
    "revenue": "revenue_per_day_est IS NULL, revenue_per_day_est DESC", "reviews": "reviews DESC",
    "rating": "rating DESC", "products": "total_products DESC", "observed": "observed_at DESC",
}
PRODUCT_SORTS = {
    "reviews": "reviews IS NULL, reviews DESC", "price": "min_price IS NULL, min_price DESC",
    "price_asc": "min_price IS NULL, min_price", "rating": "rating IS NULL, rating DESC",
    "observed": "observed_at DESC", "orders": "orders_counter IS NULL, orders_counter DESC",
}


def paging(page, size):
    size = max(1, min(int(size or 25), PAGE_MAX))
    page = max(0, int(page or 0))
    return page, size


def like(q):
    return "%" + (q or "").strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")[:100] + "%"


def status():
    with db() as c:
        def one(sql, *a):
            return c.execute(sql, a).fetchone()[0]
        targets = {}
        for r in c.execute("SELECT kind,status,COUNT(*) n FROM pub_targets GROUP BY kind,status"):
            targets.setdefault(r["kind"], {})[r["status"]] = r["n"]
        due = {r["kind"]: r["n"] for r in c.execute("SELECT kind,COUNT(*) n FROM pub_targets WHERE next_run<=? GROUP BY kind", (now(),))}
        maps = {r["kind"]: {"total": r["n"], "done": r["done"], "found": r["found"]}
                for r in c.execute("SELECT kind,COUNT(*) n,SUM(status='done') done,SUM(found) found FROM pub_sitemaps GROUP BY kind")}
        flags = {k: get_flag(c, k) for k in ("enabled", "paused_reason", "hold_until", "last_success", "last_error", "index_at")}
        shops = targets.get("shop", {})
        products = targets.get("product", {})
        observed_shops = one("SELECT COUNT(*) FROM pub_shops WHERE status='ok'")
        out = {
            "enabled": flags["enabled"] == "1",
            "paused_reason": flags["paused_reason"],
            "hold_until": float(flags["hold_until"]) if flags["hold_until"] and float(flags["hold_until"]) > now() else None,
            "last_success": flags["last_success"],
            "last_error": flags["last_error"],
            "sitemaps": maps,
            "shops": {"discovered": sum(shops.values()), "observed": observed_shops, "errors": shops.get("error", 0),
                      "gone": shops.get("gone", 0), "due": due.get("shop", 0),
                      "with_estimate": one("SELECT COUNT(*) FROM pub_shops WHERE orders_per_day IS NOT NULL")},
            "products": {"discovered": sum(products.values()), "page_observed": one("SELECT COUNT(*) FROM pub_products WHERE source='product_page'"),
                         "listing_observed": one("SELECT COUNT(*) FROM pub_products WHERE source='shop_listing'"),
                         "errors": products.get("error", 0), "gone": products.get("gone", 0), "due": due.get("product", 0)},
            "observations": one("SELECT COUNT(*) FROM pub_shop_obs") + one("SELECT COUNT(*) FROM pub_product_obs"),
            "interval_seconds": float(os.getenv("FALAQ_COLLECT_INTERVAL", "2.0")),
            "worker": os.getenv("FALAQ_COLLECTOR", "1") != "0",
        }
        product_maps = maps.get("products", {})
        out["product_sitemaps_pending"] = (product_maps.get("total") or 0) - (product_maps.get("done") or 0)
        out["recent_errors"] = [dict(r) for r in c.execute(
            "SELECT kind,entity_id,url,last_error,attempts FROM pub_targets WHERE status='error' ORDER BY rowid DESC LIMIT 20")]
    return out


def shops(q="", sort="orders", page=0, size=25, official=None):
    page, size = paging(page, size)
    order = SHOP_SORTS.get(sort, SHOP_SORTS["orders"])
    where = "status='ok' AND (title LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')"
    args = [like(q), like(q)]
    if official is not None:
        where += " AND official=?"
        args.append(int(official))
    with db() as c:
        total = c.execute(f"SELECT COUNT(*) FROM pub_shops WHERE {where}", args).fetchone()[0]
        rows = [dict(r) for r in c.execute(
            f"""SELECT slug,id,title,rating,reviews,orders,total_products,official,brand,registered_at,observed_at,
                       median_price,orders_delta,window_days,orders_per_day,revenue_per_day_est
                FROM pub_shops WHERE {where} ORDER BY {order}, slug LIMIT ? OFFSET ?""", args + [size, page * size])]
    return {"rows": rows, "total": total, "page": page, "size": size}


def shop(slug):
    with db() as c:
        row = c.execute("SELECT * FROM pub_shops WHERE slug=?", (slug,)).fetchone()
        if not row:
            return None
        out = dict(row)
        out["categories"] = json.loads(out["categories"] or "[]")
        out["history"] = [dict(r) for r in c.execute(
            "SELECT observed_at,orders,reviews,rating,total_products,median_price FROM pub_shop_obs WHERE slug=? ORDER BY observed_at DESC LIMIT 120", (slug,))][::-1]
        out["products"] = [dict(r) for r in c.execute(
            """SELECT id,title,min_price,full_price,rating,reviews,stock_type,observed_at,source,category
               FROM pub_products WHERE shop_slug=? ORDER BY reviews IS NULL, reviews DESC LIMIT 100""", (slug,))]
    return out


def products(q="", sort="reviews", page=0, size=25, shop_slug="", category_id=None):
    page, size = paging(page, size)
    order = PRODUCT_SORTS.get(sort, PRODUCT_SORTS["reviews"])
    where = "status='ok' AND title LIKE ? ESCAPE '\\'"
    args = [like(q)]
    if shop_slug:
        where += " AND shop_slug=?"
        args.append(shop_slug)
    if category_id is not None:
        where += " AND category_id=?"
        args.append(int(category_id))
    with db() as c:
        total = c.execute(f"SELECT COUNT(*) FROM pub_products WHERE {where}", args).fetchone()[0]
        rows = [dict(r) for r in c.execute(
            f"""SELECT id,title,shop_slug,shop_title,category,category_id,rating,reviews,orders_counter,available,
                       min_price,max_price,full_price,photo,stock_type,observed_at,source,orders_lower_bound
                FROM pub_products WHERE {where} ORDER BY {order}, id LIMIT ? OFFSET ?""", args + [size, page * size])]
    return {"rows": rows, "total": total, "page": page, "size": size}


def product(pid):
    with db() as c:
        row = c.execute("SELECT * FROM pub_products WHERE id=?", (pid,)).fetchone()
        if not row:
            return None
        out = dict(row)
        history = [dict(r) for r in c.execute(
            """SELECT observed_at,source,sell_price,max_price,full_price,available,rating,reviews,orders_counter,skus,orders_lower_bound
               FROM pub_product_obs WHERE product_id=? ORDER BY observed_at DESC LIMIT 120""", (pid,))][::-1]
        out["skus"] = next((json.loads(h["skus"]) for h in reversed(history) if h["skus"]), [])
        for h in history:
            h.pop("skus")
        out["history"] = history
        out["shop_observed"] = bool(out["shop_slug"] and c.execute(
            "SELECT 1 FROM pub_shops WHERE slug=? AND status='ok'", (out["shop_slug"],)).fetchone())
    return out


def categories():
    sections = {}
    with db() as c:
        for r in c.execute("SELECT slug,categories FROM pub_shops WHERE status='ok' AND categories IS NOT NULL"):
            for cat in json.loads(r["categories"] or "[]"):
                s = sections.setdefault(cat["id"], {"id": cat["id"], "title": cat.get("title"), "shops": 0, "products": 0})
                s["shops"] += 1
                s["products"] += cat.get("products") or 0
        leaves = [dict(r) for r in c.execute(
            """SELECT category_id id,category title,MAX(category_path) path,COUNT(*) products,COUNT(DISTINCT shop_slug) shops,
                      MIN(min_price) min_price,CAST(AVG(min_price) AS INTEGER) avg_price,MAX(min_price) max_price,SUM(reviews) reviews
               FROM pub_products WHERE category_id IS NOT NULL AND status='ok' GROUP BY category_id ORDER BY products DESC LIMIT 500""")]
    return {"sections": sorted(sections.values(), key=lambda s: -s["products"]), "leaves": leaves}


def rising(limit=50):
    """Comparable observations only: same page kind, 20 h - 8 days apart."""
    with db() as c:
        shops_rows = [dict(r) for r in c.execute(
            """SELECT slug,title,orders,orders_delta,window_days,orders_per_day,revenue_per_day_est,median_price,observed_at
               FROM pub_shops WHERE orders_per_day IS NOT NULL AND status='ok' ORDER BY orders_per_day DESC LIMIT ?""", (limit,))]
        product_rows = [dict(r) for r in c.execute(
            """WITH recent AS (
                 SELECT product_id,observed_at,reviews,sell_price,
                        ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY observed_at DESC) newest,
                        ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY observed_at) oldest
                 FROM pub_product_obs WHERE source='shop_listing' AND reviews IS NOT NULL
                   AND observed_at >= strftime('%Y-%m-%dT%H:%M:%S+00:00','now','-8 days'))
               SELECT p.id,p.title,p.shop_slug,p.shop_title,a.reviews,a.sell_price,
                      a.reviews-b.reviews reviews_delta,
                      ROUND((julianday(substr(a.observed_at,1,19))-julianday(substr(b.observed_at,1,19))),2) window_days
               FROM recent a JOIN recent b ON a.product_id=b.product_id AND a.newest=1 AND b.oldest=1
               JOIN pub_products p ON p.id=a.product_id
               WHERE julianday(substr(a.observed_at,1,19))-julianday(substr(b.observed_at,1,19)) >= 0.83
                 AND a.reviews>=b.reviews
               ORDER BY (a.reviews-b.reviews)*1.0/(julianday(substr(a.observed_at,1,19))-julianday(substr(b.observed_at,1,19))) DESC
               LIMIT ?""", (limit,))]
    for r in product_rows:
        r["reviews_per_day"] = round(r["reviews_delta"] / r["window_days"], 2) if r["window_days"] else None
    return {"shops": shops_rows, "products": product_rows}


def watched(keys):
    shop_slugs = [k[5:] for k in keys if k.startswith("shop:")]
    product_ids = [k[8:] for k in keys if k.startswith("product:")]
    with db() as c:
        s = [dict(r) for r in c.execute(
            f"SELECT slug,title,orders,orders_per_day,revenue_per_day_est,rating,reviews,observed_at FROM pub_shops WHERE slug IN ({','.join('?' * len(shop_slugs))})",
            shop_slugs)] if shop_slugs else []
        p = [dict(r) for r in c.execute(
            f"SELECT id,title,shop_title,min_price,reviews,rating,available,observed_at FROM pub_products WHERE id IN ({','.join('?' * len(product_ids))})",
            product_ids)] if product_ids else []
    return {"shops": s, "products": p}
