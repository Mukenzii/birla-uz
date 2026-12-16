"""Editorial updates. NULL scope is reserved for Birla platform administrators."""
import json
import re
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict, model_validator

from .admin_api import is_platform_admin
from .analytics import stamp
from .db import db
from .security import current

router = APIRouter(prefix="/api/birla/uzum-news")


class Translation(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=160)
    body: str = Field(min_length=1, max_length=8000)


class Article(BaseModel):
    topic: Literal["rules", "fees", "logistics", "other"]
    source: str = Field(max_length=1500)
    content: dict[Literal["ru", "uz", "en"], Translation] = Field(min_length=1)
    scope: Literal["workspace", "platform"]
    published: bool
    revision: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def official_source(self):
        if not re.fullmatch(r"https://(?:[a-z0-9-]+\.)*uzum\.uz(?:/[^\s\\]*)?", self.source):
            raise ValueError("Invalid Uzum URL")
        return self


def article(row, editable):
    return dict(id=row["id"], scope="workspace" if row["tenant_id"] else "platform",
                topic=row["topic"], source=row["source"], content=json.loads(row["content"]),
                date=(row["published_at"] or row["updated_at"])[:10],
                published=bool(row["published_at"]), revision=row["revision"], editable=editable)


@router.get("")
def feed(user=Depends(current)):
    admin = is_platform_admin(user)
    owner = user["role"] == "owner"
    with db() as c:
        rows = c.execute("""SELECT * FROM uzum_news
            WHERE (tenant_id=? AND (published_at IS NOT NULL OR ?))
               OR (tenant_id IS NULL AND (published_at IS NOT NULL OR ?))
            ORDER BY COALESCE(published_at,updated_at) DESC, rowid DESC""",
            (user["tenant_id"], owner, admin))
        return {"admin": admin, "owner": owner,
                "items": [article(r, owner if r["tenant_id"] else admin) for r in rows]}


def save(data, user, key=None):
    platform = data.scope == "platform"
    if not (is_platform_admin(user) if platform else user["role"] == "owner"):
        raise HTTPException(403, "Нет прав для публикации")
    scope = None if platform else user["tenant_id"]
    now = stamp()
    content = json.dumps(data.model_dump()["content"], ensure_ascii=False)
    with db() as c:
        if key is None:
            key = uuid4().hex
            c.execute("""INSERT INTO uzum_news
                (id,tenant_id,topic,source,content,published_at,updated_at,revision)
                VALUES(?,?,?,?,?,?,?,1)""",
                (key, scope, data.topic, data.source, content, now if data.published else None, now))
        else:
            changed = c.execute("""UPDATE uzum_news SET topic=?, source=?, content=?,
                published_at=CASE WHEN ? THEN COALESCE(published_at,?) ELSE NULL END,
                updated_at=?, revision=revision+1 WHERE id=? AND tenant_id IS ? AND revision=?""",
                (data.topic, data.source, content, data.published, now, now, key, scope, data.revision))
            if not changed.rowcount:
                raise HTTPException(409, "Новость изменилась. Обновите страницу.")
        action = "publish" if data.published else "draft"
        c.execute("INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)",
                  (user["tenant_id"], user["email"], f"news.{data.scope}.{action}:{key}", now))
        return article(c.execute("SELECT * FROM uzum_news WHERE id=?", (key,)).fetchone(), True)


@router.post("")
def create(data: Article, user=Depends(current)):
    return save(data, user)


@router.put("/{key}")
def update(key: str, data: Article, user=Depends(current)):
    return save(data, user, key)
