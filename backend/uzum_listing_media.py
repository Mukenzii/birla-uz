"""Transfer owned Birla files to Uzum. Never fetch arbitrary URLs."""
import re
import time
import httpx
from fastapi import HTTPException
from .listing_media import folder
from . import uzum_employee as seller


def local_file(tenant,url,extensions):
    match=re.fullmatch(r'/api/birla/listing-media/([a-f0-9]{32}\.('+extensions+r'))',url)
    if not match: raise HTTPException(422,'Для отправки загрузите файл с устройства в Birla.')
    path=folder(tenant)/match[1]
    if not path.is_file(): raise HTTPException(422,'Файл не найден. Загрузите его снова.')
    return path


def transfer(tenant,session,url,kind):
    from .uzum_publishing import upload_key
    path=local_file(tenant,url,'mp4' if kind=='video' else 'zip|p3d' if kind=='photo360' else 'jpg|png|webp')
    maximum=10 if kind=='photo360' else 3 if kind in ('video','description') else 5
    if path.stat().st_size>maximum*1024*1024: raise HTTPException(422,'Файл превышает допустимый размер Uzum.')
    mime={'.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.mp4':'video/mp4','.zip':'application/zip','.p3d':'application/octet-stream'}[path.suffix]
    video=kind=='video'; collection=kind=='photo360'
    base=seller.BASE if video else 'https://images-uploader.uzum.uz'
    endpoint='/public/video/upload' if video else '/upload/collection' if collection else '/upload'
    headers={'Authorization':'Bearer '+session['access'] if video else upload_key(int(time.time()//600))}
    try:
        response=httpx.post(base+endpoint,headers=headers,files={'file':(path.name,path.read_bytes(),mime)},
            data={} if video or collection else {'tags':'certificates' if kind=='certificate' else 'description' if kind=='description' else 'product,product_3x4'},timeout=60)
        response.raise_for_status(); payload=response.json()['payload']
        if collection:
            cid=payload['collection_id']
            for _ in range(10):
                response=httpx.get(base+'/status/collection/'+str(cid),headers=headers,timeout=20); response.raise_for_status()
                data=response.json().get('payload',{}); rows=data.get('collections') or []
                if rows and rows[0].get('images'): return {'collectionId':cid,'status':'ACTIVE','deletable':True}
                time.sleep(1)
            raise ValueError()
        result={'key':payload['key'],'url':payload['original_url' if video else 'originalUrl']}
        if not str(result['url']).startswith('https://'): raise ValueError()
        if video:result.update(status='ACTIVE',deletable=True)
        return result
    except (httpx.HTTPError,KeyError,ValueError,TypeError):
        raise HTTPException(502,'Uzum не принял медиафайл. Проверьте формат и повторите отправку.') from None


def prepare(tenant,session,p,body,cache,save):
    def upload(url,kind):
        key=kind+':'+url
        if key not in cache:
            cache[key]=transfer(tenant,session,url,kind);save()
        return cache[key]
    body['productImages']=[{**upload(url,'image'),'ordering':i} for i,url in enumerate(p['images'])]
    c=p.get('uzum_card') or {}
    for field in ('description','shortDescription'):
        for lang,value in (body.get(field) or {}).items():
            for url in set(re.findall(r'/api/birla/listing-media/[a-f0-9]{32}\.(?:jpg|png|webp)',value)):
                value=value.replace(url,upload(url,'description')['url'])
            body[field][lang]=value
    for comment in body['comments']:
        for lang,value in comment['comment'].items():
            for url in set(re.findall(r'/api/birla/listing-media/[a-f0-9]{32}\.(?:jpg|png|webp)',value)):
                value=value.replace(url,upload(url,'description')['url'])
            comment['comment'][lang]=value
    if c.get('certificates'):
        if not c.get('certificate_number') or not c.get('certificate_expiry'): raise HTTPException(422,'Укажите номер сертификата и срок действия.')
        body['productCertificates']=[{'number':c['certificate_number'],'expirationDate':c['certificate_expiry'],
            'certificateImages':[{**upload(url,'certificate'),'ordering':i} for i,url in enumerate(c['certificates'])]}]
    if c.get('video'):body['video']=upload(c['video'],'video')
    if c.get('photo360'):body['imageCollection']=upload(c['photo360'],'photo360')
    colors=next((g for g in c.get('groups',[]) if g['kind']=='color'),None)
    color_photos={}
    for v in c.get('variants',[]):
        if not v.get('images'):continue
        if not colors:raise HTTPException(422,'Фото вариантов привязываются к цвету. Добавьте характеристику «Цвет».')
        selected=next((x for i,x in enumerate(colors['values']) if f"{colors['id']}:{x.get('id') or i}" in v['id'].split('/')),None)
        if not selected:raise HTTPException(422,'Обновите варианты SKU после изменения характеристик.')
        key=selected['ru']
        if key in color_photos and color_photos[key][1]!=v['images']:raise HTTPException(422,'Для вариантов одного цвета используйте одинаковые фотографии.')
        color_photos[key]=({'ru':selected['ru'],'uz':selected['uz']},v['images'])
    for color,urls in color_photos.values():
        for i,url in enumerate(urls):
            media=upload(url,'image')
            body['colorImages'].append({'colorImage':media['key'],'imageUrl':media['url'],'ordering':i,'deletable':True,'color':color,'status':'ACTIVE'})
