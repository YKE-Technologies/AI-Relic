"""Exports the clean offline lore tables from `%APPDATA%/YTEC/AI-Relic/relic.db`
into `src-tauri/resources/lore_seed.sqlite` so fresh installs of AI-Relic.exe
hydrate all 5,210 lore records automatically on first launch with zero network calls.
"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

LORE_TABLES = [
    "galnet_articles",
    "tourist_beacons",
    "codex_entries",
    "lore_registry",
    "timeline_events",
    "field_logs",
    "community_goals",
    "entity_aliases",
    "wiki_articles",
    "wiki_links",
]


def main() -> None:
    src_db = Path(os.environ["APPDATA"]) / "YTEC" / "AI-Relic" / "relic.db"
    dst_db = Path("src-tauri/resources/lore_seed.sqlite")
    dst_db.parent.mkdir(parents=True, exist_ok=True)
    if dst_db.exists():
        dst_db.unlink()

    src = sqlite3.connect(src_db)
    dst = sqlite3.connect(dst_db)

    for tbl in LORE_TABLES:
        schema = src.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (tbl,)
        ).fetchone()
        if not schema or not schema[0]:
            continue
        dst.execute(schema[0])
        rows = src.execute(f"SELECT * FROM [{tbl}]").fetchall()
        if rows:
            placeholders = ",".join("?" for _ in rows[0])
            dst.executemany(f"INSERT INTO [{tbl}] VALUES ({placeholders})", rows)
        print(f"  exported {tbl:20s}: {len(rows):5d} rows")

    dst.commit()
    dst.execute("VACUUM")
    dst.close()
    src.close()
    size_mb = dst_db.stat().st_size / (1024 * 1024)
    print(f"\nBuilt bundled lore seed -> {dst_db} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
