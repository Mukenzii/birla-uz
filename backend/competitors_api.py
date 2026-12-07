"""HTTP routes for Birla competitor analysis (shared public Uzum data)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import competitors
from .analytics import stamp, today
from .db import db
from .security import current, permit

router = APIRouter(prefix="/api/birla/competitors")
DAILY_ANALYSES = 50


class Analyze(BaseModel):
    shop: str = Field(min_length=1, max_length=500)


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


@router.get("/search")
def search(q: str = "", u=Depends(current)):
    return {"rows": competitors.search(q)} if q.strip() else {"rows": []}


@router.post("/analyze")
def analyze(a: Analyze, u=Depends(current)):
    """Queue the seller's public pages (and, once known, its top competitors' best products)."""
    permit(u)
    if not competitors.normalize_shop(a.shop):
        raise HTTPException(422, "Укажите магазин Uzum: ссылку uzum.uz/uz/shop/... или его адрес.")
    with db() as c:
        used = c.execute("SELECT COUNT(*) FROM audit WHERE tenant_id=? AND action='birla.analyze' AND at>=?",
                         (u["tenant_id"], today().isoformat())).fetchone()[0]
        if used >= DAILY_ANALYSES:
            raise HTTPException(429, "Лимит анализов на сегодня исчерпан.")
        queued = competitors.enrich(c, a.shop)
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (u["tenant_id"], u["email"], "birla.analyze", stamp()))
    result = competitors.analyze(a.shop, u["tenant_id"])
    if result["status"] == "ok":
        with db() as c:
            queued += competitors.enrich_competitors(c, [x["slug"] for x in result["competitors"][:10]])
    return {"queued": queued, "status": result["status"]}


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
