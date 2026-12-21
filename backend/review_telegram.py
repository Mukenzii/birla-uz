"""Review receipts and explicit, previewed Telegram edits. Never publish on text entry."""
import hashlib
import json
import os
import secrets
import time
from urllib.parse import urlencode, urlsplit

from fastapi import HTTPException
from .db import db
from . import telegram_bot as tg
from . import notification_locale as nl

SELLER_URL = 'https://seller.uzum.uz/seller/reviews'
STATES = {'published': 'Опубликован', 'moderation': 'На модерации', 'rejected': 'Отклонён модерацией'}


def review_url(review_id):
    base = os.getenv('BIRLA_PUBLIC_URL', '').rstrip('/')
    parsed = urlsplit(base)
    if parsed.scheme not in ('http', 'https') or not parsed.netloc or parsed.username or parsed.password:
        return None
    return base+'/reviews?'+urlencode({'review':str(review_id)})


def review_link_button(review_id):
    exact = review_url(review_id)
    return {'text': 'Открыть этот отзыв в Birla' if exact else 'Открыть список отзывов в Uzum',
            'url': exact or SELLER_URL}


def destinations(tenant):
    """Only current workspace editors in private, linked Telegram chats."""
    with db() as c:
        links = c.execute("""SELECT l.* FROM telegram_links l JOIN members m
            ON m.tenant_id=l.tenant_id AND m.user_id=l.user_id
            WHERE l.tenant_id=? AND m.role IN ('owner','editor') AND l.chat_id>0""", (tenant,)).fetchall()
        from .subscriptions import linked_access
        links = [link for link in links if linked_access(c, tenant, link["user_id"])]
    out = {}
    for link in links:
        prefs = tg.prefs_of(link)
        if prefs['enabled'] and prefs['review_replies']:
            out[link['chat_id']] = prefs
    return out


def authorized(tenant, chat):
    with db() as c:
        from .subscriptions import linked_access
        return any(linked_access(c, tenant, r[0]) for r in c.execute("""SELECT l.user_id FROM telegram_links l JOIN members m
            ON m.tenant_id=l.tenant_id AND m.user_id=l.user_id
            WHERE l.tenant_id=? AND l.chat_id=? AND m.role IN ('owner','editor')""", (tenant, chat)))


def customer_name(review):
    if review.get('anonymous'):
        return 'Анонимный покупатель'
    name = review.get('customerName')
    return ' '.join(name.split())[:200] if isinstance(name, str) and name.strip() else 'Имя не указано'


def customer_line(payload, lang="ru"):
    return nl.message('<b>Покупатель:</b> ', lang) + tg.esc(tg.short(nl.message(payload.get('customer') or 'Имя не указано', lang) if payload.get('customer') in (None, '', 'Имя не указано', 'Анонимный покупатель') else payload['customer'], 200))


def enqueue(c, tenant, item, answer, state, automatic):
    version = hashlib.sha256(answer.encode()).hexdigest()
    name = c.execute('SELECT name FROM stores WHERE tenant_id=? AND id=?', (tenant, item['shop'])).fetchone()
    payload = {'shop': name[0] if name else item['shop'], 'product': item['product'], 'rating': item['rating'],
               'customer': item.get('customer') or 'Имя не указано',
               'body': item['body'], 'answer': answer, 'status': state, 'automatic': automatic}
    for chat in destinations(tenant):
        c.execute('''INSERT OR IGNORE INTO review_telegram_events
            (id,tenant_id,review_id,chat_id,version,payload,created) VALUES(?,?,?,?,?,?,?)''',
            (secrets.token_hex(12), tenant, item['id'], chat, version, json.dumps(payload, ensure_ascii=False), time.time()))


def message_text(payload, lang="ru"):
    title = nl.message('Автоответ на отзыв' if payload['automatic'] else 'Ответ обновлён', lang)
    return (f"<b>{title}</b>\n<b>{tg.esc(tg.short(payload['shop'], 80))}</b> · {payload['rating']}/5\n"
            f"{tg.esc(payload['product'])}\n{customer_line(payload, lang)}\n\n"
            f"<b>{nl.message('Отзыв покупателя', lang)}</b>\n{tg.esc(payload['body'] or nl.message('Покупатель оставил только оценку', lang))}\n\n"
            f"<b>{nl.message('Ответ магазина', lang)}</b>\n{tg.esc(payload['answer'])}\n\n"
            f"<b>{nl.message('Статус:', lang)}</b> {nl.message(STATES.get(payload['status'], payload['status']), lang)}")


def text_parts(text):
    # Telegram counts UTF-16 units. 1500 Python characters fit even with emoji.
    return [tg.esc(text[i:i+1500]) for i in range(0, len(text), 1500)]


def receipt_parts(payload, lang="ru"):
    combined = message_text(payload, lang)
    if len(combined.encode('utf-16-le')) <= 7600:
        return [combined]
    header = f"<b>{tg.esc(tg.short(payload['shop'],80))}</b> · {payload['rating']}/5"
    return ([header] + text_parts(payload['product']) + [customer_line(payload, lang), nl.message('<b>Отзыв покупателя</b>', lang)] + text_parts(payload['body'] or nl.message('Покупатель оставил только оценку', lang))
            + [nl.message('<b>Ответ магазина</b>', lang)] + text_parts(payload['answer'])
            + [nl.message('Статус:', lang)+' '+nl.message(STATES.get(payload['status'], payload['status']), lang)])


def send_parts(chat, parts, markup, silent=False):
    for index, part in enumerate(parts):
        if not tg.send(chat, part, silent=silent, markup=markup if index==len(parts)-1 else None, localize=False):
            return False
    return True


def deliver():
    """Durable notification outbox, independent from marketplace posting."""
    if not tg.token():
        return
    now = time.time()
    with db() as c:
        c.execute("UPDATE review_telegram_events SET state='pending' WHERE state='sending' AND next_try<?", (now,))
        rows = c.execute("SELECT * FROM review_telegram_events WHERE state='pending' AND next_try<=? ORDER BY created LIMIT 30", (now,)).fetchall()
    for event in rows:
        prefs = destinations(event['tenant_id']).get(event['chat_id'])
        with db() as c:
            setting = c.execute('SELECT telegram_notify FROM uzum_employee WHERE tenant_id=?', (event['tenant_id'],)).fetchone()
            if not prefs or not setting or not setting[0]:
                c.execute("UPDATE review_telegram_events SET state='skipped' WHERE id=?", (event['id'],))
                continue
            claimed = c.execute("UPDATE review_telegram_events SET state='sending',next_try=?,attempts=attempts+1 WHERE id=? AND state='pending'",
                                (now+120, event['id'])).rowcount
        if not claimed:
            continue
        markup = {'inline_keyboard': [[{'text': '✍️ Написать свой ответ', 'callback_data': 'rv:write:'+event['id']}],
                                      [review_link_button(event['review_id'])]]}
        ok = send_parts(event['chat_id'], receipt_parts(json.loads(event['payload']), prefs.get('language', 'ru')),
                        silent=prefs['quiet'] and tg.quiet_at(prefs), markup=markup)
        with db() as c:
            c.execute('UPDATE review_telegram_events SET state=?,next_try=? WHERE id=?',
                      ('sent' if ok else 'pending', now+min(3600, 60*2**min(event['attempts'], 6)), event['id']))


def event_for(token, chat):
    with db() as c:
        event = c.execute('SELECT * FROM review_telegram_events WHERE id=? AND chat_id=?', (token, chat)).fetchone()
    if not event or not authorized(event['tenant_id'], chat):
        raise HTTPException(403, 'Отзыв недоступен. Проверьте подключение Telegram и права в Birla.')
    if event['created'] < time.time()-30*86400:
        raise HTTPException(409, 'Кнопка устарела. Откройте отзыв в Birla или Uzum.')
    return event


def draft_for(token, chat):
    with db() as c:
        draft = c.execute('SELECT * FROM review_telegram_drafts WHERE id=? AND chat_id=?', (token, chat)).fetchone()
    if not draft or draft['expires'] < time.time():
        raise HTTPException(409, 'Черновик устарел. Нажмите «Написать свой ответ» ещё раз.')
    return draft, event_for(draft['event_id'], chat)


def callback(query):
    message = query.get('message') or {}
    chat = message.get('chat') or {}
    sender = query.get('from') or {}
    if chat.get('type') != 'private' or chat.get('id') != sender.get('id'):
        tg.call('answerCallbackQuery', callback_query_id=query.get('id'), text='Откройте личный чат с ботом.')
        return
    tg.call('answerCallbackQuery', callback_query_id=query.get('id'))
    parts = (query.get('data') or '').split(':')
    if len(parts) != 3:
        return
    _, action, token = parts
    chat_id = chat['id']
    from . import review_automation as auto
    try:
        if action == 'write':
            event = event_for(token, chat_id)
            payload = json.loads(event['payload'])
            draft_id = secrets.token_hex(12)
            with db() as c:
                c.execute("INSERT INTO review_telegram_drafts(id,event_id,chat_id,expires) VALUES(?,?,?,?)",
                          (draft_id, token, chat_id, time.time()+3600))
            ok, prompt = tg.call('sendMessage', chat_id=chat_id,
                text=f"Новый ответ для «{tg.short(payload['product'], 100)}».\nОтветьте на это сообщение текстом (до 3000 символов). Сначала покажем предпросмотр. /cancel — отмена.",
                reply_markup={'force_reply': True, 'selective': True, 'input_field_placeholder': 'Ваш ответ покупателю'})
            with db() as c:
                c.execute('UPDATE review_telegram_drafts SET prompt_id=?,state=? WHERE id=?',
                          (prompt.get('message_id') if ok else None, 'writing' if ok else 'cancelled', draft_id))
        elif action in ('send', 'cancel'):
            draft, event = draft_for(token, chat_id)
            with auto.locks[event['tenant_id']]:
                with db() as c:
                    claimed = c.execute("UPDATE review_telegram_drafts SET state=? WHERE id=? AND state='preview'",
                                        ('cancelled' if action == 'cancel' else 'sending', token)).rowcount
                if not claimed:
                    raise HTTPException(409, 'Этот черновик уже обработан. Повторной отправки не будет.')
                if action == 'cancel':
                    tg.send(chat_id, 'Черновик отменён. Ответ в Uzum не изменён.')
                    return
                payload = json.loads(event['payload'])
                auto.send_one(event['tenant_id'], event['review_id'], draft['answer'], replace_answer=payload['answer'])
                with db() as c:
                    c.execute("UPDATE review_telegram_drafts SET state='done' WHERE id=?", (token,))
                    state = c.execute('SELECT state FROM uzum_review_queue WHERE tenant_id=? AND id=?',
                                      (event['tenant_id'], event['review_id'])).fetchone()[0]
                tg.send(chat_id, 'Ответ отправлен в Uzum. Статус: '+STATES.get(state, state)+'.')
    except (HTTPException, auto.seller.SellerError) as exc:
        text = exc.detail if isinstance(exc, HTTPException) else str(exc)
        if action == 'send':
            with db() as c:
                c.execute("UPDATE review_telegram_drafts SET state='failed' WHERE id=? AND state='sending'", (token,))
            if isinstance(exc, auto.seller.SellerError):
                auto.fail(event['tenant_id'], exc)
        buttons = [[{'text': 'Проверить в Uzum', 'url': SELLER_URL}]]
        if 'event' in locals():
            buttons.insert(0, [review_link_button(event['review_id'])])
        tg.send(chat_id, tg.esc(text), markup={'inline_keyboard': buttons})


def handle_text(message):
    chat = message.get('chat') or {}
    lang = (tg.chat_prefs(chat.get("id")) or {}).get("language", "ru")
    sender = message.get('from') or {}
    if chat.get('type') != 'private' or chat.get('id') != sender.get('id'):
        return False
    chat_id = chat['id']
    text = (message.get('text') or '').strip()
    prompt_id = (message.get('reply_to_message') or {}).get('message_id')
    if text == '/cancel':
        with db() as c:
            changed = c.execute("UPDATE review_telegram_drafts SET state='cancelled' WHERE chat_id=? AND state IN ('writing','preview')", (chat_id,)).rowcount
        if changed:
            tg.send(chat_id, 'Черновик отменён. Ответ в Uzum не изменён.')
        return bool(changed)
    if not prompt_id:
        return False
    with db() as c:
        draft = c.execute('SELECT * FROM review_telegram_drafts WHERE chat_id=? AND prompt_id=?', (chat_id, prompt_id)).fetchone()
    if not draft:
        return False
    try:
        draft, event = draft_for(draft['id'], chat_id)
        if draft['state'] != 'writing':
            raise HTTPException(409, 'Этот черновик уже обработан. Для нового текста нажмите «Написать свой ответ».')
        if not text or len(text) > 3000:
            raise HTTPException(422, 'Введите от 1 до 3000 символов в ответ на сообщение бота.')
        with db() as c:
            c.execute("UPDATE review_telegram_drafts SET answer=?,state='preview' WHERE id=? AND state='writing'", (text, draft['id']))
        token = draft['id']
        payload = json.loads(event['payload'])
        header = (f"<b>{nl.message('Предпросмотр ответа', lang)}</b>\n{tg.esc(tg.short(payload['shop'],80))} · {payload['rating']}/5\n"
                  f"{tg.esc(tg.short(payload['product'],140))}\n{customer_line(payload, lang)}")
        parts = [header+'\n\n'+tg.esc(text)+'\n\n'+nl.message('Заменить текущий ответ в Uzum?', lang)]
        if len(parts[0].encode('utf-16-le')) > 7600:
            parts = [header] + text_parts(text) + [nl.message('Заменить текущий ответ в Uzum?', lang)]
        ok = send_parts(chat_id, parts, markup={'inline_keyboard': [[
            {'text': 'Отправить в Uzum', 'callback_data': 'rv:send:'+token},
            {'text': 'Отмена', 'callback_data': 'rv:cancel:'+token}]]})
        if not ok:
            with db() as c:
                c.execute("UPDATE review_telegram_drafts SET state='writing' WHERE id=? AND state='preview'", (token,))
    except HTTPException as exc:
        tg.send(chat_id, tg.esc(exc.detail))
    return True
