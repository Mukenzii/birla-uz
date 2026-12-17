"""Offline notification translations. Interpolated customer data stays unchanged."""
import html
import json
import re
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path

from . import telegram_icons as icons

language = ContextVar('notification_language', default='ru')
ROOT = Path(__file__).resolve().parents[1] / 'frontend/src/finance/i18n'

# Presentation only: keep punctuation, Uzbek letters, amounts and HTML intact.
# Variation selectors / joiners belong to the emoji, not the neighbouring text.
EMOJI = re.compile('[\U0001f000-\U0001faff\u2600-\u27bf\u2300-\u23ff\u2b00-\u2bff\ufe0e\ufe0f\u200d\u20e3]')

def plain(value):
    if not isinstance(value, str):
        return value
    # Do not modify link destinations or HTML attributes.
    return ''.join(part if part.startswith('<') else EMOJI.sub('', part)
                   for part in re.split(r'(<[^>]+>)', value)).strip()

def presentation(value, lang=None):
    return '\n'.join(line.strip() for line in plain(message(value, lang)).split('\n'))

@lru_cache(maxsize=2)
def dictionary(lang):
    return json.loads((ROOT / f'{lang}.json').read_text()) if lang in ('en', 'uz') else {}

@lru_cache(maxsize=2)
def patterns(lang):
    out = []
    # Only known notification templates, not arbitrary UI sentences.
    keys = json.loads((Path(__file__).parent / 'locales/notification-keys.json').read_text())
    for key in keys:
        if not re.search(r'\{\d+\}', key) or key not in dictionary(lang):
            continue
        parts = re.split(r'(\{\d+\})', key)
        regex = ''.join('(.*?)' if re.fullmatch(r'\{\d+\}', p) else re.escape(p) for p in parts)
        fields = [p for p in parts if re.fullmatch(r'\{\d+\}', p)]
        out.append((len(re.sub(r'\{\d+\}', '', key)), re.compile(regex, re.S), fields, dictionary(lang)[key]))
    return sorted(out, key=lambda row: -row[0])

# Customer data (workspace names, SKUs, marketplace reasons) is wrapped with data()
# where a message is built. message() never translates it and always removes the
# markers, in Russian too. Each span is hidden behind one private-use character so
# no dictionary key, number capture or template can match inside it.
DATA_OPEN, DATA_CLOSE, SLOT = '\ue000', '\ue001', 0xe100
DATA = re.compile('\ue000(.*?)\ue001', re.S)

def data(value):
    return f'{DATA_OPEN}{value}{DATA_CLOSE}'

def message(value, lang=None):
    if not isinstance(value, str) or DATA_OPEN not in value:
        return translate(value, lang)
    spans = []
    def hide(match):
        spans.append(match[1])
        return chr(SLOT + len(spans) - 1)
    out = translate(DATA.sub(hide, value), lang)
    return re.sub(f'[{chr(SLOT)}-{chr(SLOT + len(spans) - 1)}]', lambda m: spans[ord(m[0]) - SLOT], out)

def translate(value, lang=None):
    lang = lang or language.get()
    if lang == 'ru' or not isinstance(value, str) or not value:
        return value
    table = dictionary(lang)
    if value in table:
        return table[value]
    # Never let a placeholder swallow the remaining lines of a report.
    if '\n' in value:
        return '\n'.join(translate(line, lang) for line in value.split('\n'))
    stripped = value.strip()
    if stripped != value:
        return value[:len(value) - len(value.lstrip())] + translate(stripped, lang) + value[len(value.rstrip()):]
    if value.endswith(':') and value[:-1] in table:
        return table[value[:-1]] + ':'
    # Generated task rows contain two independently translated system fields.
    action = re.fullmatch(r'(\d+\. )(.*?)(<b>)(.*?)(</b> — )(.*)', value)
    if action:
        a, marker, opening, title, closing, detail = action.groups()
        return a + translate(marker, lang) + opening + translate(title, lang) + closing + translate(detail, lang)
    action = re.fullmatch(r'(\d+\. )([^<]+) — (.*)', value)
    if action and action[2] in table:
        return action[1] + translate(action[2], lang) + ' — ' + translate(action[3], lang)
    # Product alert details ("SKU <sku> · остаток 0 шт."): translate the detail on its
    # own so no template captures the SKU. The SKU itself is data().
    detail = re.fullmatch(r'(SKU [^ <]+ · )(.*)', value)
    if detail:
        return detail[1] + translate(detail[2], lang)
    # Order status rows ("↩️ Возврат: <title> <i><store></i>"): translate the system
    # label on its own, then reattach product and store text untouched.
    status = re.fullmatch(r'([^<:]+): (.* <i>[^<]*</i>)', value)
    if status and icons.MARKER.match(status[1]) and status[1] in table:
        return table[status[1]] + ': ' + status[2]
    numbers = []
    def capture_number(match):
        numbers.append(match[0])
        return '{' + str(len(numbers) - 1) + '}'
    numeric_key = re.sub(r'\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?', capture_number, value)
    if numbers and numeric_key in table:
        return re.sub(r'\{(\d+)\}', lambda m: numbers[int(m[1])], table[numeric_key])
    for _, pattern, fields, translated in patterns(lang):
        found = pattern.fullmatch(value)
        if found:
            captures = dict(zip(fields, found.groups()))
            return re.sub(r'\{\d+\}', lambda m: captures.get(m[0], m[0]), translated)
    # Product rows ("• <title> <i><store></i>") hold only customer data: never translate them.
    if re.fullmatch(r'• [^<]* <i>[^<]*</i>', value):
        return value
    # Translate presentation labels inside HTML without changing tags/URLs.
    if '<' in value:
        return ''.join(part if part.startswith('<') else table.get(part, part)
                       for part in re.split(r'(<[^>]+>)', value))
    return value

def telegram(value, lang, *, is_html=True, limit=None):
    """Translate first and budget visible caption text before adding HTML tags."""
    translated = message(value, lang)
    if limit:
        translated = limit(translated)
    sources = value.split("\n")
    lines = []
    for index, line in enumerate(translated.split("\n")):
        line = line.strip()
        marker = icons.MARKER.match(line)
        prefix = ""
        if marker:
            # Keep the original glyph inside the tag as Telegram's required alt.
            source = sources[index] if index < len(sources) else line
            doc = icons.icon_id(source) or icons.icon_id(line)
            prefix = f'<tg-emoji emoji-id="{doc}">{marker[1]}</tg-emoji> '
            line = line[marker.end():]
        body = plain(line) if is_html else html.escape(plain(line), quote=False)
        lines.append(prefix + body)
    return "\n".join(lines).strip()


def markup(value, lang):
    if isinstance(value, list):
        return [markup(v, lang) for v in value]
    if isinstance(value, dict):
        result = {k: presentation(v, lang) if k in ('text', 'input_field_placeholder') else markup(v, lang)
                  for k, v in value.items()}
        doc = icons.icon_id(value.get("text", ""))
        if doc:
            result["icon_custom_emoji_id"] = doc
        return result
    return value
