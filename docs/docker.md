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

The helper runs `docker compose --env-file /dev/null -f compose.yaml -p birla-local`. On the development Mac it also detects the dedicated Lima instance named `birla` and its isolated Docker CLI configuration in `~/.config/birla-docker`. The preview shares the VM with the live local service. Stopping the VM also stops the live bot. Use `./docker-local.sh stop` to stop only the preview. Other machines can use their normal Docker engine.

## Live local service

The private Mac profile uses the existing seller database. It is intended only for a trusted LAN. Keep public hosting on the HTTPS profile. The live configuration uses real Telegram polling, marketplace synchronization and collection. It preserves the previous setting that disables scheduled Telegram reports. Development mode leaves all accounts unrestricted and skips automatic trial expiry alerts.

- `./docker-live.sh ps` checks the dedicated `birla-live` project. The helper reads private connection settings from the ignored `.env`. Keep its `BIRLA_PUBLIC_URL` equal to the LAN origin including port 5178. Avoid printing the resolved environment.
- The app and API are together at [localhost](http://127.0.0.1:5178/). Port 8877 stays local. The dedicated Lima VM forwards guest loopback port 5178 to the Mac LAN interface. The Mac login agent `io.birla.uz.docker` starts the VM. The app restarts with Docker unless explicitly stopped. Leave the old native backend and frontend agents disabled.
- The external Linux volume `birla-live-data` contains the active SQLite database, key, bot token, admin allowlist and media. The volume must be populated and privately owned by the non-root Mac UID. Startup requires the database and credentials. The backup directory `~/.local/share/birla-live/backups` is shared writable through Lima and must be accessible to that UID. Old host files in `data/` are a point-in-time rollback copy. They no longer receive live writes.
- For upgrades, check backup space and the latest archive, run `./docker-live.sh up -d --build --wait` and verify `curl --fail http://127.0.0.1:8877/api/health`. Never run another process with the same Telegram token. Stop only the live service with `./docker-live.sh stop`. Removing the Lima instance would destroy the active database volume.
- Before a native rollback stop the container and export the latest consistent data, including any SQLite WAL and matching key, token, allowlist and media. Restore to a private location and verify integrity before switching back. Starting from the original pre-migration copy alone loses later changes. Re-enable the native agents only after the container has stopped.

## Linux server with HTTPS

Use the [server deployment README](../README.deploy.md) for both fresh installs and migrations. It covers the production overlay, domain setup, secrets, SQLite transfer and Telegram handoff. Restore the existing database before starting the website.

## Persistence and upgrades

See [backups and upgrades](../README.deploy.md#backups-and-upgrades) and [recovery and troubleshooting](../README.deploy.md#recovery-and-troubleshooting). Keep the production volumes and matching secrets together across releases.
