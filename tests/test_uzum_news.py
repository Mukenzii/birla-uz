import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from conftest import register
from backend.db import db
from backend import news_monitor as monitor
from backend.uzum_news import Draft

PATH = "/api/birla/uzum-news"
SOURCE = monitor.SELLER + "/news/215"
CONTENT = {"ru": {"title": "Возвраты", "body": "Изменился срок возвратов."},
           "uz": {"title": "Qaytarish", "body": "Qaytarish muddati o‘zgardi."},
           "en": {"title": "Returns", "body": "Return period changed."}}
EVIDENCE = {"before": "", "after": "New official source text"}


def due():
    with db() as c:
        c.execute("UPDATE news_watch SET due=0")
        c.execute("UPDATE news_changes SET due=0")


@pytest.fixture
def article(client, owner, monkeypatch):
    monkeypatch.setenv("BIRLA_NEWS_REVIEWERS", owner["user_id"])
    monkeypatch.setattr(monitor, "headlines", lambda: {SOURCE: "Title", SOURCE+"0": "Older"})
    monkeypatch.setattr(monitor, "document", lambda url: "New official source text")
    monkeypatch.setattr(monitor, "generate", lambda *_: Draft(topic="logistics", content=CONTENT))
    monitor.scan(monitor.NEWS)
    assert monitor.prepare_one()
    assert not monitor.prepare_one()
    response = client.get(PATH).json()
    assert set(response) == {"items"} and len(response["items"]) == 1
    item = response["items"][0]
    assert item["content"] == CONTENT and item["source"] == SOURCE
    assert set(item) == {"id", "date", "topic", "source", "content"}
    return item


def test_read_only_for_every_seller(client, article, monkeypatch):
    url = PATH + "/" + article["id"]
    for email in ["one@example.test", "reader@example.test"]:
        register(client, email)
        monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", email)
        assert client.get(PATH).json() == {"items": [article]}
        assert client.get(url + "/evidence").status_code == 404
        assert client.put(url, json={"action":"publish"}).status_code in (404, 405)
        assert client.post(PATH, json=CONTENT).status_code == 405
    client.cookies.clear()
    assert client.get(PATH).status_code == 401


def test_old_unpublished_articles_stay_private(client, article):
    with db() as c:
        c.execute("UPDATE uzum_news SET published_at=NULL")
    assert client.get(PATH).json() == {"items":[]}


def test_rescan_and_new_news(client, article, monkeypatch):
    due()
    monitor.scan(monitor.NEWS)
    assert not monitor.prepare_one()
    assert client.get(PATH).json()["items"] == [article]
    monkeypatch.setattr(monitor, "headlines", lambda: {SOURCE+"1": "Latest", SOURCE: "Title"})
    monitor.scan(monitor.NEWS)
    assert not monitor.prepare_one()  # the next check is not due
    due()
    monitor.scan(monitor.NEWS)
    assert monitor.prepare_one()
    items = client.get(PATH).json()["items"]
    assert len(items) == 2 and items[0]["source"] == SOURCE+"1"


def test_policy_baseline_change_and_retry(client, owner, monkeypatch):
    monkeypatch.setenv("BIRLA_NEWS_REVIEWERS", owner["user_id"])
    url = next(iter(monitor.POLICIES))
    values = iter(["Terms\n3 days", "Terms\n  3 days", "Terms\n9 days", "Terms\n9 days"])
    monkeypatch.setattr(monitor, "document", lambda _: next(values))
    for _ in range(2):
        due()
        monitor.scan(url)
        assert not monitor.prepare_one()
    due()
    monitor.scan(url)
    assert monitor.prepare_one()  # no API key, evidence must remain queued
    assert client.get(PATH).json() == {"items": []}
    with db() as c:
        assert c.execute("SELECT attempts FROM news_changes WHERE state='pending'").fetchone()[0] == 1
    assert not monitor.prepare_one()
    due()
    monitor.scan(url)
    monkeypatch.setattr(monitor, "generate", lambda *_: Draft(topic="rules", content=CONTENT))
    assert monitor.prepare_one()
    assert not monitor.prepare_one()
    item = client.get(PATH).json()["items"][0]
    assert item["source"] == url and item["content"] == CONTENT
    with db() as c:
        row = c.execute("SELECT evidence FROM news_changes WHERE id=?", (item["id"],)).fetchone()
        assert json.loads(row[0]) == {"before":"  3 days","after":"9 days"}


def test_reject_unexpected_documents_and_keep_baseline(client, monkeypatch):
    assert monitor.Document(None).extract('<h1>Title</h1><p class="news-article__description">'+
        "Long text "*15+'</p><script>analytics</script>').startswith("Title\nLong text")
    with pytest.raises(ValueError):
        monitor.Document("оферта").extract("<main><h1>Login</h1></main>")
    with pytest.raises(ValueError):
        monitor.document("https://example.org/")
    url = next(iter(monitor.POLICIES))
    monkeypatch.setattr(monitor, "document", lambda _: "Policy text "*600)
    monitor.scan(url)
    due()
    monkeypatch.setattr(monitor, "document", lambda _: "Error")
    monitor.scan(url)
    with db() as c:
        assert tuple(c.execute("SELECT failed,snapshot FROM news_watch").fetchone()) == (1,"Policy text "*600)
        assert not c.execute("SELECT * FROM news_changes").fetchall()


def test_generated_article_schema(monkeypatch):
    monkeypatch.setattr(monitor.ai,"api_key",lambda: "test")
    message = SimpleNamespace(content=json.dumps(dict(topic="rules",content=CONTENT)))
    choice = SimpleNamespace(message=message,finish_reason="stop")
    create = lambda **kw: SimpleNamespace(choices=[choice])
    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    monkeypatch.setattr(monitor.ai,"client",lambda: SimpleNamespace(with_options=lambda **kw: client))
    assert monitor.generate(SOURCE,EVIDENCE).content.en.title == "Returns"
    message.content=json.dumps(dict(topic="rules",content={**CONTENT,"uz":CONTENT["ru"]}))
    with pytest.raises(ValueError):
        monitor.generate(SOURCE,EVIDENCE)
    message.content=json.dumps(dict(topic="rules",content=CONTENT, published=True))
    with pytest.raises(ValidationError):
        monitor.generate(SOURCE,EVIDENCE)

    for text in ("Return period 35 days", "See https://example.org", "Use <a>here</a>"):
        versions = {**CONTENT, "en": {"title": "Returns", "body": text}}
        message.content = json.dumps(dict(topic="rules",content=versions))
        with pytest.raises(ValueError):
            monitor.generate(SOURCE, EVIDENCE)
    message.content = json.dumps(dict(topic="rules",content={"en": CONTENT["en"]}))
    with pytest.raises(ValidationError):
        monitor.generate(SOURCE, EVIDENCE)


def test_nested_deadline_changed_once(client, monkeypatch):
    monkeypatch.setattr(monitor, "headlines", lambda: {SOURCE: "Deadline"})
    days = iter(["Tuesday", "Friday", "Friday"])

    def get(*args, **kwargs):
        html = ('<h1>News</h1><div class="news-article__description"><div>' + 'Detail ' * 20 +
                '</div><p>Deadline moved to ' + next(days) + '</p></div>')
        return SimpleNamespace(text=html, raise_for_status=lambda: None)

    monkeypatch.setattr(monitor.httpx, "get", get)
    for _ in range(3):
        due()
        monitor.scan(monitor.NEWS)
    with db() as c:
        versions = [json.loads(row[0]) for row in c.execute("SELECT evidence FROM news_changes ORDER BY rowid")]
    assert len(versions) == 2
    assert versions[1]["before"].endswith("Tuesday") and versions[1]["after"].endswith("Friday")


def test_invisible_policy_build_does_not_queue(client, monkeypatch):
    builds = iter([123, 124])

    def get(*args, **kwargs):
        build = next(builds)
        html = ('<main><h1>Оферта</h1><p>' + "Terms " * 900 + '</p>' +
                f'<script>build={build}</script><style>.v{build}{{}}</style>'
                f'<template>{build}</template><div hidden><div>{build}</div></div>'
                f'<span aria-hidden="true">{build}</span><p style="display: none">{build}</p></main>')
        return SimpleNamespace(text=html, raise_for_status=lambda: None)

    monkeypatch.setattr(monitor.httpx, "get", get)
    for _ in range(2):
        due()
        monitor.scan(next(iter(monitor.POLICIES)))
    with db() as c:
        assert not c.execute("SELECT id FROM news_changes").fetchall()
        assert c.execute("SELECT failed FROM news_watch").fetchone()[0] == 0


def test_article_failure_keeps_previous_and_retries_after_leaving_carousel(client, article, monkeypatch):
    fresh = SOURCE + "4"
    monkeypatch.setattr(monitor, "headlines", lambda: {fresh: "Latest", SOURCE: "Changed"})

    def fetch(url):
        if url == SOURCE:
            raise TimeoutError()
        return "New article"

    monkeypatch.setattr(monitor, "document", fetch)
    due()
    monitor.scan(monitor.NEWS)
    with db() as c:
        watch = c.execute("SELECT * FROM news_watch").fetchone()
        assert watch["failed"] and json.loads(watch["snapshot"])[SOURCE]["text"] == EVIDENCE["after"]
    assert monitor.prepare_one()
    assert len(client.get(PATH).json()["items"]) == 2
    monkeypatch.setattr(monitor, "headlines", lambda: {fresh: "Latest"})
    monkeypatch.setattr(monitor, "document", lambda url: "Revised" if url == SOURCE else "New article")
    for _ in range(2):
        due()
        monitor.scan(monitor.NEWS)
    with db() as c:
        assert not c.execute("SELECT failed FROM news_watch").fetchone()[0]
        changes = c.execute("SELECT evidence FROM news_changes WHERE state='pending'").fetchall()
        assert [json.loads(r[0]) for r in changes] == [{"before": EVIDENCE["after"], "after": "Revised"}]
