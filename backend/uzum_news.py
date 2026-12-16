"""Authenticated, read-only feed of automatically published Uzum updates."""
import json
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from .db import db
from .security import current

router = APIRouter(prefix="/api/birla/uzum-news")


class Translation(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str = Field(min_length=1, max_length=160)
    body: str = Field(min_length=1, max_length=8000)


class Languages(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ru: Translation
    en: Translation
    uz: Translation


class Draft(BaseModel):
    """Transient model output. Only validated articles are stored in the feed."""
    model_config = ConfigDict(extra="forbid")
    topic: Literal["rules", "fees", "logistics", "other"]
    content: Languages


@router.get("")
def feed(user=Depends(current)):
    with db() as c:
        rows = c.execute("""SELECT n.id, n.topic, n.source, n.content, n.published_at
            FROM uzum_news n JOIN news_changes j ON j.id=n.id AND j.source=n.source
            WHERE n.tenant_id IS NULL AND j.state='ready' AND n.published_at IS NOT NULL
            ORDER BY n.published_at DESC""")
        return {"items": [dict(id=r["id"], topic=r["topic"], source=r["source"],
                               content=json.loads(r["content"]), date=r["published_at"][:10])
                          for r in rows]}
