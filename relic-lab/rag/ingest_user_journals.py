"""Read-only extractor for the player's own local Elite Dangerous journals (Track A).

Extracts strictly local CodexEntry discoveries and Tourist Beacon / Listening Post
ReceiveText logs already saved on the user's own PC into `relic_lore.sqlite`, tagged
`license_origin = 'user_local_journal'`. Never transmits or uploads any data.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

from graph_store import NarrativeLoreVault

DEFAULT_JOURNAL_DIR = Path(os.environ.get("USERPROFILE", "~")) / "Saved Games" / "Frontier Developments" / "Elite Dangerous"
SEED_PATH = Path(__file__).with_name("arcs_seed.json")


def galactic_year_from_ts(ts: str) -> int | None:
    if len(ts) >= 4 and ts[:4].isdigit():
        return int(ts[:4]) + 1286  # Elite Dangerous 2026 -> 3312 offset
    return None


def ingest_local_journals(vault: NarrativeLoreVault, journal_dir: Path) -> dict[str, int]:
    counts = {"files": 0, "codex": 0, "beacons": 0}
    if not journal_dir.exists():
        return counts

    for log_file in sorted(journal_dir.glob("Journal.*.log")):
        counts["files"] += 1
        try:
            with log_file.open("r", encoding="utf-8", errors="ignore") as fh:
                for line in fh:
                    line = line.strip()
                    if not line.startswith("{"):
                        continue
                    try:
                        ev = json.loads(line)
                    except json.JSONDecodeError:
                        continue

                    kind = ev.get("event")
                    ts = str(ev.get("timestamp", ""))
                    gyear = galactic_year_from_ts(ts)
                    date_iso = f"{gyear}{ts[4:10]}" if (gyear and len(ts) >= 10) else None

                    if kind == "CodexEntry":
                        name = ev.get("Name_Localised") or ev.get("Name") or ""
                        sub = ev.get("SubCategory_Localised") or ev.get("SubCategory") or ""
                        sys_name = ev.get("System") or ""
                        if not name:
                            continue
                        rid = "journal_codex_" + hashlib.sha1(f"{name}|{sys_name}".encode()).hexdigest()[:12]
                        vault.upsert_record(
                            record_id=rid,
                            source_kind="codex",
                            canonical_ref=f"Local Codex // {sub or 'Discovery'}",
                            title=str(name),
                            body_text=f"Confirmed local Codex entry '{name}' ({sub}) logged in {sys_name}.",
                            license_origin="user_local_journal",
                            year_galactic=gyear,
                            date_iso=date_iso,
                            arc_id="trailblazers_hip88323" if str(sys_name).upper() == "HIP 88323" else None,
                        )
                        counts["codex"] += 1

                    elif kind == "ReceiveText":
                        chan = str(ev.get("Channel", "")).lower()
                        from_loc = str(ev.get("From_Localised") or ev.get("From") or "")
                        msg = str(ev.get("Message_Localised") or ev.get("Message") or "").strip()
                        if not msg or len(msg) < 40:
                            continue
                        if chan == "npc" and any(
                            tag in from_loc.lower()
                            for tag in ("beacon", "listening", "comms", "log", "settlement")
                        ):
                            rid = "journal_beacon_" + hashlib.sha1(f"{from_loc}|{msg[:80]}".encode()).hexdigest()[:12]
                            vault.upsert_record(
                                record_id=rid,
                                source_kind="tourist_beacon",
                                canonical_ref=f"Local Scan // {from_loc}",
                                title=from_loc,
                                body_text=msg,
                                license_origin="user_local_journal",
                                year_galactic=gyear,
                                date_iso=date_iso,
                            )
                            counts["beacons"] += 1
        except OSError:
            continue

    vault.conn.commit()
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description="Build local Track A Narrative Lore Vault SQLite.")
    parser.add_argument("--db", default=str(Path(__file__).resolve().parent.parent / "work" / "relic_lore.sqlite"))
    parser.add_argument("--journals", default=str(DEFAULT_JOURNAL_DIR))
    parser.add_argument("--skip-journals", action="store_true")
    args = parser.parse_args()

    db_path = Path(args.db)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    vault = NarrativeLoreVault(db_path)
    seeded = vault.load_seed_json(SEED_PATH)
    journal_stats = {"files": 0, "codex": 0, "beacons": 0}
    if not args.skip_journals:
        journal_stats = ingest_local_journals(vault, Path(args.journals))
    vault.close()
    print(f"Seeded Track A arcs/entities/records: {seeded}")
    print(f"Local journal extraction: {journal_stats}")
    print(f"Vault saved to: {db_path}")


if __name__ == "__main__":
    main()
