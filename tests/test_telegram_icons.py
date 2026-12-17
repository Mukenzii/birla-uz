"""Exercise the final JSON and multipart Bot API payloads without live sends."""
import html
import re

import httpx
import pytest

from backend import notification_locale as nl, telegram_bot as tg, telegram_icons as icons, telegram_reports as reports
from backend.analytics import today
from tests.test_report_image import seed


@pytest.fixture
def transport(monkeypatch):
    calls, responses = [], []

    def post(url, **kwargs):
        calls.append((url.rsplit("/", 1)[-1], kwargs))
        result = responses.pop(0) if responses else {"ok": True, "result": {"message_id": 42}}
        if isinstance(result, Exception):
            raise result
        return httpx.Response(result.get("error_code", 200), json=result)

    monkeypatch.setattr(tg, "token", lambda: "offline")
    monkeypatch.setattr(tg.httpx, "post", post)
    monkeypatch.setattr(tg, "chat_prefs", lambda chat: {"language": chat})
    return calls, responses


@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
@pytest.mark.parametrize(("kind", "header"), [
    ("hourly", "5266991177600642664"),
    ("morning", "5267002065342736383"),
    ("daily", "5267381061846870564"),
    ("evening", "5267515756316242863"),
    ("weekly", "5266980345693121273"),
])
def test_report_icons_on_one_localized_photo(client, owner, transport, lang, kind, header):
    calls, _ = transport
    tenant = owner["tenant_id"]
    seed(tenant)
    args = (tenant, today(), 9) if kind == "hourly" else (tenant, today())
    source = getattr(reports, kind + "_text")(*args)
    reports.deliver(tenant, lang, kind, source, image_build=lambda: b"image")
    assert [method for method, _ in calls] == ["sendPhoto"]
    payload = calls[0][1]
    assert payload["files"]["photo"][1] == b"image"
    assert payload["data"]["parse_mode"] == "HTML"
    caption = payload["data"]["caption"]
    assert caption.startswith(f'<tg-emoji emoji-id="{header}">')
    assert icons.TAG.sub("", caption) == nl.presentation(source, lang)
    assert not nl.EMOJI.search(icons.TAG.sub("", caption))
    if kind == "hourly":
        assert caption.count('emoji-id="5267340650499585892"') == 2  # revenue for hour and day
        assert caption.count('emoji-id="5267009371082109830"') == 2  # margin
        assert 'emoji-id="5264792704100906918"' in caption  # estimated profit
        assert 'emoji-id="5267260789877683286"' in caption  # day so far
        assert "100 000" in caption and "150 000" in caption


@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
def test_buttons_alerts_and_direct_auth(transport, lang):
    calls, _ = transport
    assert tg.send(lang, tg.stock_text([]), keyboard=True)
    payload = calls[-1][1]["json"]
    assert 'emoji-id="5267046501074384303"' in payload["text"]
    buttons = payload["reply_markup"]["keyboard"]
    assert buttons[0][0] == {"text": nl.presentation(tg.BUTTON_TODAY, lang),
                             "icon_custom_emoji_id": "5267405169498307161"}
    assert buttons[1][1]["icon_custom_emoji_id"] == "5267352345695532626"
    assert tg.send(lang, "📦 <b>Заканчиваются товары</b>")
    assert 'emoji-id="5267386172857955124"' in calls[-1][1]["json"]["text"]
    tg.call("editMessageText", chat_id=lang, text="❌ Сеанс завершён.")
    edited = calls[-1][1]["json"]
    assert edited["parse_mode"] == "HTML" and 'emoji-id="5267033641942297155"' in edited["text"]
    tg.call("sendMessage", chat_id=lang, text="🔐 A & B <device>")
    assert "A &amp; B &lt;device&gt;" in calls[-1][1]["json"]["text"]
    tg.call("answerCallbackQuery", text="✅ Войти", callback_query_id="123")
    assert calls[-1][1]["json"] == {"callback_query_id": "123", "text": "Войти"}


def test_review_uses_button_icon_without_rewriting_buyer_content(transport):
    calls, _ = transport
    text = "<b>Buyer</b>\n💵 Выручка: &lt;test&gt;"
    button = {"text": "✍️ Написать свой ответ", "callback_data": "rv:write:12"}
    assert tg.send("en", text, localize=False, markup={"inline_keyboard": [[button]]})
    payload = calls[0][1]["json"]
    assert payload["text"] == text
    assert payload["reply_markup"]["inline_keyboard"][0][0] == {
        "text": "Write your own reply", "callback_data": "rv:write:12",
        "icon_custom_emoji_id": "5267276384903934268"}


def test_long_caption_budget_is_visible_utf16(transport):
    calls, _ = transport
    text = "💵 <b>125 000</b>\n" * 12 + "A &amp; B " * 300
    assert tg.send_photo("ru", b"png", caption=text)
    caption = calls[0][1]["data"]["caption"]
    assert caption.count("<tg-emoji") == caption.count("</tg-emoji>") == 12
    visible = html.unescape(re.sub(r"<[^>]+>", "", caption))
    assert visible.endswith("…") and len(visible.encode("utf-16-le")) <= 2048


def test_rejected_icons_retry_same_photo_and_keep_button_actions(transport):
    calls, responses = transport
    denied = {"ok": False, "error_code": 400, "description": "Bad Request: CUSTOM_EMOJI_NOT_ALLOWED"}
    responses.extend([denied, {"ok": True}, denied])
    assert tg.send_photo("en", b"png", silent=True, caption="💵 Выручка: <b>125 000 сум</b>")
    first, second = [request for method, request in calls if method == "sendPhoto"]
    assert first["files"] == second["files"]
    assert first["data"]["caption"].startswith("<tg-emoji")
    assert second["data"]["caption"] == "Revenue: <b>125 000 UZS</b>"
    assert second["data"]["disable_notification"] == "true"
    button = {"text": "✅ Войти", "callback_data": "ok:abc"}
    assert tg.send("en", "🔐 <b>Вход в Birla</b>", markup={"inline_keyboard": [[button]]})
    assert len(calls) == 4
    assert "icon_custom_emoji_id" in calls[2][1]["json"]["reply_markup"]["inline_keyboard"][0][0]
    final = calls[3][1]["json"]
    assert final["reply_markup"]["inline_keyboard"] == [[{"text": "Sign in", "callback_data": "ok:abc"}]]
    assert "<tg-emoji" not in final["text"]


@pytest.mark.parametrize("failure", [httpx.ReadTimeout("unknown"), httpx.WriteError("unknown"),
                                     {"ok": False, "error_code": 429, "description": "rate limit"},
                                     {"ok": False, "error_code": 500, "description": "emoji error"}])
def test_ambiguous_or_rate_limited_send_never_replays_without_icons(transport, failure):
    calls, responses = transport
    responses.append(failure)
    assert not tg.send("ru", "⚙️ Уведомления")
    assert len(calls) == 1


# QA-014 / QA-015: system labels inside generated order rows follow the chat language.
STORES = {"s1": "Лавка Север", "s2": "Магазин"}  # "Магазин" is also a dictionary word (QA-016)
STATUS_LABELS = {
    "ru": ("Возврат", "Выкуплен", "Отменён"),
    "en": ("Return", "Purchased", "Canceled"),
    "uz": ("Qaytarish", "Xarid qilindi", "Bekor qilindi"),
}
STATUS_ICONS = ("5267139663210005951", "5267282775815272542", "5267275031989235840")
LOGISTICS_DETAIL = {
    "ru": "Заказ {0}: 100 → <b>150 сум/шт.</b> (+50, +50.0%)",
    "en": "Order {0}: 100 → <b>150 UZS per unit</b> (+50, +50.0%)",
    "uz": "Buyurtma {0}: 100 → <b>150 so‘m/dona</b> (+50, +50.0%)",
}
DENIED = {"ok": False, "error_code": 400, "description": "Bad Request: CUSTOM_EMOJI_NOT_ALLOWED"}


def status_source(store="s1"):
    before = {1: ("PROCESSING", 0, 0, 1), 2: ("PROCESSING", 0, 0, 1), 3: ("PROCESSING", 0, 0, 1)}
    orders = [{"id": 1, "status": "PROCESSING", "returned": 1, "title": "Чайник 2000", "store_id": store},
              {"id": 2, "status": "TO_WITHDRAW", "title": "Кружка: синяя", "store_id": store},
              {"id": 3, "status": "CANCELED", "title": "Ложка", "store_id": store}]
    new, moved = tg.changes(before, orders)
    assert not new and [label for label, _ in moved] == ["↩️ Возврат", "✅ Выкуплен", "❌ Отменён"]
    return tg.moved_text(moved, STORES)


def logistics_source(store="s1"):
    # QA-015 used order 120 at "Лавка Север"; QA-016 used order 121 at "Магазин".
    order_id, title = (120, "Чайник 2000") if store == "s1" else (121, "Чайник")
    before = {9: ("PROCESSING", 0, 100, 1)}
    rises = tg.logistics_rises(before, [{"id": 9, "order_id": order_id, "logistics": 150, "ordered": 1,
                                         "title": title, "store_id": store}])
    return tg.logistics_text(rises, STORES)


def delivered(calls, responses, lang, source, path):
    """Return (text with icons, text actually delivered) for the direct, generated and retry paths."""
    if path == "direct":
        text = nl.telegram(source, lang)
        return text, text
    if path == "fallback":
        responses.append(DENIED)
    assert tg.send(lang, source)
    sent = [request["json"]["text"] for method, request in calls if method == "sendMessage"]
    assert len(sent) == (2 if path == "fallback" else 1)
    if path == "fallback":
        assert sent[1] == icons.TAG.sub("", sent[0])  # the retry only drops the icon tags
    return sent[0], sent[-1]


@pytest.mark.parametrize("store", ["s1", "s2"])
@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
@pytest.mark.parametrize("path", ["direct", "generated", "fallback"])
def test_order_status_rows_translate_label_before_product_and_store(transport, lang, path, store):
    calls, responses = transport
    first, text = delivered(calls, responses, lang, status_source(store), path)
    titles = ("Чайник 2000", "Кружка: синяя", "Ложка")
    glyphs = ("↩️", "✅", "❌")
    rows = zip(first.split("\n")[1:], text.split("\n")[1:], STATUS_LABELS[lang], titles, glyphs, STATUS_ICONS)
    for iconic, row, label, title, glyph, doc in rows:
        body = f"{label}: {title} <i>{STORES[store]}</i>"
        assert iconic == f'<tg-emoji emoji-id="{doc}">{glyph}</tg-emoji> {body}'
        assert row == (body if path == "fallback" else iconic)
    if lang != "ru":
        assert not {"Возврат", "Выкуплен", "Отменён"} & set(re.findall(r"\w+", text))


@pytest.mark.parametrize("store", ["s1", "s2"])
@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
@pytest.mark.parametrize("path", ["direct", "generated", "fallback"])
def test_logistics_detail_line_follows_chat_language(transport, lang, path, store):
    calls, responses = transport
    first, text = delivered(calls, responses, lang, logistics_source(store), path)
    assert first.startswith('<tg-emoji emoji-id="5267332580256033823">📈</tg-emoji> <b>')
    head, title, detail = text.split("\n")
    assert head.startswith("<b>" if path == "fallback" else "<tg-emoji")
    if store == "s1":
        assert (title, detail) == ("• Чайник 2000 <i>Лавка Север</i>", LOGISTICS_DETAIL[lang].format(120))
    else:
        assert (title, detail) == ("• Чайник <i>Магазин</i>", LOGISTICS_DETAIL[lang].format(121))


@pytest.mark.parametrize("lang", ["ru", "en", "uz"])
def test_product_alert_and_new_order_rows_keep_store_names(lang):
    # Product alerts share the "• <title> <i><store></i>" row with logistics (QA-016).
    alert = "🚫 <b>Товар закончился</b>\n• Магазин <i>Магазин</i>\n  SKU 77 · остаток 0 шт."
    assert nl.telegram(alert, lang).split("\n")[1] == "• Магазин <i>Магазин</i>"
    new = [{"id": 5, "title": "Чайник", "ordered": 2, "price": 1000, "store_id": "s2"}]
    row = nl.telegram(tg.new_orders_text(new, STORES), lang).split("\n")[1]
    assert row.startswith("• Чайник × 2 · 2 000 ") and row.endswith(" <i>Магазин</i>")
    if lang != "ru":
        assert "сум" not in row
