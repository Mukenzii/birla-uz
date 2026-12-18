import json
import shutil
import sqlite3
import stat
import tarfile
from collections import namedtuple
from datetime import datetime, timedelta

import pytest

from backend import backup, db as database
from backend.analytics import TZ


@pytest.fixture
def live(tmp_path, monkeypatch):
    """A disposable data folder with a database, key, token and media, and its own backup folder."""
    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(database, "DB", data / "analytics.sqlite3")
    database.init()
    with database.db() as c:
        c.execute("INSERT INTO tenants VALUES('t1','Shop','2026-12-18')")
    (data / "local.key").write_text("key-1")
    (data / "telegram.token").write_text("token-1")
    (data / "listing-media").mkdir()
    (data / "listing-media" / "a.jpg").write_bytes(b"jpg")
    monkeypatch.setenv("BIRLA_BACKUP_DIR", str(tmp_path / "backups"))
    monkeypatch.setenv("BIRLA_BACKUP_MIN_FREE_MB", "0")
    monkeypatch.setattr(backup, "server_running", lambda port=8877: False)
    return data


def at(day, hour=4):
    return datetime(2026, 12, day, hour, 0, tzinfo=TZ)


def test_archive_holds_consistent_database_key_token_and_media(live, tmp_path):
    path = backup.run(at(18))
    assert path.name == "birla-20261218-040000.tar.gz"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    with tarfile.open(path) as tar:
        names = set(tar.getnames())
        manifest = json.load(tar.extractfile("manifest.json"))
        tar.extractall(tmp_path / "out", filter="data")
    assert {"manifest.json", "analytics.sqlite3", "local.key", "telegram.token", "listing-media/a.jpg"} <= names
    assert manifest["tenants"] == 1 and manifest["version"] == backup.version()
    copy = sqlite3.connect(tmp_path / "out" / "analytics.sqlite3")
    assert copy.execute("SELECT name FROM tenants").fetchone()[0] == "Shop"
    status = json.loads((tmp_path / "backups" / "status.json").read_text())
    assert status["ok"] and status["archive"] == path.name
    assert not list((tmp_path / "backups").glob(".tmp-*")) and not list((tmp_path / "backups").glob("*.partial"))


def test_retention_keeps_recent_days_and_one_per_week(live, monkeypatch, tmp_path):
    monkeypatch.setenv("BIRLA_BACKUP_KEEP_DAILY", "3")
    monkeypatch.setenv("BIRLA_BACKUP_KEEP_WEEKLY", "2")
    start = datetime(2026, 11, 20, 4, tzinfo=TZ)
    for i in range(28):
        backup.run(start + timedelta(days=i))
    kept = [backup.taken_at(p).date().isoformat() for p in backup.archives()]
    # Three newest days, plus the newest of the previous ISO week (Sun 13 Dec).
    assert kept == ["2026-12-13", "2026-12-15", "2026-12-16", "2026-12-17"]


def test_low_disk_space_skips_without_writing(live, monkeypatch, tmp_path):
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr(backup.shutil, "disk_usage", lambda path: usage(10, 10, 100))
    with pytest.raises(backup.BackupSkipped):
        backup.run(at(18))
    assert backup.archives() == []
    status = json.loads((tmp_path / "backups" / "status.json").read_text())
    assert not status["ok"] and "skipped" in status["message"]


def test_due_once_per_day_after_the_hour(live):
    assert not backup.due(at(18, 3))
    assert backup.due(at(18, 4))
    backup.run(at(18, 5))
    assert not backup.due(at(18, 23))
    assert backup.due(at(19, 9))  # a Mac asleep at 04:00 backs up when it wakes


def test_restore_replaces_files_and_keeps_the_previous_ones(live):
    path = backup.run(at(18))
    with database.db() as c:
        c.execute("UPDATE tenants SET name='Changed'")
    (live / "local.key").write_text("key-2")
    (live / "analytics.sqlite3-wal").write_bytes(b"stale")
    manifest = backup.restore(path)
    assert manifest["tenants"] == 1
    with database.db() as c:
        assert c.execute("SELECT name FROM tenants").fetchone()[0] == "Shop"
    assert (live / "local.key").read_text() == "key-1"
    assert not (live / "analytics.sqlite3-wal").exists()
    assert [p.name for p in live.glob("local.key.before-restore-*")] and (next(live.glob("local.key.before-restore-*")).read_text() == "key-2")
    assert next(live.glob("analytics.sqlite3.before-restore-*")).exists()


def test_restore_refuses_while_the_server_runs(live, monkeypatch):
    path = backup.run(at(18))
    monkeypatch.setattr(backup, "server_running", lambda port=8877: True)
    with pytest.raises(SystemExit):
        backup.restore(path)
    assert not list(live.glob("*.before-restore-*"))


def test_corrupt_archive_database_changes_nothing(live, tmp_path):
    path = backup.run(at(18))
    work = tmp_path / "bad"
    with tarfile.open(path) as tar:
        tar.extractall(work, filter="data")
    (work / "analytics.sqlite3").write_bytes(b"SQLite format 3\x00" + b"\x00" * 4000)
    bad = tmp_path / "bad.tar.gz"
    with tarfile.open(bad, "w:gz") as tar:
        for name in ("manifest.json", "analytics.sqlite3", "local.key"):
            tar.add(work / name, name)
    with pytest.raises((SystemExit, sqlite3.DatabaseError)):
        backup.restore(bad)
    assert not list(live.glob("*.before-restore-*"))
    with database.db() as c:
        assert c.execute("SELECT name FROM tenants").fetchone()[0] == "Shop"
