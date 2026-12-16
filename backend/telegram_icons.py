"""BirlaBlue custom emoji from https://t.me/addemoji/BirlaBlue.

Public Telegram document IDs are strings. Keep them local so sending a report
never depends on a sticker lookup or the current ordering of the pack.
"""
import re

# Match the source template before translation. Several different drawings
# share a Telegram fallback character, e.g. margin, growth and logistics.
VARIANTS = {
    "📦 <b>Потерянные": "5267471956239758929",
    "📦 <b>Заканчиваются": "5265168685537998445",
    "📦 <b>Изменения": "5267338069224240362",
    "📈 <b>Логистика": "5267401342682446907",
    "📈 Маржа": "5267140522203460576",
    "💎 Оценка": "5267394797152281957",
    "📊 <b>Итоги дня": "5267239375170745845",
    "📅 <b>Итоги недели": "5264887107482069649",
    "🗒 <b>На завтра": "5266994007984090035",
    "🔥 <b>Хиты": "5267227529650943073",
    "⚠ <b>Синхронизация": "5264965482045290494",
    "✅ Синхронизация": "5267402918935441276",
    "✅ Telegram": "5267274568132766388",
    "✅ Выкуплен": "5267194591546748573",
    "✅ Войти": "5267468447251473696",
    "✅ Вход": "5267468447251473696",
    "✅ Вы вошли": "5267468447251473696",
    "✅ Номер": "5267468447251473696",
    "❌ Сеанс": "5267440014567979043",
}

DEFAULTS = {
    "⏳": "5267228861090801820", "⚠": "5267155807992065393",
    "⛔": "5267331497924277649", "🎉": "5267489217713317824",
    "📐": "5267240938538842232", "🚫": "5267204323942641611",
    "🛍": "5267279125093069881", "📦": "5267260381855791695",
    "🛒": "5265104321158099246", "🚚": "5267505255121203239",
    "📥": "5267466140854040755", "📤": "5267262443440093366",
    "❌": "5265251380838313572", "💵": "5267518204447603677",
    "💰": "5267189248607433246", "💎": "5267364255639849474",
    "💸": "5266979108742540583", "🔻": "5267456636091409881",
    "📉": "5266961997592838218", "📈": "5267146290344540392",
    "⚡": "5267167344274221440", "🕐": "5267473468068245987",
    "🌅": "5267003555696389100", "🌙": "5267098543193111445",
    "📅": "5267375714612590460", "📊": "5267267657530390829",
    "🗒": "5267373614373581814", "🏬": "5266991160420773171",
    "🎯": "5267314343824896904", "🏆": "5267126108293216806",
    "🔥": "5267464083564703636", "⚙": "5267131073275406698",
    "⏸": "5267361103133848239", "🔔": "5267520674053798896",
    "✍": "5266999673045954643", "📱": "5266980526081750958",
    "🔐": "5267402936115311605", "✅": "5267475546832420823",
    "↩": "5267257615896851176",
}

# The pack's return arrow has a checkmark as its Telegram alt. Keep the
# original return symbol for notifications where custom icons cannot render.
MARKER = re.compile(r"^([" + re.escape("".join(DEFAULTS)) + r"]\ufe0f?)(?=\s|$)")
TAG = re.compile(r'<tg-emoji emoji-id="[0-9]+">[^<]+</tg-emoji> *')


def icon_id(source):
    line = source.lstrip().replace("\ufe0f", "")
    if not MARKER.match(line):
        return None
    return next((doc for prefix, doc in VARIANTS.items() if line.startswith(prefix)), DEFAULTS[line[0]])


def without_icons(value):
    """Rebuild only the presentation fields after an explicit API rejection."""
    if isinstance(value, list):
        return [without_icons(item) for item in value]
    if isinstance(value, dict):
        return {key: TAG.sub("", item) if key in ("text", "caption") else without_icons(item)
                for key, item in value.items() if key != "icon_custom_emoji_id"}
    return value
