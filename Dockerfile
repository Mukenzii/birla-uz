FROM node:24-alpine AS web
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY landing/package*.json /build/landing/
RUN npm --prefix ../landing ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY landing/ /build/landing/
COPY config/features.json /build/config/features.json
COPY backend/catalogs/uzum-categories.json /build/backend/catalogs/
COPY frontend/ ./
RUN npm run build

FROM python:3.14-slim AS app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    BIRLA_DATA_DIR=/var/lib/birla BIRLA_BACKUP_DIR=/var/backups/birla \
    BIRLA_TELEGRAM=0 BIRLA_TELEGRAM_REPORTS=0 BIRLA_SCHEDULER=0 BIRLA_COLLECTOR=0
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --disable-pip-version-check -r requirements.txt \
    && python -c "from zoneinfo import ZoneInfo; ZoneInfo('Asia/Tashkent')" \
    && groupadd --gid 10001 birla \
    && useradd --uid 10001 --gid birla --no-create-home --shell /usr/sbin/nologin birla \
    && install -d -m 0700 -o birla -g birla /var/lib/birla /var/backups/birla

COPY backend/ backend/
COPY config/features.json config/
# The API reads the version, notification dictionaries and report colors at runtime.
COPY frontend/package.json frontend/
COPY frontend/src/finance/i18n/*.json frontend/src/finance/i18n/
COPY frontend/src/finance/ui/tokens.css frontend/src/finance/ui/
COPY --from=web /build/frontend/dist/ frontend/dist/
USER birla
EXPOSE 8877
HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import json, urllib.request; assert json.load(urllib.request.urlopen('http://127.0.0.1:8877/api/health', timeout=3))['status'] == 'ok'"]
# Schedulers and the Telegram poller run inside the API process.
CMD ["python", "-m", "uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8877", "--workers", "1", "--no-access-log"]
