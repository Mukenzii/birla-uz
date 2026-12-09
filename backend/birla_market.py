"""Birla market: Uzum categories, sellers and product comparison from the shared public dataset.

Public observations only (pub_* tables, collected from pages robots.txt allows). Nothing here reads tenant
records, and nothing invents numbers the pages do not show:
  * demand is shown as review counts (public on every card) - not as revenue;
  * seller revenue is an estimate: lifetime orders / months on Uzum (or observed order growth) x median price,
    labelled with its basis;
  * the comparison's advice is rule-based (fixed thresholds below), not a language model.
"""
import json
import statistics
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from .analytics import stamp
from .competitors import tokens
from .db import db
from .security import current

router = APIRouter(prefix="/api/birla/market")
SEP = " / "
TTL = 600
_cache: dict = {}


def cached(key, build):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    value = build()
    _cache[key] = (time.time(), value)
    return value


def _median(xs):
    xs = [x for x in xs if x is not None]
    return round(statistics.median(xs)) if xs else None


def _avg(xs, digits=2):
    xs = [x for x in xs if x is not None]
    return round(sum(xs) / len(xs), digits) if xs else None


def _pct(part, whole):
    return round(part / whole * 100, 1) if whole else 0.0


PRODUCT_COLS = ("id,title,shop_slug,shop_title,category_id,category,category_path,rating,reviews,orders_lower_bound,"
                "available,min_price,max_price,full_price,photo,stock_type")


def _products():
    def build():
        with db() as c:
            return [dict(r) for r in c.execute(
                f"SELECT {PRODUCT_COLS} FROM pub_products WHERE status='ok' AND COALESCE(archived,0)=0 AND category_path IS NOT NULL")]
    return cached("products", build)


class Agg:
    __slots__ = ("products", "shops", "reviews", "prices", "ratings", "with_reviews", "fbo", "discounted")

    def __init__(self):
        self.products = 0
        self.shops = set()
        self.reviews = 0
        self.prices = []
        self.ratings = []
        self.with_reviews = self.fbo = self.discounted = 0

    def add(self, p):
        self.products += 1
        self.shops.add(p["shop_slug"])
        self.reviews += p["reviews"] or 0
        if p["min_price"]:
            self.prices.append(p["min_price"])
        if p["rating"]:
            self.ratings.append(p["rating"])
        self.with_reviews += 1 if p["reviews"] else 0
        self.fbo += 1 if p["stock_type"] == "FBO" else 0
        self.discounted += 1 if p["full_price"] and p["min_price"] and p["full_price"] > p["min_price"] else 0

    def out(self, title, path, total_reviews):
        return {"title": title, "path": path, "products": self.products, "shops": len(self.shops),
                "reviews": self.reviews, "review_share": _pct(self.reviews, total_reviews),
                "median_price": _median(self.prices), "rating": _avg(self.ratings),
                "with_reviews": _pct(self.with_reviews, self.products), "fbo": _pct(self.fbo, self.products),
                "discounted": _pct(self.discounted, self.products)}


def categories_data():
    def build():
        items = _products()
        roots, children = defaultdict(Agg), defaultdict(Agg)
        for p in items:
            parts = p["category_path"].split(SEP)
            roots[parts[0]].add(p)
            if len(parts) > 1:
                children[(parts[0], parts[1])].add(p)
        total = sum(a.reviews for a in roots.values())
        with db() as c:
            shops = c.execute("SELECT COUNT(*) FROM pub_shops WHERE status='ok'").fetchone()[0]
            seen = c.execute("SELECT MAX(observed_at) FROM pub_products").fetchone()[0]
        out = []
        for name, a in sorted(roots.items(), key=lambda kv: -kv[1].reviews):
            row = a.out(name, name, total)
            row["children"] = sorted((ch.out(k[1], k[0] + SEP + k[1], total) for k, ch in children.items() if k[0] == name),
                                     key=lambda r: -r["reviews"])
            out.append(row)
        return {"generated_at": stamp(), "observed_at": seen,
                "totals": {"products": len(items), "shops": shops, "categories": len(roots),
                           "subcategories": len(children), "reviews": total},
                "categories": out}
    return cached("categories", build)


def _segments(items, bins=8):
    prices = sorted(p["min_price"] for p in items if p["min_price"])
    if len(prices) < bins:
        return []
    edges = [prices[0]] + [prices[int(len(prices) * k / bins)] for k in range(1, bins)] + [prices[-1] + 1]
    edges = sorted(set(edges))
    out = []
    for lo, hi in zip(edges, edges[1:]):
        seg = [p for p in items if p["min_price"] and lo <= p["min_price"] < hi]
        if not seg:
            continue
        reviews = sum(p["reviews"] or 0 for p in seg)
        out.append({"from": lo, "to": hi - 1, "products": len(seg), "reviews": reviews,
                    "reviews_per_product": round(reviews / len(seg), 1), "rating": _avg([p["rating"] for p in seg]),
                    "shops": len({p["shop_slug"] for p in seg})})
    return out


def _formula(items):
    ranked = sorted(items, key=lambda p: -(p["reviews"] or 0))
    top, rest = ranked[:10], ranked[10:] or ranked

    def stats(group):
        return {"median_price": _median([p["min_price"] for p in group]), "rating": _avg([p["rating"] for p in group]),
                "median_reviews": _median([p["reviews"] for p in group]),
                "fbo": _pct(sum(p["stock_type"] == "FBO" for p in group), len(group)),
                "discounted": _pct(sum(bool(p["full_price"] and p["min_price"] and p["full_price"] > p["min_price"]) for p in group), len(group)),
                "discount": _avg([round((1 - p["min_price"] / p["full_price"]) * 100, 1) for p in group
                                  if p["full_price"] and p["min_price"] and p["full_price"] > p["min_price"]], 1) or 0,
                "title_words": _avg([len((p["title"] or "").split()) for p in group], 1),
                "in_stock": _pct(sum(bool(p["available"]) for p in group if p["available"] is not None),
                                 sum(p["available"] is not None for p in group))}

    words = Counter()
    for p in top:
        words.update(w for w in tokens(p["title"]) if len(w) >= 4)
    return {"top": stats(top), "rest": stats(rest), "keywords": [w for w, n in words.most_common(12) if n >= 2]}


def _brief(p, rank=None):
    return {"id": p["id"], "title": p["title"], "shop": p["shop_title"], "shop_slug": p["shop_slug"], "photo": p["photo"],
            "price": p["min_price"], "full_price": p["full_price"], "rating": p["rating"], "reviews": p["reviews"],
            "stock_type": p["stock_type"], "available": p["available"], "category": p["category"], "rank": rank,
            "url": f"https://uzum.uz/ru/product/item-{p['id']}"}


def category_data(path, shop=""):
    items = [p for p in _products() if p["category_path"] == path or p["category_path"].startswith(path + SEP)]
    if not items:
        raise HTTPException(404, "Категория не найдена")
    ranked = sorted(items, key=lambda p: -(p["reviews"] or 0))
    depth = path.count(SEP) + 1
    children = defaultdict(Agg)
    for p in items:
        parts = p["category_path"].split(SEP)
        if len(parts) > depth:
            children[parts[depth]].add(p)
    agg = Agg()
    for p in items:
        agg.add(p)
    total = agg.reviews
    shops = Counter(p["shop_title"] or p["shop_slug"] for p in items)
    shop_reviews = Counter()
    for p in items:
        shop_reviews[p["shop_title"] or p["shop_slug"]] += p["reviews"] or 0
    mine = [_brief(p, i + 1) for i, p in enumerate(ranked) if shop and (p["shop_slug"] or "").lower() == shop][:30]
    return {
        "path": path, "generated_at": stamp(), "summary": agg.out(path.split(SEP)[-1], path, total),
        "children": sorted((a.out(k, path + SEP + k, total) for k, a in children.items()), key=lambda r: -r["reviews"]),
        "segments": _segments(items), "formula": _formula(items),
        "top": [_brief(p, i + 1) for i, p in enumerate(ranked[:30])],
        "leaders": [{"shop": s, "reviews": r, "products": shops[s], "share": _pct(r, total)} for s, r in shop_reviews.most_common(10)],
        "mine": mine,
    }


# ------------------------------------------------------------------ sellers
def _months(registered, observed):
    def parse(v):
        try:
            d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            return None
    start, seen = parse(registered), parse(observed) or datetime.now(timezone.utc)
    return max((seen - start).days / 30.44, 1.0) if start else None


def shops_index():
    def build():
        top_cat = defaultdict(Counter)
        for p in _products():
            top_cat[p["shop_slug"]][p["category_path"].split(SEP)[0]] += 1
        with db() as c:
            rows = [dict(r) for r in c.execute(
                """SELECT slug,title,rating,reviews,orders,total_products,official,registered_at,observed_at,median_price,orders_per_day
                   FROM pub_shops WHERE status='ok'""")]
        out = []
        for r in rows:
            if r["orders_per_day"] is not None:
                monthly, basis = r["orders_per_day"] * 30, "growth"
            else:
                months = _months(r["registered_at"], r["observed_at"])
                monthly, basis = (r["orders"] / months, "lifetime") if months and r["orders"] is not None else (None, None)
            cats = top_cat.get(r["slug"])
            out.append({"slug": r["slug"], "title": r["title"] or r["slug"], "rating": r["rating"], "reviews": r["reviews"],
                        "orders": r["orders"], "products": r["total_products"], "official": bool(r["official"]),
                        "registered_at": r["registered_at"], "median_price": r["median_price"],
                        "monthly_orders": round(monthly, 1) if monthly is not None else None,
                        "monthly_revenue": round(monthly * r["median_price"]) if monthly is not None and r["median_price"] else None,
                        "basis": basis, "category": cats.most_common(1)[0][0] if cats else None,
                        "url": f"https://uzum.uz/ru/shop/{r['slug']}"})
        return out
    return cached("shops", build)


SHOP_SORTS = {"revenue": "monthly_revenue", "orders": "orders", "rating": "rating", "products": "products", "reviews": "reviews"}


def shops_data(q="", sort="revenue", category="", page=0, size=25):
    items = shops_index()
    if category:
        items = [s for s in items if s["category"] == category]
    if q:
        ql = q.lower()
        items = [s for s in items if ql in (s["title"] or "").lower() or ql in s["slug"].lower()]
    key = SHOP_SORTS[sort]
    items = sorted(items, key=lambda s: (s[key] is None, -(s[key] or 0)))
    revenue = [s["monthly_revenue"] for s in items if s["monthly_revenue"]]
    cats = Counter(s["category"] for s in shops_index() if s["category"])
    return {"generated_at": stamp(), "total": len(items), "page": page, "size": size,
            "totals": {"shops": len(items), "monthly_revenue": sum(revenue), "with_estimate": len(revenue),
                       "avg_revenue": round(sum(revenue) / len(revenue)) if revenue else None,
                       "monthly_orders": round(sum(s["monthly_orders"] or 0 for s in items)),
                       "official": sum(s["official"] for s in items)},
            "categories": [c for c, _ in cats.most_common()],
            "rows": items[page * size:(page + 1) * size]}


# ------------------------------------------------------------------ product comparison
def _product(pid):
    with db() as c:
        p = c.execute(f"SELECT {PRODUCT_COLS} FROM pub_products WHERE id=?", (pid,)).fetchone()
        if not p:
            raise HTTPException(404, "Товар не найден в собранных данных")
        p = dict(p)
        variants = c.execute("SELECT COUNT(*) FROM pub_listing_variants WHERE product_id=?", (pid,)).fetchone()[0]
        hist = [dict(r) for r in c.execute(
            """SELECT substr(observed_at,1,10) day,MIN(sell_price) price,MAX(reviews) reviews,MAX(rating) rating,MAX(available) available
               FROM pub_product_obs WHERE product_id=? GROUP BY day ORDER BY day DESC LIMIT 90""", (pid,))][::-1]
    same = sorted((x for x in _products() if x["category_id"] == p["category_id"]), key=lambda x: -(x["reviews"] or 0))
    rank = next((i + 1 for i, x in enumerate(same) if x["id"] == p["id"]), None)
    growth = None
    if len(hist) >= 2 and hist[0]["reviews"] is not None and hist[-1]["reviews"] is not None:
        span = (datetime.fromisoformat(hist[-1]["day"]) - datetime.fromisoformat(hist[0]["day"])).days
        if span >= 3:
            growth = round((hist[-1]["reviews"] - hist[0]["reviews"]) / span * 30, 1)
    return {**_brief(p, rank), "category_size": len(same), "variants": variants or None, "history": hist,
            "reviews_30d": growth, "title_words": len((p["title"] or "").split()), "category_path": p["category_path"],
            "_tokens": tokens(p["title"])}


def advice(a, b):
    """Fixed-threshold tips for product `a` (yours) against `b` (the rival)."""
    tips = []

    def add(tone, code, text):
        tips.append({"tone": tone, "code": code, "text": text})

    if a["price"] and b["price"]:
        diff = (a["price"] - b["price"]) / b["price"] * 100
        if diff >= 10:
            add("warning", "price_high", f"Ваша цена выше на {round(diff)}%. Проверьте, оправдана ли разница, или дайте скидку.")
        elif diff <= -10:
            add("success", "price_low", f"Ваша цена ниже на {round(-diff)}% — есть запас, чтобы поднять цену.")
    if a["rating"] and b["rating"] and b["rating"] - a["rating"] >= 0.2:
        add("danger", "rating", f"Рейтинг ниже: {a['rating']} против {b['rating']}. Разберите отзывы с низкой оценкой.")
    ra, rb = a["reviews"] or 0, b["reviews"] or 0
    if rb >= max(10, ra * 2):
        add("warning", "reviews", f"У конкурента больше отзывов ({rb} против {ra}). Просите отзыв после выдачи заказа.")
    if b["full_price"] and b["price"] and b["full_price"] > b["price"] and not (a["full_price"] and a["price"] and a["full_price"] > a["price"]):
        add("neutral", "discount", "Конкурент показывает зачёркнутую цену, у вас скидки нет.")
    if b["stock_type"] == "FBO" and a["stock_type"] == "FBS":
        add("warning", "fbo", "Конкурент продаёт со склада Uzum (FBO): доставка быстрее, карточка выше в выдаче.")
    if b["available"] == 0 and (a["available"] or 0) > 0:
        add("success", "rival_out", "У конкурента нет в наличии — сейчас хорошее время для продвижения.")
    if a["available"] == 0:
        add("danger", "out", "Ваш товар закончился — карточка теряет позиции.")
    missing = [w for w in b["_tokens"] - a["_tokens"] if len(w) >= 4][:6]
    if missing:
        add("neutral", "keywords", "Слова из названия конкурента, которых нет у вас: " + ", ".join(sorted(missing)) + ".")
    if b["title_words"] - a["title_words"] >= 3:
        add("neutral", "title", f"Название короче, чем у конкурента ({a['title_words']} слов против {b['title_words']}).")
    if (b["variants"] or 0) > (a["variants"] or 0) + 1:
        add("neutral", "variants", f"У конкурента больше вариантов: {b['variants']} против {a['variants'] or 1}.")
    if b["reviews_30d"] is not None and a["reviews_30d"] is not None and b["reviews_30d"] > max(2, a["reviews_30d"] * 1.5):
        add("warning", "demand", f"Отзывы у конкурента растут быстрее: +{b['reviews_30d']} против +{a['reviews_30d']} за 30 дней.")
    return tips


def compare_data(a_id, b_id):
    a, b = _product(a_id), _product(b_id)
    tips = advice(a, b)
    # Only values both cards show are compared; lower is better for price and rank.
    pairs = [("Цена", a["price"], b["price"], -1), ("Рейтинг", a["rating"], b["rating"], 1),
             ("Отзывы", a["reviews"], b["reviews"], 1), ("Место в категории", a["rank"], b["rank"], -1)]
    points = [(n, (x - y) * sign > 0 if x != y else None) for n, x, y, sign in pairs if x is not None and y is not None]
    for p in (a, b):
        p.pop("_tokens")
    return {"generated_at": stamp(), "mine": a, "rival": b, "tips": tips,
            "score": {"wins": sum(1 for _, w in points if w), "total": len(points),
                      "points": [{"name": n, "mine": w} for n, w in points]}}


def rivals_data(pid, limit=8):
    me = _product(pid)
    mine = tokens(me["title"])
    out = []
    for p in _products():
        if p["category_id"] is None or p["id"] == pid or p["shop_slug"] == me["shop_slug"]:
            continue
        if me["category_path"] and p["category_path"] != me["category_path"]:
            continue
        words = tokens(p["title"])
        sim = len(mine & words) / len(mine | words) if mine and words else 0
        price = 1 - min(1, abs((p["min_price"] or 0) - (me["price"] or 0)) / max(me["price"] or 1, 1)) if me["price"] else 0
        # Same leaf category is guaranteed above; the rest of the match is title words and price.
        score = 0.4 + sim * 0.35 + price * 0.25
        out.append((score, p))
    out.sort(key=lambda x: -x[0])
    return {"product": {k: v for k, v in me.items() if not k.startswith("_")},
            "rivals": [{**_brief(p), "match": round(s * 100)} for s, p in out[:limit]]}


def search_products(q, shop="", limit=20):
    if shop:
        items = sorted((p for p in _products() if (p["shop_slug"] or "").lower() == shop), key=lambda p: -(p["reviews"] or 0))
        if q:
            items = [p for p in items if q.lower() in (p["title"] or "").lower()]
        return {"rows": [_brief(p) for p in items[:200]]}
    if len(q) < 2:
        return {"rows": []}
    if q.isdigit():
        hit = [p for p in _products() if p["id"] == q]
        if hit:
            return {"rows": [_brief(hit[0])]}
    ql = q.lower()
    items = sorted((p for p in _products() if ql in (p["title"] or "").lower()), key=lambda p: -(p["reviews"] or 0))
    return {"rows": [_brief(p) for p in items[:limit]]}


# ------------------------------------------------------------------ routes
def _text(v, n=300):
    if len(v) > n:
        raise HTTPException(422, "Слишком длинный запрос.")
    return v.strip()


@router.get("/categories")
def categories(u=Depends(current)):
    return categories_data()


@router.get("/category")
def category(path: str, shop: str = "", u=Depends(current)):
    return category_data(_text(path, 600), _text(shop, 100).lower())


@router.get("/shops")
def shops(q: str = "", sort: str = "revenue", category: str = "", page: int = 0, u=Depends(current)):
    if sort not in SHOP_SORTS or not 0 <= page <= 10000:
        raise HTTPException(422, "Неверные параметры.")
    return shops_data(_text(q, 100), sort, _text(category, 200), page)


@router.get("/products")
def products(q: str = "", shop: str = "", u=Depends(current)):
    return search_products(_text(q, 100), _text(shop, 100).lower())


@router.get("/rivals")
def rivals(id: str, u=Depends(current)):
    return rivals_data(_text(id, 20))


@router.get("/compare")
def compare(a: str, b: str, u=Depends(current)):
    if a == b:
        raise HTTPException(422, "Выберите два разных товара.")
    return compare_data(_text(a, 20), _text(b, 20))
