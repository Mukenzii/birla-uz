"""On-demand public shop lookup. Never uses seller credentials.

The public website's Suggestions operation requires the ordinary anonymous
visitor session issued by uzum.uz. Its token stays in this short-lived HTTP
client; it is never persisted, logged, or returned to Birla's frontend.
"""
import re
import time
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

from . import collector as C, competitors
from .db import db

SUGGESTIONS = """query Suggestions($GetSuggestionsInput: GetSuggestionsInput!) {
  getSuggestions(query: $GetSuggestionsInput) {
    blocks { __typename ... on ShopSuggestionsBlock { shops { id title url } } }
  }
}"""
LEASE_SECONDS = 300
CYRILLIC = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюяўқғҳ",
                     ["a","b","v","g","d","e","yo","zh","z","i","y","k","l","m","n","o","p","r","s","t","u","f","h","ts","ch","sh","sch","","y","","e","yu","ya","o'","q","g'","h"]))


def name_key(value):
    return re.sub(r"[^\w]", "", value.casefold(), flags=re.UNICODE).replace("_", "")


def input_shop(value):
    """Strict URL validation; a display name must never become a fetch URL."""
    value = value.strip()
    if re.match(r"^(?:www\.)?uzum\.uz/", value, re.I):
        value = "https://" + value
    if "://" in value or value.lower().startswith(("https:", "http:", "www.")):
        try:
            parts = urlsplit(value)
            valid = parts.scheme in ("http", "https") and parts.hostname in ("uzum.uz", "www.uzum.uz") and parts.port in (None, 443, 80) and not parts.username and not parts.password
        except ValueError:
            valid = False
        if not valid:
            raise HTTPException(422, "Нужна ссылка на магазин Uzum: uzum.uz/uz/shop/…")
        hit = C.canonical("https://uzum.uz" + parts.path)
        if not hit or hit[0] != "shop":
            raise HTTPException(422, "Вставьте ссылку на магазин Uzum, а не на товар или категорию.")
        return hit[1], True
    if not value or len(value) > 100 or not re.fullmatch(r'[\w\s.\'’‘ʻʼ`&+()\-«»",!№@]+', value, re.UNICODE):
        raise HTTPException(422, "Введите название магазина или его ссылку на Uzum.")
    return competitors.normalize_shop(value), False


def check_access():
    with db() as c:
        hold = float(C.get_flag(c, "hold_until", "0") or 0)
        paused = C.get_flag(c, "paused_reason")
    if hold > time.time():
        raise C.RateLimited(hold - time.time())
    if paused:
        raise C.Blocked("public access paused")


class ShopFetcher(C.Fetcher):
    def __init__(self):
        super().__init__(httpx.Client(timeout=httpx.Timeout(10, connect=5),
            headers={"User-Agent": C.USER_AGENT, "Accept-Language": "ru,uz;q=0.8"}, follow_redirects=False))
        self.deadline = time.monotonic() + 30

    def _get(self, url, limit):
        if time.monotonic() >= self.deadline:
            raise httpx.ReadTimeout("public lookup deadline exceeded")
        return super()._get(url, limit)

    def get(self, url, limit=C.PAGE_LIMIT):
        check_access()
        return super().get(url, limit)

    def suggestions(self, query):
        check_access()
        # Normal public visitor bootstrap, not a seller login or challenge bypass.
        # The static home shell does not issue a guest session. A server-rendered
        # public shop does, through Uzum's normal anonymous redirect flow.
        def guest_token():
            return next((cookie.value for cookie in self.client.cookies.jar
                         if cookie.name == "access_token" and cookie.domain.lstrip(".") == "uzum.uz"), None)
        token = guest_token()
        if not token:
            self.get(C.BASE + "/uz/shop/bookuz")
            token = guest_token()
        if not token:
            raise C.StateError("anonymous public session missing")
        check_access()
        payload = {"query": SUGGESTIONS, "variables": {"GetSuggestionsInput": {
            "text": query, "textSuggestionsLimit": 0, "popularSuggestionsLimit": 0,
            "categorySuggestionsLimit": 0, "shopSuggestionsLimit": 8,
            "textInOfferCategorySuggestionsLimit": 0}}}
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise httpx.ReadTimeout("public lookup deadline exceeded")
        with self.client.stream("POST", "https://graphql.uzum.uz", json=payload, timeout=min(10, remaining),
                                headers={"Authorization": "Bearer " + token}) as response:
            if response.status_code in (401, 403):
                raise C.Blocked("public search access refused")
            if response.status_code in (429, 503):
                raise C.RateLimited(C.retry_after(response.headers.get("retry-after")))
            if response.status_code != 200:
                raise C.CollectError("public search unavailable")
            body = bytearray()
            for chunk in response.iter_bytes():
                body.extend(chunk)
                if len(body) > 1_000_000 or time.monotonic() > self.deadline:
                    raise C.CollectError("public search response exceeded limit")
        import json
        try:
            result = json.loads(body)
            blocks = result["data"]["getSuggestions"]["blocks"]
            if not isinstance(blocks, list):
                raise ValueError("invalid blocks")
        except (ValueError, KeyError, TypeError):
            raise C.StateError("public search response changed") from None
        rows = {}
        for block in blocks:
            if not isinstance(block, dict) or block.get("__typename") != "ShopSuggestionsBlock":
                continue
            for shop in (block.get("shops") or [])[:8]:
                slug = competitors.normalize_shop(shop.get("url", ""))
                title = C.text(shop.get("title"), 300)
                if slug and title:
                    rows[slug] = {"slug": slug, "title": title, "observed": False}
        return list(rows.values())


def search_choices(fetcher, value):
    rows = fetcher.suggestions(value)
    if not rows and any(c in CYRILLIC for c in value.casefold()):
        latin = "".join(CYRILLIC.get(c, c) for c in value.casefold())
        if latin != value.casefold():
            rows = fetcher.suggestions(latin)
    return rows


def failure(error, slug=None):
    """Keep existing observations and expose actionable failure, never an endless queue."""
    code, message, retry = 502, "Не удалось прочитать витрину Uzum. Попробуйте ещё раз позже.", 120
    if isinstance(error, C.RateLimited):
        code, message, retry = 429, "Uzum ограничил запросы. Данные сохранены; повторите после паузы.", max(1, int(error.retry_after))
    elif isinstance(error, C.Blocked):
        code, message, retry = 503, "Uzum временно не разрешает автоматическую загрузку. Сохранённые данные доступны.", 900
    elif isinstance(error, C.Gone):
        code, message, retry = 404, "Магазин по этому адресу не найден на Uzum. Проверьте ссылку или введите название.", 900
    elif isinstance(error, httpx.HTTPError):
        code, message = 504, "Uzum не ответил вовремя. Попробуйте ещё раз; запрос не оставлен в очереди."
    elif isinstance(error, C.StateError):
        message = "Uzum вернул страницу, которую пока не удалось прочитать. Попробуйте позже."
    with db() as c:
        if isinstance(error, (C.RateLimited, C.Blocked)):
            current = float(C.get_flag(c, "hold_until", "0") or 0)
            C.set_flag(c, "hold_until", max(current, time.time() + retry))
        if slug:
            c.execute("UPDATE pub_targets SET status=?,last_error=?,next_run=? WHERE kind='shop' AND entity_id=?",
                      ("gone" if code == 404 else "error", message, time.time() + retry, slug))
    return HTTPException(code, message, headers={"Retry-After": str(retry)} if code in (429, 503) else None)


def claim(slug):
    with db() as c:
        C.enqueue(c, "shop", slug, f"{C.BASE}/uz/shop/{slug}", priority=1, source="manual")
        return c.execute("""UPDATE pub_targets SET status='loading',last_error=NULL,next_run=?
                            WHERE kind='shop' AND entity_id=? AND (status!='loading' OR next_run<=?)""",
                         (time.time() + LEASE_SECONDS, slug, time.time())).rowcount == 1


def save_progress(slug, shop, complete=False):
    with db() as c:
        C.save_shop(c, shop, C.iso())
        c.execute("""UPDATE pub_targets SET status=?,last_success=?,last_error=NULL,attempts=0,next_run=?,priority=?
                     WHERE kind='shop' AND entity_id=?""",
                  ("ok" if complete else "loading", C.iso(),
                   time.time() + (C.SHOP_REVISIT if complete else LEASE_SECONDS), 5 if complete else 1, slug))


def finish(slug, first_html=None):
    fetcher = ShopFetcher()
    fetcher.deadline = time.monotonic() + 180
    try:
        url = f"{C.BASE}/uz/shop/{slug}"
        if first_html is None:
            status, first_html = fetcher.get(url)
            if status in (404, 410):
                raise C.Gone()
            if status != 200:
                raise C.CollectError("public page unavailable")
        shop = C.collect_shop(fetcher, url, slug, first_html,
                              on_progress=lambda page: save_progress(slug, page))
        save_progress(slug, shop, complete=True)
    except (C.CollectError, C.StateError, C.Gone, C.Blocked, C.RateLimited, httpx.HTTPError) as error:
        failure(error, slug)
    finally:
        fetcher.close()


def lookup(value, tenant, background, refresh=False, *, reader=None):
    read = reader or competitors.analyze
    value = value.strip()
    slug, is_url = input_shop(value)
    fetcher = None
    claimed = False
    try:
        # Exact local names can be resolved without a remote search.
        with db() as c:
            exact = [{"slug": r["slug"], "title": r["title"], "observed": True}
                     for r in c.execute("SELECT slug,title FROM pub_shops WHERE status='ok'")
                     if name_key(r["title"] or "") == name_key(value)]
        if not is_url and len(exact) > 1:
            return {"status": "choose", "query": value, "choices": exact[:8]}
        if not is_url and len(exact) == 1:
            slug = exact[0]["slug"]
        if slug:
            cached = read(slug, tenant)
            if cached["status"] == "ok":
                if refresh:
                    check_access()
                    if claim(slug):
                        background.add_task(finish, slug)
                return read(slug, tenant) if refresh else cached
        if not slug:
            fetcher = ShopFetcher()
            choices = search_choices(fetcher, value)
            exact = [r for r in choices if name_key(r["title"]) == name_key(value)]
            if len(exact) == 1:
                slug = exact[0]["slug"]
            elif choices:
                return {"status": "choose", "query": value, "choices": choices}
            else:
                raise HTTPException(404, "Uzum не нашёл магазин с таким названием. Уточните название или вставьте ссылку на магазин.")
        check_access()
        if not claim(slug):
            return read(slug, tenant)
        claimed = True
        fetcher = fetcher or ShopFetcher()
        url = f"{C.BASE}/uz/shop/{slug}"
        status, html = fetcher.get(url)
        if status in (404, 410):
            raise C.Gone()
        if status != 200:
            raise C.CollectError("public page unavailable")
        try:
            shop = C.collect_shop(fetcher, url, slug, html, max_pages=1)
        except C.Gone:
            raise
        more = shop["coverage"]["reason"] == "page_limit"
        if more:
            shop["coverage"]["reason"] = "loading"
        save_progress(slug, shop, complete=not more)
        if more:
            background.add_task(finish, slug, html)
        return read(slug, tenant)
    except C.Gone as error:
        failure(error, slug if claimed else None)
        if not is_url:
            fetcher = fetcher or ShopFetcher()
            try:
                choices = search_choices(fetcher, value)
            except (C.CollectError, C.StateError, C.Blocked, C.RateLimited, httpx.HTTPError) as search_error:
                raise failure(search_error) from None
            if choices:
                return {"status": "choose", "query": value, "choices": choices}
        raise failure(error) from None
    except (C.CollectError, C.StateError, C.Blocked, C.RateLimited, httpx.HTTPError) as error:
        raise failure(error, slug if claimed else None) from None
    finally:
        if fetcher:
            fetcher.close()
