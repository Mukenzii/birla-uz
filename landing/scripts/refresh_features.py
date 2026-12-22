"""Capture real Birla panels from the local preview with the fictional Sokin Home store."""
from io import BytesIO
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

OUTPUT = Path(__file__).resolve().parents[1] / "public/assets/features"
PANELS = {
    "categories": ("market", ".mk-table", 1420),
    "shops": ("market-shops", ".ms-table", 1420),
    "forecast": ("forecast", "section.fc-card:has(.recharts-surface)", 712),
    "advice": ("forecast", ".fc-grid section:has(.fc-head-icon)", 508),
    "profit": ("buyouts", "section:has(> .buy-flow)", 1460),
    "reports": ("overview", ".ov-trend", 1120),
    "stock": ("forecast", "section:not(.fc-comparison):has(.fc-table)", 1000),
    "competitors": ("compare", ".cp-table", 710),
    "bedding": ("compare", ".cp-table", 710),
    "pillowcases": ("compare", ".cp-table", 710),
}


def capture(browser, lang, name):
    route, selector, width = PANELS[name]
    page = browser.new_page(viewport={"width": width, "height": 1080},
                            device_scale_factor=3, reduced_motion="reduce")
    page.on("pageerror", lambda error: print(error, flush=True))
    page.goto(f"http://127.0.0.1:5178/preview-login/screen.html?lang={lang}&sample={name}#/{route}")
    panel = page.locator(selector)
    panel.wait_for(timeout=10000)
    if name in ("reports", "forecast"):
        panel.locator(".recharts-surface").first.wait_for()
    if name == "advice":
        panel.locator(".fc-advice li").nth(2).wait_for()
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(1600 if name in ("reports", "forecast") else 300)
    panel.scroll_into_view_if_needed()
    if route == "compare":
        for label in panel.locator("tbody th").all():
            if label.evaluate("el => el.scrollWidth > el.clientWidth"):
                raise ValueError(f"Overflow in {lang}: {label.inner_text()}")
        # Show the comparison from the store names through category rank.
        rows = panel.locator("tbody tr")
        start, end = rows.nth(2).bounding_box(), rows.nth(8).bounding_box()
        clip = dict(start, height=end["y"] + end["height"] - start["y"])
        data = page.screenshot(clip=clip, scale="device")
    else:
        data = panel.screenshot(type="png", scale="device", animations="disabled")
    image = Image.open(BytesIO(data))
    print(lang, name, image.size, panel.inner_text()[:65], flush=True)
    image.save(OUTPUT / f"{lang}-{name}.webp", lossless=True, method=4)
    page.close()


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch()
        for language in ("ru", "en", "uz"):
            for feature in PANELS:
                capture(browser, language, feature)
        browser.close()
