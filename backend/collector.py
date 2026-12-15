"""Public Uzum market collector.

Reads only public pages that robots.txt allows, discovered through the sitemaps
Uzum itself advertises. Never executes page JavaScript, never signs in, never
bypasses challenges: a 401/403/429/503 or an unknown page shape pauses work.

Shared dataset: these tables hold public observations only and are not tenant
scoped. Tenant data (connections, orders, costs, watchlists) never goes here.
"""
from __future__ import annotations

import json
import os
import re
import statistics
import threading
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit, parse_qsl, urlencode, urlunsplit

import httpx

from .db import db
from .public_state import read_state, StateError

BASE = "https://uzum.uz"
USER_AGENT = "BirlaBot/0.2 (+public catalog research; respects robots.txt)"
ALLOWED_HOSTS = {"uzum.uz", "id.uzum.uz"}  # id.uzum.uz issues anonymous cookies, then returns.
MAX_REDIRECTS = 6
PAGE_LIMIT = 3_000_000
SITEMAP_LIMIT = 15_000_000
SHOP_RE = re.compile(r"^https://uzum\.uz/(?:uz|ru)/shop/([A-Za-z0-9_.\-]{1,100})/?$")
PRODUCT_RE = re.compile(r"^https://uzum\.uz/(?:uz|ru)/product/[^/?#]{0,300}?-(\d{1,12})/?$")
SITEMAP_RE = re.compile(r"^https://uzum\.uz/uz/sitemaps/([a-z]+)(?:_(\d{1,4}))?\.xml$")
NUXT_RE = re.compile(r"<script>(window\.__NUXT__=.*?)</script>", re.S)
LD_RE = re.compile(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
LOC_RE = re.compile(r"<loc>\s*([^<\s]{1,2048})\s*</loc>")

SHOP_REVISIT = int(os.getenv("BIRLA_SHOP_REVISIT_HOURS", "24")) * 3600
PRODUCT_REVISIT = int(os.getenv("BIRLA_PRODUCT_REVISIT_HOURS", "72")) * 3600
INDEX_REVISIT = 7 * 86400
GONE_RECHECK = 7 * 86400
LOW_PRODUCT_QUEUE = 2000
SHOP_SHARE = max(1, int(os.getenv("BIRLA_SHOP_SHARE", "3")))  # shop pages per product page


class CollectError(Exception):
    """A target failed; retried later with backoff."""


class Gone(Exception):
    """The page says the shop/product no longer exists (hard or soft 404)."""


class Blocked(Exception):
    """Access refused or a challenge was shown: pause the whole collector."""


class RateLimited(Exception):
    def __init__(self, retry_after: float):
        super().__init__(f"rate limited for {retry_after:.0f}s")
        self.retry_after = retry_after


def now() -> float:
    return time.time()


def iso(ts: float | None = None) -> str:
    return datetime.fromtimestamp(ts if ts is not None else now(), timezone.utc).isoformat(timespec="seconds")


# ---------------------------------------------------------------- robots.txt
class Robots:
    """Minimal robots.txt reader for the '*' group (our user agent has no own group)."""

    def __init__(self, text: str):
        self.rules: list[tuple[bool, re.Pattern, int]] = []
        groups, agents, in_rules = [], [], False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            field, value = (x.strip() for x in line.split(":", 1))
            field = field.lower()
            if field == "user-agent":
                if in_rules:
                    agents, in_rules = [], False
                agents.append(value.lower())
                if len(agents) == 1:
                    groups.append((agents, []))
            elif field in ("allow", "disallow"):
                in_rules = True
                if groups and value:
                    groups[-1][1].append((field == "allow", value))
            else:
                in_rules = True  # any other directive ends the user-agent list
        for group_agents, rules in groups:
            if "*" in group_agents:
                for allow, path in rules:
                    pattern = "^" + re.escape(path).replace(r"\*", ".*")
                    if pattern.endswith(r"\$"):
                        pattern = pattern[:-2] + "$"
                    self.rules.append((allow, re.compile(pattern), len(path)))

    def allowed(self, url: str) -> bool:
        parts = urlsplit(url.split("#", 1)[0])
        path = parts.path or "/"
        if "?" in url:
            path += "?" + parts.query
        best = None
        for allow, pattern, length in self.rules:
            if pattern.match(path) and (best is None or length > best[1] or (length == best[1] and allow)):
                best = (allow, length)
        return True if best is None else best[0]


# ---------------------------------------------------------------- URLs
def canonical(url: str) -> tuple[str, str, str] | None:
    """Return (kind, entity_id, canonical_url) for a supported public URL, else None."""
    url = url.strip().split("#", 1)[0]
    bare = url.split("?", 1)[0]
    m = SHOP_RE.match(bare)
    if m:
        slug = m.group(1).lower()
        return "shop", slug, f"{BASE}/uz/shop/{slug}"
    m = PRODUCT_RE.match(bare)
    if m:
        pid = str(int(m.group(1)))
        path = urlsplit(bare).path.rstrip("/").replace("/ru/product/", "/uz/product/", 1)
        return "product", pid, BASE + path
    return None


# ---------------------------------------------------------------- HTTP
class Fetcher:
    def __init__(self, client: httpx.Client | None = None):
        self.client = client or httpx.Client(
            timeout=httpx.Timeout(30, connect=10),
            headers={"User-Agent": USER_AGENT, "Accept-Language": "uz,ru;q=0.8"},
            follow_redirects=False,
        )
        self.robots: Robots | None = None
        self.robots_at = 0.0

    def close(self):
        self.client.close()

    def _get(self, url: str, limit: int) -> tuple[int, str, str]:
        current = url
        for _ in range(MAX_REDIRECTS + 1):
            deadline = getattr(self, "deadline", None)
            timeout = {}
            if deadline is not None:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise httpx.ReadTimeout("public request deadline exceeded")
                timeout = {"timeout": min(10, remaining)}
            parts = urlsplit(current)
            if parts.scheme != "https" or parts.hostname not in ALLOWED_HOSTS:
                raise Blocked(f"redirect left allowed hosts: {parts.hostname}")
            with self.client.stream("GET", current, **timeout) as r:
                if r.is_redirect:
                    location = r.headers.get("location", "")
                    current = str(httpx.URL(current).join(location))
                    continue
                if r.status_code in (401, 403):
                    raise Blocked(f"HTTP {r.status_code} at {parts.path}")
                if r.status_code in (429, 503):
                    raise RateLimited(retry_after(r.headers.get("retry-after")))
                body = bytearray()
                for chunk in r.iter_bytes():
                    if deadline is not None and time.monotonic() > deadline:
                        raise httpx.ReadTimeout("public request deadline exceeded")
                    body += chunk
                    if len(body) > limit:
                        raise CollectError("response too large")
                if urlsplit(current).hostname != "uzum.uz":
                    raise Blocked("final page is not on uzum.uz")
                return r.status_code, body.decode(r.encoding or "utf-8", "replace"), current
        raise CollectError("too many redirects")

    def ensure_robots(self):
        if self.robots and now() - self.robots_at < 86400:
            return
        status, text, _ = self._get(BASE + "/robots.txt", 200_000)
        if status != 200:
            raise Blocked(f"robots.txt HTTP {status}")
        self.robots, self.robots_at = Robots(text), now()

    def get(self, url: str, limit: int = PAGE_LIMIT) -> tuple[int, str]:
        self.ensure_robots()
        if not self.robots.allowed(url):
            raise CollectError("robots.txt disallows this path")
        status, text, _ = self._get(url, limit)
        return status, text


def retry_after(value: str | None) -> float:
    try:
        return min(max(float(value or 600), 60), 6 * 3600)
    except ValueError:
        return 600


# ---------------------------------------------------------------- parsing
def page_state(html: str) -> dict:
    m = NUXT_RE.search(html)
    if not m:
        raise StateError("public state missing (page shape changed or challenge shown)")
    state = read_state(m.group(1))
    if not isinstance(state, dict) or not isinstance(state.get("pinia"), dict):
        raise StateError("unexpected public state shape")
    return state


def num(v, kind=float):
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return kind(v)
    return None


def text(v, limit=500):
    return v.strip()[:limit] if isinstance(v, str) and v.strip() else None


def amount(block, *path):
    for key in path:
        block = block.get(key) if isinstance(block, dict) else None
    return num(block, int)


def parse_shop(html: str, slug: str) -> dict:
    state = page_state(html)
    page = state["pinia"].get("productListPage") or {}
    result = page.get("responseResult") or {}
    if result.get("isValid") is False and "404" in str(result.get("type", "")):
        raise Gone("shop page reports 404")
    unit = page.get("unitData") or {}
    link = text(unit.get("link"), 100)
    if not link or link.lower() != slug.lower():
        raise StateError("shop page does not match requested shop")
    listing = []
    for p in (unit.get("products") or [])[:240]:
        if not isinstance(p, dict) or num(p.get("productId"), int) is None:
            continue
        prices = p.get("prices") or {}
        feedback = p.get("feedback") or {}
        checkout = p.get("checkout") or {}
        listing.append({
            "id": str(p["productId"]),
            "sku_id": num(p.get("skuId"), int),
            "sku_group_id": num(p.get("skuGroupId"), int),
            "title": text(p.get("title"), 300),
            "sell_price": amount(prices, "sell", "amount"),
            "full_price": amount(prices, "full", "amount"),
            "rating": num(feedback.get("rating")),
            "reviews": num(feedback.get("quantity"), int),
            "stock_type": text(checkout.get("stockType"), 20),
            "available": checkout.get("isAvailable") if isinstance(checkout.get("isAvailable"), bool) else None,
            "photo": first_photo(p.get("photos")),
        })
    reg = num(unit.get("registrationDate"), int)
    categories = []
    tree = page.get("lastCategoryWithChildren") or {}
    for child in (tree.get("children") or [])[:50]:
        if isinstance(child, dict) and num(child.get("id"), int) is not None:
            categories.append({"id": child["id"], "title": text(child.get("title"), 200),
                               "products": num(child.get("productAmount"), int)})
    return {
        "id": num(unit.get("id"), int),
        "slug": link.lower(),
        "title": text(unit.get("title"), 300),
        "rating": num(unit.get("rating")),
        "reviews": num(unit.get("reviews"), int),
        "orders": None,  # Public counters do not guarantee exact order totals.
        "orders_lower_bound": num(unit.get("orders"), int),
        "total_products": num(unit.get("totalProducts"), int),
        "official": bool(unit.get("official")),
        "brand": bool(unit.get("isBrandShop")),
        "registered_at": iso(reg / 1000) if reg else None,
        "categories": categories,
        "listing": listing,
        "current_page": num(page.get("currentPage"), int),
        "last_page": page.get("isLastPage") if isinstance(page.get("isLastPage"), bool) else None,
    }


def first_photo(photos):
    if isinstance(photos, list) and photos:
        p = photos[0]
        if isinstance(p, str) and p.startswith("https://images.uzum.uz/"):
            return p[:500]
        if isinstance(p, dict):
            if str(p.get("high", "")).startswith("https://images.uzum.uz/"):
                return p["high"][:500]
            for key in ("photo", "link"):
                v = p.get(key)
                if isinstance(v, dict):
                    for size in v.values():
                        if isinstance(size, dict) and str(size.get("high", "")).startswith("https://images.uzum.uz/"):
                            return size["high"][:500]
    return None


def parse_product(html: str, pid: str) -> dict:
    try:
        state = page_state(html)
    except StateError:
        # State missing or unreadable: JSON-LD gives a smaller, still public, record.
        fallback = product_from_ld(html, pid)
        if fallback:
            return fallback
        raise
    return product_from_state(state, pid)  # a readable state that names another product is an error


def product_from_state(state: dict, pid: str) -> dict:
    pdp = state["pinia"].get("pdp") or {}
    p = pdp.get("product") or {}
    if not p.get("id") and pdp.get("error"):
        raise Gone("product page reports an error/404 state")
    if str(num(p.get("id"), int)) != pid:
        raise StateError("product page does not match requested product")
    seller = p.get("seller") or {}
    category = p.get("category") or {}
    path = [text(c.get("title"), 200) for c in (category.get("parentList") or []) if isinstance(c, dict)]
    skus = []
    for s in (pdp.get("skuList") or [])[:200]:
        if not isinstance(s, dict):
            continue
        block = s.get("priceBlock") or {}
        skus.append({
            "id": num(s.get("id"), int),
            "sell_price": amount(block, "sellPrice", "amount"),
            "full_price": amount(block, "fullPrice", "amount"),
            "card_price": amount(block, "finalPrice", "amount"),
            "available": num(s.get("availableAmount"), int),
            "label": ", ".join(filter(None, (text((c.get("value") or {}).get("text"), 80)
                                             for c in (s.get("characteristics") or []) if isinstance(c, dict)))) or None,
        })
    sell = [s["sell_price"] for s in skus if s["sell_price"] is not None]
    full = [s["full_price"] for s in skus if s["full_price"] is not None]
    return {
        "id": pid,
        "title": text(p.get("title"), 300),
        "shop_id": num(seller.get("id"), int),
        "shop_slug": (text(seller.get("link"), 100) or "").lower() or None,
        "shop_title": text(seller.get("title"), 300),
        "category_id": num(p.get("categoryId"), int),
        "category": text(category.get("title"), 200),
        "category_path": " / ".join(x for x in path[1:] if x) or None,
        "rating": num(p.get("rating")),
        "reviews": num(p.get("feedbackQuantity"), int),
        "orders_counter": None,
        "orders_lower_bound": num(p.get("ordersAmount"), int),
        "available": num(p.get("totalAvailableAmount"), int),
        "archived": bool(p.get("isBlockedOrArchived")),
        "min_price": min(sell) if sell else None,
        "max_price": max(sell) if sell else None,
        "full_price": max(full) if full else None,
        "photo": first_photo(p.get("photos")),
        "skus": skus,
        "parser": "state",
    }


def product_from_ld(html: str, pid: str) -> dict | None:
    for block in LD_RE.findall(html)[:5]:
        try:
            data = json.loads(block)
        except ValueError:
            continue
        for node in data.get("@graph", [data]) if isinstance(data, dict) else []:
            if not isinstance(node, dict) or node.get("@type") != "ProductGroup":
                continue
            m = PRODUCT_RE.match(str(node.get("url") or node.get("@id") or "").split("?", 1)[0])
            if not m or str(int(m.group(1))) != pid:
                return None
            prices, skus = [], []
            for v in (node.get("hasVariant") or [])[:200]:
                offer = (v or {}).get("offers") or {}
                price = num(offer.get("price"), int)
                if price is not None:
                    prices.append(price)
                skus.append({"id": num(int(v["sku"]) if str(v.get("sku", "")).isdigit() else None, int),
                             "sell_price": price, "full_price": None, "card_price": None,
                             "available": None, "label": text(v.get("name"), 120),
                             "in_stock": str(offer.get("availability", "")).endswith("InStock")})
            rating = node.get("aggregateRating") or {}
            return {"id": pid, "title": text(node.get("name"), 300), "shop_id": None, "shop_slug": None,
                    "shop_title": None, "category_id": None, "category": None, "category_path": None,
                    "rating": num(rating.get("ratingValue")), "reviews": num(rating.get("reviewCount"), int),
                    "orders_counter": None, "available": None, "archived": False,
                    "min_price": min(prices) if prices else None, "max_price": max(prices) if prices else None,
                    "full_price": None, "photo": None, "skus": skus, "parser": "json-ld"}
    return None


def sitemap_locs(xml: str) -> list[str]:
    # Regex, not an XML parser: no entity expansion, no external references.
    return LOC_RE.findall(xml)


# ---------------------------------------------------------------- storage
def get_flag(c, key, default=None):
    r = c.execute("SELECT value FROM pub_state WHERE key=?", (key,)).fetchone()
    return r[0] if r else default


def set_flag(c, key, value):
    c.execute("INSERT INTO pub_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
              (key, None if value is None else str(value)))


def enqueue(c, kind, entity_id, url, priority=5, source="sitemap", due=0.0):
    """Insert a target or raise its priority; never resets observation history."""
    c.execute("""INSERT INTO pub_targets(kind,entity_id,url,priority,next_run,status,discovered_at,source)
                 VALUES(?,?,?,?,?,'pending',?,?)
                 ON CONFLICT(kind,entity_id) DO UPDATE SET
                   priority=MIN(priority,excluded.priority),
                   next_run=CASE WHEN status='loading' THEN next_run WHEN excluded.priority<priority THEN MIN(next_run,excluded.next_run) ELSE next_run END,
                   source=CASE WHEN excluded.priority<5 THEN excluded.source ELSE source END""",
              (kind, entity_id, url, priority, due, iso(), source))


def variant_key(p):
    suffix = f"sku:{p['sku_id']}" if p.get("sku_id") is not None else (
        f"group:{p['sku_group_id']}" if p.get("sku_group_id") is not None else "product")
    return f"{p['id']}:{suffix}"


def save_shop(c, shop: dict, observed: str):
    c.execute("""INSERT INTO pub_shops(slug,id,title,rating,reviews,orders,total_products,official,brand,registered_at,observed_at,categories,status)
                 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'ok')
                 ON CONFLICT(slug) DO UPDATE SET id=excluded.id,title=excluded.title,rating=excluded.rating,
                   reviews=excluded.reviews,orders=excluded.orders,total_products=excluded.total_products,
                   official=excluded.official,brand=excluded.brand,registered_at=excluded.registered_at,
                   observed_at=excluded.observed_at,categories=excluded.categories,status='ok'""",
              (shop["slug"], shop["id"], shop["title"], shop["rating"], shop["reviews"], shop["orders"],
               shop["total_products"], int(shop["official"]), int(shop["brand"]), shop["registered_at"], observed,
               json.dumps(shop["categories"], ensure_ascii=False)))
    prices = [p["sell_price"] for p in shop["listing"] if p["sell_price"]]
    c.execute("""INSERT OR REPLACE INTO pub_shop_obs(slug,observed_at,rating,reviews,orders,total_products,median_price,listed)
                 VALUES(?,?,?,?,?,?,?,?)""",
              (shop["slug"], observed, shop["rating"], shop["reviews"], shop["orders"], shop["total_products"],
               int(statistics.median(prices)) if prices else None, len(shop["listing"])))
    update_shop_estimate(c, shop["slug"], observed)
    coverage = shop.get("coverage") or {"scope": "shop", "status": "partial", "pages": 1,
                                       "reason": "pagination_not_checked"}
    listing = list({variant_key(p): p for p in shop["listing"]}.values())
    c.execute("""INSERT OR REPLACE INTO pub_shop_coverage
                 (slug,scope,status,expected,loaded,products,pages,reason,observed_at,orders_lower_bound)
                 VALUES(?,?,?,?,?,?,?,?,?,?)""",
              (shop["slug"], coverage["scope"], coverage["status"], shop["total_products"], len(listing),
               len({p["id"] for p in listing}), coverage["pages"], coverage.get("reason"), observed,
               shop.get("orders_lower_bound")))
    if coverage["status"] == "complete":
        c.execute("DELETE FROM pub_listing_variants WHERE shop_slug=?", (shop["slug"],))
        c.execute("UPDATE pub_products SET status='unlisted' WHERE shop_slug=?", (shop["slug"],))
    grouped = {}
    for p in listing:
        c.execute("""INSERT OR REPLACE INTO pub_listing_variants
                     (shop_slug,variant_key,product_id,sku_id,sku_group_id,title,sell_price,full_price,rating,reviews,
                      available,stock_type,photo,observed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                  (shop["slug"], variant_key(p), p["id"], p.get("sku_id"), p.get("sku_group_id"), p["title"],
                   p["sell_price"], p["full_price"], p["rating"], p["reviews"], p["available"], p["stock_type"],
                   p["photo"], observed))
        grouped.setdefault(p["id"], []).append(p)
    for variants in grouped.values():
        prices = [v["sell_price"] for v in variants if v["sell_price"] is not None]
        p = min(variants, key=lambda v: v["sell_price"] if v["sell_price"] is not None else float("inf"))
        low, high = (min(prices), max(prices)) if prices else (None, None)
        c.execute("""INSERT INTO pub_products(id,title,shop_slug,shop_title,rating,reviews,min_price,full_price,photo,stock_type,observed_at,source,status)
                     VALUES(?,?,?,?,?,?,?,?,?,?,?,'shop_listing','ok')
                     ON CONFLICT(id) DO UPDATE SET title=COALESCE(excluded.title,title),shop_slug=excluded.shop_slug,
                       shop_title=excluded.shop_title,rating=excluded.rating,reviews=excluded.reviews,
                       min_price=excluded.min_price,full_price=excluded.full_price,photo=COALESCE(excluded.photo,photo),
                       stock_type=excluded.stock_type,observed_at=excluded.observed_at,status='ok'""",
                  (p["id"], p["title"], shop["slug"], shop["title"], p["rating"], p["reviews"], low,
                   p["full_price"], p["photo"], p["stock_type"], observed))
        c.execute("UPDATE pub_products SET max_price=? WHERE id=?", (high, p["id"]))
        c.execute("""INSERT OR REPLACE INTO pub_product_obs(product_id,observed_at,source,sell_price,max_price,full_price,available,rating,reviews,orders_counter,skus)
                     VALUES(?,?,'shop_listing',?,?,?,NULL,?,?,NULL,?)""",
                  (p["id"], observed, low, high, p["full_price"], p["rating"], p["reviews"],
                   json.dumps([{"id": v.get("sku_id"), "group_id": v.get("sku_group_id"),
                                "sell_price": v["sell_price"], "full_price": v["full_price"],
                                "available": None, "in_stock": v["available"], "label": None}
                               for v in variants], ensure_ascii=False)))


MIN_WINDOW_H = 20
MAX_WINDOW_D = 8


def update_shop_estimate(c, slug: str, observed: str):
    """Orders-counter growth between two observations of the same public shop page.

    Uses the oldest observation from 20 h to 8 days before the latest one. A decrease
    (counter correction) anywhere in the window, or a single observation, leaves the estimate empty instead of 0.
    Revenue estimate = observed orders per day x median listed sell price: a labelled
    estimate, not reported revenue.
    """
    latest = c.execute("SELECT * FROM pub_shop_obs WHERE slug=? AND observed_at=?", (slug, observed)).fetchone()
    t = datetime.fromisoformat(observed).timestamp()
    base = c.execute("""SELECT * FROM pub_shop_obs WHERE slug=? AND observed_at<=? AND observed_at>=? AND orders IS NOT NULL
                        ORDER BY observed_at LIMIT 1""",
                     (slug, iso(t - MIN_WINDOW_H * 3600), iso(t - MAX_WINDOW_D * 86400))).fetchone()
    delta = days = per_day = revenue = None
    if base and latest["orders"] is not None:
        days = (t - datetime.fromisoformat(base["observed_at"]).timestamp()) / 86400
        series = [r[0] for r in c.execute(
            "SELECT orders FROM pub_shop_obs WHERE slug=? AND observed_at>=? AND observed_at<=? AND orders IS NOT NULL ORDER BY observed_at",
            (slug, base["observed_at"], observed))]
        if all(a <= b for a, b in zip(series, series[1:])):  # any drop = counter correction: no estimate
            delta = latest["orders"] - base["orders"]
            per_day = round(delta / days, 2)
            if latest["median_price"]:
                revenue = int(per_day * latest["median_price"])
    c.execute("""UPDATE pub_shops SET median_price=?,orders_delta=?,window_days=?,orders_per_day=?,revenue_per_day_est=? WHERE slug=?""",
              (latest["median_price"], delta, round(days, 2) if days else None, per_day, revenue, slug))


def save_product(c, p: dict, observed: str):
    c.execute("""INSERT INTO pub_products(id,title,shop_slug,shop_title,shop_id,category_id,category,category_path,rating,reviews,
                   orders_counter,available,min_price,max_price,full_price,photo,observed_at,source,status,archived)
                 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'product_page','ok',?)
                 ON CONFLICT(id) DO UPDATE SET title=COALESCE(excluded.title,title),shop_slug=COALESCE(excluded.shop_slug,shop_slug),
                   shop_title=COALESCE(excluded.shop_title,shop_title),shop_id=COALESCE(excluded.shop_id,shop_id),
                   category_id=COALESCE(excluded.category_id,category_id),category=COALESCE(excluded.category,category),
                   category_path=COALESCE(excluded.category_path,category_path),rating=excluded.rating,reviews=excluded.reviews,
                   orders_counter=excluded.orders_counter,available=excluded.available,min_price=excluded.min_price,
                   max_price=excluded.max_price,full_price=excluded.full_price,photo=COALESCE(excluded.photo,photo),
                   observed_at=excluded.observed_at,source='product_page',status='ok',archived=excluded.archived""",
              (p["id"], p["title"], p["shop_slug"], p["shop_title"], p["shop_id"], p["category_id"], p["category"],
               p["category_path"], p["rating"], p["reviews"], p["orders_counter"], p["available"], p["min_price"],
               p["max_price"], p["full_price"], p["photo"], observed, int(p["archived"])))
    c.execute("UPDATE pub_products SET orders_lower_bound=? WHERE id=?", (p.get("orders_lower_bound"), p["id"]))
    c.execute("""INSERT OR REPLACE INTO pub_product_obs(product_id,observed_at,source,sell_price,max_price,full_price,available,rating,reviews,orders_counter,skus)
                 VALUES(?,?,'product_page',?,?,?,?,?,?,?,?)""",
              (p["id"], observed, p["min_price"], p["max_price"], p["full_price"], p["available"], p["rating"],
               p["reviews"], p["orders_counter"], json.dumps(p["skus"], ensure_ascii=False)))
    c.execute("""UPDATE pub_product_obs SET orders_lower_bound=?
                 WHERE product_id=? AND observed_at=? AND source='product_page'""",
              (p.get("orders_lower_bound"), p["id"], observed))
    if p["shop_slug"]:
        enqueue(c, "shop", p["shop_slug"], f"{BASE}/uz/shop/{p['shop_slug']}", priority=5, source="product_page")


# ---------------------------------------------------------------- work units
def discover_index(fetcher: Fetcher, c) -> int:
    status, xml = fetcher.get(BASE + "/uz/sitemaps/sitemap.xml", 1_000_000)
    if status != 200:
        raise CollectError(f"sitemap index HTTP {status}")
    found = 0
    for loc in sitemap_locs(xml):
        m = SITEMAP_RE.match(loc)
        if m and m.group(1) in ("shops", "products"):
            c.execute("INSERT OR IGNORE INTO pub_sitemaps(url,kind,status) VALUES(?,?,'pending')", (loc, m.group(1)))
            found += 1
    if not found:
        raise StateError("sitemap index had no shop/product feeds")
    c.execute("UPDATE pub_sitemaps SET status='pending' WHERE kind='shops'")
    set_flag(c, "index_at", now())
    return found


def read_sitemap(fetcher: Fetcher, url: str, kind: str) -> list[tuple[str, str, str]]:
    status, xml = fetcher.get(url, SITEMAP_LIMIT)
    if status != 200:
        raise CollectError(f"sitemap HTTP {status}")
    seen, out = set(), []
    for loc in sitemap_locs(xml):
        hit = canonical(loc)
        if hit and hit[0] == ("shop" if kind == "shops" else "product") and hit[1] not in seen:
            seen.add(hit[1])
            out.append(hit)
    return out


def collect_shop(fetcher, url, slug, html, sleep=time.sleep, interval=2.0, max_pages=20, on_progress=None):
    """Follow public pagination; repeated or mismatched pages are never complete."""
    shop = parse_shop(html, slug)
    parts = urlsplit(url)
    query = dict(parse_qsl(parts.query))
    scope = f"category:{query['categoryId']}" if query.get("categoryId") else "shop"
    seen = {variant_key(p): p for p in shop["listing"]}
    page, pages, reason = shop, 1, None
    expected = shop["total_products"]
    while True:
        if page["current_page"] not in (None, pages):
            reason = "page_mismatch"
            break
        if page["total_products"] != expected:
            reason = "catalog_changed"
            break
        if page["last_page"] is True:
            if expected is None or len(seen) != expected:
                reason = "count_mismatch"
            break
        if not page["listing"]:
            reason = "empty_page"
            break
        if pages >= max_pages:
            reason = "page_limit"
            break
        if on_progress:
            on_progress({**shop, "listing": list(seen.values()), "coverage": {
                "scope": scope, "status": "partial", "pages": pages, "reason": "loading"}})
        sleep(interval)
        status, body = fetcher.get(urlunsplit(parts._replace(query=urlencode({**query, "currentPage": pages + 1}))))
        if status != 200:
            reason = f"page_http_{status}"
            break
        try:
            page = parse_shop(body, slug)
        except (Gone, StateError):
            reason = "page_unreadable"
            break
        pages += 1
        if page["current_page"] not in (None, pages):
            reason = "page_mismatch"
            break
        added = {variant_key(p): p for p in page["listing"] if variant_key(p) not in seen}
        if not added:
            reason = "repeated_page"
            break
        seen.update(added)
    shop["listing"] = list(seen.values())
    shop["coverage"] = {"scope": scope, "status": "partial" if reason else "complete", "pages": pages, "reason": reason}
    return shop


def observe(fetcher: Fetcher, target, sleep=time.sleep, interval=2.0, on_progress=None) -> tuple[str, dict]:
    status, html = fetcher.get(target["url"])
    if status == 404 or status == 410:
        return "gone", {}
    if status != 200:
        raise CollectError(f"HTTP {status}")
    try:
        if target["kind"] == "shop":
            return "ok", collect_shop(fetcher, target["url"], target["entity_id"], html, sleep, interval, on_progress=on_progress)
        return "ok", parse_product(html, target["entity_id"])
    except Gone:
        return "gone", {}


class Collector:
    """One cooperative worker. Pace is fixed per request; nothing runs in parallel."""

    def __init__(self, fetcher_factory=Fetcher, interval: float | None = None, sleep=time.sleep):
        self.fetcher_factory = fetcher_factory
        self.interval = interval if interval is not None else float(os.getenv("BIRLA_COLLECT_INTERVAL", "2.0"))
        self.sleep = sleep
        self.fetcher = None
        self.turn = 0

    def _fetcher(self):
        if self.fetcher is None:
            self.fetcher = self.fetcher_factory()
        return self.fetcher

    def close(self):
        if self.fetcher:
            self.fetcher.close()
            self.fetcher = None

    def step(self) -> str:
        """Do one unit of work. Returns what was done (for tests and status)."""
        with db() as c:
            if get_flag(c, "enabled", "0") != "1":
                return "disabled"
            hold = float(get_flag(c, "hold_until", "0") or 0)
            if hold > now():
                return "holding"
            index_at = float(get_flag(c, "index_at", "0") or 0)
        try:
            return self._step(index_at)
        except Blocked as e:
            with db() as c:
                set_flag(c, "enabled", "0")
                set_flag(c, "paused_reason", f"Bloklandi: {e}")
                set_flag(c, "last_error", f"{iso()} {e}")
            return "blocked"
        except RateLimited as e:
            with db() as c:
                set_flag(c, "hold_until", now() + e.retry_after)
                set_flag(c, "last_error", f"{iso()} 429/503, kutish {int(e.retry_after)}s")
            return "rate_limited"
        except httpx.HTTPError as e:
            with db() as c:
                set_flag(c, "hold_until", now() + 120)
                set_flag(c, "last_error", f"{iso()} tarmoq: {type(e).__name__}")
            return "network"

    def _step(self, index_at: float) -> str:
        fetcher = self._fetcher()
        with db() as c:
            from .features import enabled
            manual = get_flag(c, "mode") == "manual" or not enabled("marketResearch")
        if not manual and now() - index_at > INDEX_REVISIT:
            with db() as c:
                discover_index(fetcher, c)
            return "index"
        with db() as c:
            shop_map = c.execute("SELECT url FROM pub_sitemaps WHERE kind='shops' AND status='pending' LIMIT 1").fetchone()
            low = c.execute("""SELECT COUNT(*) FROM pub_targets WHERE kind='product' AND status='pending'""").fetchone()[0] < LOW_PRODUCT_QUEUE
            product_map = low and c.execute(
                "SELECT url FROM pub_sitemaps WHERE kind='products' AND status='pending' ORDER BY rowid LIMIT 1").fetchone()
        sitemap = None if manual else shop_map or product_map
        if sitemap:
            url = sitemap[0]
            kind = "shops" if shop_map else "products"
            try:
                hits = read_sitemap(fetcher, url, kind)
            except (CollectError, StateError) as e:
                with db() as c:
                    c.execute("UPDATE pub_sitemaps SET status='error',error=?,fetched_at=? WHERE url=?", (str(e)[:300], iso(), url))
                return "sitemap_error"
            with db() as c:
                for k, eid, curl in hits:
                    enqueue(c, k, eid, curl, priority=5 if k == "shop" else 6)
                c.execute("UPDATE pub_sitemaps SET status='done',found=?,fetched_at=?,error=NULL WHERE url=?", (len(hits), iso(), url))
            self.sleep(self.interval)
            return "sitemap"

        # Manual/watch targets first (priority < 5); otherwise mostly shops (each shop page also
        # yields up to 60 listed products), one product page every SHOP_SHARE+1 turns.
        self.turn += 1
        order = ("product", "shop") if self.turn % (SHOP_SHARE + 1) == 0 else ("shop", "product")
        with db() as c:
            scope = " AND source IN ('manual','analysis','books_pilot')" if manual else ""
            target = c.execute("SELECT * FROM pub_targets WHERE next_run<=? AND priority<5" + scope + " ORDER BY priority,next_run LIMIT 1",
                               (now(),)).fetchone()
            for kind in order:
                if target:
                    break
                target = c.execute("SELECT * FROM pub_targets WHERE kind=? AND next_run<=?" + scope + " ORDER BY next_run,priority LIMIT 1",
                                   (kind, now())).fetchone()
        if not target:
            return "idle"
        # Claim the target before network IO so an on-demand lookup cannot race it.
        with db() as c:
            claimed = c.execute("UPDATE pub_targets SET status='loading',next_run=? WHERE kind=? AND entity_id=? AND next_run<=?",
                                (now() + 600, target["kind"], target["entity_id"], now())).rowcount
        if not claimed:
            return "idle"
        observed = iso()
        with db() as c:
            had_snapshot = c.execute("SELECT 1 FROM pub_shops WHERE slug=?", (target["entity_id"],)).fetchone()
        def progress(page):
            # An automatic refresh keeps its last complete snapshot on network failure.
            if had_snapshot:
                return
            with db() as c:
                save_shop(c, page, iso())
                c.execute("UPDATE pub_targets SET next_run=? WHERE kind='shop' AND entity_id=?",
                          (now() + 600, target["entity_id"]))
        try:
            state, data = observe(fetcher, target, self.sleep, self.interval, on_progress=progress)
        except (Blocked, RateLimited, httpx.HTTPError):
            with db() as c:
                c.execute("UPDATE pub_targets SET status='pending',next_run=? WHERE kind=? AND entity_id=?",
                          (now(), target["kind"], target["entity_id"]))
            raise
        except (CollectError, StateError) as e:
            attempts = target["attempts"] + 1
            with db() as c:
                c.execute("UPDATE pub_targets SET attempts=?,status='error',last_error=?,next_run=? WHERE kind=? AND entity_id=?",
                          (attempts, str(e)[:300], now() + min(86400 * 3, 900 * 2 ** min(attempts, 8)), target["kind"], target["entity_id"]))
                set_flag(c, "last_error", f"{observed} {target['kind']} {target['entity_id']}: {str(e)[:200]}")
                if isinstance(e, StateError):
                    # Repeated shape failures across targets mean the site changed: stop and report.
                    streak = int(get_flag(c, "schema_streak", "0")) + 1
                    set_flag(c, "schema_streak", streak)
                    if streak >= 10:
                        set_flag(c, "enabled", "0")
                        set_flag(c, "paused_reason", "Sahifa tuzilishi o‘zgardi — parser yangilanishi kerak")
            self.sleep(self.interval)
            return "error"
        with db() as c:
            if state == "gone":
                c.execute("UPDATE pub_targets SET status='gone',last_success=?,attempts=0,last_error=NULL,priority=MAX(priority,5),next_run=? WHERE kind=? AND entity_id=?",
                          (observed, now() + GONE_RECHECK, target["kind"], target["entity_id"]))
                table, key = ("pub_shops", "slug") if target["kind"] == "shop" else ("pub_products", "id")
                c.execute(f"UPDATE {table} SET status='gone' WHERE {key}=?", (target["entity_id"],))
            else:
                (save_shop if target["kind"] == "shop" else save_product)(c, data, observed)
                revisit = SHOP_REVISIT if target["kind"] == "shop" else PRODUCT_REVISIT
                c.execute("""UPDATE pub_targets SET status='ok',attempts=0,last_error=NULL,last_success=?,next_run=?,
                             priority=MAX(priority,5) WHERE kind=? AND entity_id=?""",
                          (observed, now() + revisit, target["kind"], target["entity_id"]))
                set_flag(c, "schema_streak", 0)
            set_flag(c, "last_success", observed)
        self.sleep(self.interval)
        return target["kind"]


def worker(stop: threading.Event):
    collector = Collector(sleep=lambda s: stop.wait(s))
    try:
        while not stop.is_set():
            try:
                done = collector.step()
            except Exception as e:  # keep the server alive; record and back off
                with db() as c:
                    set_flag(c, "last_error", f"{iso()} {type(e).__name__}: {str(e)[:200]}")
                done = "crash"
            if done in ("disabled", "holding", "idle", "blocked", "rate_limited", "network", "crash"):
                stop.wait(15)
    finally:
        collector.close()
