#!/bin/sh
# Operate the isolated preview only. Never load the seller service's .env.
set -eu
cd "$(dirname "$0")"

. ./docker-engine.sh

if [ "$#" -eq 0 ]; then
    set -- up -d --wait
fi
exec docker compose --env-file /dev/null -f compose.yaml -p birla-local "$@"
