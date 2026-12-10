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

## First version

Overview counts all users/workspaces/stores/connections. Recent client list is limited to 200 workspaces, with search, issue filtering and 10-row pagination within that list. UI discloses the cap. Cards show current connection errors, cooldowns and active sync count. Client details include members, shops and connection health. No API keys, password hashes or session tokens are selected by admin endpoints.

Retry is available only for failed/waiting connections after the Uzum cooldown expires; running and disabled connections cannot be retried. It calls the existing connector, which serializes jobs per connection. The request records the actor and target connection in the existing audit log. Refresh is manual and displays the snapshot time; a successful request is not reported as a successful import.

This first version does not add billing, impersonation, user deletion, employee roles, public collector monitoring or automated alerting. The activity view reflects recorded events, not a complete historical record of all user activity.

## Checks

`python -m pytest tests/test_admin.py -q`

`cd frontend && npm run build && node src/finance/ui/audit.mjs`
