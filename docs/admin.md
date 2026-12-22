# Birla platform administration

The admin area is separate from the seller workspace and uses the existing Birla UI kit: Onest, semantic colors, shared primitives, filled Jiggicons and island/ocean surfaces.

- `/admin`: live data. Existing account authentication is required.
- `/admin?demo=1`: explicitly fictional preview. Demo is never used as a fallback for a failed live API request. It cannot trigger a real sync.
- `/admin/clients?client=<workspace-id>`: client details; links retain the demo flag in preview.
- `/admin/jobs`, `/admin/journal`: latest 100 jobs/events.

## Access

Every `/api/admin/*` endpoint requires a valid session and an explicitly allowlisted account email. Owning a tenant is not platform administrator permission, including in development.

Set `BIRLA_PLATFORM_ADMINS` to a comma-separated email list. If the variable is absent, the server reads `data/platform-admins.json` (or the file in `BIRLA_DATA_DIR`), containing an array of email strings. An explicitly empty environment variable denies access and overrides the local file. Missing or invalid configuration denies access. The local file is ignored by Git; never put owner identity or secrets in frontend source. Configuration changes are checked on every admin request.

The account must already be registered. This configuration does not create users or change passwords. For production, provision the allowlist on the target server explicitly.

## Operations

Overview counts all users/workspaces/stores/connections. Recent client list is limited to 200 workspaces, with search, issue filtering and 10-row pagination within that list. UI discloses the cap. Cards show current connection errors, cooldowns and active sync count. Client details include members, shops and connection health. No API keys, password hashes or session tokens are selected by admin endpoints.

Retry is available only for failed/waiting connections after the Uzum cooldown expires; running and disabled connections cannot be retried. It calls the existing connector, which serializes jobs per connection. The request records the actor and target connection in the existing audit log. Refresh is manual and displays the snapshot time; a successful request is not reported as a successful import.

The activity view shows recorded events. Impersonation, user deletion and separate staff permissions are unavailable.

## Subscriptions and referrals

- Sign in with the allowlisted account through Telegram. The private bot command `/admin` links to `/admin/subscriptions`. An ordinary team owner cannot approve payments. The searchable directory at `/admin/users` covers all registered accounts, 20 per page, with contact details, Telegram verification, current sessions, workspace memberships, referral conversions and payment counts. Open a workspace for its shops and connection health.
- Configure `BIRLA_PUBLIC_URL` for links and allow its exact origin in `BIRLA_ORIGIN`. A LAN address limits invitations to that network. Set `BIRLA_SALES_TELEGRAM` to the public sales username. This setting controls the destination of customer drafts only and grants no permissions. Restart the service after environment changes.
- A seller creates a personal link in Settings, Subscriptions or with `/referral`. Only a new registration via that link creates attribution. Team invites and existing accounts do not qualify. A first confirmed payment gives the referrer one 10% discount on the next newly requested month, including extras. Multiple rewards queue separately. Cancelling preserves the reward. An existing pending quote stays fixed until cancelled or reviewed.
- Monthly UZS prices follow the [Sellerman tariff cards](https://sellerman.io/start) checked 2026-12-21. Standard includes three stores at 250,000 and Business five at 450,000. Additional stores cost 50,000 each. Both show the same Birla features. New self-registered accounts have a seven-day trial for one Uzum store. Standard includes two coworkers and Business includes five, in addition to the owner.
- `/subscriptions` creates one pending request and opens a localized Telegram draft with the stored total and order number. The buyer sends it. Reopen the draft or cancel on the same page. There is no payment gateway or automatic debit. Never rely on a chat message as proof. Match the order number and amount against independently received funds, then enter the amount and unique payment reference in the admin panel. Admins cannot approve their own orders. Paid terms start after any remaining trial or paid term, for one calendar month in Tashkent.
- Each confirmed referred payment queues a private receipt for verified allowlisted admin accounts. Delivery is attempted immediately and retried with backoff. Renewals trigger a receipt without a second reward. Scheduled reports are independent.

## Free trial expiry

A new trial lasts 7 days from signup or a fresh admin assignment. Previously granted dates and deliberate admin edits are preserved. Local development, including the live Mac Docker service, never restricts access or sends automatic expiry notices.

In production enable `BIRLA_TELEGRAM=1` and configure `BIRLA_PUBLIC_URL` for the subscription button. Every 45 seconds the bot checks the latest term, including changes, with no cutoff for missed runs. It messages only the billing owner’s verified private Telegram account in the saved chat language. A renewal, cancellation, replacement plan or platform-admin exemption suppresses obsolete notices. Coworkers receive no billing message. Scheduled reports can remain off.

The database records successful delivery per owner and trial start and retries failures with backoff. As with payment alerts, an ambiguous network timeout after Telegram accepted a message can result in a duplicate. The button opens the subscription page. Payment still requires confirmation.

## Manual seller accounts

In **Users → Add user** (`/admin/users`), enter a name, a Telegram phone number and optionally a store or company name. If omitted, the workspace uses the seller’s name. Select Trial, Standard or Business and create the account. The admin API (`POST /api/admin/users`) normalizes local nine-digit Uzbek numbers and rejects duplicates, reserved admin logins and unknown plans. It creates an independent workspace with the new seller as its owner and records the action in the audit log.

The term starts at creation. Trial uses the standard seven-day trial. For Standard and Business, select 1 month, 3 months, 6 months or 1 year. The default is one calendar month. A later paid month follows the assigned period. The directory shows the current plan and the end of coverage, including renewals. No payment, referral credit, invitation or Telegram verification is created by this action. The seller signs in through the usual Telegram flow with their own number. Existing accounts are never overwritten.

## Production access

Only `BIRLA_ENV=production` enforces subscriptions and coworker limits. Development preserves access, including on the LAN. Never use development mode on a public server.

- The first remaining owner in membership order covers the team. A current trial, administrative grant or confirmed term provides access. Workspace owners with no subscription history whose workspace predates 2026-12-21 07:45:35 UTC keep access until the first term. No account changes or retroactive trials are needed. Cancellation or expiry of that term ends access normally. Allowlisted platform admins retain access to manage renewals.
- The server checks each protected request and returns HTTP 402 when coverage ends. Sign-in, sign-out, subscription status, plans, purchase requests and withdrawal of pending requests stay available. The owner renews for the whole team.
- Signed-in users without access see the locked overview with plan benefits. Only the billing owner can open the renewal page. Automatic replies pause until coverage resumes. Open tabs check `/api/birla/access` on entry, on focus and every 10 seconds, and use the server deadline for imminent expiry. A suspended tab may update when it becomes visible. Pending purchases do not restore access. Confirm the payment or assign a current plan to restore access in the existing session.
- Standard, trial and legacy workspaces have two coworker places. Business has five. Additional stores do not raise the limit. Every member beyond the first owner counts, including additional owners. Outstanding invitations reserve places until accepted, revoked or expired. Both Telegram and signed-in acceptance check the current membership limit again. Downgrading retains existing members but blocks new joins while full.
- Telegram sales reports, store data commands, alerts and review notifications and edits require coverage. Background imports and configured marketplace automations continue. Store-count quotas and automated payment collection are separate from this check.

## Managing existing subscriptions

Use **Users → Subscription**, or **Manage subscription** inside user details. Only platform admins can edit a subscription. The directory and the seller’s Subscriptions page both use the same effective periods.

- Change the current plan to Trial, Standard or Business immediately. Its end date and already scheduled renewals stay fixed. For an inactive account, assign a new seven-day trial or choose 1, 3, 6 or 12 months of Standard or Business.
- For an active paid plan, the dialog opens on Extend. Pick 1 month, 3 months, 6 months or 1 year. Choose Custom for 1–3,650 days or 1–120 calendar months. Extensions start at the end of the last covered period, including scheduled renewals. Months use Tashkent time, with the day clamped to the last day of the target month.
- Confirm cancellation to end current and scheduled coverage immediately. Existing sessions, account data, paid orders, referral credits and unconfirmed payment requests remain intact. A newly confirmed payment starts fresh after cancellation. No refund or automatic charge occurs.

For new accounts and inactive-plan assignments, the optional integer `months` accepts 1, 3, 6 or 12 for Standard and Business. Omit it for trials and active plan switches. No grant changes prices or records payment.

`POST /api/admin/users/{uid}/subscription` requires the version from the user list. Refresh the list after a conflict. Actions are recorded in the audit log and `subscription_changes` with the seller, actor, term start and resulting plan and end. Use `subscriptions.coverage` to apply these changes to the original `subscription_periods` view. Original receipts always reflect the purchase.

## Checks

`python -m pytest tests/test_admin.py tests/test_admin_users.py tests/test_subscriptions.py tests/test_subscription_management.py tests/test_subscription_access.py tests/test_telegram_auth.py -q`

`cd frontend && npm run build && node src/finance/ui/audit.mjs`
