# Deploy Birla on a Linux server

Use this guide for **one production server** running Birla with Docker Compose, SQLite and Caddy HTTPS. The app serves the frontend and API and runs the background jobs. Keep one app replica and one Uvicorn worker.

| Starting point | Path |
| --- | --- |
| Keep the users, stores and Telegram bot from the Mac | Follow every step, including the Mac transfer in step 2. |
| Start with an empty database and a new bot | Skip step 2 and use the fresh install option in step 3. |
| Update a running server | Go to [Backups and upgrades](#backups-and-upgrades). |

**Moving the live bot requires a maintenance window.** Keep the Mac installation stopped after the handoff. Two copies polling the same bot can interrupt sign-in. Two sets of workers can repeat marketplace actions.

## 1. Prepare the server

Use Ubuntu 24.04 LTS with local SSD storage, SSH access and a deploy account that can run Docker. Install Git, curl, Python 3 and [Docker Engine with Buildx and the Compose plugin](https://docs.docker.com/engine/install/ubuntu/). Use Compose 2.24.4 or newer. You do not need Node or a Python virtual environment on the server.

Point the domain's A record to the server. If you use AAAA, verify it points to working IPv6 on this server. Allow inbound TCP 80 and 443 for [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https/), restrict SSH to trusted administrators and keep 5178, 8877 and 8878 private. Keep untrusted containers off the production network.

Run these commands **on the server**. Use GitHub credentials with read access to the repository. If you use a read-only deploy key, replace the HTTPS clone URL with `git@github.com:Mukenzii/birla-uz.git`. The example uses the published v0.17.1 tag. For the public landing page and admin duration presets, deploy a published v0.18.0 or later release when available, or the reviewed commit with those changes. Check the version against `frontend/package.json`.

```bash
docker info >/dev/null
docker compose version
df -h
git clone --branch v0.17.1 https://github.com/Mukenzii/birla-uz.git "$HOME/birla-uz"
cd "$HOME/birla-uz"
git describe --tags --exact-match
umask 077
mkdir -p "$HOME/birla-private"
chmod 700 "$HOME/birla-private"
test -e .env.production || cp deploy.env.example .env.production
chmod 600 .env.production
```

Stop at any failed command and resolve the error before continuing. Define this helper in the repository root. Repeat this block when opening a new server shell. Use a clean shell because [exported variables override the environment file](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/).

```bash
cd "$HOME/birla-uz"
birla_prod() {
  docker compose --env-file .env.production -p birla-production \
    -f compose.yaml -f compose.production.yaml "$@"
}
```

The production overlay sets `BIRLA_ENV=production`, derives the public URL and allowed origin from the domain, and publishes only Caddy. The [local Docker helpers](docs/docker.md) use different databases and access rules.

## 2. Move the current Mac installation

Skip this step for a fresh install. The active database lives in the Mac's Docker volume `birla-live-data`. The checkout's `data/` directory is an older rollback copy.

On the **Mac**, replace the SSH destination below. Check free space and let active syncs, listing submissions and review replies finish. Record the five counts printed below for comparison after restoring. Ask users to pause edits. The backup needs space for a database snapshot, the compressed archive and the configured reserve.

```bash
cd "$HOME/Documents/Codex/birla-uz"
server='deploy@your-server.example'
./docker-live.sh ps
df -h "$HOME/.local/share/birla-live/backups"
./docker-live.sh stop
./docker-live.sh run --rm --no-deps -T app python - <<'PYCOUNTS'
import sqlite3
from backend.db import DB
with sqlite3.connect(f"file:{DB}?mode=ro", uri=True) as c:
    for table in ("users", "tenants", "members", "connections", "telegram_accounts"):
        print(table, c.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
PYCOUNTS
./docker-live.sh run --rm --no-deps -T app python -m backend.backup
```

Use the **exact filename** printed by the successful command. These one-off commands leave the web server and bot stopped. If it fails, stop here. To resume service before the handoff, run `./docker-live.sh up -d --wait` on the Mac and make a new final backup when ready.

```bash
archive="$HOME/.local/share/birla-live/backups/birla-YYYYMMDD-HHMMSS.tar.gz"
shasum -a 256 "$archive"
scp "$archive" "$server:birla-private/"
```

On the **server**, substitute the same filename. Compare the SHA-256 digest with the Mac output before continuing.

```bash
archive="$HOME/birla-private/birla-YYYYMMDD-HHMMSS.tar.gz"
chmod 600 "$archive"
sha256sum "$archive"
```

The archive contains seller data, media and any file-based key and bot token. Protect it like a password. The admin allowlist, sales contact and environment-only secrets must be configured separately.

## 3. Configure production

On the **server**, choose **one** key setup path. These commands fill blank entries in the private file without printing secrets. Never regenerate the key for an existing database.

**Fresh install only** — generate a persistent Fernet key once.

```bash
python3 - <<'PY'
import base64, secrets
from pathlib import Path
p = Path(".env.production")
lines = p.read_text().splitlines()
i = lines.index("BIRLA_ENCRYPTION_KEY=")
lines[i] += base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()
p.write_text("\n".join(lines) + "\n")
PY
```

**Mac migration only** — reuse the key and token from the verified archive. If either file is absent, get the exact original value from the source deployment's private configuration.

```bash
python3 - "$archive" <<'PY'
import sys, tarfile
from pathlib import Path
p = Path(".env.production")
lines = p.read_text().splitlines()
with tarfile.open(sys.argv[1], "r:gz") as backup:
    for name, field in [("local.key", "BIRLA_ENCRYPTION_KEY"), ("telegram.token", "BIRLA_TELEGRAM_TOKEN")]:
        i = lines.index(field + "=")
        value = backup.extractfile(name).read().decode().strip()
        if not value or len(value.splitlines()) != 1:
            raise SystemExit("Check " + name)
        lines[i] += value
p.write_text("\n".join(lines) + "\n")
PY
```

Edit `.env.production` in a private editor. Keep a secure off-server copy of this file. Never commit it or share the expanded output of Compose.

| Setting | Value |
| --- | --- |
| `BIRLA_DOMAIN` | Public hostname such as `app.example.com`, without a scheme, slash or port. |
| `BIRLA_ENCRYPTION_KEY` | The key from the chosen setup path. |
| `BIRLA_PLATFORM_ADMINS` | Comma-separated exact login identifiers. Use the registered phone with country code and leading `+` for a Telegram login, or the account email for an email login. This grants access after registration. |
| `BIRLA_TELEGRAM_TOKEN` | Existing token from the archive or the new BotFather token. Required even while polling is off. |
| `BIRLA_SALES_TELEGRAM` | Sales username without `@` for subscription purchase requests. |
| `BIRLA_OPENAI_API_KEY` | Optional AI configuration. |
| `BIRLA_TELEGRAM`, `BIRLA_TELEGRAM_REPORTS`, `BIRLA_SCHEDULER`, `BIRLA_COLLECTOR` | Keep all four at `0` until verification. Leave `BIRLA_BACKUP=1`. |

Validate and build before starting services.

```bash
birla_prod config --quiet
birla_prod build app
birla_prod pull proxy
```

## 4. Restore before opening the site

Skip this step for a fresh install. Use the **server** shell from steps 1–3. The destination must be empty. A one-off container restores the verified archive into the production volume without starting the API or bot.

```bash
birla_prod run --rm --no-deps -T app sh -ec '
  test ! -e /var/lib/birla/analytics.sqlite3 || { echo "Existing database detected. Stop and inspect it."; exit 1; }
  umask 077
  incoming=$(mktemp /var/backups/birla/import.XXXXXXXX)
  cat > "$incoming"
  python -m backend.backup --restore "$incoming"
  rm "$incoming"
' < "$archive"
```

Check the totals against the source and verify that saved credentials decrypt. This reads only the restored database and makes no marketplace requests. Stop if the counts differ or any credential fails.

```bash
birla_prod run --rm --no-deps -T app python - <<'PY'
import sqlite3
from backend.db import DB
from backend.security import cipher
with sqlite3.connect(f"file:{DB}?mode=ro", uri=True) as c:
    for table in ("users", "tenants", "members", "connections", "telegram_accounts"):
        print(table, c.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    for table in ("connections", "marketplace_connections", "uzum_employee"):
        for (secret,) in c.execute(f"SELECT secret FROM {table} WHERE secret != ''"):
            cipher().decrypt(secret.encode())
print("Credential check passed")
PY
```

## 5. Verify HTTPS and enable the bot

On the **server**, replace the example domain with the configured hostname.

```bash
domain='app.example.com'
birla_prod up -d --wait
birla_prod ps
curl --fail --show-error "https://$domain/api/health"
```

Check for `status=ok` and the version of the selected release. From v0.18.0, open the root URL in a private window and follow Sign in to the Telegram screen. Earlier versions open the sign-in screen directly. Telegram login starts working after the next step.

1. Confirm the Mac app and any other poller using this token are stopped. Set `BIRLA_TELEGRAM=1` in `.env.production`. This also enables overdue free-trial messages.
2. Run `birla_prod up -d --wait`. Sign in through Telegram, open `/admin/users` and verify the intended accounts, stores and subscriptions.
3. Review enabled auto-replies before setting `BIRLA_SCHEDULER=1`. This resumes marketplace syncs, review automation and scheduled backups. Enable `BIRLA_COLLECTOR=1` to resume public market collection. The Mac previously had scheduled reports off. Set `BIRLA_TELEGRAM_REPORTS=1` only if sellers should receive them.
4. Run `birla_prod up -d --wait` again and check health. Apply environment changes with `up` so Compose recreates the affected container.

**Production access changes immediately.** New trials last 7 days. Expired or cancelled sellers see a locked overview. Owners can also open `/subscriptions`. Existing pre-rollout workspaces without subscription history retain access. Payments require manual confirmation. See [administration and billing](docs/admin.md).

## Backups and upgrades

The `birla-production` project owns separate named volumes for data, backups, certificates and Caddy configuration. Keep the project name stable. Never run `down -v` on this installation.

Before upgrading, record the current commit, create a backup and copy the exact reported archive outside Docker. Keep an encrypted copy off the server with the matching private configuration stored separately.

```bash
git rev-parse HEAD
birla_prod exec -T app python -m backend.backup
birla_prod exec -T app python -m backend.backup --list
```

```bash
archive_name='birla-YYYYMMDD-HHMMSS.tar.gz'
birla_prod cp "app:/var/backups/birla/$archive_name" "$HOME/birla-private/"
chmod 600 "$HOME/birla-private/$archive_name"
```

Choose a published release tag, review its migration notes and check for local edits before switching versions.

```bash
git status --short
git fetch origin --tags
release='vX.Y.Z'  # Replace with the target tag
git switch --detach "$release"
birla_prod config --quiet
birla_prod up -d --build --wait
curl --fail --show-error "https://$domain/api/health"
```

## Recovery and troubleshooting

- **Failed initial migration** — run `birla_prod stop` and confirm the server is stopped before restarting the Mac. If anyone made changes on the server, reconcile them first. The Mac copy is frozen at transfer time.
- **Failed upgrade** — stop the services, preserve the current data and switch back to the recorded commit. Rebuild with the previous configuration. If the database is incompatible, restore the matching pre-upgrade backup during downtime. Restoring discards subsequent writes from the active database.
- **Certificate or proxy error** — check DNS, ports and `birla_prod logs --tail=80 proxy`. Check the app with `birla_prod logs --tail=80 app`. Keep logs private.
- **Telegram conflict** — check for another instance using the same token. Leave only one poller running.
- **No backups** — check `BIRLA_SCHEDULER=1`, `BIRLA_BACKUP=1`, disk space and the [backup requirements](README.md#backups).

For a deliberate recovery from an archive already in the backup volume, first verify the filename with `--list`. Stop all writers, confirm the backup and key match, then run the following on the server. Only use a trusted Birla archive.

```bash
birla_prod stop
birla_prod run --rm --no-deps -T app python -m backend.backup --restore "/var/backups/birla/$archive_name"
birla_prod up -d --wait
```
