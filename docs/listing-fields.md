# Marketplace product forms

Checked against official documentation on 2026-12-14.

- [Wildberries item API](https://dev.wildberries.ru/en/docs/openapi/item-management)
- [Wildberries create-one-listing guide](https://dev.wildberries.ru/en/knowledge-base/articles/01a10373-51fe-7a5a-8202-955185cf6dc0/create-one-listing)
- [Ozon import guide](https://dev.ozon.ru/start/294-Avtomaticheskii-import-i-obnovlenie-tovarov-v-Seller-API/)
- [Ozon type_id migration](https://dev.ozon.ru/start/334-Ispolzovanie-polia-type-id-v-Seller-API/)
- [Ozon attribute metadata](https://dev.ozon.ru/news/270-Vazhnye-izmeneniia-v-Seller-API/)
- [Ozon complex attributes FAQ](https://dev.ozon.ru/start/257-FAQ-spravochnik-oshibok-i-sposoby-ikh-resheniia)

## Form contract

Use Birla's existing Card, Field, Select, Segments and Button components. Keep Uzum selected by default. Require a verified marketplace connection before rendering any product inputs or fetching category data. Ozon requires Client ID and API key; WB requires a Content token. Only owners can connect credentials; owners and editors can prepare products.

After connecting: choose category, fill required characteristics, basic product information, images, packaged dimensions and weight. Keep optional characteristics collapsed. Display the marketplace's attribute descriptions, data types and maximum value counts. Category changes discard the previous category's characteristics. A failed metadata request must offer retry, never imply that no characteristics are required.

WB sends subjectID, vendorCode, title, description, brand, dimensions (cm/kg), characteristics and sizes. Barcode and clothing sizes are optional for a product without sizes; do not invent sizes. Color, gender, origin, season, VAT and HS codes use WB directories. Ozon sends description_category_id, type_id, name, offer_id, price, currency_code, vat, images, dimensions (mm) and weight (g), with dynamically required attributes and dictionary IDs. Complex attributes are grouped by their documented complex ID. The UI supports one set of values per complex group, matching the single-variant form.

Birla also requires a description, price and photo for a ready-to-submit draft, even where WB accepts an incomplete card. Mark these as Birla's preparation requirements, not universal API requirements. Do not guess tax rates or attest that permits/marking are unnecessary. Regulated-product documents and confirmation remain in the seller cabinet.

Validate the saved revision before displaying the send confirmation, and again on submission. Validation must never submit a product. Saving an incomplete draft only requires its title and connection. Native inputs must retain focus and typed text. Numeric fields must permit normal editing, including a decimal separator. Explain any role or submitted-card lock beside the form, not only at the bottom. At narrow widths, stack fields and wrap actions; no page overflow.

## Uzum product card editor (live inspection: 2026-12-14)

Reference: the authenticated [Uzum Seller new-card page](https://seller.uzum.uz/seller/129279/products/new), the book editor and their observed metadata responses. See [API field mapping](uzum-seller-form-api.md).

Use Birla Card, Field, TextareaField, RichTextField, Select, Checkbox and Segments. The three stages are card content, SKU/prices and category properties. Save incomplete drafts independently of the stage; only the Russian title and marketplace connection are required for saving. Preserve owner/editor permissions, WB/Ozon submission behavior and old drafts. Stack fields on phones.

The category search uses a dated snapshot of all 6,126 active Uzum categories, selecting leaf categories and searching Russian/Uzbek paths. Selecting a different category clears its characteristics, variants and specifications; selecting the current one preserves them.

Names: UZ then RU, 90 characters each. Short descriptions: optional, 390 characters each. Full descriptions: rich text with headings, bold, italic, lists and inline images; 28,000 text characters per language. Additional fields: country/brand/model with explicit absence checkboxes, warranty (default 6 months), photos, video, 360 media, composition, care, size grid and certificates. Country/brand/model remain text inputs: complete live dictionaries are not integrated.

SKU stage retains VAT, IKPU, SKU/barcode, price/discount, packaged dimensions, weight, up to five characteristic groups (three custom) and generated SKU combinations. Base dimensions convert centimetres to displayed millimetres; variant dimensions store millimetres. Do not invent commissions without tariff data.

The verified book schema is available for categories 12421 (Современная проза) and 14204 (Детективы и триллеры). It renders ISBN, format, bilingual authors (up to 10), pages, cover, language, genre (up to 5), paper, density and age restriction. Enum codes/labels, required flags and numeric limits come from captured Uzum responses. Global values can be overridden per variant. Other categories retain clearly labeled manual properties; do not claim all category schemas are available.

Authenticated uploads are workspace-private. Photos: JPEG/PNG/WebP, 5 MB. Inline description images: JPEG/WebP, 3 MB. Video: MP4, 3 MB. Certificates: JPEG/PNG, 5 MB (PDF uploads rejected). 360: ZIP/P3D, 10 MB. Workspace quota remains 250 MB. UI explains resolution guidance, but the checklist does not certify image/video dimensions, external media links or moderation acceptance. Legacy PDFs remain readable.

Publishing remains in Uzum Seller. The snapshot does not auto-refresh: observed private metadata endpoints reject the platform OpenAPI key. No browser access token, cookie, HAR or product-account response is stored in the repository. Export preserves these preparation fields; it is not a marketplace import template. WB/Ozon continue to use official metadata APIs.
