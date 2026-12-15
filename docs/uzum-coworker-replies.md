# Uzum coworker auto-replies

Implemented 2026-12-14. Open `/reviews` → **Автоответы / Auto-replies**.

## Connect your existing account

An existing owner account with shop/review access can connect directly using its own email or phone number and password. A separate employee is optional, not required. Birla does not automatically inherit a Chrome login; sign into Birla and complete its Uzum connection form.

## Optional separate employee account

1. Register the separate phone number in Uzum Seller and set its password. Sign into that account once in Uzum to complete any required account steps.
2. From the main seller account, open **Сотрудники → Добавить сотрудника**. Add that number to the required shops with permission to read reviews and create replies. Birla checks the actual `PRODUCT_REVIEW_READ` and `PRODUCT_REVIEW_CREATE` permissions; it does not assume a role name grants them.
3. Sign into Birla as the workspace owner. Connect the account email or phone number and its Uzum Seller password under **Reviews → Auto-replies**. Password is used for login only; access/refresh tokens are encrypted with Birla's existing Fernet key. Neither token is sent back to the browser. Do not put passwords in chat.
4. Select the shops already connected to this Birla workspace. Choose the ratings and Russian or Uzbek template language. Save rules.
5. Review the texts under **Templates**, then enable **Automatic replies**. Default rating selection is 4–5; other reviews remain for manual replies. The switch immediately saves. Saving new rules pauses automation until you enable it again.

Birla checks every five minutes while its backend is running (`BIRLA_SCHEDULER=1`). Only reviews created after the latest enable action qualify; older reviews and reviews received while paused remain manual. Refresh reviews never sends. Disconnect deletes saved session tokens and stops sending while keeping the review history. Direct replies made in Uzum are checked before sending from Birla.

## Verified source contract

Read-only inspection of Uzum's publicly served seller application assets, version 1.43.36:

- `https://seller.uzum.uz/seller/js/app.1.43.36.d7f52d66.js`
- `https://seller.uzum.uz/seller/js/mf-reviews.1.43.36.28a4671b.js`
- Reviews page chunk `chunk-5770edb8`, resolved from the same runtime.

Base: `https://api-seller.uzum.uz/api`.

- POST `/oauth/token`: form-encoded password or refresh-token grant; public web-client Basic identifier.
- POST `/auth/seller/check_token`: session and per-shop permissions.
- GET `/seller/shop/`: employee shops, intersected with workspace shops and both review permissions.
- POST `/seller/product-reviews?page=0&size=20`: read request with `{shopIds, filter: 'ALL'}`; response `payload` array.
- GET `/seller/product-reviews/review/{id}`: current review and reply.
- POST `/seller/product-reviews/reply/create`: `[{reviewId, content}]`.

These are internal seller-cabinet endpoints, not a promised public API. If Uzum changes the contract or revokes permission, Birla pauses and shows an error. There is no CAPTCHA, OTP or account-security bypass; complete those account steps in Uzum, then reconnect.

## Delivery behavior

Tenant-owned queue keyed by `(tenant_id, review_id)`. Claim is committed before POST. All connection/settings/sending operations serialize per workspace within the single backend process. A process restart or uncertain POST does not lead to a blind retry. Each send checks permissions, shop, current reply and saved rules. A read after sending distinguishes confirmed publication from moderation; ambiguous delivery is marked for checking and pauses automation. The worker processes at most 20 replies per pass, scanning at most 1,000 reviews; the inbox shows the latest 300 stored reviews. No AI-generated text is sent: this version uses the exact saved rating templates and the explicitly chosen language.

## Verification and remaining live check

- 284 tests passed, including 13 new tests for encryption, tenant/role boundaries, token refresh, scope changes, new-review cutoff, selected ratings, duplicate prevention, manual sending and unknown outcomes.
- Frontend TypeScript/build and UI-kit token audit passed.
- Browser tested connection → shop selection → save → enable → refresh → manual reply → published status in an isolated workspace with a fake Uzum adapter. At 320px there was no horizontal overflow.
- **Live coworker login and live review delivery remain unverified until the user connects their new account. No real buyer review was answered during development.**
