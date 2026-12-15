from datetime import datetime, timedelta
from io import BytesIO

import pytest
from PIL import Image

from backend import report_image as image, telegram_reports as reports, telegram_bot as tg
from backend.analytics import TZ, today
from backend.db import db
from tests.test_telegram import bot, link, texts
from tests.test_telegram_reports import put, hour_order, store


def seed(tenant):
    store(tenant)
    for i, hour, price in [(1, 9, 100000), (2, 8, 50000)]:
        put(tenant, 'order', f'1:{i}', hour_order(i, hour, price=price))
    with db() as c:
        c.execute('INSERT INTO costs VALUES(?,?,?)', (tenant, '1:1', 30000))


def test_image_uses_same_period_money_and_cost_rules_as_text(client, owner):
    tenant = owner['tenant_id']
    seed(tenant)
    model = image.model(tenant, 'hourly', today(), 9)
    t = model['totals']
    assert (t['units'], t['revenue'], t['payout'], t['profit']) == (1, 100000, 75000, 45000)
    assert image.figures(t) == (45000, 45, 150)
    assert '100 000 сум' in reports.hourly_text(tenant, today(), 9)
    assert model['rows'][0]['store'] == 'Falaq_Nashr'
    assert '09:00–10:00' in model['period']
    daily = image.model(tenant, 'daily', today())
    assert daily['totals']['revenue'] == 150000
    # Both lines in the test factory have SKU 1:1, including a valid zero cost.
    with db() as c:
        c.execute('DELETE FROM costs WHERE tenant_id=?', (tenant,))
    missing = image.model(tenant, 'daily', today())
    assert image.figures(missing['totals']) == (None, None, None)
    with db() as c:
        c.execute('INSERT INTO costs VALUES(?,?,0)', (tenant, '1:1'))
    free = image.model(tenant, 'hourly', today(), 9)
    assert image.figures(free['totals']) == (75000, 75, None)


def test_weekly_range_excludes_previous_week_and_other_workspace(client, owner):
    tenant = owner['tenant_id']
    for i, age in enumerate([0, 6, 7]):
        day = (today() - timedelta(days=age)).isoformat()
        put(tenant, 'order', f'1:{i}', hour_order(i, 9, day=day), day=day)
    from conftest import register
    other = register(client, 'other-image@test.local')['tenant_id']
    put(other, 'order', 'other', hour_order(99, 9, price=99999999))
    report = image.model(tenant, 'weekly', today())
    assert report['totals']['revenue'] == 200000
    assert report['totals']['units'] == 2


def test_png_is_readable_bounded_and_all_products_reconcile(client, owner):
    tenant = owner['tenant_id']
    for i in range(25):
        o = hour_order(i, 9, price=100000+i)
        o.update(sku=f'1:{i}', title='Ўзбекча китоб — Русское название ' * 20)
        put(tenant, 'order', f'1:{i}', o)
    report = image.model(tenant, 'daily', today())
    assert len(report['rows']) == 9
    assert report['rows'][-1]['title'] == 'Остальные товары · 17 SKU'
    assert sum(r['totals']['revenue'] for r in report['rows']) == report['totals']['revenue']
    data = image.render(report)
    picture = Image.open(BytesIO(data))
    assert picture.format == 'PNG' and picture.width == 1440
    assert sum(picture.size) < 10000 and len(data) < 10 * 1024 * 1024
    assert image.font(24).getmask('Ўзбекистон Русский').getbbox()


@pytest.mark.parametrize('kind', ['morning', 'daily', 'evening', 'weekly'])
def test_scheduled_reports_send_one_photo_with_formatted_caption_per_chat(client, owner, bot, monkeypatch, kind):
    link(client, bot)
    now = datetime(2026, 12, 15, 10, 15, tzinfo=TZ)
    client.patch('/api/birla/telegram/prefs', json={**{k: False for k in tg.PREFS}, kind: True,
        'schedules': {kind: {'days': [now.weekday()], 'time': '10:15'}}})
    monkeypatch.setattr(reports, 'last_sync', lambda tenant: now)
    reports.tick(now)
    reports.tick(now + timedelta(minutes=1))
    assert len(texts(bot)) == 1
    photos = [p for m, p in bot if m == 'sendPhoto']
    assert len(photos) == 1 and photos[0]['chat_id'] == 555
    assert photos[0]['files']['photo'][1].startswith(b'\x89PNG')
    assert photos[0]['caption'] and '<b>' in photos[0]['caption']
    assert photos[0]['parse_mode'] == 'HTML'
    assert not any(m == 'sendMessage' for m, _ in bot)


def test_hourly_photo_caption_retries_as_one_message(client, owner, bot, monkeypatch):
    tenant = owner['tenant_id']
    seed(tenant)
    link(client, bot)
    client.patch('/api/birla/telegram/prefs', json={**{k: False for k in tg.PREFS}, 'hourly': True, 'quiet': False})
    now = datetime.combine(today(), datetime.min.time(), TZ).replace(hour=10, minute=15)
    monkeypatch.setattr(reports, 'last_sync', lambda tenant: now)
    original = tg.send_photo
    monkeypatch.setattr(tg, 'send_photo', lambda *a, **kw: False)
    reports.tick(now)
    assert not bot
    monkeypatch.setattr(tg, 'send_photo', original)
    reports.tick(now + timedelta(minutes=1))
    reports.tick(now + timedelta(minutes=2))
    assert len(texts(bot)) == 1
    assert len([p for m,p in bot if m == 'sendPhoto']) == 1


def test_image_render_failure_waits_then_sends_one_complete_message(client, owner, bot, monkeypatch):
    link(client, bot)
    tenant = owner['tenant_id']
    def broken():
        raise RuntimeError('renderer unavailable')
    with pytest.raises(RuntimeError):
        reports.deliver(tenant, 555, 'test-report', 'full report', image_build=broken)
    assert not bot
    reports.deliver(tenant, 555, 'test-report', 'full report', image_build=lambda: b'png')
    assert texts(bot) == ['full report']
    assert len([p for m,p in bot if m == 'sendPhoto']) == 1


def test_photo_upload_uses_multipart_and_preserves_quiet_mode(monkeypatch):
    requests = []
    monkeypatch.setattr(tg, 'token', lambda: 'fake-test-token')
    class Response:
        def json(self):
            return {'ok': True, 'result': {'message_id': 123}}
    def post(url, **kwargs):
        requests.append(kwargs)
        return Response()
    monkeypatch.setattr(tg.httpx, 'post', post)
    assert tg.send_photo(555, b'png-bytes', silent=True)
    assert requests[0]['data']['disable_notification'] == 'true'
    assert requests[0]['files']['photo'] == ('birla-report.png', b'png-bytes', 'image/png')
    assert 'json' not in requests[0]


def test_hourly_quiet_and_empty_periods_send_neither_text_nor_photo(client, owner, bot, monkeypatch):
    tenant = owner['tenant_id']
    seed(tenant)
    link(client, bot)
    start = datetime.combine(today(), datetime.min.time(), TZ).replace(hour=9)
    monkeypatch.setattr(tg, 'quiet_at', lambda *args: True)
    reports.send_once(tenant, 'hourly', 'quiet', lambda: 'must not send', report_at=start,
                      image_build=lambda: b'png')
    assert not bot
    monkeypatch.setattr(tg, 'quiet_at', lambda *args: False)
    reports.send_once(tenant, 'hourly', 'empty', lambda: reports.hourly_text(tenant, today(), 3), report_at=start,
                      image_build=lambda: b'png')
    assert not bot


def test_image_failure_in_one_chat_does_not_duplicate_other_chat(client, owner, bot, monkeypatch):
    from tests.test_telegram import start
    link(client, bot)
    start(client.post('/api/birla/telegram/link').json()['url'].split('start=')[1], chat=777)
    now = datetime(2026, 12, 15, 10, 15, tzinfo=TZ)
    for chat in (555, 777):
        client.patch(f'/api/birla/telegram/prefs?chat={chat}', json={**{k:False for k in tg.PREFS}, 'daily':True,
            'quiet':True, 'quiet_start':'10:00', 'quiet_end':'11:00',
            'schedules':{'daily':{'days':[1], 'time':'10:15'}}})
    bot.clear()
    monkeypatch.setattr(reports, 'last_sync', lambda tenant: now)
    original = tg.send_photo
    monkeypatch.setattr(tg, 'send_photo', lambda chat, *a, **kw: False if chat == 555 else original(chat, *a, **kw))
    reports.tick(now)
    monkeypatch.setattr(tg, 'send_photo', original)
    reports.tick(now + timedelta(minutes=1))
    photos = [p for m,p in bot if m == 'sendPhoto']
    assert len(texts(bot,555)) == len(texts(bot,777)) == 1
    assert sorted(p['chat_id'] for p in photos) == [555,777]
    assert all(p['disable_notification'] for p in photos)


def test_caption_preserves_hour_and_day_bold_values_and_limits_long_reports():
    text = '⚡️ <b>ЧАСОВОЙ ОТЧЁТ</b>\n🕐 <b>14:00–15:00</b>\n💵 Выручка: <b>105 000 сум</b>\n📅 <b>С начала дня</b>\n💵 Выручка: <b>750 000 сум</b>'
    assert reports.photo_caption(text) == text
    assert reports.photo_caption(text + '\n🔥 Лидеры\n' + 'Книга ' * 1000) == text
    long = reports.photo_caption('<b>' + '📚 &amp; ' * 1000 + '</b>')
    import html, re
    assert len(html.unescape(re.sub('<[^>]+>', '', long)).encode('utf-16-le')) // 2 <= 1024
    assert long.endswith('…') and '&amp;' in long
