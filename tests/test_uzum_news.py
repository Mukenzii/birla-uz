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
PUBLISH = dict(topic="logistics", content=CONTENT, action="publish", revision=1)


def due():
    with db() as c:
        c.execute("UPDATE news_watch SET due=0")
        c.execute("UPDATE news_changes SET due=0")


@pytest.fixture
def draft(client, owner, monkeypatch):
    monkeypatch.setenv("BIRLA_NEWS_REVIEWERS", owner["user_id"])
    monkeypatch.setattr(monitor, "headlines", lambda: {SOURCE: "Title", SOURCE+"0": "Older"})
    monkeypatch.setattr(monitor, "document", lambda url: "New official source text")
    monkeypatch.setattr(monitor, "generate", lambda *_: Draft(topic="logistics", content=CONTENT))
    monitor.scan(monitor.NEWS)
    assert monitor.prepare_one()
    assert not monitor.prepare_one()
    response = client.get(PATH).json()
    assert response["reviewer"] and len(response["items"]) == 1
    item = response["items"][0]
    assert not item["published"] and item["source"] == SOURCE
    return PATH + "/" + item["id"]


def test_private_queue_and_publication(client, draft, monkeypatch):
    assert client.get(draft + "/evidence").json()["after"] == "New official source text"
    register(client, "reader@example.test")
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "reader@example.test")
    assert client.get(PATH).json() == {"reviewer": False, "items": []}
    assert client.get(draft + "/evidence").status_code == 403
    assert client.put(draft, json=PUBLISH).status_code == 403
    assert client.post(PATH, json=PUBLISH).status_code == 405
    register(client, "one@example.test")
    edited = {**CONTENT, "en": {"title": "FBS", "body": "Updated returns."}}
    assert client.put(draft, json=dict(PUBLISH, action="save",content=edited)).is_success
    assert not client.get(PATH).json()["items"][0]["published"]
    assert client.put(draft, json=PUBLISH).status_code == 409
    assert client.put(draft, json=dict(PUBLISH,revision=2,content=edited)).is_success
    register(client, "reader@example.test")
    assert client.get(PATH).json()["items"][0]["content"] == edited
    register(client, "one@example.test")
    assert client.put(draft, json=dict(PUBLISH,revision=3,action="withdraw")).is_success
    register(client, "reader@example.test")
    assert not client.get(PATH).json()["items"]


def test_no_arbitrary_articles_or_missing_languages(client, draft):
    assert client.post(PATH, json=PUBLISH).status_code == 405
    assert client.put(draft, json=dict(PUBLISH, source="https://seller.uzum.uz/")).status_code == 422
    assert client.put(draft, json=dict(PUBLISH, content={"en": CONTENT["en"]})).status_code == 422
    assert client.put(draft, json=dict(PUBLISH, content={**CONTENT, "uz": {"title":" ", "body":" "}})).status_code == 422
    assert client.put(PATH + "/madeup", json=PUBLISH).status_code == 409
    client.cookies.clear()
    assert client.get(PATH).status_code == 401
    assert client.put(draft, json=PUBLISH).status_code == 401


def test_dismissal_rescan_and_new_news(client, draft, monkeypatch):
    assert client.put(draft, json=dict(PUBLISH, action="dismiss")).is_success
    assert client.put(draft, json=PUBLISH).status_code == 409
    due()
    monitor.scan(monitor.NEWS)
    assert not monitor.prepare_one()
    assert not client.get(PATH).json()["items"]
    monkeypatch.setattr(monitor, "headlines", lambda: {SOURCE+"1": "Latest", SOURCE: "Title"})
    monitor.scan(monitor.NEWS)
    assert not monitor.prepare_one()  # the next check is not due
    due()
    monitor.scan(monitor.NEWS)
    assert monitor.prepare_one()
    assert client.get(PATH).json()["items"][0]["source"] == SOURCE+"1"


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
    assert client.get(PATH).json()["retrying"] == 1
    assert not monitor.prepare_one()
    due()
    monitor.scan(url)
    monkeypatch.setattr(monitor, "generate", lambda *_: Draft(topic="rules", content=CONTENT))
    assert monitor.prepare_one()
    assert not monitor.prepare_one()
    item = client.get(PATH).json()["items"][0]
    assert not item["published"]
    assert client.get(PATH+"/"+item["id"]+"/evidence").json()=={"before":"  3 days","after":"9 days"}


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


def test_generated_draft_schema(monkeypatch):
    monkeypatch.setattr(monitor.ai,"api_key",lambda: "test")
    message = SimpleNamespace(content=json.dumps(dict(topic="rules",content=CONTENT)))
    choice = SimpleNamespace(message=message,finish_reason="stop")
    create = lambda **kw: SimpleNamespace(choices=[choice])
    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    monkeypatch.setattr(monitor.ai,"client",lambda: SimpleNamespace(with_options=lambda **kw: client))
    assert monitor.generate(SOURCE,{}).content.en.title == "Returns"
    message.content=json.dumps(dict(topic="rules",content={**CONTENT,"uz":CONTENT["ru"]}))
    with pytest.raises(ValueError):
        monitor.generate(SOURCE,{})
    message.content=json.dumps(dict(topic="rules",content=CONTENT, published=True))
    with pytest.raises(ValidationError):
        monitor.generate(SOURCE,{})
