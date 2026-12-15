import copy
import pytest
from fastapi import HTTPException
from backend import uzum_listing_media as media


def test_files_are_tenant_scoped_and_arbitrary_urls_are_rejected(tmp_path, monkeypatch):
    monkeypatch.setattr(media, 'folder', lambda tenant: tmp_path / tenant)
    name = 'a' * 32 + '.jpg'
    (tmp_path / 'owner').mkdir()
    (tmp_path / 'owner' / name).write_bytes(b'photo')
    url = '/api/birla/listing-media/' + name
    assert media.local_file('owner', url, 'jpg').read_bytes() == b'photo'
    for tenant, source in [('other', url), ('owner', 'http://127.0.0.1/private'),
                           ('owner', '/api/birla/listing-media/../../private.jpg')]:
        with pytest.raises(HTTPException):
            media.local_file(tenant, source, 'jpg')


def test_retry_reuses_uploaded_photo_and_transfers_embedded_images(monkeypatch):
    calls = []
    saved = []
    def transfer(tenant, session, url, kind):
        calls.append((tenant, url, kind))
        return {'key': 'remote-key', 'url': 'https://images.uzum.uz/remote-key.jpg'}
    monkeypatch.setattr(media, 'transfer', transfer)
    url = '/api/birla/listing-media/' + 'a' * 32 + '.jpg'
    p = {'images': [url], 'uzum_card': {}}
    original = {'description': {'ru': '<img src="' + url + '">', 'uz': 'Matn'},
                'shortDescription': {}, 'comments': [], 'colorImages': []}
    cache = {}
    for _ in range(2):
        body = copy.deepcopy(original)
        media.prepare('owner', {}, p, body, cache, lambda: saved.append(True))
        assert body['productImages'][0]['key'] == 'remote-key'
        assert '/api/birla/listing-media/' not in body['description']['ru']
    assert len(calls) == len(saved) == 2
    assert [x[2] for x in calls] == ['image', 'description']


def test_oversized_media_is_rejected_before_network(tmp_path, monkeypatch):
    photo = tmp_path / ('a' * 32 + '.jpg')
    with photo.open('wb') as f:
        f.truncate(5 * 1024 * 1024 + 1)
    monkeypatch.setattr(media, 'local_file', lambda *a: photo)
    monkeypatch.setattr(media.httpx, 'post', lambda *a, **kw: pytest.fail('Unexpected upload'))
    with pytest.raises(HTTPException) as error:
        media.transfer('owner', {}, '/unused', 'image')
    assert error.value.status_code == 422
