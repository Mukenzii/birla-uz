"""Read-only WB/Ozon import adapters. Each step is one resumable API page.

API contracts checked 2026-12-16. No sales, stock or financial data is written
back to either marketplace. Monetary values stay in their source currency.
"""
import hashlib
import json
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
import httpx

HOSTS = {
    'ozon': 'https://api-seller.ozon.ru',
    'content': 'https://content-api.wildberries.ru',
    'statistics': 'https://statistics-api.wildberries.ru',
    'analytics': 'https://seller-analytics-api.wildberries.ru',
    'finance': 'https://finance-api.wildberries.ru',
}
KINDS = {'wb': ('products', 'orders', 'sales', 'stock_wb', 'stock_seller', 'finance'),
         'ozon': ('products', 'orders_fbo', 'orders_fbs', 'stock', 'returns', 'finance')}


class ImportError(Exception):
    def __init__(self, code='schema', retry=1800):
        self.code, self.retry = code, retry
        super().__init__(code)


def request(market, cred, host, path, body=None, params=None):
    headers = {'Client-Id': cred['client_id'], 'Api-Key': cred['api_key']} if market == 'ozon' else {'Authorization': cred['api_key']}
    try:
        with httpx.Client(timeout=35, follow_redirects=False) as c:
            r = c.request('GET' if params is not None else 'POST', HOSTS[host] + path,
                          headers=headers, json=body, params=params)
        if r.status_code == 429:
            try: delay = max(60, int(r.headers.get('Retry-After') or r.headers.get('X-Ratelimit-Retry') or 60))
            except ValueError: delay = 60
            raise ImportError('rate_limit', min(delay, 86400))
        if r.status_code in (401, 403): raise ImportError('permission', 3600)
        if r.status_code == 402: raise ImportError('subscription', 3600)
        if r.status_code >= 500: raise ImportError('unavailable', 120)
        if r.status_code == 204: return None
        if r.status_code != 200: raise ImportError('request', 1800)
        return r.json()
    except (httpx.HTTPError, ValueError):
        # Never persist a response body or exception that could contain a key.
        raise ImportError('unavailable', 120) from None


def array(value):
    if not isinstance(value, list) or any(not isinstance(x, dict) for x in value): raise ImportError()
    return value


def required(row, key):
    value = row.get(key)
    if value is None or value == '': raise ImportError()
    return str(value)


def amount(value):
    if value is None or value == '': return None
    try:
        n = Decimal(str(value))
        return n if n.is_finite() else None
    except (InvalidOperation, ValueError): return None


def record(id, day, payload):
    return {'id': str(id), 'day': day[:10], 'payload': payload}


def step(market, kind, cred, start, end, cursor):
    """Return (records, next cursor or None). Empty/malformed are different."""
    q = lambda host, path, body=None, params=None: request(market, cred, host, path, body, params)
    rows, next_cursor = [], None
    if market == 'wb':
        if kind == 'products':
            data = q('content', '/content/v2/get/cards/list', {'settings': {'cursor': {'limit': 100, **cursor}, 'filter': {'withPhoto': -1}}})
            items = array(data['cards'])
            rows = [record(required(x, 'nmID'), '', x) for x in items]
            if data.get('cursor', {}).get('total', 0) >= 100:
                c = data['cursor']; next_cursor = {'updatedAt': c['updatedAt'], 'nmID': c['nmID']}
        elif kind in ('orders', 'sales'):
            data = q('statistics', '/api/v1/supplier/' + kind, params={'dateFrom': cursor.get('since', start+'T00:00:00'), 'flag': 0})
            items = array(data)
            rows = [record(required(x, 'srid' if kind == 'orders' else 'saleID'), required(x, 'date'), x) for x in items]
            if items: next_cursor = {'since': required(items[-1], 'lastChangeDate')}
        elif kind.startswith('stock_'):
            suffix = 'wb-warehouses' if kind == 'stock_wb' else 'seller-warehouses'
            data = q('analytics', '/api/analytics/v1/stocks-report/' + suffix, {'limit': 250000, 'offset': cursor.get('offset', 0)})
            items = [] if data is None else array(data['data']['items'])
            if any(amount(x.get('quantity')) is None for x in items): raise ImportError()
            rows = [record(':'.join(required(x, k) for k in ('nmId','chrtId','warehouseId')), '', x) for x in items]
            if len(items) == 250000: next_cursor = {'offset': cursor.get('offset', 0)+len(items)}
        elif kind == 'finance':
            data = q('finance', '/api/finance/v1/sales-reports/list', {'dateFrom': start, 'dateTo': end, 'period': 'daily', 'limit': 1000, 'offset': cursor.get('offset', 0)})
            items = [] if data is None else array(data)
            rows = [record(required(x, 'reportId'), required(x, 'dateTo'), x) for x in items]
            if len(items) == 1000: next_cursor = {'offset': cursor.get('offset', 0)+len(items)}
    else:
        if kind == 'products':
            data = q('ozon', '/v3/product/list', {'filter': {'visibility': 'ALL'}, 'limit': 1000, 'last_id': cursor.get('last_id', '')})
            result = data['result']; items = array(result['items'])
            if items:
                info = q('ozon', '/v3/product/info/list', {'product_id': [required(x, 'product_id') for x in items]})
                details = array(info['items'])
                if len(details) != len(items): raise ImportError()
                rows = [record(required(x, 'id'), '', x) for x in details]
            if items and result.get('last_id'): next_cursor = {'last_id': result['last_id']}
        elif kind == 'stock':
            data = q('ozon', '/v4/product/info/stocks', {'filter': {'visibility': 'ALL'}, 'limit': 1000, 'cursor': cursor.get('cursor', '')})
            items = array(data['items'])
            for item in items:
                for stock in array(item['stocks']):
                    if amount(stock.get('present')) is None: raise ImportError()
            rows = [record(required(x, 'product_id'), '', x) for x in items]
            if items and data.get('cursor'): next_cursor = {'cursor': data['cursor']}
        elif kind.startswith('orders_'):
            # Ozon posting APIs accept bounded time intervals. Walk month-sized windows.
            day = cursor.get('day', start)
            until = min(date.fromisoformat(day)+timedelta(days=29), date.fromisoformat(end)).isoformat()
            scheme = kind[7:]
            body = {'filter': {'since': day+'T00:00:00Z', 'to': until+'T23:59:59Z'}, 'limit': 1000,
                    'offset': cursor.get('offset', 0), 'dir': 'ASC', 'with': {'financial_data': True, 'analytics_data': True}}
            data = q('ozon', '/v2/posting/fbo/list' if scheme == 'fbo' else '/v3/posting/fbs/list', body)
            items = array(data['result'] if scheme == 'fbo' else data['result']['postings'])
            rows = [record(required(x, 'posting_number'), x.get('created_at') or required(x, 'in_process_at'), x) for x in items]
            more = len(items) == 1000 if scheme == 'fbo' else data['result'].get('has_next', False)
            if more:
                if not items: raise ImportError()
                next_cursor = {'day': day, 'offset': cursor.get('offset', 0)+len(items)}
            elif until < end: next_cursor = {'day': (date.fromisoformat(until)+timedelta(days=1)).isoformat()}
        elif kind == 'returns':
            data = q('ozon', '/v1/returns/list', {'filter': {'logistic_return_date': {'time_from': start+'T00:00:00Z', 'time_to': end+'T23:59:59Z'}}, 'limit': 500, 'last_id': cursor.get('last_id', 0)})
            items = array(data['returns'])
            rows = [record(required(x, 'id'), x.get('logistic', {}).get('return_date') or required(x, 'created_at'), x) for x in items]
            if data.get('has_next'):
                if not items: raise ImportError()
                next_cursor = {'last_id': items[-1]['id']}
        elif kind == 'finance':
            day = cursor.get('day', start)
            data = q('ozon', '/v1/finance/accrual/by-day', {'date': day, 'last_id': cursor.get('last_id', '')})
            items = array(data['accruals'])
            # A complete day's raw accruals are retained for auditable fee details.
            for i, x in enumerate(items):
                identity = json.dumps([day, cursor.get('last_id', ''), i, x], sort_keys=True)
                rows.append(record(hashlib.sha256(identity.encode()).hexdigest(), day, x))
            if data.get('last_id'): next_cursor = {'day': day, 'last_id': data['last_id']}
            elif day < end: next_cursor = {'day': (date.fromisoformat(day)+timedelta(days=1)).isoformat()}
    if next_cursor is not None and next_cursor == cursor: raise ImportError('pagination')
    return rows, next_cursor
