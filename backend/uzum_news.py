"""Read-only seller feed and restricted review of machine-generated drafts."""
import json
import os
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict

from .analytics import stamp
from .db import DATA, db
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
    model_config = ConfigDict(extra="forbid")
    topic: Literal["rules", "fees", "logistics", "other"]
    content: Languages


class Review(Draft):
    action: Literal["save", "publish", "withdraw", "dismiss"]
    revision: int = Field(ge=1)


def reviewer(user):
    # Independent, explicit allowlist. No tenant role grants publishing rights.
    configured = os.getenv("BIRLA_NEWS_REVIEWERS")
    if configured is not None:
        ids = [value.strip() for value in configured.split(",")]
    else:
        try:
            ids = json.loads((DATA / "news-reviewers.json").read_text())
        except (OSError, ValueError):
            return False
    return isinstance(ids, list) and user["user_id"] in ids


@router.get("")
def feed(user=Depends(current)):
    review = reviewer(user)
    with db() as c:
        rows = c.execute("""SELECT n.*, j.detected FROM uzum_news n JOIN news_changes j ON j.id=n.id
            WHERE n.tenant_id IS NULL AND j.state='ready' AND (n.published_at IS NOT NULL OR ?)
            ORDER BY COALESCE(n.published_at,j.detected) DESC""", (review,))
        items = [dict(id=r["id"], topic=r["topic"], source=r["source"],
                      content=json.loads(r["content"]), published=bool(r["published_at"]),
                      date=(r["published_at"] or r["detected"])[:10], revision=r["revision"]) for r in rows]
        result = {"reviewer": review, "items": items}
        if review:
            result["sources"] = [dict(r) for r in c.execute("SELECT source,checked,failed FROM news_watch")]
            result["pending"], result["retrying"] = c.execute(
                "SELECT count(*),count(*) FILTER (WHERE attempts>0) FROM news_changes WHERE state='pending'"
            ).fetchone()
        return result


def require_reviewer(user=Depends(current)):
    if not reviewer(user):
        raise HTTPException(403, "Нет прав для публикации")
    return user


@router.get("/{key}/evidence")
def evidence(key: str, user=Depends(require_reviewer)):
    with db() as c:
        row = c.execute("SELECT evidence FROM news_changes WHERE id=? AND state='ready'", (key,)).fetchone()
        if not row:
            raise HTTPException(404, "Новость изменилась. Обновите страницу.")
        return json.loads(row[0])


@router.put("/{key}")
def update(key: str, data: Review, user=Depends(require_reviewer)):
    now = stamp()
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute("""SELECT published_at FROM uzum_news JOIN news_changes USING(id)
            WHERE id=? AND tenant_id IS NULL AND revision=? AND state='ready'""",
            (key, data.revision)).fetchone()
        if not row or (bool(row[0]) != (data.action == "withdraw")):
            raise HTTPException(409, "Новость изменилась. Обновите страницу.")
        if data.action == "dismiss":
            c.execute("UPDATE news_changes SET state='dismissed' WHERE id=?", (key,))
        elif data.action == "withdraw":
            c.execute("UPDATE uzum_news SET published_at=NULL,updated_at=?,revision=revision+1 WHERE id=?", (now, key))
        else:
            c.execute("""UPDATE uzum_news SET topic=?,content=?,published_at=?,updated_at=?,revision=revision+1
                         WHERE id=?""", (data.topic, data.content.model_dump_json(),
                                          now if data.action == "publish" else None, now, key))
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (user["tenant_id"], user["email"], f"news.platform.{data.action}:{key}", now))
    return {"ok": True}
