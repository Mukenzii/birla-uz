import json
import time
from conftest import register
from backend import admin_api
from backend.db import db


def test_admin_fail_closed(client, owner, monkeypatch, tmp_path):
    monkeypatch.delenv('FALAQ_PLATFORM_ADMINS', raising=False)
    monkeypatch.setattr(admin_api, 'ADMIN_FILE', tmp_path / 'missing.json')
    assert client.get('/api/admin/overview').status_code == 403
    assert client.get('/api/admin/clients/' + owner['tenant_id']).status_code == 403
    assert client.post('/api/admin/connections/nope/retry').status_code == 403
    client.post('/api/auth/logout')
    assert client.get('/api/admin/overview').status_code == 401


def test_admin_cross_workspace_and_secret_exclusion(client, owner, monkeypatch):
    monkeypatch.setenv('FALAQ_PLATFORM_ADMINS', 'ONE@example.test')
    other = register(client, 'two@example.test')
    assert client.get('/api/admin/overview').status_code == 403
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,error) VALUES('conn',?,'Uzum','must-never-leak','error','Failed')", (other['tenant_id'],))
        c.execute("INSERT INTO stores VALUES('store',?,'conn','Shop')", (other['tenant_id'],))
    client.post('/api/auth/login', json={'email':'one@example.test','password':'test-password-123'})
    r = client.get('/api/admin/overview')
    assert r.status_code == 200
    assert r.json()['counts']['clients'] == 2
    assert r.json()['counts']['errors'] == 1
    assert len(r.json()['issues']) == 1
    detail = client.get('/api/admin/clients/' + other['tenant_id'])
    assert detail.status_code == 200
    assert detail.json()['stores'][0]['name'] == 'Shop'
    assert 'must-never-leak' not in detail.text
    assert 'password' not in detail.text
    assert 'secret' not in detail.text
    assert client.get('/api/admin/clients/missing').status_code == 404


def test_admin_retry_guard_and_audit(client, owner, monkeypatch):
    monkeypatch.setenv('FALAQ_PLATFORM_ADMINS', 'one@example.test')
    called = []
    monkeypatch.setattr(admin_api, 'run_sync', called.append)
    with db() as c:
        c.execute("INSERT INTO connections(id,tenant_id,name,secret,state,retry_until) VALUES('conn',?,'Uzum','secret','waiting',?)", (owner['tenant_id'], time.time()+600))
    assert client.post('/api/admin/connections/conn/retry').status_code == 429
    assert not called
    with db() as c:
        c.execute("UPDATE connections SET retry_until=0,state='running'")
    assert client.post('/api/admin/connections/conn/retry').status_code == 409
    with db() as c:
        c.execute("UPDATE connections SET state='error'")
    assert client.post('/api/admin/connections/conn/retry').status_code == 200
    assert called == ['conn']
    assert client.get('/api/admin/overview').json()['events'][0]['action'] == 'admin.sync.retry:conn'


def test_local_owner_config_and_env_override(client, owner, monkeypatch, tmp_path):
    config = tmp_path / 'owners.json'
    config.write_text(json.dumps(['one@example.test']))
    monkeypatch.setattr(admin_api, 'ADMIN_FILE', config)
    monkeypatch.delenv('FALAQ_PLATFORM_ADMINS', raising=False)
    assert client.get('/api/admin/overview').status_code == 200
    monkeypatch.setenv('FALAQ_PLATFORM_ADMINS', '')
    assert client.get('/api/admin/overview').status_code == 403
    monkeypatch.delenv('FALAQ_PLATFORM_ADMINS')
    config.write_text('broken')
    assert client.get('/api/admin/overview').status_code == 403
