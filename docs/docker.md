# Running Birla with Docker

Use Docker Engine with the Compose plugin (v2.24.4 or later). Run the commands from the repository root. The multi-stage build compiles React and TypeScript with Node 24. One non-root Python 3.14 process serves the application, API and background jobs. Keep one app replica and one Uvicorn worker so jobs and Telegram polling run once.

## Local preview

```sh
./docker-local.sh
./docker-local.sh ps
curl --fail http://127.0.0.1:8878/api/health
```

Open [the demo](http://127.0.0.1:8878/overview?demo=1). The preview listens on loopback, uses separate SQLite and backup volumes and starts with Telegram, schedules and collection off. It does not import the host's .env, accounts or marketplace credentials. Use the regular local service for live sign-in. The image excludes private brand fonts and includes the open report font, translations, design tokens and Uzum catalogs. Optional browser binaries for the disabled Uzum news collector are omitted.

```sh
./docker-local.sh up -d --build --wait
./docker-local.sh logs --tail=50 app
./docker-local.sh stop
```

The helper runs `docker compose --env-file /dev/null -f compose.yaml -p birla-local`. On the development Mac it also detects the dedicated Lima instance named `birla` and its isolated Docker CLI configuration in `~/.config/birla-docker`. After a Mac reboot, run the helper to start that VM. To release its memory use `limactl stop birla`. Other machines can use their normal Docker engine.

## Linux server with HTTPS

1. Point a domain at the server and allow inbound TCP 80 and 443. Keep 8877 and 8878 private. Use a separate production host or at least a separate Compose project from previews.
2. Create a private configuration file once. Leave an existing file intact.

```sh
umask 077
test -e .env.production || cp deploy.env.example .env.production
chmod 600 .env.production
```

3. Edit `.env.production`. Set the hostname without a scheme, the platform admin login allowlist, Telegram token, sales username and encryption key. Keep credentials off Git and never paste the expanded Compose configuration into logs. For a migrated database reuse the exact original Fernet key, including when it was stored as data/local.key. For an empty installation generate a new key once and save it securely.

```sh
docker compose --env-file /dev/null -f compose.yaml build app
docker compose --env-file /dev/null -f compose.yaml run --rm --no-deps app python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'
```

4. Define this shell helper in the project directory. The production overlay removes the development port binding, enables subscription enforcement and publishes only Caddy. Caddy terminates HTTPS and keeps certificate state in named volumes. Keep the app isolated from untrusted containers because it trusts the proxy's forwarded scheme.

```sh
birla_production() {
  docker compose --env-file .env.production -p birla-production \
    -f compose.yaml -f compose.production.yaml "$@"
}
birla_production config --quiet
birla_production up -d --build --wait
birla_production ps
```

5. Verify `https://YOUR-DOMAIN/api/health` and the sign-in screen. A new server initially has an empty database. If moving an existing installation, restore its consistent backup and matching secrets before accepting traffic. Never point two instances at a live SQLite file.
6. Stop the previous Telegram poller before setting `BIRLA_TELEGRAM=1` for login. Stop old workers before setting `BIRLA_SCHEDULER=1` for synchronization, review automation and scheduled backups. Enable `BIRLA_TELEGRAM_REPORTS=1` and `BIRLA_COLLECTOR=1` only when required. Apply changed values with `birla_production up -d --wait`. The default settings keep external jobs disabled during migration.

## Persistence and upgrades

- The app runs as UID 10001 with a read-only root filesystem. Named volumes hold SQLite, media and local keys at `/var/lib/birla` and backups at `/var/backups/birla`. Use local disk. Keep encrypted off-host backups of data and retain production secrets separately. The database backup excludes environment variables.
- Before an upgrade, run `birla_production exec -T app python -m backend.backup`. Copy the reported archive out with `birla_production cp app:/var/backups/birla/ARCHIVE.tar.gz /private/backup-directory/` to a private directory outside the checkout. See the [backup guide](../README.md#backups) for restore requirements.
- After updating the checkout, use `birla_production up -d --build --wait` and verify health. Normal `down` keeps volumes. Do not use `down -v` or delete the VM holding the volumes if the data is needed.
