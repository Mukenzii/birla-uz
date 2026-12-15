import re
import pytest
from backend import notification_locale as nl, telegram_bot as tg, telegram_reports as reports, review_telegram as review
from tests.test_telegram import bot, link, texts
from backend.analytics import today

@pytest.mark.parametrize('lang', ['en', 'uz'])
def test_report_language_is_per_chat_and_preserves_amounts(client, owner, bot, lang):
    link(client, bot)
    response = client.patch('/api/birla/telegram/prefs?chat=555', json={'language': lang})
    assert response.status_code == 200
    assert response.json()['chats'][0]['language'] == lang
    tg.send(555, '💵 Выручка: <b>125 000 сум</b>', keyboard=True)
    message = bot[-1][1]
    assert '125 000' in message['text'] and '<b>' in message['text']
    assert 'Выручка' not in message['text']
    assert message['reply_markup']['keyboard'][0][0]['text'] == nl.presentation(tg.BUTTON_TODAY, lang)
    assert client.patch('/api/birla/telegram/prefs', json={'language': 'de'}).status_code == 422
    assert tg.chat_prefs(555)['language'] == lang
    tg.send(777, 'Выручка')
    assert texts(bot, 777)[-1] == 'Выручка'

@pytest.mark.parametrize('lang', ['en', 'uz'])
def test_review_receipt_translates_only_labels_not_customer_text(lang):
    payload = {'shop':'Выручка', 'product':'Отзыв покупателя', 'rating':5, 'customer':'Прибыль',
               'body':'Настройки <script>', 'answer':'Спасибо & до встречи', 'status':'published', 'automatic':True}
    value = review.message_text(payload, lang)
    assert '<b>Выручка</b>' in value
    assert '\nОтзыв покупателя\n' in value
    assert 'Прибыль' in value and 'Настройки &lt;script&gt;' in value
    assert 'Спасибо &amp; до встречи' in value
    assert '<b>Автоответ на отзыв</b>' not in value
    assert '<b>Ответ магазина</b>' not in value


def test_image_cache_is_separate_for_each_language(monkeypatch):
    from backend import report_image
    calls=[]
    monkeypatch.setattr(report_image, 'build', lambda *a: calls.append(nl.language.get()) or nl.language.get().encode())
    build=reports.image_builder('tenant','daily',today())
    for lang in ['ru','en','uz','en']:
        token=nl.language.set(lang)
        try: assert build()==lang.encode()
        finally: nl.language.reset(token)
    assert calls==['ru','en','uz']

@pytest.mark.parametrize('lang', ['en','uz'])
def test_hourly_report_has_no_untranslated_system_labels(client, owner, lang):
    from tests.test_report_image import seed
    seed(owner['tenant_id'])
    text=reports.hourly_text(owner['tenant_id'],today(),9)
    translated=nl.message(text,lang)
    assert not re.search('[А-Яа-яЁё]', translated), translated
    assert '100 000' in translated

@pytest.mark.parametrize('lang', ['ru', 'en', 'uz'])
@pytest.mark.parametrize('kind', ['hourly', 'morning', 'daily', 'evening', 'weekly'])
def test_complete_reports_translate_every_line_without_emoji(client, owner, lang, kind):
    from tests.test_report_image import seed
    from backend.db import db
    seed(owner['tenant_id'])
    # Include the missing-cost branch too; unknown profit must not become zero.
    with db() as c:
        c.execute('DELETE FROM costs WHERE tenant_id=?', (owner['tenant_id'],))
    args = (owner['tenant_id'], today(), 9) if kind == 'hourly' else (owner['tenant_id'], today())
    original = getattr(reports, kind + '_text')(*args)
    output = nl.presentation(original, lang)
    assert not nl.EMOJI.search(output)
    assert '<b>' in output
    assert (nl.message('Заказов не было.', lang) if kind == 'morning' else '100 000') in output
    if lang != 'ru':
        assert not re.search('[А-Яа-яЁё]', output), output

@pytest.mark.parametrize('lang', ['ru', 'en', 'uz'])
def test_clean_keyboard_keeps_old_buttons_working_and_explains_states(client, owner, bot, lang):
    link(client, bot)
    client.patch('/api/birla/telegram/prefs?chat=555', json={'language': lang})
    for label in (nl.message(tg.BUTTON_SETTINGS, lang), nl.presentation(tg.BUTTON_SETTINGS, lang)):
        tg.handle({'message': {'chat': {'id': 555, 'type': 'private'}, 'text': label}})
        markup = bot[-1][1]['reply_markup']['inline_keyboard']
        assert not nl.EMOJI.search(str(markup))
        hourly = next(row[0] for row in markup if row[0]['callback_data'] == 'pref:hourly')
        assert hourly['text'].startswith(nl.message('Включено', lang))

def test_plain_notification_preserves_links_amounts_and_uzbek_letters():
    text = '💵 <b>125 000 so‘m</b> · 4.3%\n<a href="https://example.com/review?id=17">Ochish</a> ✅'
    out = nl.plain(text)
    assert '<b>125 000 so‘m</b> · 4.3%' in out
    assert 'href="https://example.com/review?id=17"' in out
    assert not nl.EMOJI.search(out)

@pytest.mark.parametrize('lang', ['ru', 'en', 'uz'])
def test_review_rating_remains_visible_without_stars(lang):
    payload = dict(shop='Shop', product='Book', rating=4, customer='Имя не указано',
                   body='', answer='Rahmat!', status='published', automatic=True)
    out = nl.plain(review.message_text(payload, lang))
    assert '4/5' in out and 'Rahmat!' in out
    assert not nl.EMOJI.search(out)
    if lang != 'ru':
        assert not re.search('[А-Яа-яЁё]', out), out
