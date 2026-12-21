#!/bin/sh
# The live private LAN service uses real credentials and one bot poller.
set -eu
cd "$(dirname "$0")"
. ./docker-engine.sh
export BIRLA_LIVE_UID="$(id -u)"
[ "$BIRLA_LIVE_UID" -ne 0 ] || exit 1
if [ "$#" -eq 0 ]; then set -- ps; fi
exec docker compose --env-file .env -f compose.yaml -f compose.live.yaml -p birla-live "$@"
