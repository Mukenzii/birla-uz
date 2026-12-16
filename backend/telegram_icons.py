"""BirlaBlueMotion video emoji from https://t.me/addemoji/BirlaBlueMotion.

Public Telegram document IDs are strings. Keep them local so sending a report
never depends on a sticker lookup or the current ordering of the pack.
"""
import re

# Match the source template before translation. Several different drawings
# share a Telegram fallback character, e.g. margin, growth and logistics.
VARIANTS = {
    "📦 <b>Потерянные": "5267048356500256609",
    "📦 <b>Заканчиваются": "5267386172857955124",
    "📦 <b>Изменения": "5267129067525681833",
    "📈 <b>Логистика": "5267332580256033823",
    "📈 Маржа": "5267009371082109830",
    "💎 Оценка": "5264792704100906918",
    "📊 <b>Итоги дня": "5267381061846870564",
    "📅 <b>Итоги недели": "5266980345693121273",
    "🗒 <b>На завтра": "5264948628593616480",
    "🔥 <b>Хиты": "5267137648870336774",
    "⚠ <b>Синхронизация": "5267387809240500590",
    "✅ Синхронизация": "5267071356050125251",
    "✅ Telegram": "5267012064026602133",
    "✅ Выкуплен": "5267282775815272542",
    "✅ Войти": "5267428078853862809",
    "✅ Вход": "5267428078853862809",
    "✅ Вы вошли": "5267428078853862809",
    "✅ Номер": "5267428078853862809",
    "❌ Сеанс": "5267033641942297155",
}

DEFAULTS = {
    "⏳": "5267234075181102579", "⚠": "5267033190970729771",
    "⛔": "5267388616694344656", "🎉": "5267294032924555167",
    "📐": "5267246534881227879", "🚫": "5266999862024518906",
    "🛍": "5267222143761954336", "📦": "5267046501074384303",
    "🛒": "5267325235861958118", "🚚": "5267125159105440268",
    "📥": "5267002988760708124", "📤": "5267028629715466486",
    "❌": "5267275031989235840", "💵": "5267340650499585892",
    "💰": "5267208932442553359", "💎": "5267114902723541769",
    "💸": "5267100922604990477", "🔻": "5267070875013784331",
    "📉": "5267388822852777032", "📈": "5267343979099238395",
    "⚡": "5266991177600642664", "🕐": "5267451993231766276",
    "🌅": "5267002065342736383", "🌙": "5267515756316242863",
    "📅": "5267260789877683286", "📊": "5267405169498307161",
    "🗒": "5267512337522276437", "🏬": "5267176982180835588",
    "🎯": "5267308781842246953", "🏆": "5267121070296575914",
    "🔥": "5267250353107154359", "⚙": "5267352345695532626",
    "⏸": "5267158174519049971", "🔔": "5267238649321272293",
    "✍": "5267276384903934268", "📱": "5266989579872812160",
    "🔐": "5267098049271869192", "✅": "5267171952774133991",
    "↩": "5267139663210005951",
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
