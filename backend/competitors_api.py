"""HTTP routes for Birla competitor analysis (shared public Uzum data)."""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

import json

from . import collector, competitors, shop_lookup
from .analytics import stamp, today
from .db import db
from .security import current, permit

router = APIRouter(prefix="/api/birla/competitors")
DAILY_ANALYSES = 50


class Analyze(BaseModel):
    shop: str = Field(min_length=1, max_length=500)
    refresh: bool = False


class Own(BaseModel):
    shop: str = Field(min_length=1, max_length=500)
    slug: str = Field(min_length=1, max_length=500)
    mine: bool


@router.get("")
def get_analysis(shop: str, u=Depends(current)):
    out = competitors.analyze(shop, u["tenant_id"])
    if out["status"] == "invalid":
        raise HTTPException(422, "Укажите магазин Uzum: ссылку uzum.uz/uz/shop/... или его адрес.")
    return out


@router.get("/mine")
def my_stores(u=Depends(current)):
    """The workspace's connected stores with their public Uzum address when it is known.

    The seller API shop id is the same id the public storefront carries, so a store is matched by it, or else by
    one of its products. A store not seen yet gets one product queued, so its address is known next time.
    """
    rows = []
    with db() as c:
        stores = c.execute("SELECT id,name FROM stores WHERE tenant_id=? ORDER BY name", (u["tenant_id"],)).fetchall()
        for store_id, name in stores:
            hit = c.execute("SELECT shop_slug FROM pub_products WHERE shop_id=? AND shop_slug IS NOT NULL LIMIT 1",
                            (int(store_id) if str(store_id).isdigit() else -1,)).fetchone()
            products = [str(json.loads(p).get("product_id") or "") for (p,) in c.execute(
                "SELECT payload FROM records WHERE tenant_id=? AND kind='product' AND store_id=? LIMIT 50",
                (u["tenant_id"], store_id))]
            products = [x for x in products if x.isdigit()]
            if not hit and products:
                marks = ",".join("?" * len(products))
                hit = c.execute(f"SELECT shop_slug FROM pub_products WHERE id IN ({marks}) AND shop_slug IS NOT NULL LIMIT 1",
                                products).fetchone()
                if not hit:
                    collector.enqueue(c, "product", products[0], f"{collector.BASE}/uz/product/item-{products[0]}",
                                      priority=2, source="own-store")
            rows.append({"id": store_id, "name": name, "slug": hit[0] if hit else None})
    return {"rows": rows}


@router.get("/search")
def search(q: str = "", u=Depends(current)):
    return {"rows": competitors.search(q)} if q.strip() else {"rows": []}


@router.post("/analyze")
def analyze(a: Analyze, background: BackgroundTasks, u=Depends(current)):
    """Return cached or first-page data now; continue pagination after the response."""
    permit(u)
    shop_lookup.input_shop(a.shop)
    with db() as c:
        used = c.execute("SELECT COUNT(*) FROM audit WHERE tenant_id=? AND action='birla.analyze' AND at>=?",
                         (u["tenant_id"], today().isoformat())).fetchone()[0]
        if used >= DAILY_ANALYSES:
            raise HTTPException(429, "Лимит анализов на сегодня исчерпан.")
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (u["tenant_id"], u["email"], "birla.analyze", stamp()))
    return shop_lookup.lookup(a.shop, u["tenant_id"], background, refresh=a.refresh)


@router.post("/own")
def mark_own(a: Own, u=Depends(current)):
    """Mark a shop as the seller's own storefront (excluded from competitors) or as a real competitor."""
    permit(u)
    seller, slug = competitors.normalize_shop(a.shop), competitors.normalize_shop(a.slug)
    if not seller or not slug or seller == slug:
        raise HTTPException(422, "Укажите магазин Uzum.")
    with db() as c:
        c.execute("INSERT OR REPLACE INTO birla_own_shops VALUES(?,?,?,?)", (u["tenant_id"], seller, slug, int(a.mine)))
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (u["tenant_id"], u["email"], "birla.own_shop.mine" if a.mine else "birla.own_shop.competitor", stamp()))
    return {"ok": True}
