"""Uzum category snapshot captured from the authenticated Seller category picker.

Only non-account catalog metadata is included. No cookies, headers or HAR files.
The seller session API does not accept Seller OpenAPI keys.
"""
import json
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def catalog():
    source = json.loads((Path(__file__).parent / 'catalogs/uzum-categories.json').read_text())
    nodes = {x['id']: x for x in source['categories'] if x['status'] == 'ACTIVE'}
    parents = {x['parentId'] for x in nodes.values()}
    result = []
    for node in nodes.values():
        if node['id'] in parents:
            continue
        trail, seen, current = [], set(), node
        while current and current['id'] not in seen:
            seen.add(current['id'])
            trail.append(current['name'])
            current = nodes.get(current['parentId'])
        result.append({'id': node['id'], 'type_id': 0, 'name': node['name']['ru'],
                       'path': ' / '.join(x['ru'] for x in reversed(trail)),
                       'path_uz': ' / '.join(x['uz'] for x in reversed(trail))})
    return sorted(result, key=lambda x: x['path'])


def categories(query=''):
    words = query.casefold().split()
    return [x for x in catalog() if all(w in (x['path'] + ' ' + x['path_uz']).casefold() for w in words)]


@lru_cache(maxsize=1)
def book_schema():
    return json.loads((Path(__file__).parent / 'catalogs/uzum-books.json').read_text())


def schema(category_id):
    source = book_schema()
    if category_id not in source['category_ids']:
        return {'available': False, 'fields': []}
    fields = []
    for x in sorted(source['schema']['attributes'], key=lambda x: x['ordering']):
        if x['legacy']: continue
        props = x['dataProperties']
        choices = source['dictionaries'].get(x['attributeCode'], {}).get('attributeEnums', [])
        fields.append({'code': x['attributeCode'], 'name': x['attributeName']['ru'].strip(),
                       'name_uz': x['attributeName']['uz'], 'required': x['required'],
                       'type': props['dataType'], 'localizable': props.get('localizable', False),
                       'max_values': props.get('maxValues', 1), 'min': props.get('minValue'), 'max': props.get('maxValue'),
                       'integer': not props.get('decimal', False),
                       'options': [{'code': v['code'], 'value': v['localizedValue']['ru'], 'value_uz': v['localizedValue']['uz']} for v in choices]})
    return {'available': True, 'captured_at': source['captured_at'], 'fields': fields}
