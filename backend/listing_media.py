"""Private media storage for locally prepared cards."""
import hashlib
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from .security import current, permit
from .db import DATA

router = APIRouter(prefix='/api/birla/listing-media')
TYPES = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'application/zip': 'zip', 'application/x-p3d': 'p3d'}
ALLOWED = {'image': {'image/jpeg','image/png','image/webp'}, 'certificate': {'image/jpeg','image/png'},
           'description': {'image/jpeg','image/webp'}, 'video': {'video/mp4'}, 'photo360': {'application/zip','application/x-p3d'}}

def folder(tenant):
    return DATA / 'listing-media' / hashlib.sha256(tenant.encode()).hexdigest()

@router.post('')
async def upload(request: Request, kind: Literal['image','certificate','description','video','photo360'] = 'image', u=Depends(current)):
    permit(u)
    mime = request.headers.get('content-type', '').split(';')[0]
    if mime not in ALLOWED[kind]: raise HTTPException(422, 'Этот формат не подходит для выбранного поля.')
    maximum = (10 if kind == 'photo360' else 3 if kind in ('video','description') else 5) * 1024 * 1024
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > maximum: raise HTTPException(413, f'Максимальный размер файла: {maximum // 1024 // 1024} МБ.')
        body.extend(chunk)
    signatures = {
        'image/jpeg': body[:3] == b'\xff\xd8\xff', 'image/png': body[:8] == b'\x89PNG\r\n\x1a\n',
        'image/webp': body[:4] == b'RIFF' and body[8:12] == b'WEBP',
        'application/pdf': body[:5] == b'%PDF-', 'video/mp4': body[4:8] == b'ftyp',
        'application/zip': body[:4] in (b'PK\x03\x04', b'PK\x05\x06'),
        # P3D is retained as an opaque download; never parsed or served inline.
        'application/x-p3d': bool(body),
    }
    if not signatures[mime]: raise HTTPException(422, 'Содержимое файла не соответствует формату.')
    root = folder(u['tenant_id']); root.mkdir(parents=True, exist_ok=True)
    if sum(f.stat().st_size for f in root.iterdir() if f.is_file()) + len(body) > 250 * 1024 * 1024:
        raise HTTPException(413, 'Лимит файлов карточек: 250 МБ на рабочее пространство.')
    fid = uuid.uuid4().hex + '.' + TYPES[mime]
    (root / fid).write_bytes(body)
    return {'url': '/api/birla/listing-media/' + fid}

@router.get('/{fid}')
def media(fid: str, u=Depends(current)):
    import re
    if not re.fullmatch(r'[a-f0-9]{32}\.(jpg|png|webp|pdf|mp4|zip|p3d)', fid): raise HTTPException(404)
    path = folder(u['tenant_id']) / fid
    if not path.is_file(): raise HTTPException(404)
    mime = next(k for k, v in TYPES.items() if fid.endswith('.' + v))
    return FileResponse(path, media_type=mime, filename=fid if fid.endswith(('.zip','.p3d')) else None, headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store'})
