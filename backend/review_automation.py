"""Tenant-scoped coworker connection, review inbox and explicit auto-reply opt-in."""
import json
import random
import re
import threading
import time
from collections import defaultdict
from datetime import datetime
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AliasChoices, BaseModel, Field, SecretStr
from . import uzum_employee as seller
from .db import db
from .security import current, permit, cipher, rate_limit
from .birla_tools import review_settings, ReviewSettings
from .analytics import stamp

router = APIRouter(prefix='/api/birla/review-automation')
locks = defaultdict(threading.RLock)
REVIEW_CHECK_INTERVAL = 10 * 60
OLDER_REPLY_GAP = (5, 10)  # seconds between replies to older reviews, chosen at random each time


def pause(seconds):
    time.sleep(seconds)


def log(c, tenant, actor, action):
    c.execute('INSERT INTO audit(tenant_id,actor,action,at) VALUES(?,?,?,?)', (tenant, actor, action, stamp()))


def connection(tenant):
    with db() as c:
        r = c.execute('SELECT * FROM uzum_employee WHERE tenant_id=?', (tenant,)).fetchone()
    if not r:
        raise HTTPException(409, 'Сначала подключите сотрудника Uzum.')
    return dict(r)


def session_for(tenant, row):
    try:
        session = json.loads(cipher().decrypt(row['secret'].encode()))
    except Exception:
        raise seller.SellerError('Подключите сотрудника заново: сохранённая сессия недоступна.', auth=True) from None
    if session['expires'] < time.time() + 120:
        refresh_session(tenant, session)
    return session


def refresh_session(tenant, session):
    renewed = dict(seller.refresh(session))
    with db() as c:
        changed = c.execute('UPDATE uzum_employee SET secret=? WHERE tenant_id=?',
                            (cipher().encrypt(json.dumps(renewed).encode()).decode(), tenant)).rowcount
    if not changed:
        raise seller.SellerError('Аккаунт Uzum отключён. Подключите его заново.', auth=True)
    session.clear()
    session.update(renewed)


def read_with_refresh(tenant, session, read, *args, **kwargs):
    """An access token can expire before its advertised lifetime. Retry reads once only."""
    try:
        return read(session, *args, **kwargs)
    except seller.SellerError as error:
        if not error.auth:
            raise
        refresh_session(tenant, session)
        return read(session, *args, **kwargs)


def check_scope(tenant, session, selected):
    identity = read_with_refresh(tenant, session, seller.identity)
    rights = identity['permissions']
    allowed = {str(x) for x in rights.get('PRODUCT_REVIEW_READ', [])} & {str(x) for x in rights.get('PRODUCT_REVIEW_CREATE', [])}
    with db() as c:
        own = {r[0] for r in c.execute('SELECT id FROM stores WHERE tenant_id=?', (tenant,))}
    if not selected or not set(selected) <= (allowed & own):
        raise seller.SellerError('Проверьте доступ сотрудника к выбранным магазинам и их подключение в Birla.', auth=True)


def fail(tenant, error):
    with db() as c:
        uncertain = c.execute("SELECT 1 FROM uzum_review_queue WHERE tenant_id=? AND state IN ('sending','uncertain') LIMIT 1", (tenant,)).fetchone()
        if getattr(error, 'retryable', False) and not uncertain:
            # A failed read must not turn off the user's enabled automation.
            c.execute('UPDATE uzum_employee SET error=?,checked=? WHERE tenant_id=?',
                      (str(error), time.time(), tenant))
            return
        c.execute('UPDATE uzum_employee SET enabled=0,error=?,checked=? WHERE tenant_id=?', (str(error), time.time(), tenant))


@router.get('')
def status(u=Depends(current)):
    with db() as c:
        r = c.execute('SELECT phone,shops,selected,enabled,since,ratings,language,error,checked,telegram_notify,older FROM uzum_employee WHERE tenant_id=?', (u['tenant_id'],)).fetchone()
        names = {s['id']: s['name'] for s in c.execute('SELECT id,name FROM stores WHERE tenant_id=?', (u['tenant_id'],))}
        if r:
            backlog = sum(1 for x in c.execute("SELECT shop,rating,created FROM uzum_review_queue WHERE tenant_id=? AND state='pending'", (u['tenant_id'],))
                          if x['shop'] in json.loads(r['selected']) and x['rating'] in json.loads(r['ratings']) and older_review(r, x))
    if not r:
        return {'connected': False}
    out = dict(r) | {'older': bool(r['older']), 'older_pending': backlog}
    for key in ('shops', 'selected', 'ratings'):
        out[key] = json.loads(out[key])
    # Resolve existing connections too; seller sessions may cache only numeric labels.
    out['shops'] = [s | {'name': names.get(s['id']) or s['name']} for s in out['shops']]
    out['enabled'] = bool(out['enabled'])
    from .review_telegram import destinations
    return out | {'connected': True, 'login': out['phone'], 'templates': review_settings(u['tenant_id'])['templates'],
                  'telegram_notify': bool(out['telegram_notify']), 'telegram_ready': bool(destinations(u['tenant_id']))}


class Credentials(BaseModel):
    login: str = Field(min_length=3, max_length=254, validation_alias=AliasChoices('login', 'phone'))
    password: SecretStr = Field(min_length=1, max_length=200)


@router.post('/connect')
def connect(a: Credentials, u=Depends(current)):
    permit(u, ('owner',))
    rate_limit('uzum-employee:' + u['tenant_id'])
    login = a.login.strip()
    if '@' in login:
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', login):
            raise HTTPException(422, 'Введите корректный email аккаунта Uzum.')
        local, domain = login.rsplit('@', 1)
        login = local + '@' + domain.lower()
        masked_login = local[0] + '***@' + domain.lower()
    else:
        login = re.sub(r'[\s()+-]', '', login)
        if not re.fullmatch(r'998\d{9}', login):
            raise HTTPException(422, 'Введите email или номер в формате +998 XX XXX XX XX.')
        masked_login = '+' + login[:3] + ' ••• •• ' + login[-4:]
    with locks[u['tenant_id']]:
        try:
            session = seller.login(login, a.password.get_secret_value())
            info = seller.identity(session)
            shops = seller.eligible_shops(session, info)
            with db() as c:
                own = {r['id']: r['name'] for r in c.execute('SELECT id,name FROM stores WHERE tenant_id=?', (u['tenant_id'],))}
            shops = [s | {'name': own[s['id']] or s['name']} for s in shops if s['id'] in own]
            if not shops:
                raise HTTPException(422, 'Нет общих магазинов с правами на отзывы. Подключите магазин в Birla и выдайте сотруднику права на чтение и ответы.')
            secret = cipher().encrypt(json.dumps(session).encode()).decode()
            with db() as c:
                old = c.execute('SELECT selected FROM uzum_employee WHERE tenant_id=?', (u['tenant_id'],)).fetchone()
                eligible = {s['id'] for s in shops}
                selected = [s for s in json.loads(old['selected']) if s in eligible] if old else []
                c.execute('''INSERT INTO uzum_employee(tenant_id,secret,phone,shops) VALUES(?,?,?,?)
                    ON CONFLICT(tenant_id) DO UPDATE SET secret=excluded.secret,phone=excluded.phone,
                    shops=excluded.shops,enabled=0,error='',since=0,older=0''',
                    (u['tenant_id'], secret, masked_login, json.dumps(shops)))
                c.execute('UPDATE uzum_employee SET selected=? WHERE tenant_id=?', (json.dumps(selected), u['tenant_id']))
                log(c, u['tenant_id'], u['email'], 'review.employee.connected')
        except seller.SellerError as e:
            raise HTTPException(400, str(e)) from None
    return status(u)


@router.delete('/connection')
def disconnect(u=Depends(current)):
    permit(u, ('owner',))
    with locks[u['tenant_id']], db() as c:
        c.execute('DELETE FROM uzum_employee WHERE tenant_id=?', (u['tenant_id'],))
        log(c, u['tenant_id'], u['email'], 'review.employee.disconnected')
    return {'ok': True}


class Settings(BaseModel):
    selected: list[str] = Field(min_length=1, max_length=50)
    ratings: list[int] = Field(min_length=1, max_length=5)
    language: Literal['ru', 'uz'] = 'ru'
    templates: dict[str, dict[str, str]] | None = None
    telegram_notify: bool = True


@router.put('/settings')
def settings(a: Settings, u=Depends(current)):
    permit(u, ('owner',))
    if not set(a.ratings) <= {1, 2, 3, 4, 5} or any(not x.isdigit() for x in a.selected):
        raise HTTPException(422, 'Проверьте магазины и оценки.')
    template_settings = None
    if a.templates is not None:
        try:
            template_settings = ReviewSettings(**(review_settings(u['tenant_id']) | {'templates': a.templates, 'language': a.language})).model_dump()
        except ValueError:
            raise HTTPException(422, 'Заполните тексты ответов, до 3000 символов каждый.') from None
    with locks[u['tenant_id']]:
        row = connection(u['tenant_id'])
        if not set(a.selected) <= {x['id'] for x in json.loads(row['shops'])}:
            raise HTTPException(403, 'Магазин недоступен сотруднику.')
        with db() as c:
            # Changed rules require a fresh, explicit enable action.
            c.execute('UPDATE uzum_employee SET selected=?,ratings=?,language=?,telegram_notify=?,enabled=0,older=0 WHERE tenant_id=?',
                      (json.dumps(sorted(set(a.selected))), json.dumps(sorted(set(a.ratings))), a.language, int(a.telegram_notify), u['tenant_id']))
            if template_settings is not None:
                c.execute('INSERT INTO birla_review_settings VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at',
                          (u['tenant_id'], json.dumps(template_settings, ensure_ascii=False), stamp()))
            log(c, u['tenant_id'], u['email'], 'review.automation.rules.saved')
    return status(u)


class Toggle(BaseModel):
    enabled: bool


@router.post('/enabled')
def toggle(a: Toggle, u=Depends(current)):
    permit(u, ('owner',))
    with locks[u['tenant_id']]:
        row = connection(u['tenant_id'])
        if a.enabled:
            try:
                session = session_for(u['tenant_id'], row)
                selected = json.loads(row['selected'])
                check_scope(u['tenant_id'], session, selected)
                # Check the real review contract before enabling. No publishing here.
                read_with_refresh(u['tenant_id'], session, seller.reviews, selected)
            except seller.SellerError as e:
                fail(u['tenant_id'], e)
                raise HTTPException(400, str(e)) from None
        with db() as c:
            c.execute('UPDATE uzum_employee SET enabled=?,since=?,error=?,older=? WHERE tenant_id=?',
                      (int(a.enabled), time.time() if a.enabled and not row['enabled'] else row['since'], '' if a.enabled else row['error'],
                       row['older'] if a.enabled else 0, u['tenant_id']))
            log(c, u['tenant_id'], u['email'], 'review.automation.enabled' if a.enabled else 'review.automation.paused')
    return status(u)


@router.post('/older')
def toggle_older(a: Toggle, u=Depends(current)):
    """Explicit owner opt-in to answer unanswered reviews left before automation was enabled.

    They go through the same automatic path as new ones (current rules and templates,
    existing-reply check, durable claim, verification, no blind retry), 20 per check."""
    permit(u, ('owner',))
    with locks[u['tenant_id']]:
        row = connection(u['tenant_id'])
        if a.enabled and not row['enabled']:
            raise HTTPException(409, 'Сначала включите автоматические ответы.')
        with db() as c:
            # checked=0 lets the worker start within a minute instead of waiting ten.
            c.execute('UPDATE uzum_employee SET older=?,checked=CASE WHEN ? THEN 0 ELSE checked END WHERE tenant_id=?',
                      (int(a.enabled), int(a.enabled), u['tenant_id']))
            log(c, u['tenant_id'], u['email'], 'review.automation.older.enabled' if a.enabled else 'review.automation.older.paused')
    return status(u)


def older_review(row, item):
    """Left before automation was enabled. Unknown dates (0) never qualify."""
    return 0 < item['created'] < row['since']


def qualifies(row, item):
    return item['created'] >= row['since'] or (bool(row['older']) and older_review(row, item))


def created_at(value):
    try:
        if isinstance(value, (int, float)):
            return value / 1000 if value > 1e11 else value
        return datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp()
    except (TypeError, ValueError, AttributeError):
        return 0  # Unknown date never qualifies for automatic sending.


def ingest(tenant, item, selected):
    rid, shop, rating = str(item.get('reviewId', '')), str((item.get('shop') or {}).get('id', '')), item.get('rating')
    if not rid.isdigit() or shop not in selected or rating not in (1, 2, 3, 4, 5):
        raise seller.SellerError('Неизвестный формат отзыва Uzum. Проверьте подключение.')
    replied = bool(item.get('replyStatus') or item.get('reply'))
    remote_status = item.get('replyStatus') or (item.get('reply') or {}).get('status')
    state = {'PUBLISHED': 'published', 'DECLINED': 'rejected', 'CREATED': 'moderation', 'EDITED': 'moderation'}.get(remote_status, 'answered' if replied else 'pending')
    with db() as c:
        c.execute('''INSERT INTO uzum_review_queue(tenant_id,id,shop,product,rating,body,created,state,updated)
            VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,id) DO UPDATE SET
            product=excluded.product,rating=excluded.rating,body=excluded.body,
            state=CASE WHEN ? THEN excluded.state ELSE uzum_review_queue.state END,updated=excluded.updated''',
            (tenant, rid, shop, str((item.get('product') or {}).get('productTitle') or (item.get('product') or {}).get('title') or (item.get('product') or {}).get('name') or 'Товар'),
             rating, '\n'.join(str(item[x]) for x in ('content', 'pros', 'cons') if item.get(x)),
             created_at(item.get('dateCreated')), state, time.time(), replied))
    return rid


def send_one(tenant, rid, answer, automatic=False, replace_answer=None):
    """Caller holds the tenant lock. Claim durably BEFORE sending; never blind-retry a POST."""
    row = connection(tenant)
    selected = json.loads(row['selected'])
    session = session_for(tenant, row)
    check_scope(tenant, session, selected)
    with db() as c:
        item = c.execute('SELECT * FROM uzum_review_queue WHERE tenant_id=? AND id=?', (tenant, rid)).fetchone()
    if not item or item['shop'] not in selected:
        raise HTTPException(404, 'Отзыв недоступен.')
    if automatic and (not row['enabled'] or not qualifies(row, item) or item['rating'] not in json.loads(row['ratings'])):
        return
    detail = read_with_refresh(tenant, session, seller.review, rid)
    if str((detail.get('shop') or {}).get('id')) != item['shop']:
        raise seller.SellerError('Магазин отзыва не совпадает. Отправка отменена.')
    if automatic and detail.get('rating') not in json.loads(row['ratings']):
        return
    existing = detail.get('reply') or {}
    if replace_answer is not None:
        rights = read_with_refresh(tenant, session, seller.identity)['permissions']
        if item['shop'] not in {str(x) for x in rights.get('PRODUCT_REVIEW_UPDATE', [])}:
            raise HTTPException(403, 'У аккаунта Uzum нет права изменять ответы.')
        if not existing.get('editable') or not existing.get('replyId'):
            raise HTTPException(409, 'Uzum пока не разрешает изменить этот ответ. Проверьте его статус в кабинете продавца.')
        if existing.get('content') != replace_answer:
            raise HTTPException(409, 'Ответ уже изменён. Обновите отзыв перед новой правкой.')
    elif existing or detail.get('replyStatus'):
        with db() as c:
            c.execute("UPDATE uzum_review_queue SET state='answered',message='' WHERE tenant_id=? AND id=?", (tenant, rid))
        return
    with db() as c:
        states = ('published', 'moderation', 'rejected', 'answered') if replace_answer is not None else ('pending',)
        claimed = c.execute("UPDATE uzum_review_queue SET state='sending',answer=?,updated=? WHERE tenant_id=? AND id=? AND state IN (" + ','.join('?' for _ in states) + ")", (answer, time.time(), tenant, rid, *states)).rowcount
    if not claimed:
        raise HTTPException(409, 'Ответ уже обработан. Обновите список.')
    try:
        if replace_answer is not None:
            seller.edit_reply(session, existing['replyId'], answer)
        else:
            seller.reply(session, rid, answer)
        # A 2xx can still mean moderation. Verify the remote reply before claiming success.
        verified = read_with_refresh(tenant, session, seller.review, rid)
        remote_reply = verified.get('reply') or {}
        if not remote_reply or remote_reply.get('content') != answer:
            raise seller.SellerError('Ответ отправлен, но результат ещё не подтверждён. Проверьте отзыв в Uzum; повторной отправки не будет.')
        state = {'PUBLISHED': 'published', 'DECLINED': 'rejected'}.get(remote_reply.get('status'), 'moderation')
        with db() as c:
            c.execute('UPDATE uzum_review_queue SET state=?,message=?,updated=? WHERE tenant_id=? AND id=?', (state, '', time.time(), tenant, rid))
            log(c, tenant, 'automation' if automatic else 'review-editor', 'review.reply.submitted:' + rid)
            if row['telegram_notify']:
                from .review_telegram import enqueue, customer_name
                receipt = dict(item) | {"customer": customer_name(detail | verified)}
                enqueue(c, tenant, receipt, answer, state, automatic)
    except seller.SellerError as e:
        with db() as c:
            c.execute("UPDATE uzum_review_queue SET state='uncertain',message=?,updated=? WHERE tenant_id=? AND id=?", (str(e), time.time(), tenant, rid))
        raise


def sync(tenant, automatic=False):
    with locks[tenant]:
        row = connection(tenant)
        if automatic and not row['enabled']:
            return
        selected = json.loads(row['selected'])
        session = session_for(tenant, row)
        check_scope(tenant, session, selected)
        ids = []
        # Bounded pagination. Persisted review IDs prevent duplicates across pages and restarts.
        for page in range(50):
            items = read_with_refresh(tenant, session, seller.reviews, selected, page)
            ids.extend(ingest(tenant, item, selected) for item in items)
            if len(items) < 20:
                break
        if automatic:
            templates = review_settings(tenant)['templates'][row['language']]
            ratings, seen = json.loads(row['ratings']), set(ids)
            with db() as c:
                pending = c.execute("SELECT * FROM uzum_review_queue WHERE tenant_id=? AND state='pending'", (tenant,)).fetchall()
            # Filter before the batch limit, so reviews Uzum no longer lists cannot block the rest.
            due = [x for x in pending if x['id'] in seen and x['shop'] in selected and x['rating'] in ratings and qualifies(row, x)]
            # New reviews first, in arrival order; then older ones, most recent first.
            due.sort(key=lambda x: (0, x['created']) if x['created'] >= row['since'] else (1, -x['created']))
            batch = due[:20]
            older = [x for x in batch if older_review(row, x)]
            for item in batch:
                if not older_review(row, item):
                    send_one(tenant, item['id'], templates[reply_key(item)], automatic=True)
        with db() as c:
            c.execute("UPDATE uzum_employee SET checked=?,error='' WHERE tenant_id=?", (time.time(), tenant))
    if automatic:
        answer_older(tenant, older, after_send=len(batch) > len(older))


def reply_key(item):
    return str(item['rating']) if item['rating'] >= 3 else 'low'


def answer_older(tenant, items, after_send=False):
    """Reply to older reviews one at a time, OLDER_REPLY_GAP seconds apart.

    The wait happens outside the tenant lock, so settings, manual replies and pausing stay
    responsive. Rules are re-read before every reply: stopping, pausing or changing rules ends the run."""
    for i, item in enumerate(items):
        if i or after_send:
            pause(random.uniform(*OLDER_REPLY_GAP))
        with locks[tenant]:
            row = connection(tenant)
            if not row['enabled'] or not row['older']:
                return
            templates = review_settings(tenant)['templates'][row['language']]
            send_one(tenant, item['id'], templates[reply_key(item)], automatic=True)


@router.post('/sync')
def sync_now(u=Depends(current)):
    permit(u)
    rate_limit('review-sync:' + u['tenant_id'])
    try:
        sync(u['tenant_id'])  # Refresh never publishes.
    except seller.SellerError as e:
        fail(u['tenant_id'], e)
        raise HTTPException(400, str(e)) from None
    return {'ok': True}


OPEN_STATES = ('pending', 'uncertain', 'sending', 'rejected')


@router.get('/reviews')
def inbox(u=Depends(current), page: int | None = Query(None, ge=0), size: int = Query(20, ge=1, le=100),
          filter: Literal['all', 'pending'] = 'all'):
    cols = 'id,shop,product,rating,body,state,answer,message,created'
    where, args = 'tenant_id=?', [u['tenant_id']]
    if filter == 'pending':
        where += f" AND state IN ({','.join('?' * len(OPEN_STATES))})"
        args += OPEN_STATES
    with db() as c:
        if page is None:  # Legacy unpaged shape.
            return [dict(r) for r in c.execute(f'SELECT {cols} FROM uzum_review_queue WHERE {where} ORDER BY created DESC LIMIT 300', args)]
        total = c.execute(f'SELECT COUNT(*) FROM uzum_review_queue WHERE {where}', args).fetchone()[0]
        page = min(page, max(0, (total - 1) // size))
        rows = c.execute(f'SELECT {cols} FROM uzum_review_queue WHERE {where} ORDER BY created DESC, id LIMIT ? OFFSET ?', [*args, size, page * size])
        return {'items': [dict(r) for r in rows], 'total': total, 'page': page, 'size': size}


@router.get('/reviews/{rid}')
def review_detail(rid: str, u=Depends(current)):
    with db() as c:
        row = c.execute('''SELECT q.id,q.shop,q.product,q.rating,q.body,q.state,q.answer,q.message,q.created,s.name AS shop_name
            FROM uzum_review_queue q LEFT JOIN stores s ON s.tenant_id=q.tenant_id AND s.id=q.shop
            WHERE q.tenant_id=? AND q.id=?''', (u['tenant_id'], rid)).fetchone()
    if not row:
        raise HTTPException(404, 'Отзыв не найден в текущем рабочем пространстве.')
    return dict(row)


class Answer(BaseModel):
    text: str = Field(min_length=1, max_length=3000)


@router.post('/reviews/{rid}/reply')
def manual_reply(rid: str, a: Answer, u=Depends(current)):
    permit(u)
    rate_limit('review-send:' + u['tenant_id'])
    if not rid.isdigit() or not a.text.strip():
        raise HTTPException(422, 'Введите текст ответа.')
    with locks[u['tenant_id']]:
        try:
            send_one(u['tenant_id'], rid, a.text.strip())
        except seller.SellerError as e:
            fail(u['tenant_id'], e)
            raise HTTPException(400, str(e)) from None
    return {'ok': True}


def worker(stop):
    while not stop.wait(60):
        from .review_telegram import deliver
        # Telegram failures never trigger another Uzum reply, or pause auto-replies.
        try:
            deliver()
        except Exception:
            pass
        with db() as c:
            tenants = [r[0] for r in c.execute('SELECT tenant_id FROM uzum_employee WHERE enabled=1 AND checked<=?', (time.time()-REVIEW_CHECK_INTERVAL,))]
        for tenant in tenants:
            if stop.is_set():
                return
            try:
                from .subscriptions import enforcement_enabled, workspace_terms
                if enforcement_enabled():
                    with db() as c:
                        if not workspace_terms(c, tenant, time.time())[0]:
                            continue
                sync(tenant, automatic=True)
            except seller.SellerError as e:
                fail(tenant, e)
            except Exception:
                fail(tenant, 'Автоответы приостановлены. Проверьте подключение и обновите отзывы.')
        try:
            deliver()
        except Exception:
            pass
