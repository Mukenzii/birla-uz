# Uzum coworker auto-replies

Implemented 2026-12-14. Open `/reviews` → **Автоответы / Auto-replies**.

## Connect your existing account

An existing owner account with shop/review access can connect directly using its own email or phone number and password. A separate employee is optional, not required. Birla does not automatically inherit a Chrome login; sign into Birla and complete its Uzum connection form.

## Optional separate employee account

1. Register the separate phone number in Uzum Seller and set its password. Sign into that account once in Uzum to complete any required account steps.
2. From the main seller account, open **Сотрудники → Добавить сотрудника**. Add that number to the required shops with permission to read reviews and create replies. Birla checks the actual `PRODUCT_REVIEW_READ` and `PRODUCT_REVIEW_CREATE` permissions; it does not assume a role name grants them.
3. Sign into Birla as the workspace owner. Connect the account email or phone number and its Uzum Seller password under **Reviews → Auto-replies**. Password is used for login only; access/refresh tokens are encrypted with Birla's existing Fernet key. Neither token is sent back to the browser. Do not put passwords in chat.
4. Select the shops already connected to this Birla workspace. Choose the ratings and Russian or Uzbek template language. Paste your texts into **Reply to 5-star reviews** and **Reply to 4-star reviews** directly under Auto-replies. Fields for lower ratings appear if selected. The separate Templates tab shares the same stored texts.
5. Turn on **Automatic replies**: the switch saves any pending store, rating and template changes before enabling. **Save replies and rules** separately saves without enabling and pauses active automation. Saving alone never publishes a reply. Default rating selection is 4–5; other reviews remain for manual replies. Reconnecting retains selected shops that still have permission, while leaving automation paused until enabled.

## Telegram receipts and replacement replies

Enable **Send reviews and replies to Telegram** in Auto-replies, and connect Telegram in Settings. The chat's master notifications switch and **Reviews and shop replies** must be enabled. Quiet hours are respected. Receipts go only to current owners/editors in linked private chats, with the store name, product, rating, full customer review, exact submitted reply and its publication/moderation status. Long messages are split to fit Telegram.

Set `BIRLA_PUBLIC_URL` to the app address reachable by the seller. **Открыть этот отзыв в Birla** opens `/reviews?review=<id>` and requires a Birla login in the same workspace. It loads that one review directly, including reviews outside the latest 300 inbox entries. If no app URL is configured, the fallback explicitly says it opens the Uzum review list. The current Uzum seller UI stores row selection in component state and does not expose an individual-review route. Product names use Uzum's `product.productTitle` field.

After a verified Uzum submission, a durable outbox delivers the receipt on the next worker pass (normally within a minute). Telegram failure retries notification delivery independently; it never reposts a marketplace reply. A transport timeout can produce a duplicate receipt, but its actions still reference the same review and draft.

Tap **Написать свой ответ**, reply to the bot's prompt, review the preview, then tap **Отправить в Uzum**. Text entry alone never publishes. Cancel leaves the existing reply unchanged. Drafts expire after one hour. Each confirmation rechecks chat/workspace membership, selected shop, Uzum update permission, the reply's `editable` flag and whether its text has changed since the receipt. If Uzum disallows an edit, the bot explains this and links to the seller cabinet. Confirmation is single use; unknown marketplace outcomes are never automatically retried.

Birla checks every ten minutes while its backend is running (`BIRLA_SCHEDULER=1`). By default only reviews created after the latest enable action qualify; older reviews and reviews received while paused remain manual unless the owner opts in (see below). Refresh reviews never sends. Disconnect deletes saved session tokens and stops sending while keeping the review history. Direct replies made in Uzum are checked before sending from Birla.

## Answering older reviews (0.11.0)

While automatic replies are on, the Auto-replies card shows **Older reviews** with the number of unanswered reviews left before the latest enable action, counted for the selected shops and ratings. The owner presses **Answer older reviews too** and confirms that replies are published and cannot be withdrawn. `POST /api/birla/review-automation/older {enabled}` stores the opt-in in `uzum_employee.older` and resets `checked`, so the worker starts within a minute.

- Older reviews use the same path as new ones (`send_one(..., automatic=True)`): current templates and rules, existing-reply check, durable claim before POST, verification afterwards, no blind retry.
- Each check sends at most 20 replies. New reviews (created at or after `since`) go first in arrival order, then older ones from the most recent.
- Older-review replies are sent one at a time with a random 5–10 second gap before each (none before the first reply of a check), so a full batch of 20 takes about 2.5 minutes (`answer_older`, `OLDER_REPLY_GAP`, 0.11.2). The gap is spent outside the tenant lock, so settings, manual replies and pausing are never blocked. Before each reply Birla re-reads the connection, so stopping older replies, pausing automation or changing rules ends the run. Candidates are filtered (seen in this sync, selected shop, selected rating, qualifying date) before the 20-item cut, so reviews Uzum no longer lists cannot block the batch.
- Only reviews in Uzum's latest 1,000 (50 pages × 20) are reached. Reviews with an unknown date (`created = 0`) never qualify.
- The opt-in is cleared by **Stop answering older reviews**, by pausing automatic replies, by saving changed rules and by reconnecting the account. Each start and stop is written to the audit log as `review.automation.older.enabled` / `.paused`.
- Owner only; editors and analysts get 403. Turning it on while automation is off returns 409.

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
- POST `/seller/product-reviews/reply/edit`: `{replyId, content}`. Confirmed in `chunk-5770edb8.1.43.36.712de035.js` on 2026-12-15; UI gates on `PRODUCT_REVIEW_UPDATE` and `reply.editable`.

These are internal seller-cabinet endpoints, not a promised public API. If Uzum changes the contract or revokes permission, Birla pauses and shows an error. There is no CAPTCHA, OTP or account-security bypass; complete those account steps in Uzum, then reconnect.

## Delivery behavior

Tenant-owned queue keyed by `(tenant_id, review_id)`. Claim is committed before POST. All connection/settings/sending operations serialize per workspace within the single backend process. A process restart or uncertain POST does not lead to a blind retry. Each send checks permissions, shop, current reply and saved rules. A read after sending distinguishes confirmed publication from moderation; ambiguous delivery is marked for checking and pauses automation. The worker processes at most 20 replies per pass, scanning at most 1,000 reviews; the inbox shows the latest 300 stored reviews. No AI-generated text is sent: this version uses the exact saved rating templates and the explicitly chosen language.

If a read or permission check rejects the access token before its advertised expiry, Birla refreshes and persists the session, then retries that read once. A rejected create/edit POST is never retried. A persistent authorization failure still pauses automation and explains that the account must reconnect.

## Verification and remaining live check (2026-12-15)

- 307 tests passed, including saved exact templates, notification delivery/retry, private-chat and tenant boundaries, preview/confirm/cancel, expired/replayed actions, revoked permissions, stale/non-editable replies and ambiguous edit outcomes.
- Frontend TypeScript/build passed. The changed reply screen uses existing UI-kit primitives; the full UI audit reports pre-existing violations in the product-editor/gallery files pulled from GitHub.
- Browser tested the two Uzbek text fields, save, reload and persistence in an isolated workspace with a fake Uzum adapter. At 320px there was no horizontal overflow.
- **No real buyer review was posted or edited during development. Live Uzum editing and real Telegram receipt delivery still need the user's first enabled review cycle.**

Temporary timeouts, rate limits and server errors during reads preserve enabled automation and defer the next check by ten minutes. If a write is in flight or its outcome is uncertain, automation still pauses; marketplace submissions are never blindly retried.
