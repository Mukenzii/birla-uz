"""Daily local backups of the database, encryption key, bot token and listing media.

One archive per run: backups/birla-YYYYMMDD-HHMMSS.tar.gz (mode 0600). It holds a consistent
`VACUUM INTO` snapshot of the live SQLite database (taken while the server keeps writing),
`local.key` and `telegram.token` when they exist, `listing-media/` and a manifest.

The archive contains the encryption key next to the data it protects. Keep copies that leave
this machine somewhere private, or store the key separately.

CLI (run from the repository root):
    .venv/bin/python -m backend.backup             # back up now
    .venv/bin/python -m backend.backup --list      # list archives
    .venv/bin/python -m backend.backup --restore backups/birla-....tar.gz   # server must be stopped
"""
import argparse
import json
import logging
import os
import shutil
import socket
import sqlite3
import tarfile
import tempfile
from contextlib import closing
from datetime import datetime
from pathlib import Path

from . import db as database
from .analytics import TZ

log = logging.getLogger("uvicorn.error")
ROOT = Path(__file__).resolve().parents[1]
PREFIX, SUFFIX = "birla-", ".tar.gz"
EXTRAS = ("local.key", "telegram.token")
MEDIA = "listing-media"


def version():
    return json.loads((ROOT / "frontend" / "package.json").read_text())["version"]


def backup_dir():
    return Path(os.getenv("BIRLA_BACKUP_DIR", str(ROOT / "backups")))


def settings():
    num = lambda name, default: int(os.getenv(name, str(default)))
    return {"daily": num("BIRLA_BACKUP_KEEP_DAILY", 5), "weekly": num("BIRLA_BACKUP_KEEP_WEEKLY", 4),
            "hour": num("BIRLA_BACKUP_HOUR", 4), "reserve": num("BIRLA_BACKUP_MIN_FREE_MB", 1024) * 2**20}


def archives(folder=None):
    folder = folder or backup_dir()
    return sorted(folder.glob(f"{PREFIX}*{SUFFIX}")) if folder.exists() else []


def taken_at(path):
    return datetime.strptime(path.name[len(PREFIX):-len(SUFFIX)], "%Y%m%d-%H%M%S").replace(tzinfo=TZ)


class BackupSkipped(Exception):
    """Not enough free disk space; nothing was written."""


def run(now=None):
    """Write one archive, prune old ones and record the result in status.json. Returns the archive path."""
    now = now or datetime.now(TZ)
    folder, conf, data = backup_dir(), settings(), database.DB.parent
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        size = database.DB.stat().st_size
        previous = archives(folder)
        estimate = previous[-1].stat().st_size * 1.2 if previous else size / 2
        free = shutil.disk_usage(folder).free
        # The snapshot needs about the database's size until it is compressed. Never fill the disk the live database is on.
        if free - size - estimate < conf["reserve"]:
            raise BackupSkipped(f"Backup skipped: {free / 2**30:.1f} GB free, about {(size + estimate) / 2**30:.1f} GB needed "
                                f"plus a {conf['reserve'] / 2**30:.1f} GB reserve.")
        target = folder / f"{PREFIX}{now:%Y%m%d-%H%M%S}{SUFFIX}"
        with tempfile.TemporaryDirectory(dir=folder, prefix=".tmp-") as tmp:
            snapshot = Path(tmp) / database.DB.name
            with closing(sqlite3.connect(database.DB, timeout=60)) as c:
                c.execute("VACUUM INTO ?", (str(snapshot),))
            with closing(sqlite3.connect(snapshot)) as c:
                check = c.execute("PRAGMA quick_check").fetchone()[0]
                tenants = c.execute("SELECT count(*) FROM tenants").fetchone()[0]
            if check != "ok":
                raise RuntimeError(f"Backup snapshot failed its integrity check: {check}")
            manifest = {"created": now.isoformat(), "version": version(), "database": database.DB.name,
                        "database_bytes": snapshot.stat().st_size, "tenants": tenants,
                        "files": [x for x in EXTRAS if (data / x).exists()] + ([MEDIA] if (data / MEDIA).is_dir() else [])}
            (Path(tmp) / "manifest.json").write_text(json.dumps(manifest, indent=2))
            partial = target.with_name(target.name + ".partial")
            fd = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as raw, tarfile.open(fileobj=raw, mode="w:gz", compresslevel=6) as tar:
                tar.add(Path(tmp) / "manifest.json", "manifest.json")
                tar.add(snapshot, database.DB.name)
                for name in manifest["files"]:
                    tar.add(data / name, name)
            partial.replace(target)
        removed = prune(folder, conf["daily"], conf["weekly"])
        status = {"ok": True, "at": now.isoformat(), "archive": target.name, "bytes": target.stat().st_size,
                  "removed": [p.name for p in removed], "message": ""}
        log.info("Backup written · %s · %.0f MB", target.name, target.stat().st_size / 2**20)
        return target
    except Exception as e:
        status = {"ok": False, "at": now.isoformat(), "archive": "", "bytes": 0, "removed": [], "message": str(e)}
        log.error("Backup failed · %s", e)
        raise
    finally:
        for stale in folder.glob("*.partial"):
            stale.unlink(missing_ok=True)
        (folder / "status.json").write_text(json.dumps(status, indent=2))


def prune(folder, daily, weekly):
    """Keep the newest `daily` archives plus the newest archive of each of the last `weekly` ISO weeks."""
    found = sorted(archives(folder), key=taken_at, reverse=True)
    keep = set(found[:max(daily, 1)])
    weeks = {}
    for path in found:
        weeks.setdefault(taken_at(path).isocalendar()[:2], path)
    keep |= set(list(weeks.values())[:weekly])
    removed = [p for p in found if p not in keep]
    for path in removed:
        path.unlink()
    return removed


def due(now=None):
    """One backup per Tashkent day, at or after BIRLA_BACKUP_HOUR. A Mac that slept through it backs up on waking."""
    now = now or datetime.now(TZ)
    found = archives()
    return now.hour >= settings()["hour"] and (not found or taken_at(found[-1]).date() < now.date())


def worker(stop):
    while not stop.wait(600):
        try:
            if due():
                run()
        except Exception:
            pass  # Already logged and recorded in status.json; try again on the next tick.


def server_running(port=8877):
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def restore(archive, force=False):
    """Replace the database, key and token with an archive's copies. The current files are kept beside them."""
    archive = Path(archive)
    data = database.DB.parent
    if server_running() and not force:
        raise SystemExit("Stop the Birla backend first (launchctl bootout or Ctrl+C), then restore. Use --force only if port 8877 is something else.")
    stamp = datetime.now(TZ).strftime("%Y%m%d-%H%M%S")
    with tempfile.TemporaryDirectory(dir=data, prefix=".restore-") as tmp, tarfile.open(archive, "r:gz") as tar:
        tar.extractall(tmp, filter="data")
        manifest = json.loads((Path(tmp) / "manifest.json").read_text())
        snapshot = Path(tmp) / manifest["database"]
        with closing(sqlite3.connect(snapshot)) as c:
            if c.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise SystemExit("The archive's database failed its integrity check. Nothing was changed.")
        for name in [manifest["database"], *manifest["files"]]:
            current = data / name
            if current.exists():
                current.rename(data / f"{name}.before-restore-{stamp}")
            (Path(tmp) / name).rename(current)
        for suffix in ("-wal", "-shm"):
            # A leftover write-ahead log from the old database would corrupt the restored one.
            (data / (manifest["database"] + suffix)).unlink(missing_ok=True)
    return manifest


def main():
    parser = argparse.ArgumentParser(description="Birla backups")
    parser.add_argument("--list", action="store_true", help="list archives")
    parser.add_argument("--restore", metavar="ARCHIVE", help="restore an archive (stop the server first)")
    parser.add_argument("--force", action="store_true", help="restore even if port 8877 is in use")
    args = parser.parse_args()
    if args.list:
        for path in archives():
            print(f"{path}  {path.stat().st_size / 2**20:.0f} MB")
    elif args.restore:
        manifest = restore(args.restore, args.force)
        print(f"Restored {manifest['created']} (Birla {manifest['version']}). Previous files were kept with a .before-restore suffix.")
    else:
        print(run())


if __name__ == "__main__":
    main()
