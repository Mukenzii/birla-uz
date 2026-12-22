"""Competitor analysis over the shared public Uzum dataset (public shop/product pages only).

Pipeline for one seller store:
  1. Profile    sections (shop page category counts), leaf categories (product pages),
                title tokens (listed products), price level, rating, reviews, assortment.
  2. Candidates shops that share a section or a leaf category with the seller.
  3. Similarity with leaf data on both sides: 0.45*(0.6*leaf + 0.4*section) + 0.35*text + 0.20*price;
                otherwise 0.30*(0.5*section) + 0.50*text + 0.20*price (text = TF-IDF cosine of titles,
                price = exp(-|ln(price_a/price_b)|)).
  4. Revenue    monthly estimate = monthly orders * average order price, where
                - monthly orders = observed counter growth per day * 30 (two comparable visits), else
                  lifetime orders / months since registration (lifetime average);
                - average order price = review-weighted mean of listed prices (reviews+1).
                Every revenue figure is an estimate from public counters, never verified revenue.
  5. Rank       threat = similarity^2 * sqrt(revenue / max candidate revenue); main competitor = top.
                A shop only counts as related if titles overlap (TF-IDF >= 0.08) or leaf categories do (>= 0.2).
  6. Tips       rule checks seller vs main competitor and vs the top-5 group, each with its numbers.

Nothing here touches another seller's private data; only what Uzum shows publicly.
"""
from __future__ import annotations

import json
import math
import re
import statistics
import time
from collections import Counter
from datetime import datetime, timezone

from . import collector
from .db import db

W_CATEGORY, W_TEXT, W_PRICE = 0.45, 0.35, 0.20
W_CATEGORY_COARSE, W_TEXT_COARSE = 0.30, 0.50
MIN_SECTION_ONLY = 0.8
MIN_SIMILARITY = 0.12
MIN_TEXT, MIN_LEAF = 0.08, 0.2
TOP = 10
MAX_CANDIDATES = 400
TOKEN_RE = re.compile(r"[^\W\d_]{3,}", re.UNICODE)
STOP = set("""uchun bilan va yoki dan ning dona sm mm ml litr gr kg ta lik li hamda ham
для или как это шт см мм мл гр кг набор новый the and for with set new pcs""".split())


# ------------------------------------------------------------------ helpers
APOSTROPHES = re.compile(r"[\'‘’ʻʼ`]")


def tokens(title: str | None) -> set[str]:
    text = APOSTROPHES.sub("", (title or "").lower())
    return {t for t in TOKEN_RE.findall(text) if t not in STOP}


def cosine(a: dict, b: dict) -> float:
    if not a or not b:
        return 0.0
    dot = sum(v * b.get(k, 0) for k, v in a.items())
    na = math.sqrt(sum(v * v for v in a.values()))
    nb = math.sqrt(sum(v * v for v in b.values()))
    return dot / (na * nb) if na and nb else 0.0


def price_closeness(a: float | None, b: float | None) -> float:
    if not a or not b or a <= 0 or b <= 0:
        return 0.0
    return math.exp(-abs(math.log(a / b)))


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def normalize_shop(value: str) -> str | None:
    """Accept a slug or an uzum.uz shop URL."""
    value = (value or "").strip()
    if value.startswith("http"):
        hit = collector.canonical(value)
        return hit[1] if hit and hit[0] == "shop" else None
    value = value.lower().strip("/")
    return value if re.fullmatch(r"[a-z0-9_.\-]{1,100}", value) else None


# ------------------------------------------------------------------ own shops
BRAND_STOP = {"shop", "store", "market", "uz", "official", "magazin", "dokon", "do'kon", "savdo", "the", "best"}


def name_parts(title: str | None, slug: str | None = None) -> tuple[str, str]:
    """(compact name, first meaningful word) — letters/digits only, apostrophes dropped."""
    raw = APOSTROPHES.sub("", (title or slug or "").lower())
    words = [w for w in re.split(r"[^0-9a-zа-яёўқғҳ]+", raw) if w and w not in BRAND_STOP]
    return "".join(words), (words[0] if words else "")


def same_brand(a: dict, b: dict) -> bool:
    """Shops that carry the seller's own brand name (Falaq_Nashr / Falaqnashr / Falaq oilasi) are the
    seller's other storefronts, not competitors. Uzum exposes no shared seller id, so the name decides;
    the user can override it per shop."""
    ca, fa = name_parts(a.get("title"), a.get("slug"))
    cb, fb = name_parts(b.get("title"), b.get("slug"))
    if not ca or not cb:
        return False
    if ca == cb:
        return True
    brand = fa if len(fa) >= 4 else ""
    return bool(brand) and (fb == brand or cb.startswith(brand) or ca.startswith(fb if len(fb) >= 4 else "\0"))


def own_overrides(c, tenant: str | None, seller_slug: str) -> dict[str, bool]:
    if not tenant:
        return {}
    return {r["slug"]: bool(r["mine"]) for r in c.execute(
        "SELECT slug,mine FROM birla_own_shops WHERE tenant_id=? AND seller_slug=?", (tenant, seller_slug))}


# ------------------------------------------------------------------ profiles
def load_profiles(c, slugs: list[str]) -> dict[str, dict]:
    if not slugs:
        return {}
    marks = ",".join("?" * len(slugs))
    out = {}
    for r in c.execute(f"SELECT * FROM pub_shops WHERE status='ok' AND slug IN ({marks})", slugs):
        sections = {}
        for cat in json.loads(r["categories"] or "[]"):
            if cat.get("id") is not None:
                sections[str(cat["id"])] = {"title": cat.get("title"), "products": cat.get("products") or 0}
        out[r["slug"]] = {**dict(r), "sections": sections, "leaves": Counter(), "leaf_titles": {},
                          "products": [], "tokens": Counter()}
    for p in c.execute(
            f"""SELECT id,title,shop_slug,category_id,category,rating,reviews,orders_counter,min_price,full_price,
                       photo,stock_type,source,orders_lower_bound FROM pub_products
                WHERE status='ok' AND shop_slug IN ({marks})""", slugs):
        prof = out.get(p["shop_slug"])
        if not prof:
            continue
        p = dict(p)
        p["tokens"] = tokens(p["title"])
        prof["products"].append(p)
        prof["tokens"].update(p["tokens"])
        if p["category_id"] is not None:
            prof["leaves"][str(p["category_id"])] += 1
            prof["leaf_titles"][str(p["category_id"])] = p["category"]
    for prof in out.values():
        finish_profile(prof)
    return out


def finish_profile(prof: dict) -> None:
    prods = prof["products"]
    prices = [p["min_price"] for p in prods if p["min_price"]]
    weighted = [(p["min_price"], (p["reviews"] or 0) + 1) for p in prods if p["min_price"]]
    prof["avg_price"] = (round(sum(v * w for v, w in weighted) / sum(w for _, w in weighted))
                         if weighted else prof.get("median_price"))
    prof["listed"] = len(prods)
    prof["discount_share"] = share(prods, lambda p: p["full_price"] and p["min_price"]
                                   and p["full_price"] > p["min_price"] * 1.01)
    discounts = [1 - p["min_price"] / p["full_price"] for p in prods
                 if p["full_price"] and p["min_price"] and p["full_price"] > p["min_price"] * 1.01]
    prof["avg_discount"] = round(statistics.mean(discounts), 3) if discounts else 0.0
    typed = [p for p in prods if p["stock_type"]]
    prof["fbo_share"] = share(typed, lambda p: p["stock_type"] == "FBO") if typed else None
    prof["zero_review_share"] = share(prods, lambda p: not p["reviews"])
    prof["section_vec"] = {k: v["products"] for k, v in prof["sections"].items()}
    prof["revenue"] = revenue_estimate(prof)
    prof["median_listed_price"] = int(statistics.median(prices)) if prices else None


def share(items, test) -> float:
    return round(sum(1 for i in items if test(i)) / len(items), 3) if items else 0.0


def revenue_estimate(prof: dict, now: datetime | None = None) -> dict:
    price = prof.get("avg_price") or prof.get("median_price")
    if prof.get("orders_per_day") is not None:
        monthly_orders, basis = prof["orders_per_day"] * 30, "growth"
    else:
        start = parse_time(prof.get("registered_at"))
        seen = parse_time(prof.get("observed_at")) or now or datetime.now(timezone.utc)
        if not start or prof.get("orders") is None:
            return {"monthly_orders": None, "monthly_revenue": None, "avg_price": price, "basis": None,
                    "months_active": None}
        months = max((seen - start).days / 30.44, 1.0)
        monthly_orders, basis = prof["orders"] / months, "lifetime"
    return {
        "monthly_orders": round(monthly_orders, 1),
        "monthly_revenue": round(monthly_orders * price) if price else None,
        "avg_price": price,
        "basis": basis,
        "window_days": prof.get("window_days"),
        "months_active": None if basis == "growth" else round(months, 1),
    }


# ------------------------------------------------------------------ candidates and similarity
def candidate_slugs(c, seller: dict, *, preview=False) -> list[str]:
    sections = set(seller["sections"])
    scored = []
    for r in c.execute("SELECT slug,categories FROM pub_shops WHERE status='ok' AND slug!=?", (seller["slug"],)):
        vec = {str(x.get("id")): x.get("products") or 0 for x in json.loads(r["categories"] or "[]")}
        if sections & set(vec):
            scored.append((cosine(seller["section_vec"], vec), r["slug"]))
    found = {s for _, s in sorted(scored, reverse=True)[:MAX_CANDIDATES]}
    if not preview:
        found |= keyword_shops(c, seller)
    leaves = list(seller["leaves"])
    if leaves:
        marks = ",".join("?" * len(leaves))
        found |= {r[0] for r in c.execute(
            f"""SELECT shop_slug FROM pub_products WHERE status='ok' AND shop_slug IS NOT NULL AND shop_slug!=?
                AND category_id IN ({marks}) GROUP BY shop_slug ORDER BY COUNT(*) DESC LIMIT ?""",
            [seller["slug"], *leaves, MAX_CANDIDATES])}
    return sorted(found)


def keyword_shops(c, seller: dict, words=5, per_word=60) -> set[str]:
    """Shops whose listed titles contain the seller's most characteristic words (any section)."""
    common = Counter()
    for t in seller["tokens"]:
        common[t] = seller["tokens"][t]
    found: set[str] = set()
    picked = 0
    for word, _ in common.most_common(25):
        if len(word) < 4:
            continue
        rows = c.execute("""SELECT shop_slug,COUNT(*) n FROM pub_products WHERE status='ok' AND shop_slug IS NOT NULL
                            AND shop_slug!=? AND replace(replace(replace(replace(lower(title),'''',''),'ʻ',''),'’',''),'‘','')
                            LIKE ? GROUP BY shop_slug ORDER BY n DESC LIMIT ?""",
                         (seller["slug"], f"%{word}%", per_word + 1)).fetchall()
        if len(rows) > per_word:  # too generic a word to signal a niche
            continue
        found |= {r[0] for r in rows}
        picked += 1
        if picked >= words:
            break
    return found


def tfidf(profiles: list[dict]) -> list[dict]:
    docs = [set(p["tokens"]) for p in profiles]
    n = len(docs)
    df = Counter(t for d in docs for t in d)
    out = []
    for p in profiles:
        out.append({t: (1 + math.log(v)) * math.log((1 + n) / (1 + df[t])) for t, v in p["tokens"].items()})
    return out


def similarity(seller: dict, other: dict, text_sim: float) -> dict:
    """Leaf categories are precise; top-level sections are coarse (e.g. all of "Health"), so without
    leaf data the section signal is halved and product titles carry more weight."""
    section = cosine(seller["section_vec"], other["section_vec"])
    leaf = cosine(seller["leaves"], other["leaves"]) if seller["leaves"] and other["leaves"] else None
    price = price_closeness(seller.get("avg_price"), other.get("avg_price"))
    if leaf is not None:
        category = 0.6 * leaf + 0.4 * section
        total = W_CATEGORY * category + W_TEXT * text_sim + W_PRICE * price
    else:
        category = 0.5 * section
        total = W_CATEGORY_COARSE * category + W_TEXT_COARSE * text_sim + W_PRICE * price
    # Titles of books (and other unique-title goods) rarely share words, so a strong section match also
    # counts while the other shop's leaf categories are still unknown; leaf data refines it later.
    related = text_sim >= MIN_TEXT or (leaf or 0) >= MIN_LEAF or (leaf is None and section >= MIN_SECTION_ONLY)
    if not related:
        total = 0.0
    return {"total": round(total, 3), "category": round(category, 3), "leaf": None if leaf is None else round(leaf, 3),
            "section": round(section, 3), "text": round(text_sim, 3), "price": round(price, 3)}


# ------------------------------------------------------------------ public summary rows
def shop_row(p: dict) -> dict:
    return {k: p.get(k) for k in ("slug", "title", "rating", "reviews", "orders", "total_products", "official",
                                  "registered_at", "observed_at", "avg_price", "listed", "discount_share",
                                  "avg_discount", "fbo_share", "zero_review_share")} | {"revenue": p["revenue"]}


def top_products(p: dict, limit=5) -> list[dict]:
    ranked = sorted(p["products"], key=lambda x: ((x["orders_counter"] or 0), (x["reviews"] or 0)), reverse=True)
    return [{k: x[k] for k in ("id", "title", "min_price", "full_price", "rating", "reviews", "orders_counter",
                               "category", "photo", "orders_lower_bound")} for x in ranked[:limit]]


def history(c, slugs: list[str]) -> dict:
    out = {s: [] for s in slugs}
    if slugs:
        marks = ",".join("?" * len(slugs))
        for r in c.execute(f"""SELECT slug,observed_at,orders,reviews,rating,median_price FROM pub_shop_obs
                               WHERE slug IN ({marks}) ORDER BY observed_at""", slugs):
            out[r["slug"]].append({k: r[k] for k in ("observed_at", "orders", "reviews", "rating", "median_price")})
    return out


# ------------------------------------------------------------------ tips
def tips(seller: dict, main: dict | None, group: list[dict]) -> list[dict]:
    if not main:
        return []
    out = []

    def add(code, impact, **data):
        out.append({"code": code, "impact": impact, "competitor": main["title"], **data})

    sp, cp = seller.get("avg_price"), main.get("avg_price")
    sr, cr = seller.get("rating") or 0, main.get("rating") or 0
    if sp and cp:
        diff = sp / cp - 1
        if diff > 0.15 and sr <= cr:
            add("price_high", 3, seller_price=sp, competitor_price=cp, diff=round(diff, 3))
        elif diff < -0.15 and sr >= cr:
            add("price_low", 2, seller_price=sp, competitor_price=cp, diff=round(diff, 3))
    if cr - sr >= 0.1:
        weak = sorted([p for p in seller["products"] if p["reviews"] and p["rating"]], key=lambda p: p["rating"])[:3]
        add("rating_gap", 3, seller_rating=sr, competitor_rating=cr,
            products=[{"id": p["id"], "title": p["title"], "rating": p["rating"], "reviews": p["reviews"]} for p in weak])
    s_rate = (seller.get("reviews") or 0) / seller["orders"] if seller.get("orders") else None
    c_rate = (main.get("reviews") or 0) / main["orders"] if main.get("orders") else None
    if s_rate is not None and c_rate and s_rate < c_rate * 0.7:
        add("review_rate", 2, seller_rate=round(s_rate, 3), competitor_rate=round(c_rate, 3))
    s_n, c_n = seller.get("total_products") or seller["listed"], main.get("total_products") or main["listed"]
    if s_n and c_n and c_n >= s_n * 1.5 and c_n - s_n >= 5:
        add("assortment", 2, seller_products=s_n, competitor_products=c_n)
    gap = category_gap(seller, group)
    if gap:
        add("category_gap", 3, categories=gap)
    if main["discount_share"] - seller["discount_share"] >= 0.2:
        add("discount", 2, seller_share=seller["discount_share"], competitor_share=main["discount_share"],
            competitor_discount=main["avg_discount"])
    if main.get("fbo_share") is not None and seller.get("fbo_share") is not None \
            and main["fbo_share"] - seller["fbo_share"] >= 0.25:
        add("fbo", 2, seller_share=seller["fbo_share"], competitor_share=main["fbo_share"])
    if seller["listed"] >= 5 and seller["zero_review_share"] >= 0.4:
        add("zero_reviews", 1, share=seller["zero_review_share"],
            count=sum(1 for p in seller["products"] if not p["reviews"]))
    winners = winning_products(seller, main)
    if winners:
        add("winning_products", 2, products=winners)
    if main.get("official") and not seller.get("official"):
        add("official", 1)
    return sorted(out, key=lambda t: -t["impact"])


def category_gap(seller: dict, group: list[dict], limit=5) -> list[dict]:
    mine_leaf, mine_sec = set(seller["leaves"]), set(seller["sections"])
    tally: dict[str, dict] = {}
    for comp in group:
        if seller["leaves"]:
            pool = [(k, comp["leaf_titles"].get(k), n) for k, n in comp["leaves"].items() if k not in mine_leaf]
        else:
            pool = [(k, v["title"], v["products"]) for k, v in comp["sections"].items() if k not in mine_sec]
        for key, title, n in pool:
            t = tally.setdefault(key, {"id": key, "title": title, "shops": 0, "products": 0})
            t["shops"] += 1
            t["products"] += n
    ranked = [t for t in tally.values() if t["shops"] >= 2 or t["products"] >= 5]
    return sorted(ranked, key=lambda t: (-t["shops"], -t["products"]))[:limit]


def winning_products(seller: dict, main: dict, limit=5) -> list[dict]:
    mine = [p["tokens"] for p in seller["products"] if p["tokens"]]
    out = []
    for p in top_products(main, 30):
        toks = tokens(p["title"])
        if not toks or not (p["reviews"] or p["orders_counter"]):
            continue
        best = max((len(toks & m) / len(toks | m) for m in mine), default=0.0)
        if best < 0.2:
            out.append(p)
        if len(out) >= limit:
            break
    return out


# ------------------------------------------------------------------ entry points
def collection_status(c, slug):
    target = c.execute("SELECT status,last_error,next_run,last_success FROM pub_targets WHERE kind='shop' AND entity_id=?", (slug,)).fetchone()
    snapshot = c.execute("SELECT * FROM pub_shop_coverage WHERE slug=?", (slug,)).fetchone()
    enabled = collector.get_flag(c, "enabled", "0") == "1"
    hold = float(collector.get_flag(c, "hold_until", "0") or 0)
    state = "unknown"
    if target and target["status"] == "loading" and target["next_run"] > time.time():
        state = "loading"
    elif not enabled:
        state = "disabled"
    elif hold > time.time():
        state = "waiting"
    elif target:
        state = "error" if target["status"] == "error" else "gone" if target["status"] == "gone" else (
            "queued" if target["next_run"] <= time.time() else "scheduled")
    return {"state": state, "retry_at": collector.iso(hold) if hold > time.time() else None,
            "next_run": collector.iso(target["next_run"]) if target and target["next_run"] > time.time() else None,
            "snapshot": dict(snapshot) if snapshot else None}


def listing_variants(c, slug, snapshot):
    if not snapshot:
        return []
    return [dict(r) for r in c.execute("""SELECT variant_key,product_id,sku_id,sku_group_id,title,sell_price,
                    full_price,rating,reviews,available,stock_type FROM pub_listing_variants
                    WHERE shop_slug=? AND observed_at=? ORDER BY title,product_id,sku_id LIMIT 100""",
                    (slug, snapshot["observed_at"]))]


def analyze(shop: str, tenant: str | None = None) -> dict:
    slug = normalize_shop(shop)
    if not slug:
        return {"status": "invalid"}
    with db() as c:
        collection = collection_status(c, slug)
        seller = load_profiles(c, [slug]).get(slug)
        if not seller:
            target = c.execute("SELECT status,last_error FROM pub_targets WHERE kind='shop' AND entity_id=?",
                               (slug,)).fetchone()
            return {"status": "pending" if target and target["status"] in ("pending", "ok", "loading") else
                    (target["status"] if target else "unknown"), "slug": slug, "collection": collection}
        slugs = candidate_slugs(c, seller)
        overrides = own_overrides(c, tenant, slug)
        slugs = list(dict.fromkeys([*slugs, *overrides]))
        profiles = load_profiles(c, [s for s in slugs if s != slug])
        hist_slugs = [slug]
        own, pool = [], []
        for prof in profiles.values():
            marked = overrides.get(prof["slug"])
            mine = marked if marked is not None else same_brand(seller, prof)
            if mine:
                own.append(shop_row(prof) | {"reason": "marked" if marked else "name"})
            else:
                pool.append(prof)
        own.sort(key=lambda r: -((r.get("revenue") or {}).get("monthly_revenue") or 0))
        vectors = tfidf([seller, *pool])
        seller_vec = vectors[0]
        ranked = []
        for prof, vec in zip(pool, vectors[1:]):
            sim = similarity(seller, prof, cosine(seller_vec, vec))
            if sim["total"] < MIN_SIMILARITY:
                continue
            prof["similarity"] = sim
            ranked.append(prof)
        max_rev = max([p["revenue"]["monthly_revenue"] or 0 for p in ranked] or [0])
        for p in ranked:
            rev = p["revenue"]["monthly_revenue"] or 0
            p["threat"] = round(p["similarity"]["total"] ** 2 * math.sqrt(rev / max_rev) if max_rev else 0.0, 4)
        ranked.sort(key=lambda p: (-p["threat"], -p["similarity"]["total"]))
        top = ranked[:TOP]
        main = top[0] if top else None
        if main:
            hist_slugs.append(main["slug"])
        hist = history(c, hist_slugs)
        coverage = {
            "shops_observed": c.execute("SELECT COUNT(*) FROM pub_shops WHERE status='ok'").fetchone()[0],
            "shops_known": c.execute("SELECT COUNT(*) FROM pub_targets WHERE kind='shop'").fetchone()[0],
            "candidates": len(slugs),
        }
        variants = listing_variants(c, slug, collection["snapshot"])
    group_rev = (seller["revenue"]["monthly_revenue"] or 0) + sum(p["revenue"]["monthly_revenue"] or 0 for p in top)
    return {
        "status": "ok",
        "collection": collection,
        "variants": variants,
        "seller": shop_row(seller) | {"top_products": top_products(seller), "history": hist.get(slug, []),
                                      "sections": list(seller["sections"].values()),
                                      "leaf_categories": len(seller["leaves"])},
        "main": None if not main else shop_row(main) | {
            "similarity": main["similarity"], "threat": main["threat"], "top_products": top_products(main),
            "history": hist.get(main["slug"], [])},
        "competitors": [shop_row(p) | {"similarity": p["similarity"], "threat": p["threat"]} for p in top],
        "own_shops": own,
        "share": {"seller": round((seller["revenue"]["monthly_revenue"] or 0) / group_rev, 3) if group_rev else None,
                  "group_monthly_revenue": group_rev or None},
        "tips": tips(seller, main, top[:5]),
        "coverage": coverage,
        "generated_at": collector.iso(),
    }


def enrich(c, shop: str, limit_seller=60, limit_competitor=20) -> int:
    """Queue what improves the analysis: the seller page, its products' pages (leaf categories and
    product order counters) and the top competitors' best products. Public pages only, polite pace."""
    slug = normalize_shop(shop)
    if not slug:
        return 0
    due = time.time()
    collector.enqueue(c, "shop", slug, f"{collector.BASE}/uz/shop/{slug}", priority=1, source="manual", due=due)
    queued = 1
    rows = c.execute("""SELECT id FROM pub_products WHERE shop_slug=? AND source='shop_listing'
                        ORDER BY reviews DESC LIMIT ?""", (slug, limit_seller)).fetchall()
    for r in rows:
        collector.enqueue(c, "product", r["id"], f"{collector.BASE}/uz/product/item-{r['id']}", priority=2,
                          source="analysis", due=due)
        queued += 1
    return queued + enqueue_niche_shops(c, slug)


def niche_words(c, slug: str) -> list[str]:
    """Words that name the seller's niche: from its title/slug and its most frequent product-title words."""
    row = c.execute("SELECT title FROM pub_shops WHERE slug=?", (slug,)).fetchone()
    words = Counter()
    for w in tokens(((row["title"] if row else "") or "") + " " + slug.replace("_", " ").replace("-", " ")):
        words[w] += 5
    for r in c.execute("SELECT title FROM pub_products WHERE shop_slug=? LIMIT 200", (slug,)):
        words.update(tokens(r["title"]))
    return [w for w, _ in words.most_common(12) if len(w) >= 4 and w.isascii()]


def enqueue_niche_shops(c, slug: str, per_word=40, limit=150) -> int:
    """Discovered-but-unvisited shops whose address contains a niche word go to the front of the queue."""
    picked: set[str] = set()
    for word in niche_words(c, slug):
        rows = c.execute("""SELECT entity_id FROM pub_targets WHERE kind='shop' AND status='pending'
                            AND entity_id LIKE ? AND entity_id!=? LIMIT ?""", (f"%{word}%", slug, per_word)).fetchall()
        picked |= {r[0] for r in rows}
        if len(picked) >= limit:
            break
    due = time.time()
    for s in sorted(picked)[:limit]:
        collector.enqueue(c, "shop", s, f"{collector.BASE}/uz/shop/{s}", priority=3, source="analysis", due=due)
    return min(len(picked), limit)


def enrich_competitors(c, slugs: list[str], limit=20) -> int:
    queued, due = 0, time.time()
    for s in slugs:
        for r in c.execute("""SELECT id FROM pub_products WHERE shop_slug=? AND source='shop_listing'
                              ORDER BY reviews DESC LIMIT ?""", (s, limit)):
            collector.enqueue(c, "product", r["id"], f"{collector.BASE}/uz/product/item-{r['id']}", priority=3,
                              source="analysis", due=due)
            queued += 1
    return queued


def search(q: str, limit=10) -> list[dict]:
    q = (q or "").strip()
    slug = normalize_shop(q) if q.startswith("http") else None
    with db() as c:
        if slug:
            q = slug
        pattern = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")[:100] + "%"
        rows = [dict(r) | {"observed": True} for r in c.execute(
            """SELECT slug,title,orders,rating FROM pub_shops WHERE status='ok'
               AND (title LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\') ORDER BY orders DESC LIMIT ?""",
            (pattern, pattern, limit))]
        if len(rows) < limit:
            seen = {r["slug"] for r in rows}
            for r in c.execute("""SELECT entity_id FROM pub_targets WHERE kind='shop' AND status='pending'
                                  AND entity_id LIKE ? ESCAPE '\\' LIMIT ?""", (pattern.lower(), limit)):
                if r[0] not in seen and len(rows) < limit:
                    rows.append({"slug": r[0], "title": None, "orders": None, "rating": None, "observed": False})
    return rows
