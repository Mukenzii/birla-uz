"""Uzum Seller employee session adapter. Contract observed in seller web app 2026-12-14.
This is the seller cabinet API, not Seller OpenAPI. Never log credentials/responses.
"""
import base64
import time
import httpx

BASE = 'https://api-seller.uzum.uz/api'
# Public web-client identifier shipped by Uzum; not an employee credential.
CLIENT = base64.b64encode(b'b2b-front:clientSecret').decode()

class SellerError(Exception):
    def __init__(self, message, auth=False, retryable=False):
        super().__init__(message)
        self.auth = auth
        self.retryable = retryable


def request(method, path, token=None, form=None, **kwargs):
    headers = {'Accept': 'application/json', 'Accept-Language': 'ru-RU'}
    headers['Authorization'] = 'Basic ' + CLIENT if form is not None else 'Bearer ' + (token or '')
    try:
        r = httpx.request(method, BASE + path, headers=headers, data=form,
                             timeout=httpx.Timeout(25, connect=10), follow_redirects=False, **kwargs)
    except httpx.RequestError:
        raise SellerError('Uzum не ответил. Проверьте соединение и повторите проверку.', retryable=True) from None
    if r.status_code in (400, 401, 403) and form is not None:
        if form.get('grant_type') == 'password':
            raise SellerError('Не удалось войти. Проверьте email или номер и пароль аккаунта в кабинете Uzum.', auth=True)
        raise SellerError('Сессия Uzum истекла. Подключите аккаунт заново, если обновление сессии не поможет.', auth=True)
    if r.status_code in (401, 403):
        raise SellerError('Сессия истекла или у сотрудника нет прав. Подключите аккаунт заново.', auth=True)
    if r.status_code == 429:
        raise SellerError('Uzum ограничил запросы. Следующая проверка будет позже.', retryable=True)
    if r.status_code >= 500:
        raise SellerError('Uzum временно недоступен. Повторите проверку позже.', retryable=True)
    if not 200 <= r.status_code < 300:
        raise SellerError('Uzum отклонил запрос. Проверьте результат в кабинете продавца.')
    if not r.content:
        return None
    try:
        data = r.json()
    except ValueError:
        raise SellerError('Uzum вернул неизвестный формат ответа.') from None
    if isinstance(data, dict) and (data.get('success') is False or data.get('error')):
        raise SellerError('Uzum отклонил запрос. Проверьте результат в кабинете продавца.')
    return data


def tokens(data):
    if not isinstance(data, dict) or not data.get('access_token') or not data.get('refresh_token'):
        raise SellerError('Uzum не вернул сессию сотрудника.')
    return {'access': data['access_token'], 'refresh': data['refresh_token'],
            'expires': time.time() + float(data.get('expires_in', 3600))}


def login(username, password):
    return tokens(request('POST', '/oauth/token', form={
        'grant_type': 'password', 'username': username, 'password': password, 'referer': ''}))


def refresh(session):
    return tokens(request('POST', '/oauth/token', form={
        'grant_type': 'refresh_token', 'refresh_token': session['refresh']}))


def identity(session):
    data = request('POST', '/auth/seller/check_token', form={'token': session['access']})
    if not isinstance(data, dict) or not isinstance(data.get('permissions'), dict):
        raise SellerError('Не удалось проверить права сотрудника.')
    return data


def eligible_shops(session, identity_data):
    rights = identity_data['permissions']
    allowed = {str(x) for x in rights.get('PRODUCT_REVIEW_READ', [])} & {str(x) for x in rights.get('PRODUCT_REVIEW_CREATE', [])}
    shops = request('GET', '/seller/shop/', token=session['access'])
    if not isinstance(shops, list):
        raise SellerError('Не удалось получить магазины сотрудника.')
    return [{'id': str(x['id']), 'name': str(x.get('name') or x.get('title') or x['id'])}
            for x in shops if str(x.get('id')) in allowed]


def reviews(session, shops, page=0):
    data = request('POST', '/seller/product-reviews', token=session['access'],
                   params={'page': page, 'size': 20}, json={'shopIds': [int(x) for x in shops], 'filter': 'ALL'})
    if not isinstance(data, dict) or not isinstance(data.get('payload'), list):
        raise SellerError('Формат отзывов Uzum изменился. Автоответы приостановлены.')
    return data['payload']


def review(session, rid):
    data = request('GET', f'/seller/product-reviews/review/{int(rid)}', token=session['access'])
    if not isinstance(data, dict) or str(data.get('reviewId')) != str(rid):
        raise SellerError('Не удалось проверить отзыв перед отправкой.')
    return data


def reply(session, rid, text):
    return request('POST', '/seller/product-reviews/reply/create', token=session['access'],
                   json=[{'reviewId': int(rid), 'content': text}])


def edit_reply(session, reply_id, text):
    return request('POST', '/seller/product-reviews/reply/edit', token=session['access'],
                   json={'replyId': int(reply_id), 'content': text})
