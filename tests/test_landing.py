"""Public home and application entry points share one origin."""
import pytest
from fastapi import Request
from backend.main import DIST, show_landing
from backend.db import db
from conftest import register


def request_for(path, token=""):
    path, _, query = path.partition("?")
    headers = [(b"cookie", f"birla_session={token}".encode())] if token else []
    return Request({"type": "http", "path": path, "query_string": query.encode(), "headers": headers})


def test_guest_first_visit_and_explicit_app_links(client):
    for path in ["/", "/?lang=uz", "/?ref=friend", "/overview", "/overview/"]:
        assert show_landing(request_for(path))
        assert show_landing(request_for(path, "expired"))
    for path in ["/overview?login=1&lang=ru", "/?invite=invite", "/?demo=1", "/check?shop=book",
                 "/admin/users", "/subscriptions", "/team", "/api/health"]:
        assert not show_landing(request_for(path))


def test_valid_session_keeps_dashboard_and_billing_gate(client, monkeypatch):
    register(client, "signed-in@example.test")
    req = request_for("/", client.cookies.get("birla_session"))
    assert not show_landing(req)
    monkeypatch.setenv("BIRLA_ENV", "production")
    with db() as c:
        c.execute("UPDATE tenants SET created_at='2027-01-01'")
    assert client.get("/api/me").status_code == 402
    assert not show_landing(req)
    with db() as c:
        c.execute("UPDATE sessions SET expires=0")
    assert show_landing(req)


@pytest.mark.skipif(not (DIST / "landing/index.html").exists(), reason="requires the combined web build")
def test_combined_build_routes(client):
    home = client.get("/")
    assert "/landing/assets/" in home.text and "no-store" in home.headers["cache-control"]
    assert client.get("/landing/assets/hero-bg.png").headers["content-type"] == "image/png"
    assert "/assets/theme.js" in client.get("/overview?login=1").text
    assert "/assets/theme.js" in client.get("/admin/users").text
    assert client.get("/api/not-a-route").status_code == 404
    register(client, "member@example.test")
    assert "/assets/theme.js" in client.get("/").text
