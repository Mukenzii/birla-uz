"""Offline browser regression check for the combined public home build."""
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[2] / "frontend/dist"
BASE = "http://birla.test"
COPY = {
    "en": ("Track sales", "Birla subscription", "Enter your store name or link", "Sign in to Birla"),
    "ru": ("Сколько вы", "Подписка Birla", "Введите название или ссылку", "Войти в Birla"),
    "uz": ("Uzum Market", "Birla obunasi", "Do‘kon nomi yoki havolasini kiriting", "Birla’ga kirish"),
}


def offline(route):
    url = urlsplit(route.request.url)
    if url.netloc != "birla.test" or route.request.method != "GET":
        return route.abort()
    path = url.path
    if path.startswith("/api/"):
        return route.fulfill(status=401, json={"detail": "unauthorized"})
    if path == "/overview":
        path = "/index.html"
    elif path in ("/", "/landing/"):
        path = "/landing/index.html"
    file = (DIST / path.lstrip("/")).resolve()
    if file.is_relative_to(DIST) and file.is_file():
        return route.fulfill(path=file)
    route.abort()


def check(page, lang):
    heading, pricing, error, login = COPY[lang]
    page.goto(BASE + "/?lang=" + ("ru" if lang == "en" else "en") + "&ref=test#top")
    page.locator("#audit button").click()
    page.locator(f".language-switch button[lang={lang}]").click()
    expect(page.locator("#audit [role=alert]")).to_have_text(error)
    assert parse_qs(urlsplit(page.url).query) == {"ref": ["test"], "lang": [lang]}
    assert urlsplit(page.url).fragment == "top"
    page.reload()
    expect(page.locator("html")).to_have_attribute("lang", lang)
    expect(page.locator("h1")).to_contain_text(heading)
    expect(page.locator("#pricing-title")).to_have_text(pricing)
    expect(page.locator(".language-switch [aria-pressed=true]")).to_have_text(lang.upper())
    preview = page.locator(".cabinet img")
    assert f"/{lang}-buyouts-" in preview.get_attribute("src")
    preview.evaluate("img => img.decode()")
    page.evaluate("document.fonts.ready")
    for width in (320, 375, 561, 768, 901, 1024, 1440):
        page.set_viewport_size({"width": width, "height": 800})
        assert page.locator(".header-inner").evaluate("""el =>
          el.scrollWidth <= el.clientWidth && [...el.querySelectorAll('.language-switch button, .ghost')]
          .every(btn => {const r=btn.getBoundingClientRect(); return r.width && r.left>=0 && r.right<=innerWidth})
        """), (width, lang)
    page.set_viewport_size({"width": 320, "height": 740})
    page.locator(".burger").click()
    expect(page.locator(".mobile-nav")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".mobile-nav")).to_be_hidden()
    for selector in (".feature-report", ".forecast-stage img", ".market-result img"):
        page.locator("#market" if "market" in selector else selector).scroll_into_view_if_needed()
        image = page.locator(selector)
        image.evaluate("img => img.decode()")
        assert f"/features/{lang}-" in image.get_attribute("src")
    page.goto(BASE + "/landing/")
    expect(page.locator("h1")).to_contain_text(heading)
    link = page.locator("header .ghost")
    assert f"lang={lang}" in link.get_attribute("href")
    link.click()
    expect(page.locator(".login-form h1")).to_have_text(login)
    print(lang, "passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page(reduced_motion="reduce", service_workers="block")
        page.set_default_timeout(5000)
        page.route("**/*", offline)
        page.add_init_script("""Object.defineProperty(navigator, 'languages', {value:['en-US','ru-RU']})""")
        page.goto(BASE + "/")
        expect(page.locator("h1")).to_contain_text(COPY["en"][0])
        for language in COPY:
            check(page, language)
        browser.close()
