"""Deterministic Telegram report PNGs using Birla's shared light-theme tokens.

No browser, remote renderer, AI or credentials are needed. Money follows the existing
Telegram report's accepted-order basis, not completed buyouts or accounting net income.
"""
from collections import defaultdict
from datetime import timedelta
from functools import lru_cache
from io import BytesIO
from pathlib import Path
import re

from PIL import Image, ImageDraw, ImageFont
from . import notification_locale as nl

ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path(__file__).parent / 'assets' / 'reports'
KINDS = {'hourly', 'morning', 'daily', 'evening', 'weekly'}


def model(tenant, kind, day, hour=None):
    from . import telegram_reports as reports
    from .db import db
    if kind not in KINDS:
        raise ValueError('Unsupported report kind')
    start = day - timedelta(days=6) if kind == 'weekly' else day
    lines = reports.order_lines(tenant, start, day)
    if kind == 'hourly':
        lines = [o for o in lines if o.get('hour') == hour]
    elif kind == 'morning':
        lines = [o for o in lines if isinstance(o.get('hour'), int) and o['hour'] < 8]
    cost_of = reports.cost_lookup(tenant)
    with db() as c:
        name = c.execute('SELECT name FROM tenants WHERE id=?', (tenant,)).fetchone()
        shops = reports.tg.store_names(c, tenant)
    groups = defaultdict(list)
    for o in lines:
        if max(0, reports.num(o.get('ordered')) - reports.num(o.get('cancelled'))):
            groups[(o.get('store_id'), o.get('sku') or o.get('title'))].append(o)
    rows = []
    for (store, sku), items in groups.items():
        rows.append({'title': items[0].get('title') or sku or 'Товар', 'store': shops.get(store, ''),
                     'totals': reports.totals(items, cost_of)})
    rows.sort(key=lambda row: -row['totals']['revenue'])
    if len(rows) > 8:
        rest = [o for items in sorted(groups.values(), key=lambda xs: -reports.totals(xs, cost_of)['revenue'])[8:] for o in items]
        rows = rows[:8] + [{'title': f'Остальные товары · {len(rows) - 8} SKU', 'store': '', 'system_title': True, 'totals': reports.totals(rest, cost_of)}]
    titles = {'hourly':'Почасовой отчёт', 'morning':'Утренний отчёт', 'daily':'Итоги дня',
              'evening':'Итоги дня', 'weekly':'Итоги недели'}
    period = day.strftime('%d.%m.%Y')
    if kind == 'weekly':
        period = f'{start:%d.%m}–{day:%d.%m.%Y}'
    elif kind == 'hourly':
        period += f' · {hour:02d}:00–{(hour + 1) % 24:02d}:00'
    elif kind == 'morning':
        period += ' · 00:00–08:00'
    return {'title': titles[kind], 'period': period, 'workspace': name[0] if name else 'Birla',
            'totals': reports.totals(lines, cost_of), 'rows': rows}


@lru_cache(maxsize=1)
def palette():
    css = (ROOT / 'frontend/src/finance/ui/tokens.css').read_text()
    # Only :root; dark-mode preferences must not make exported reports unreadable.
    return dict(re.findall(r'--color-([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;', css.split('}', 1)[0]))


@lru_cache(maxsize=32)
def font(size, weight=400):
    face = ImageFont.truetype(str(ASSETS / 'Onest.ttf'), size)
    face.set_variation_by_axes([weight])
    return face


def amount(value):
    return '—' if value is None else f'{round(value):,}'.replace(',', ' ')


def figures(t):
    profit = None if t['no_cost'] else t['profit']
    cost = t['payout'] - t['profit']
    margin = profit / t['revenue'] * 100 if profit is not None and t['revenue'] else None
    roi = profit / cost * 100 if profit is not None and cost > 0 else None
    return profit, margin, roi


def percent(value):
    return '—' if value is None else (f'{value:.1f}%'.replace('.', ',') if nl.language.get() == 'ru' else f'{value:.1f}%')


def render(report):
    c = palette()
    rows, t = report['rows'], report['totals']
    height = 674 + max(1, len(rows)) * 76
    image = Image.new('RGB', (1440, height), c['canvas'])
    d = ImageDraw.Draw(image)

    def card(box, fill='surface', radius=24):
        d.rounded_rectangle(box, radius=radius, fill=c[fill])

    def text(x, y, value, size=24, weight=400, color='ink', width=None, right=False, shrink=False, user_content=False):
        value = ' '.join(str(value if user_content else nl.message(str(value))).split())
        f = font(size, weight)
        if width:
            while d.textlength(value, font=f) > width and size > 19 and (right or shrink):
                size -= 1
                f = font(size, weight)
            if d.textlength(value, font=f) > width:
                while value and d.textlength(value + '…', font=f) > width:
                    value = value[:-1]
                value += '…'
        if right:
            x -= d.textlength(value, font=f)
        d.text((x, y), value, font=f, fill=c[color])

    card((32, 32, 1408, 196))
    logo = Image.open(ASSETS / 'birla.png').convert('RGBA')
    logo.thumbnail((174, 70), Image.Resampling.LANCZOS)
    image.paste(logo, (56, 52), logo)
    text(64, 143, report['workspace'], 24, width=650, user_content=True)
    text(1376, 68, report['title'], 32, 600, right=True)
    text(1376, 122, report['period'] + ' · ' + nl.message('Ташкент'), 23, color='muted', right=True)
    d.rounded_rectangle((32, 32, 40, 196), radius=4, fill=c['brand-fill'])
    profit, margin, roi = figures(t)
    metrics = [('Товаров в заказах', amount(t['units']), 'units'), ('Выручка', amount(t['revenue']), 'revenue'),
               ('К выплате', amount(t['payout']), 'payout'), ('Оценка прибыли', amount(profit), 'profit'),
               ('Маржа', percent(margin), 'margin'), ('ROI', percent(roi), 'roi')]
    for i, (label, value, key) in enumerate(metrics):
        x = 32 + i * 232
        card((x, 216, x + 216, 362))
        text(x + 20, 238, label, 20, color='muted', width=176, shrink=True)
        color = 'danger' if key in ('profit', 'margin', 'roi') and profit is not None and profit < 0 else 'ink'
        text(x + 20, 278, value, 34, 550, color, width=176, shrink=True)
        if key in ('revenue', 'payout', 'profit'):
            text(x + 20, 326, 'сум' if value != '—' else 'нет себестоимости', 18, color='muted')
        elif key == 'roi':
            text(x + 20, 326, 'по себестоимости', 18, color='muted')

    card((32, 382, 1408, 498 + max(1, len(rows)) * 76))
    ends = [710, 906, 1094, 1284, 1376]
    headers = ['Товар', 'Шт.', 'Выручка', 'К выплате', 'Прибыль*', 'Маржа']
    text(56, 404, headers[0], 20, color='muted')
    for x, label in zip(ends, headers[1:]):
        text(x, 404, label, 20, color='muted', right=True)
    d.line((56, 444, 1384, 444), fill=c['border'], width=2)
    if not rows:
        text(56, 474, 'Заказов за этот период не было.', color='muted')
    for i, row in enumerate(rows):
        y = 450 + i * 76
        if i % 2:
            card((44, y, 1396, y + 74), 'surface-subtle', 8)
        rt = row['totals']
        rp, rm, _ = figures(rt)
        text(56, y + 6, row['title'], 23, width=554, user_content=not row.get('system_title', False))
        text(56, y + 38, row['store'], 19, color='muted', width=554, user_content=True)
        values = [amount(rt['units']), amount(rt['revenue']), amount(rt['payout']), amount(rp), percent(rm)]
        for x, value, width in zip(ends, values, [80, 176, 168, 170, 82]):
            text(x, y + 17, value, 23, 500, width=width, right=True)
    y = 450 + max(1, len(rows)) * 76
    card((44, y, 1396, y + 44), 'brand-soft', 12)
    text(56, y + 6, 'Итого', 23, 600)
    for x, value, width in zip(ends, [amount(t['units']), amount(t['revenue']), amount(t['payout']), amount(profit), percent(margin)], [80,176,168,170,82]):
        text(x, y + 6, value, 23, 600, width=width, right=True)
    y += 76
    if t['no_cost']:
        text(40, y, f"Нет себестоимости у {len(t['no_cost'])} SKU — общая прибыль, маржа и ROI не рассчитаны.", 22, color='warning')
    else:
        text(40, y, '* Оценка прибыли после комиссии, логистики и себестоимости.', 22, color='muted')
    text(40, y + 34, 'По принятым заказам за вычетом отмен. Налоги и отдельные расходы не учтены.', 20, color='muted')
    text(40, y + 68, f"Заказов: {len(t['orders'])} · Отменено: {len(t['cancelled'])} · Все суммы в UZS", 20, color='muted')
    text(1400, y + 104, 'Сформировано в Birla', 19, color='muted', right=True)
    output = BytesIO()
    image.save(output, format='PNG', optimize=True)
    return output.getvalue()


def build(tenant, kind, day, hour=None):
    return render(model(tenant, kind, day, hour))
