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
    elif path in ("/", "/landing/", "/store-analysis"):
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


def check_public_report(page):
    """Exercise guest entry, saved reports, fallback and AI without a provider or a seller session."""
    store = dict(title="Shop Alpha", slug="alpha", observed_at="2026-12-22T08:00:00Z",
                 rating=4.9, reviews=54, listed=14, total_products=20, price=49000, orders=None)
    report = dict(store=store, rivals=[dict(store, title="Shop Beta", slug="beta", price=50000)],
                  price_gap_pct=-2, no_reviews=2, reviewed_sample=14, priced=12, discounted=5,
                  products=[dict(title="Alpha", id="123", min_price=38000, reviews=16, rating=4.5)])
    posted = []
    use_ai = False

    def respond(route):
        if route.request.method == "POST":
            posted.append(route.request.post_data_json)
            return route.fulfill(json={"id": "sample"})
        state = {"remaining": 2 if posted else 3, "reports": [dict(store, id="sample")] if posted else []}
        if "report=sample" in route.request.url:
            state["report"] = report
            if use_ai:
                state["plan"] = {lang: [lang + str(n) for n in range(3)] for lang in COPY}
        route.fulfill(json=state)

    page.route("**/api/store-trial*", respond)
    page.goto(BASE + "/?lang=en&ref=trial-check")
    page.locator("#audit input").fill("alpha")
    page.locator("#audit input").press("Enter")
    expect(page.locator(".audit-plan")).to_be_visible()
    assert urlsplit(page.url).path == "/store-analysis"
    expect(page.locator(".audit-plan")).to_contain_text("Shop Beta")
    expect(page.locator(".audit-quota")).to_contain_text("2 / 3")
    # Old snapshots still render and can opt into the new analysis.
    expect(page.get_by_text("Get the detailed comparison for free")).to_be_visible()
    report["products"].extend(dict(title="Item "+str(i), id=str(i), min_price=42000, reviews=8, rating=4.8)
                              for i in [124,125])
    store["mix"] = dict(top=32,total=48,empty=2,sample=14)
    report["rivals"][0]["mix"] = dict(top=22,total=48,empty=0,sample=12)
    store["detail"] = dict(registered="2024-12-03T00:00:00Z", change=dict(since="2026-12-07T00:00:00Z",delta=10),
                           range=[20000,85000],middle=[35000,60000],discounted=5,comparable=12,
                           median_discount=12.5,fbo=6,known_shipping=8,leaders=report["products"])
    report["rivals"][0]["detail"] = dict(store["detail"], change=None, leaders=[dict(report["products"][0],title="Beta item")])
    report["rivals"].append(dict(store,title="Shop Gamma",slug="gamma",detail=dict(store["detail"],leaders=[],median_discount=None)))
    report["matches"] = dict(count=4, lower=4, higher=0, examples=[
        dict(title="Matching offer "+str(i), id=str(i), price=38000, reviews=16, peer="beta",
             peer_id=str(10+i), peer_price=49000, peer_reviews=None, difference=-11000) for i in range(4)])
    report["unreviewed"] = [dict(id="888",title="New item")]
    use_ai = True
    page.reload()
    for lang in COPY:
        page.locator(f".language-switch button[lang={lang}]").click()
        expect(page.locator(".audit-plan li").first).to_contain_text(lang + "0")
        expect(page.locator(".audit-head")).not_to_contain_text("M12")
        expect(page.locator("#test-plan .ui-badge")).to_have_count(0)
        expect(page.locator("#test-plan")).not_to_contain_text("OpenAI")
        panel = page.locator(".audit-profile")
        expect(panel.locator("h2")).to_have_text({"en":"Compare store details","ru":"Подробное сравнение магазинов","uz":"Do‘konlarni batafsil taqqoslash"}[lang])
        expect(panel.locator(".audit-leaders")).to_contain_text("Beta item")
        panel.get_by_role("button",name="Shop Gamma").press("Enter")
        expect(panel.locator(".audit-leaders")).not_to_contain_text("Beta item")
        expect(panel.locator(".audit-profile-names")).to_contain_text("Shop Gamma")
        expect(page.locator(".audit-quota")).to_contain_text("2 / 3")
        panel.get_by_role("button",name="Shop Beta").click()
        compare = page.locator(".audit-matches button")
        compare.click()
        expect(page.locator(".audit-matches article")).to_have_count(4)
        expect(page.locator(".audit-target a").last).to_have_attribute("href", f"https://uzum.uz/{'ru' if lang=='ru' else 'uz'}/product/item-10")
        show = page.locator(".audit-insights + button")
        show.click()
        expect(page.locator(".audit-empty-items")).to_contain_text("New item")
        expect(page.locator(".audit-insights .ui-number").first).to_contain_text("66.7%" if lang == "en" else "66,7%")
        for width in (320, 768, 1024, 1440):
            page.set_viewport_size({"width": width, "height": 800})
            assert page.evaluate("""() => document.documentElement.scrollWidth === innerWidth &&
                [...document.querySelectorAll('.audit-row, .audit-plan li, .ui-metric, .audit-cta, .audit-insights, .audit-breakdown, .audit-target, .audit-profile-line, .audit-leaders, .audit-profile button')]
                    .every(el => el.scrollWidth <= el.clientWidth+1)"""), (width, lang)
        show.click()
        compare.click()
        expect(page.locator(".audit-matches article")).to_have_count(3)
    assert posted == [{"shop": "alpha"}]
    link = page.locator(".audit-cta a")
    assert "ref=trial-check" in link.get_attribute("href")
    link.click()
    expect(page.locator(".login-form h1")).to_have_text(COPY["uz"][3])
    print("Public report passed")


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
        check_public_report(page)
        browser.close()
