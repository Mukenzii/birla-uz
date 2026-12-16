"""Read-only public card content; unknown fields stay unknown, no seller session."""
import json
import re
import time
import httpx
from datetime import datetime, timezone
from fastapi import HTTPException
from . import collector as C
from .db import db

_cache = {}

def content_fields(html, pid):
    base = C.parse_product(html, pid)  # Validates product identity; no script execution.
    description, photos = None, None
    try:
        p = C.page_state(html)['pinia']['pdp']['product']
        raw = p.get('description')
        if isinstance(raw, str): description = raw[:28000]
        if isinstance(p.get('photos'), list):
            photos = len({json.dumps(x, sort_keys=True) for x in p['photos'] if x})
    except (C.StateError, KeyError, TypeError):
        pass
    # JSON-LD may expose content absent from the page-state parser.
    for raw in C.LD_RE.findall(html)[:5]:
        try: data = json.loads(raw)
        except ValueError: continue
        rows = data if isinstance(data, list) else data.get('@graph', [data]) if isinstance(data, dict) else []
        for item in rows:
            if not isinstance(item, dict) or item.get('@type') not in ('Product', 'ProductGroup'): continue
            # Only use the matching product's structured data.
            identity = str(item.get('productID') or item.get('sku') or '')
            url = str(item.get('url') or item.get('@id') or '')
            if identity != pid and not re.search(r'-'+re.escape(pid)+r'(?:[/?#]|$)', url): continue
            if description is None and isinstance(item.get('description'),str): description=item['description'][:28000]
            image=item.get('image')
            if photos is None and isinstance(image,list): photos=len({x for x in image if isinstance(x,str) and x})
            elif photos is None and isinstance(image,str) and image: photos=1
    return {"id":pid,"title":base.get('title') or '',"category_id":base.get('category_id'),
            "price":base.get('min_price'),"description":description,"photo_count":photos}

def benchmark(pid):
    if not re.fullmatch(r'[1-9]\d{0,11}',pid): raise HTTPException(422,'Укажите ID или ссылку на товар Uzum.')
    hit=_cache.get(pid)
    if hit and time.monotonic()-hit[0]<600: return hit[1]
    url=f'https://uzum.uz/ru/product/item-{pid}'
    fetcher=C.Fetcher()
    fetcher.deadline=time.monotonic()+12
    try:
        status,html=fetcher.get(url)
        if status!=200: raise C.CollectError('public card unavailable')
        result={**content_fields(html,pid),'source':'public_page','observed_at':datetime.now(timezone.utc).isoformat()}
    except (C.CollectError,C.Gone,C.Blocked,C.RateLimited,C.StateError,httpx.HTTPError):
        with db() as c:
            row=c.execute("SELECT title,category_id,min_price,observed_at FROM pub_products WHERE id=? AND status='ok' AND COALESCE(archived,0)=0",(pid,)).fetchone()
        if not row: raise HTTPException(503,'Не удалось прочитать карточку конкурента. Повторите позже.') from None
        result={'id':pid,'title':row['title'] or '', 'category_id':row['category_id'],'price':row['min_price'],
                'description':None,'photo_count':None,'observed_at':row['observed_at'],'source':'saved_observation'}
    finally: fetcher.close()
    result['url']=url
    if len(_cache)>=128: _cache.pop(next(iter(_cache)))
    _cache[pid]=(time.monotonic(),result)
    return result
