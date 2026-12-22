"""Build Telegram examples offline with the production bot formatters and fictional orders."""
import html
import json
import os
import re
import sys
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

LANDING = Path(__file__).resolve().parents[1]
ROOT = LANDING.parent
sys.path.insert(0, str(ROOT))


# Only the landing's fictional product names are localized.
def localize_product(line, lang):
    names = {
        "Комплект постельного белья": ("Bedding set", "Choyshab to‘plami"),
        "Полотенца вафельные, 2 шт.": ("Waffle towels, set of 2", "Vafli sochiqlar, 2 dona"),
        "Плед хлопковый": ("Cotton throw", "Paxtali pled"),
        "Простыня на резинке": ("Fitted sheet", "Rezinkali choyshab"),
        "Наволочки из сатина, 2 шт.": ("Satin pillowcases, set of 2", "Satin yostiq jildlari, 2 dona"),
    }
    if lang in ("en", "uz"):
        for name, (en, uz) in names.items():
            line = line.replace(name, en if lang == "en" else uz)
    return line


def message(text, lang):
    from backend import notification_locale as locale
    heading, *lines = locale.telegram(text, lang).splitlines()
    lines = [localize_product(line, lang) for line in lines]
    title, suffix = re.search(r"<b>(.*?)</b>(.*)", heading).groups()
    return dict(title=title, suffix=suffix,
                lines=[html.unescape(re.sub(r"</?i>", "", line.removeprefix("• "))) for line in lines])


def export():
    from backend import db, report_image, telegram_bot as bot, notification_locale as locale
    data = json.loads((ROOT / "frontend/preview-login/sokin.json").read_text())["/api/birla/overview"]
    today = date.fromisoformat(data["today"])
    day = today - timedelta(days=1)
    shop = data["stores"][0]
    products = {v["id"]: v for v in data["buyouts"]["variants"]}
    tenant = "sokin"
    recent = {}
    with db.db() as c:
        c.executescript("""
            CREATE TABLE tenants(id, name);
            CREATE TABLE stores(tenant_id, id, name);
            CREATE TABLE costs(tenant_id, sku, cost);
            CREATE TABLE records(tenant_id, kind, day, payload);
        """)
        c.execute("INSERT INTO tenants VALUES (?,?)", (tenant, shop["name"]))
        c.execute("INSERT INTO stores VALUES (?,?,?)", (tenant, shop["id"], shop["name"]))
        for sku, stock in zip(products, [12, 9, 21, 8, 98, 42, 66, 87], strict=True):
            product = dict(sku=sku, title=products[sku]["title"], store_id=shop["id"], stock=stock)
            c.execute("INSERT INTO costs VALUES (?,?,?)", (tenant, sku, products[sku]["cost"]))
            c.execute("INSERT INTO records VALUES (?, 'product', NULL, ?)", (tenant, json.dumps(product)))
        for order in data["buyouts"]["orders"]:
            sku = order["sku"]
            row = dict(order, title=products[sku]["title"], store_id=shop["id"], day=order["ordered"],
                       ordered=order["qty"], cancelled=order["qty"] if order["status"] == "cancelled" else 0)
            c.execute("INSERT INTO records VALUES (?, 'order', ?, ?)", (tenant, row["day"], json.dumps(row)))
            if row["day"] == day.isoformat() and order["status"] == "transit":
                recent[sku] = row
    orders = bot.new_orders_text(list(recent.values())[:2], {shop["id"]: shop["name"]})
    more_orders = bot.new_orders_text(list(recent.values())[2:4], {shop["id"]: shop["name"]})
    with patch.object(bot, "today", return_value=today):
        low = bot.low_stock(tenant)
        stock = bot.stock_text(low[:2])
        more_stock = bot.stock_text(low[2:4])
    messages = {}
    output = LANDING / "public/assets/telegram"
    output.mkdir(parents=True, exist_ok=True)
    for lang in ("ru", "en", "uz"):
        messages[lang] = dict(orders=message(orders, lang), stock=message(stock, lang),
                              moreOrders=message(more_orders, lang), moreStock=message(more_stock, lang))
        token = locale.language.set(lang)
        try:
            for kind in ("daily", "weekly"):
                (output / f"{lang}-{kind}.png").write_bytes(report_image.build(tenant, kind, day))
        finally:
            locale.language.reset(token)
    (LANDING / "src/telegram.json").write_text(json.dumps(messages, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        os.environ["BIRLA_DATA_DIR"] = folder
        export()
