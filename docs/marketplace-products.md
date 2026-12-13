# Product creation in Birla

Entry: **Товары → Добавить товар** (`/products/new`). Uzum is selected by default.

- Owners connect marketplace credentials. Existing Uzum connections are reused. WB/Ozon credentials are encrypted with Birla's existing Fernet key and kept out of API responses.
- Editors and owners can save and submit drafts; analysts can only read.
- Each draft represents one variant on one marketplace. Drafts are separate from synced stock and sales records.
- WB/Ozon category requirements come from the seller API. Ozon dictionary fields use marketplace value IDs, not free-text substitutes.
- Submission requires a review step. An accepted request is `processing`, never “published”.
- A persistent worker checks accepted jobs and uploads WB images after the card exists. It resumes after restart. `BIRLA_SCHEDULER=0` disables it together with other scheduled work.
- Users can also check status manually. Status checks share a database lease to avoid competing media writes.
- Existing seller articles are rejected before creation to prevent accidental updates. A timed-out write is held for reconciliation, never automatically resubmitted.

## Marketplace scope

**Uzum:** the public seller OpenAPI has no new-card operation. Birla saves a draft, downloads a readable Excel field sheet, and links to the seller cabinet. The sheet is explicitly not an Uzum bulk-import template. No draft is represented as a published Uzum card.

**Wildberries:** Content token; category/characteristic lookup, one-variant card creation, price in the seller account's currency, barcode/size fields, media upload by public HTTPS URLs, failed-card and created-card checks. The initial token check confirms read access; insufficient write permissions are reported on submission.

**Ozon:** Client ID and API key; category/type lookup, required attributes and dictionary choices, one-product import and import-task checking. The currency and VAT must match the seller's actual account. Imported products with attribute errors are shown as needing attention, not successful. Categories requiring complex attributes need completion in the cabinet.

Stock allocation, certification/marking documents, multiple variants, and listing moderation remain in the seller cabinet. Photos currently require direct image URLs, not local uploads. WB photos are only marked confirmed after the card returns the expected photo count; marketplace moderation remains separate.

## Sources checked 2026-12-14

- https://api-seller.uzum.uz/api/seller-openapi/swagger/api-docs
- https://dev.wildberries.ru/en/docs/openapi/item-management
- https://dev.wildberries.ru/en/knowledge-base/articles/01a222aa-09e6-7d76-9029-93d3d87304e8
- https://docs.ozon.ru/global/en/api/intro/
- https://dev.ozon.ru/start/334-Ispolzovanie-polia-type-id-v-Seller-API/
- https://dev.ozon.ru/case/281-Integratsiia-Ozon-Seller-i-CMS-dlia-internet-magazinov-Opyt-ReadyScript/

## Verification

`pytest tests/test_birla_listings.py` exercises encrypted credentials, connection gating, roles/tenant isolation, persisted drafts/revisions, official request shapes, required fields, duplicate prevention, ambiguous writes and asynchronous outcomes with a mocked marketplace transport. Browser checks use a separate test database and fake credentials; they do not publish real marketplace cards. Production publishing still requires verification with the seller's own authorized API credentials and real product data.
