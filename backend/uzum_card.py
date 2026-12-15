"""Uzum card preparation models; explicit Seller submission lives in uzum_publishing."""
from pydantic import BaseModel, ConfigDict, Field
from typing import Annotated, Literal
from itertools import product as combinations
from html.parser import HTMLParser
from fastapi import HTTPException

class CardModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, allow_inf_nan=False)

class Bilingual(CardModel):
    ru: str = Field(default='', max_length=28000)
    uz: str = Field(default='', max_length=28000)

class Property(CardModel):
    name: str = Field(default='', max_length=200)
    value: str = Field(default='', max_length=1000)


class SpecificationValue(CardModel):
    code: str = Field(default='', max_length=100)
    value: str = Field(default='', max_length=1000)
    value_uz: str = Field(default='', max_length=1000)

Specifications = Annotated[dict[str, Annotated[list[SpecificationValue], Field(max_length=10)]], Field(max_length=100)]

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
    seller_item_code: str = Field(default='', max_length=100)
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
    specifications: Specifications = Field(default_factory=dict)

class UzumCard(CardModel):
    short_description: Bilingual = Field(default_factory=Bilingual)
    composition: Bilingual = Field(default_factory=Bilingual)
    care: Bilingual = Field(default_factory=Bilingual)
    size_grid: Bilingual = Field(default_factory=Bilingual)
    certificate_number: str = Field(default='', max_length=200)
    certificate_expiry: str = Field(default='', max_length=10, pattern=r'^(|\d{4}-\d{2}-\d{2})$')
    certificates: list[str] = Field(default_factory=list, max_length=10)
    video: str = Field(default='', max_length=2048)
    photo360: str = Field(default='', max_length=2048)
    country: str = Field(default='', max_length=200)
    model: str = Field(default='', max_length=200)
    no_country: bool = False
    no_brand: bool = False
    no_model: bool = False
    warranty: int = Field(default=6, ge=0, le=1200)
    seller_item_code: str = Field(default='', max_length=100)
    shop_sku: str = Field(default='', max_length=50)
    ikpu: str = Field(default='', max_length=30)
    discount: float = Field(default=0, ge=0, le=1e12)
    groups: list[Characteristic] = Field(default_factory=list, max_length=5)
    variants: list[Variant] = Field(default_factory=list, max_length=100)
    properties: list[Property] = Field(default_factory=list, max_length=100)
    specifications: Specifications = Field(default_factory=dict)


def text_content(value):
    class Text(HTMLParser):
        def __init__(self):
            super().__init__(); self.parts = []
        def handle_data(self, data): self.parts.append(data)
    parser = Text(); parser.feed(value)
    return ''.join(parser.parts)


def validate_text_limits(p):
    for field in ('title', 'title_uz'):
        if len(p.get(field, '')) > 90:
            raise HTTPException(422, 'Название Uzum: не более 90 символов на каждом языке.')
    c = p.get('uzum_card') or {}
    if any(len(v) > 390 for v in c.get('short_description', {}).values()):
        raise HTTPException(422, 'Краткое описание Uzum: не более 390 символов на каждом языке.')
    for field in ('description', 'description_uz'):
        if len(text_content(p.get(field, ''))) > 28000:
            raise HTTPException(422, 'Описание Uzum: не более 28 000 символов на каждом языке.')


def issues(p):
    """Preparation checklist, not a claim of Uzum moderation/API validation."""
    c = p.get('uzum_card') or {}
    missing = []
    for key, label in [('title', 'Название на русском'), ('title_uz', 'Название на узбекском'),
                       ('category_name', 'Категория'), ('description', 'Описание на русском'),
                       ('description_uz', 'Описание на узбекском'), ('offer_id', 'SKU товара')]:
        if not (text_content(p.get(key, '')).strip() if key.startswith('description') else p.get(key)): missing.append(label)
    if not p.get('brand') and not c.get('no_brand'): missing.append('Выберите бренд или отметьте «Отсутствует бренд»')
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
    from .uzum_catalog import schema
    fields = schema(p.get('category_id'))['fields']
    for v in c.get('variants') or [{}]:
        specs = {**c.get('specifications', {}), **v.get('specifications', {})}
        prefix = v.get('name', 'Товар') + ': '
        for f in fields:
            values = [x for x in specs.get(f['code'], []) if x.get('value') or x.get('code') or x.get('value_uz')]
            if f['required'] and not values: missing.append(prefix + f['name'])
            if len(values) > f['max_values']: missing.append(prefix + f['name'] + ': слишком много значений')
            for x in values:
                if f['type'] == 'enum' and x.get('code') not in {o['code'] for o in f['options']}:
                    missing.append(prefix + f['name'] + ': выберите значение из списка')
                elif f['type'] == 'string' and f['localizable'] and (not x.get('value') or not x.get('value_uz')):
                    missing.append(prefix + f['name'] + ': заполните оба языка')
                elif f['type'] == 'numeric':
                    try:
                        n = float(x.get('value', ''))
                        import math
                        if not math.isfinite(n) or (f['integer'] and not n.is_integer()) or (f['min'] is not None and n < f['min']) or (f['max'] is not None and n > f['max']): raise ValueError()
                    except ValueError: missing.append(prefix + f['name'] + ': проверьте диапазон и формат числа')
    return missing
