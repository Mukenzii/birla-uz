from conftest import register
from backend.db import db

PATH = "/api/birla/uzum-news"
POST = dict(scope="workspace", topic="rules", source="https://seller.uzum.uz/seller/agreement/",
            content={"en": {"title": "Terms", "body": "Read the new agreement."}}, published=False)


def test_workspace_scope_and_drafts(client, owner, monkeypatch):
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "")
    assert client.post(PATH, json=dict(POST, scope="platform")).status_code == 403
    draft = client.post(PATH, json=POST).json()
    url = PATH + "/" + draft["id"]
    other = register(client, "other@example.test")
    assert client.get(PATH).json()["items"] == []
    publish = dict(POST, revision=1, published=True)
    assert client.put(url, json=publish).status_code == 409
    with db() as c:
        c.execute("INSERT INTO members VALUES(?,?,'analyst')", (owner["tenant_id"], other["user_id"]))
    assert client.post("/api/workspace", json={"tenant_id": owner["tenant_id"]}).is_success
    assert client.get(PATH).json()["items"] == []
    assert client.put(url, json=publish).status_code == 403
    register(client, "one@example.test")
    assert client.put(url, json=publish).json()["published"]
    assert client.put(url, json=publish).status_code == 409
    register(client, "other@example.test")
    assert client.get(PATH).json()["items"] == []
    assert client.post("/api/workspace", json={"tenant_id": owner["tenant_id"]}).is_success
    assert not client.get(PATH).json()["items"][0]["editable"]


def test_platform_publishing_and_withdrawal(client, owner, monkeypatch):
    monkeypatch.setenv("BIRLA_PLATFORM_ADMINS", "one@example.test")
    post = dict(POST, scope="platform", published=True)
    result = client.post(PATH, json=post).json()
    url = PATH + "/" + result["id"]
    register(client, "reader@example.test")
    visible = client.get(PATH).json()["items"][0]
    assert not visible["editable"] and visible["content"] == POST["content"]
    assert client.put(url, json=dict(POST, revision=1)).status_code == 409
    register(client, "one@example.test")
    assert not client.put(url, json=dict(post, published=False, revision=1)).json()["published"]
    register(client, "reader@example.test")
    assert client.get(PATH).json()["items"] == []


def test_news_validation_and_auth(client, owner):
    for source in ["https://uzum.uz.example.org/", "javascript:alert(1)", "https://uzum.uz@evil.test"]:
        assert client.post(PATH, json=dict(POST, source=source)).status_code == 422
    assert client.post(PATH, json=dict(POST, content={})).status_code == 422
    client.cookies.clear()
    assert client.get(PATH).status_code == 401
    assert client.post(PATH, json=POST).status_code == 401
