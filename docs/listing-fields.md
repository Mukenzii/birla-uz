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
