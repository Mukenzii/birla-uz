import json
from types import SimpleNamespace as NS

import pytest

from backend import listing_translation as tr
from backend.db import db

URL = "/api/birla/listing-translation"


def provider(monkeypatch, translations, finish="stop", detected="ru"):
    calls = []
    def create(**kwargs):
        calls.append(kwargs)
        return NS(choices=[NS(finish_reason=finish, message=NS(
            content=json.dumps({"translations": translations, "detected_language": detected}), refusal=None))])
    monkeypatch.setattr(tr.ai, "api_key", lambda: "test-only")
    monkeypatch.setattr(tr.ai, "client", lambda: NS(chat=NS(completions=NS(create=create))))
    return calls


@pytest.mark.parametrize("source,target,text,result", [
    ("ru", "uz", "Книга, 64 страницы", "Kitob, 64 bet"),
    ("uz", "ru", "Kitob, 64 bet", "Книга, 64 страницы"),
])
def test_translation_directions(client, owner, monkeypatch, source, target, text, result):
    calls = provider(monkeypatch, [result], detected=source)
    response = client.post(URL, json={"text": text, "field": "title"})
    assert response.status_code == 200
    assert response.json() == {"text": result, "target": target, "detected_language": source}
    assert json.loads(calls[0]["messages"][1]["content"]) == {"segments": [text]}
    assert "Latin" in calls[0]["messages"][0]["content"] if target == "uz" else "Cyrillic" in calls[0]["messages"][0]["content"]


def test_rich_text_preserves_images_and_escapes_generated_markup(client, owner, monkeypatch):
    calls = provider(monkeypatch, ["Kitob ", "<script>test</script>", "64 bet"])
    original = '<p>Книга <strong>Название</strong></p><ul><li>64 страницы</li></ul><img src="https://example.test/book.jpg" alt="book">'
    response = client.post(URL, json={"text": original, "source": "ru", "field": "description"})
    assert response.status_code == 200
    assert response.json()["text"] == '<p>Kitob <strong>&lt;script&gt;test&lt;/script&gt;</strong></p><ul><li>64 bet</li></ul><img src="https://example.test/book.jpg" alt="book">'
    assert "example.test" not in calls[0]["messages"][1]["content"]


@pytest.mark.parametrize("text,field", [(" ", "title"), ("x" * 91, "title"), ("x" * 391, "short_description"),
                                         ("<p></p><img src='https://example.test/a.jpg'>", "description"),
                                         ("<script>alert(1)</script>", "description")])
def test_invalid_source_does_not_call_provider(client, owner, monkeypatch, text, field):
    calls = provider(monkeypatch, ["unused"])
    assert client.post(URL, json={"text": text, "source": "ru", "field": field}).status_code == 422
    assert not calls


@pytest.mark.parametrize("translations,finish,status", [([], "stop", 502), ([None], "stop", 502),
    ([""], "stop", 502), (["a", "b"], "stop", 502), (["valid"], "length", 502), (["x" * 91], "stop", 422)])
def test_rejects_incomplete_or_overlong_translation(client, owner, monkeypatch, translations, finish, status):
    provider(monkeypatch, translations, finish)
    assert client.post(URL, json={"text": "Книга", "source": "ru", "field": "title"}).status_code == status


def test_auth_role_and_missing_configuration(client, monkeypatch):
    from conftest import register
    payload = {"text": "Книга", "source": "ru", "field": "title"}
    assert client.post(URL, json=payload).status_code == 401
    register(client, "translator@example.test")
    assert client.post(URL, json=payload).status_code == 503
    with db() as c:
        c.execute("UPDATE members SET role='analyst'")
    assert client.post(URL, json=payload).status_code == 403


def test_provider_failure_hides_private_error(client, owner, monkeypatch):
    import openai
    provider(monkeypatch, ["unused"])
    def create(**kwargs):
        import httpx
        raise openai.APIConnectionError(message="private provider info", request=httpx.Request("POST", "https://api.openai.com"))
    monkeypatch.setattr(tr.ai, "client", lambda: NS(chat=NS(completions=NS(create=create))))
    response = client.post(URL, json={"text": "Книга", "source": "ru", "field": "title"})
    assert response.status_code == 502
    assert "private" not in response.text


@pytest.mark.parametrize("hint,detected,text,result", [
    ("ru", "uz", "Болалар учун китоб, 64 бет.", "Детская книга, 64 страницы."),
    ("uz", "ru", "Книга для детей, 64 страницы.", "Bolalar uchun kitob, 64 bet."),
])
def test_detection_overrides_field_language(client, owner, monkeypatch, hint, detected, text, result):
    calls = provider(monkeypatch, [result], detected=detected)
    response = client.post(URL, json={"text": text, "source": hint, "field": "title"})
    assert response.status_code == 200
    assert response.json()["detected_language"] == detected
    assert response.json()["target"] != detected
    assert json.loads(calls[0]["messages"][1]["content"]) == {"segments": [text]}
    assert "Source language hint" not in calls[0]["messages"][0]["content"]


def test_uncertain_language_does_not_return_translation(client, owner, monkeypatch):
    provider(monkeypatch, [], detected="unknown")
    response = client.post(URL, json={"text": "ABC-123", "field": "title"})
    assert response.status_code == 422
    assert "определить язык" in response.json()["detail"]


def test_invalid_detected_language_is_rejected(client, owner, monkeypatch):
    provider(monkeypatch, ["text"], detected="en")
    assert client.post(URL, json={"text": "Книга", "field": "title"}).status_code == 502
