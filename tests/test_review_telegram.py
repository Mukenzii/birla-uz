import copy
import json
import time
import pytest
from backend import review_telegram as bridge, telegram_bot as tg, review_automation as auto, uzum_employee as seller
from backend.db import db
from test_review_automation import remote, setup, item, URL


@pytest.fixture
def connected(client, owner, remote, monkeypatch):
    tenant = setup(client, owner)
    calls = []
    def call(method, **params):
        calls.append((method, params))
        return True, {'message_id': len(calls)+100}
    monkeypatch.setattr(tg, 'token', lambda: 'test-only')
    monkeypatch.setattr(tg, 'call', call)
    monkeypatch.setattr(seller, 'identity', lambda s: {'permissions': {
        'PRODUCT_REVIEW_READ': [1], 'PRODUCT_REVIEW_CREATE': [1], 'PRODUCT_REVIEW_UPDATE': [1]}})
    with db() as c:
        user = c.execute('SELECT user_id FROM members WHERE tenant_id=?', (tenant,)).fetchone()[0]
        c.execute('INSERT INTO telegram_links(tenant_id,user_id,chat_id,linked_at) VALUES(?,?,555,?)', (tenant, user, '2026-12-15'))
    original = remote.detail
    def detail(session, rid):
        result = original(session, rid)
        if result.get('reply'):
            result['reply'].update(replyId=1000+int(rid), editable=True)
        return result
    def edit(session, reply_id, text):
        rid = str(reply_id-1000)
        remote.sent[:] = [(r, text if str(r)==rid else a) for r,a in remote.sent]
    monkeypatch.setattr(seller, 'review', detail)
    monkeypatch.setattr(seller, 'edit_reply', edit)
    return tenant, calls


def submit(client, remote, tenant):
    client.post(URL+'/enabled', json={'enabled': True})
    remote.items=[item()]
    auto.sync(tenant, automatic=True)
    with db() as c:
        return dict(c.execute('SELECT * FROM review_telegram_events').fetchone())


def click(data, chat=555, sender=555):
    tg.handle({'callback_query': {'id':'query', 'data':data, 'from':{'id':sender},
        'message':{'message_id':9, 'chat':{'id':chat, 'type':'private'}}}})


def draft_text(draft, text='Yangi javob', chat=555):
    tg.handle({'message':{'chat':{'id':chat,'type':'private'},'from':{'id':chat},
        'text':text,'reply_to_message':{'message_id':draft['prompt_id']}}})


def last_draft():
    with db() as c: return dict(c.execute('SELECT * FROM review_telegram_drafts ORDER BY rowid DESC LIMIT 1').fetchone())


def test_saved_templates_used_verbatim_only_after_enable(client,owner,remote,connected):
    tenant,calls=connected
    data=client.get(URL).json()
    templates=copy.deepcopy(data['templates'])
    templates['uz'].update({'5':'Besh yulduz.\nHurmat bilan Falaq nashr jamoasi','4':'To‘rt yulduz.\nHurmat bilan Falaq nashr jamoasi'})
    response=client.put(URL+'/settings',json={'selected':['1'],'ratings':[4,5],'language':'uz','templates':templates,'telegram_notify':True})
    assert response.status_code==200 and not response.json()['enabled']
    assert response.json()['telegram_ready']
    assert not remote.sent and not calls
    assert client.get('/api/birla/tools/review-settings').json()['templates']==templates
    client.post(URL+'/enabled',json={'enabled':True})
    remote.items=[item(10,5),item(11,4)]
    auto.sync(tenant,automatic=True)
    assert remote.sent==[('10',templates['uz']['5']),('11',templates['uz']['4'])]
    templates['uz']['5']=' '
    assert client.put(URL+'/settings',json={'selected':['1'],'templates':templates}).status_code==422


def test_receipt_and_confirmed_edit_no_duplicate_post(client,owner,remote,connected):
    tenant,calls=connected
    event=submit(client,remote,tenant)
    bridge.deliver();bridge.deliver()
    messages=[p for m,p in calls if m=='sendMessage']
    assert len(messages)==1
    assert all(s in messages[0]['text'] for s in ('Books','Book','Great',remote.sent[0][1]))
    click('rv:write:'+event['id'])
    draft=last_draft();previous=remote.sent[0][1]
    draft_text(draft,'Yangi javob <3')
    assert remote.sent[0][1]==previous and last_draft()['state']=='preview'
    assert '&lt;3' in calls[-1][1]['text']
    click('rv:send:'+draft['id'])
    assert remote.sent==[('10','Yangi javob <3')] and last_draft()['state']=='done'
    click('rv:send:'+draft['id'])
    assert remote.sent==[('10','Yangi javob <3')]
    with db() as c: assert c.execute('SELECT COUNT(*) FROM review_telegram_events').fetchone()[0]==2


def test_cancel_and_wrong_chat_do_not_edit(client,owner,remote,connected):
    tenant,calls=connected;event=submit(client,remote,tenant);previous=list(remote.sent)
    click('rv:write:'+event['id'],777,777)
    click('rv:write:'+event['id'],555,777)
    with db() as c:assert c.execute('SELECT COUNT(*) FROM review_telegram_drafts').fetchone()[0]==0
    click('rv:write:'+event['id']);draft=last_draft();draft_text(draft)
    click('rv:cancel:'+draft['id']);click('rv:send:'+draft['id'])
    assert remote.sent==previous


@pytest.mark.parametrize('reason',['expired','revoked','not_editable','no_update_right','stale'])
def test_edit_rechecks_access_and_remote_state(client,owner,remote,connected,monkeypatch,reason):
    tenant,calls=connected;event=submit(client,remote,tenant)
    click('rv:write:'+event['id']);draft=last_draft();draft_text(draft)
    edits=[];monkeypatch.setattr(seller,'edit_reply',lambda *args:edits.append(args))
    if reason=='expired':
        with db() as c:c.execute('UPDATE review_telegram_drafts SET expires=0')
    elif reason=='revoked':
        with db() as c:c.execute("UPDATE members SET role='analyst' WHERE tenant_id=?",(tenant,))
    elif reason=='no_update_right':
        monkeypatch.setattr(seller,'identity',lambda s:{'permissions':{'PRODUCT_REVIEW_READ':[1],'PRODUCT_REVIEW_CREATE':[1]}})
    else:
        original=seller.review
        def changed(s,r):
            result=original(s,r)
            result['reply'].update({'editable':False} if reason=='not_editable' else {'content':'Changed in Uzum'})
            return result
        monkeypatch.setattr(seller,'review',changed)
    click('rv:send:'+draft['id'])
    assert not edits


def test_telegram_failure_retries_receipt_not_uzum_reply(client,owner,remote,connected,monkeypatch):
    tenant,calls=connected;submit(client,remote,tenant)
    monkeypatch.setattr(tg,'send',lambda *args,**kwargs:False)
    bridge.deliver()
    with db() as c:
        event=c.execute('SELECT * FROM review_telegram_events').fetchone()
        assert event['state']=='pending' and event['attempts']==1
        c.execute('UPDATE review_telegram_events SET next_try=0')
    monkeypatch.setattr(tg,'send',lambda *args,**kwargs:True)
    bridge.deliver();auto.sync(tenant,automatic=True)
    assert len(remote.sent)==1
    with db() as c:assert c.execute('SELECT state FROM review_telegram_events').fetchone()[0]=='sent'


def test_notification_preferences_and_unlink(client,owner,remote,connected):
    tenant,calls=connected
    with db() as c:c.execute('UPDATE telegram_links SET settings=?',(json.dumps({'review_replies':False}),))
    assert not client.get(URL).json()['telegram_ready']
    client.post(URL+'/enabled',json={'enabled':True});remote.items=[item()];auto.sync(tenant,automatic=True)
    with db() as c:
        assert not c.execute('SELECT * FROM review_telegram_events').fetchone()
        c.execute('UPDATE telegram_links SET settings=NULL')
    remote.items=[item(11)];auto.sync(tenant,automatic=True)
    with db() as c:c.execute('DELETE FROM telegram_links')
    bridge.deliver()
    assert not calls


def test_uncertain_edit_not_retried(client,owner,remote,connected,monkeypatch):
    tenant,calls=connected;event=submit(client,remote,tenant)
    click('rv:write:'+event['id']);draft=last_draft();draft_text(draft)
    edits=[]
    def ambiguous(*args):
        edits.append(args);raise seller.SellerError('Unknown result')
    monkeypatch.setattr(seller,'edit_reply',ambiguous)
    click('rv:send:'+draft['id']);click('rv:send:'+draft['id'])
    assert len(edits)==1
    assert client.get(URL+'/reviews').json()[0]['state']=='uncertain'
    assert not client.get(URL).json()['enabled']


def test_edit_adapter_uses_observed_contract(monkeypatch):
    calls=[];monkeypatch.setattr(seller,'request',lambda *a,**kw:calls.append((a,kw)))
    seller.edit_reply({'access':'fake'},1010,'Exact reply')
    assert calls==[(('POST','/seller/product-reviews/reply/edit'),{'token':'fake','json':{'replyId':1010,'content':'Exact reply'}})]


def test_long_receipt_keeps_complete_review_and_answer():
    import html,re
    payload={'shop':'Books','product':'Book','rating':5,'body':'Review '*1000,
             'answer':'🙂'*3000,'automatic':True,'status':'moderation'}
    parts=bridge.receipt_parts(payload)
    visible=[html.unescape(re.sub('<[^>]+>', '', p)) for p in parts]
    assert all(len(p.encode('utf-16-le'))<=8192 for p in visible)
    assert payload['body'] in ''.join(visible) and payload['answer'] in ''.join(visible)


def test_review_button_targets_exact_review(monkeypatch):
    monkeypatch.setenv('BIRLA_PUBLIC_URL','https://birla.example/')
    assert bridge.review_link_button('41020524')=={
        'text':'Открыть этот отзыв в Birla','url':'https://birla.example/reviews?review=41020524'}
    monkeypatch.delenv('BIRLA_PUBLIC_URL')
    assert bridge.review_link_button('41020524')['text']=='Открыть список отзывов в Uzum'


def test_real_uzum_product_title_and_exact_review_scope(client,owner,remote,connected):
    tenant,calls=connected
    review=item();review['product']={'productId':3196946,'productTitle':'Юсуфнинг қизи ва Фотиманинг боласи'}
    auto.ingest(tenant,review,['1'])
    data=client.get(URL+'/reviews/10').json()
    assert data['product']==review['product']['productTitle'] and data['shop_name']=='Books'
    from conftest import register
    register(client,'other-review-viewer@example.test')
    assert client.get(URL+'/reviews/10').status_code==404


@pytest.mark.parametrize('anonymous,expected', [(False, 'Aziza &amp; &lt;Ali&gt;'), (True, 'Анонимный покупатель')])
def test_receipt_carries_real_customer_name_and_respects_anonymity(client, owner, remote, connected, anonymous, expected):
    tenant, calls = connected
    client.post(URL+'/enabled', json={'enabled': True})
    remote.items = [item() | {'customerName': 'Aziza & <Ali>', 'anonymous': anonymous}]
    auto.sync(tenant, automatic=True)
    bridge.deliver()
    messages = [p for m,p in calls if m == 'sendMessage']
    assert len(messages) == 1
    assert '<b>Покупатель:</b> ' + expected in messages[0]['text']
    if anonymous:
        assert 'Aziza' not in messages[0]['text']
    with db() as c:
        payload = json.loads(c.execute('SELECT payload FROM review_telegram_events').fetchone()[0])
    assert payload['customer'] == ('Анонимный покупатель' if anonymous else 'Aziza & <Ali>')


def test_customer_name_fallback_and_long_receipt():
    for value in (None, '', '  ', {'id': 1}):
        assert bridge.customer_name({'customerName': value}) == 'Имя не указано'
    assert bridge.customer_name({'customerName':'  Alisher   Karimov '}) == 'Alisher Karimov'
    payload = {'shop':'Books','product':'Book','rating':5,'body':'Review '*1000,
               'answer':'Answer '*1000,'status':'published','automatic':True,'customer':'Alisher <3'}
    parts = bridge.receipt_parts(payload)
    assert '<b>Покупатель:</b> Alisher &lt;3' in parts
    payload.pop('customer')
    assert '<b>Покупатель:</b> Имя не указано' in bridge.receipt_parts(payload)
