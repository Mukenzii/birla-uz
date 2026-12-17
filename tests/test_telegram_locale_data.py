"""QA-018 / QA-019: system text follows the chat language, customer data never does."""
import json
import re

import pytest

from backend import notification_locale as nl, telegram_bot as tg, telegram_reports as reports
from backend.analytics import today
from backend.db import db
from tests.test_telegram import bot, link, texts  # noqa: F401  (fixture)

CYRILLIC = re.compile(r"[А-Яа-яЁё]+")
STORE = "Лавка Север"

# sku -> (snapshot before the sync, product after it). Every kind, both paid_storage and blocked variants.
PRODUCTS = {
    "A": ({"stock": 4, "blocked": False, "paid": False, "lost": 0}, {"stock": 0}),
    "B": ({"stock": 0, "blocked": False, "paid": False, "lost": 0}, {"stock": 12}),
    "C": ({"stock": 30, "blocked": False, "paid": False, "lost": 0},
          {"fbo": 30, "paid_storage": True, "paid_amount": 1500, "paid_price": 50}),
    "D": ({"stock": 30, "blocked": False, "paid": False, "lost": 0}, {"fbo": 30, "paid_storage": True}),
    # The marketplace reason is customer data, even when it equals a dictionary word.
    "E": ({"stock": 5, "blocked": False, "paid": False, "lost": 0}, {"stock": 5, "blocked": True, "block_reason": "Магазин"}),
    "F": ({"stock": 5, "blocked": False, "paid": False, "lost": 0}, {"stock": 5, "blocked": True}),
    "G": ({"stock": 5, "blocked": False, "paid": False, "lost": 3}, {"stock": 5, "missing": 2, "defected": 3}),
}
DETAILS = {
    "ru": {"A": "остаток 0 шт.", "B": "остаток 12 шт.",
           "C": "1 500 сум в день · 50 сум за шт. · 30 шт. на складе", "D": "30 шт. на складе Uzum",
           "E": "Магазин", "F": "причина не указана", "G": "+2 шт., всего 5 шт."},
    "en": {"A": "stock: 0 units", "B": "stock: 12 units",
           "C": "1 500 UZS per day · 50 UZS per unit · 30 units in stock", "D": "30 pcs at Uzum warehouse",
           "E": "Магазин", "F": "reason not specified", "G": "+2 pcs., 5 pcs. total"},
    "uz": {"A": "qoldiq 0 dona", "B": "qoldiq 12 dona",
           "C": "Kuniga 1 500 so‘m · donasi 50 so‘m · qoldiqda 30 dona", "D": "Uzum omborida 30 dona",
           "E": "Магазин", "F": "sabab ko‘rsatilmagan", "G": "+2 dona, jami 5 dona"},
}
KINDS = {"A": "out_of_stock", "B": "back_in_stock", "C": "paid_storage", "D": "paid_storage",
         "E": "blocked", "F": "blocked", "G": "lost"}


def use_language(client, lang):
    assert client.patch("/api/birla/telegram/prefs?chat=555", json={"language": lang}).status_code == 200


@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
def test_product_alert_details_translate_apart_from_sku(client, owner, bot, lang):
    t = owner["tenant_id"]
    link(client, bot)
    use_language(client, lang)
    old = {}
    with db() as c:
        c.execute("INSERT INTO stores VALUES('1',?,NULL,?)", (t, STORE))
        for sku, (before, after) in PRODUCTS.items():
            old[sku] = before
            product = {"sku": sku, "article": f"{sku}-77", "title": f"Чайник {sku}", "store_id": "1", **after}
            c.execute("INSERT INTO records VALUES(?,'product',?,'1',?,?)", (t, sku, today().isoformat(), json.dumps(product)))
    tg.product_alerts(t, old, {"1": STORE})
    sent = texts(bot, 555)
    assert len(sent) == 5  # one message per kind
    rows = {}
    for text in sent:
        lines = text.split("\n")[1:]
        for title, detail in zip(lines[::2], lines[1::2]):
            sku = re.fullmatch(r"• Чайник (\w) <i>Лавка Север</i>", title)[1]
            rows[sku] = detail
    assert rows == {sku: f"SKU {sku}-77 · {DETAILS[lang][sku]}" for sku in PRODUCTS}
    if lang != "ru":
        leftovers = {word for text in sent for word in CYRILLIC.findall(icon_free(text))}
        assert leftovers <= {"Чайник", "Лавка", "Север", "Магазин"}


def icon_free(text):
    return re.sub(r"<[^>]+>", "", text)


@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
def test_product_alert_russian_text_is_unchanged(lang):
    """Markers never reach Telegram, and Russian output equals the pre-marker build."""
    source = f"⛔️ <b>Товар заблокирован</b>\n• Чайник <i>{STORE}</i>\n  SKU {nl.data('77')} · {nl.data('Выручка')}"
    old = f"⛔️ <b>Товар заблокирован</b>\n• Чайник <i>{STORE}</i>\n  SKU 77 · Выручка"
    out = nl.telegram(source, lang)
    assert nl.DATA_OPEN not in out and nl.DATA_CLOSE not in out
    assert out.endswith("\nSKU 77 · Выручка")
    if lang == "ru":
        assert out == nl.telegram(old, "ru")


@pytest.mark.parametrize("command", ["/today", "/plan"])
@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
def test_workspace_names_stay_as_typed_in_multi_workspace_replies(client, owner, bot, lang, command):
    first = owner["tenant_id"]
    link(client, bot)
    use_language(client, lang)
    second = "magazin-workspace"
    with db() as c:
        c.execute("UPDATE tenants SET name=? WHERE id=?", (STORE, first))
        c.execute("INSERT INTO tenants VALUES(?,?,?)", (second, "Магазин", "2026-01-01T00:00:00+05:00"))
        row = dict(c.execute("SELECT * FROM telegram_links WHERE tenant_id=?", (first,)).fetchone())
        row.update(tenant_id=second, linked_at=row["linked_at"] + "z")  # sorts after the first link
        c.execute(f"INSERT INTO telegram_links({','.join(row)}) VALUES({','.join('?' * len(row))})", list(row.values()))
    tg.handle({"update_id": 2, "message": {"chat": {"id": 555, "type": "private"}, "text": command}})
    text = texts(bot, 555)[-1]
    build = tg.today_text if command == "/today" else reports.plan_text
    blocks = text.split("\n\n<b>Магазин</b>\n")
    assert len(blocks) == 2 and blocks[0].startswith(f"<b>{STORE}</b>\n")
    # Russian is byte-identical to the reply built before names were marked as data.
    old = "\n\n".join(f"<b>{name}</b>\n" + build(t) for name, t in ((STORE, first), ("Магазин", second)))
    assert (text == nl.telegram(old, "ru")) == (lang == "ru")
    if lang != "ru":
        assert set(CYRILLIC.findall(icon_free(text))) <= {"Лавка", "Север", "Магазин"}


@pytest.mark.parametrize("lang", ["en", "uz"])
def test_system_bold_headings_still_translate(lang):
    assert nl.message("<b>Выручка</b>", lang) == f"<b>{nl.message('Выручка', lang)}</b>" != "<b>Выручка</b>"
    assert nl.message(f"<b>{nl.data('Выручка')}</b>", lang) == "<b>Выручка</b>"
