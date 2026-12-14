# Uzum Seller form metadata

Inspected in the user's authenticated Dia browser on 2026-12-14. No product was saved or published during inspection. Committed files contain only category and generic schema/enum metadata.

| Observed request | Used for |
| --- | --- |
| `api.uzum.uz/api/assortment/v1/categories?page=0&size=10000&status=ACTIVE` | 6,126 category IDs, bilingual names and hierarchy |
| `api-seller.uzum.uz/api/seller/shop/{shop}/category/{category}/fields` | Media and warranty field configuration |
| `api-seller.uzum.uz/api/seller/shop/{shop}/filters/product/active?categoryId={category}` | Country, required brand, model and absence choices |
| `api-seller.uzum.uz/api/seller/shop/{shop}/product/field-descriptions?categoryId={category}` | Warranty field metadata |
| `api-seller.uzum.uz/api/seller/shop/{shop}/product/required-characteristics?categoryId={category}` | Required characteristic groups (empty for inspected prose category) |
| `api.uzum.uz/api/assortment/v1/categories/{category}/infomodel?attributeCodes[]=weight` | Book schema identity |
| `api.uzum.uz/api/assortment/v1/products/{product}` | Generic `infomodelInfo` only; no product/account values retained |
| `api.uzum.uz/api/assortment/v1/attributes/enums?attrCode={code}&page=0&size=100&search=` | Complete inspected book dictionaries |

The book dictionaries contain format (3), cover (3), language (8), genre (79), paper type (14) and age restriction (16) choices. Required book properties are ISBN, format, bilingual author, page count and cover. Page count is integer 1–10,000; paper density is integer 10–200. Schema order and values are preserved in `backend/catalogs/uzum-books.json`.

`backend/uzum_catalog.py` normalizes metadata for Birla. The authenticated `/api/birla/listings/uzum-schema` endpoint also enforces the marketplace connection gate. Only the two inspected category IDs are assigned this schema; matching all books by name would be an unsupported assumption.

These Seller browser-session APIs are separate from the public OpenAPI credentials. Requests with the platform API key returned 401. Birla therefore serves a dated snapshot; it does not impersonate the browser session. Complete country/brand/model dictionaries, remaining category schemas, automatic refresh and product publication are not integrated.
