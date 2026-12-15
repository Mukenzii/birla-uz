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
    assert message['reply_markup']['keyboard'][0][0]['text'] == nl.message(tg.BUTTON_TODAY, lang)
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
