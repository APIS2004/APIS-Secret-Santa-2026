"""Back up the Secret Santa SQLite database while the app is running.

Uses SQLite's online backup API, so the copy is consistent even with WAL mode and live writes.
Each backup is checked with PRAGMA integrity_check. Old backups beyond --keep are deleted.

Usage (run from the backend folder, with the same DATABASE_URL as the app):
    python scripts/backup_db.py --dest D:/apis-santa/backups --keep 30
Schedule it daily (cron or Windows Task Scheduler) and also run it by hand before and after the draw.

Restore: stop the app, copy a backup over the database file (remove any -wal and -shm files next to it), start the app.
"""

import argparse
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy.engine import make_url  # noqa: E402

from app.core.config import get_settings  # noqa: E402


def db_path() -> Path:
    url = make_url(get_settings().sqlalchemy_url)
    if not url.drivername.startswith("sqlite") or not url.database or url.database == ":memory:":
        raise SystemExit("DATABASE_URL is not a SQLite file; nothing to back up.")
    return Path(url.database).resolve()


def backup(dest: Path, keep: int, label: str = "") -> Path:
    src = db_path()
    if not src.exists():
        raise SystemExit(f"Database file not found: {src}")
    dest.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = dest / f"santa-{stamp}{('-' + label) if label else ''}.db"
    with sqlite3.connect(f"file:{src}?mode=ro", uri=True) as source, sqlite3.connect(target) as out:
        source.backup(out)
    with sqlite3.connect(target) as check:
        result = check.execute("PRAGMA integrity_check").fetchone()[0]
    if result != "ok":
        target.unlink(missing_ok=True)
        raise SystemExit(f"Backup failed the integrity check: {result}")
    # Rotate: keep the newest `keep` unlabelled daily backups; labelled ones (e.g. before-draw) are kept.
    daily = sorted(p for p in dest.glob("santa-*.db") if p.stem.count("-") == 2)
    for old in daily[:-keep] if keep > 0 else []:
        old.unlink(missing_ok=True)
    return target


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dest", required=True, help="Backup folder (local disk or a mapped network share)")
    ap.add_argument("--keep", type=int, default=30, help="How many daily backups to keep (default 30)")
    ap.add_argument("--label", default="", help="Optional label such as before-draw; labelled backups are never rotated")
    args = ap.parse_args()
    out = backup(Path(args.dest), args.keep, args.label.strip().replace(" ", "-"))
    print(f"Backup written and verified: {out}")


if __name__ == "__main__":
    main()
