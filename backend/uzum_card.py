"""Locally prepared Uzum cards; never publishes through private seller endpoints."""
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal
from itertools import product as combinations

class CardModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, allow_inf_nan=False)

class Bilingual(CardModel):
    ru: str = Field(default='', max_length=10000)
    uz: str = Field(default='', max_length=10000)

class Property(CardModel):
    name: str = Field(default='', max_length=200)
    value: str = Field(default='', max_length=1000)

class CharacteristicValue(Bilingual):
    id: str = Field(default="", max_length=64)

class Characteristic(CardModel):
    id: str = Field(max_length=64)
    kind: Literal['color', 'size', 'custom'] = 'custom'
    name: Bilingual = Field(default_factory=Bilingual)
    values: list[CharacteristicValue] = Field(default_factory=list, max_length=50)

class Variant(CardModel):
    id: str = Field(max_length=500)
    name: str = Field(default='', max_length=500)
    sku: str = Field(default='', max_length=100)
    barcode: str = Field(default='', max_length=100)
    ikpu: str = Field(default='', max_length=30)
    price: float = Field(default=0, ge=0, le=1e12)
    discount: float = Field(default=0, ge=0, le=1e12)
    length: float = Field(default=0, ge=0, le=1e5)
    width: float = Field(default=0, ge=0, le=1e5)
    height: float = Field(default=0, ge=0, le=1e5)
    weight: float = Field(default=0, ge=0, le=1e7)
    images: list[str] = Field(default_factory=list, max_length=10)
    properties: list[Property] = Field(default_factory=list, max_length=100)

class UzumCard(CardModel):
    short_description: Bilingual = Field(default_factory=Bilingual)
    composition: Bilingual = Field(default_factory=Bilingual)
    care: Bilingual = Field(default_factory=Bilingual)
    size_grid: Bilingual = Field(default_factory=Bilingual)
    certificates: list[str] = Field(default_factory=list, max_length=10)
    video: str = Field(default='', max_length=2048)
    shop_sku: str = Field(default='', max_length=50)
    ikpu: str = Field(default='', max_length=30)
    discount: float = Field(default=0, ge=0, le=1e12)
    groups: list[Characteristic] = Field(default_factory=list, max_length=5)
    variants: list[Variant] = Field(default_factory=list, max_length=100)
    properties: list[Property] = Field(default_factory=list, max_length=100)


def issues(p):
    """Preparation checklist, not a claim of Uzum moderation/API validation."""
    c = p.get('uzum_card') or {}
    missing = []
    for key, label in [('title', 'Название на русском'), ('title_uz', 'Название на узбекском'),
                       ('category_name', 'Категория'), ('description', 'Описание на русском'),
                       ('description_uz', 'Описание на узбекском'), ('offer_id', 'SKU товара')]:
        if not p.get(key): missing.append(label)
    for lang, name in [('ru', 'русском'), ('uz', 'узбекском')]:
        if not c.get('short_description', {}).get(lang): missing.append('Краткое описание на ' + name)
    if p.get('vat') not in ('0', '0.12'): missing.append('Ставка НДС: 0% или 12%')
    if not p.get('images') and (not c.get('variants') or any(not v.get('images') for v in c['variants'])): missing.append('Хотя бы одно фото для каждого варианта')
    groups = c.get('groups', [])
    if sum(g['kind'] == 'custom' for g in groups) > 3: missing.append('Не более трёх собственных групп характеристик')
    if any(not g['name']['ru'] or not g['name']['uz'] or not g['values'] or any(not v['ru'] or not v['uz'] for v in g['values']) for g in groups):
        missing.append('Названия и значения характеристик на двух языках')
    variants = c.get('variants') or [{**p, 'ikpu': c.get('ikpu'), 'discount': c.get('discount', 0), 'name': 'Товар'}]
    if groups:
        parts = [[f"/{g['id']}:{v.get('id') or i}" for i, v in enumerate(g['values'])] for g in groups]
        count = 1
        for values in parts: count *= len(values)
        if count > 100: missing.append('Не более 100 вариантов в одной карточке Birla')
        elif {''.join(x) for x in combinations(*parts)} != {v['id'] for v in c.get('variants', [])}:
            missing.append('Обновите варианты SKU после изменения характеристик')
    elif c.get('variants'):
        missing.append('Уберите прежние варианты SKU или восстановите характеристики')
    skus = set()
    for v in variants:
        name = v.get('name') or 'Товар'
        if not v.get('ikpu'): missing.append(name + ': ИКПУ')
        if v.get('price', 0) <= 0: missing.append(name + ': цена')
        if v.get('discount', 0) >= v.get('price', 0) and v.get('discount', 0): missing.append(name + ': скидка должна быть меньше цены')
        if any(v.get(k, 0) <= 0 for k in ('length', 'width', 'height', 'weight')): missing.append(name + ': размеры упаковки и вес')
        if v.get('barcode') and (not v['barcode'].isdigit() or len(v['barcode']) != 13): missing.append(name + ': штрихкод EAN-13')
        if c.get('variants'):
            if not v.get('sku') or v['sku'] in skus: missing.append(name + ': уникальный SKU')
            skus.add(v.get('sku'))
    return missing
