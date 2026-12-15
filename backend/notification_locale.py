"""Offline notification translations. Interpolated customer data stays unchanged."""
import json
import re
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path

language = ContextVar('notification_language', default='ru')
ROOT = Path(__file__).resolve().parents[1] / 'frontend/src/finance/i18n'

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

def message(value, lang=None):
    lang = lang or language.get()
    if lang == 'ru' or not isinstance(value, str) or not value:
        return value
    table = dictionary(lang)
    if value in table:
        return table[value]
    for _, pattern, fields, translated in patterns(lang):
        found = pattern.fullmatch(value)
        if found:
            captures = dict(zip(fields, found.groups()))
            return re.sub(r'\{\d+\}', lambda m: captures.get(m[0], m[0]), translated)
    if '\n' in value:
        return '\n'.join(message(line, lang) for line in value.split('\n'))
    # Translate presentation labels inside HTML without changing tags/URLs.
    if '<' in value:
        return ''.join(part if part.startswith('<') else table.get(part, part)
                       for part in re.split(r'(<[^>]+>)', value))
    return value

def markup(value, lang):
    if isinstance(value, list):
        return [markup(v, lang) for v in value]
    if isinstance(value, dict):
        return {k: message(v, lang) if k in ('text', 'input_field_placeholder') else markup(v, lang) for k, v in value.items()}
    return value
