#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -d .venv ]; then python3 -m venv .venv; fi
.venv/bin/python -m pip install -r requirements.txt
(cd landing && npm ci --ignore-scripts)
(cd frontend && npm ci --ignore-scripts && npm run build)
exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8877 --workers 1
