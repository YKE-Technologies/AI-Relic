"""Read-only extractor for the player's own local Elite Dangerous journals (Track A).

Extracts strictly local CodexEntry discoveries, ScanOrganic logs, DatalinkScan
records (Tourist Beacons, Generation Ships, Listening Posts, INRA/Guardian/Thargoid
logs), and ReceiveText beacon/comms logs already saved on the user's own PC into
the SQLite Narrative Lore Vault, tagged `license_origin = 'user_local_journal'`.
Never transmits or uploads any data.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
if str(LAB_ROOT) not in sys.path:
    sys.path.insert(0, str(LAB_ROOT))

from rag.graph_store import NarrativeLoreVault

DEFAULT_JOURNAL_DIR = (
    Path(os.environ.get("USERPROFILE", "~"))
    / "Saved Games"
    / "Frontier Developments"
    / "Elite Dangerous"
)
SEED_PATH = Path(__file__).with_name("arcs_seed.json")


def galactic_year_from_ts(ts: str) -> int | None:
    if len(ts) >= 4 and ts[:4].isdigit():
        return int(ts[:4]) + 1286  # Elite Dangerous 2026 -> 3312 offset
    return None


def classify_datalink_kind(msg: str) -> str:
    low = msg.lower()
    if "generation ship" in low or "log 1/" in low or "log 2/" in low or "log 3/" in low:
        return "gen_ship"
    if "listening post" in low or "signal source" in low or "decrypt" in low:
        return "listening_post"
    return "tourist_beacon"


def ingest_local_journals(
    vault: NarrativeLoreVault, journal_dir: Path
) -> dict[str, int]:
    counts = {
        "files": 0,
        "codex": 0,
        "organics": 0,
        "datalinks": 0,
        "beacons": 0,
    }
    if not journal_dir.exists():
        return counts

    for log_file in sorted(journal_dir.glob("Journal.*.log")):
        counts["files"] += 1
        current_system = ""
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
                    if kind in ("Location", "FSDJump", "CarrierJump"):
                        sys_val = ev.get("StarSystem")
                        if sys_val:
                            current_system = str(sys_val)
                        continue

                    ts = str(ev.get("timestamp", ""))
                    gyear = galactic_year_from_ts(ts)
                    date_iso = (
                        f"{gyear}{ts[4:10]}" if (gyear and len(ts) >= 10) else None
                    )

                    if kind == "CodexEntry":
                        name = str(
                            ev.get("Name_Localised") or ev.get("Name") or ""
                        ).strip()
                        cat = str(
                            ev.get("Category_Localised") or ev.get("Category") or ""
                        ).strip()
                        sub = str(
                            ev.get("SubCategory_Localised")
                            or ev.get("SubCategory")
                            or ""
                        ).strip()
                        region = str(
                            ev.get("Region_Localised") or ev.get("Region") or ""
                        ).strip()
                        sys_name = str(ev.get("System") or current_system or "").strip()
                        traits = ev.get("Traits") or []
                        if not name:
                            continue
                        rid = (
                            "journal_codex_"
                            + hashlib.sha1(f"{name}|{sys_name}".encode()).hexdigest()[
                                :12
                            ]
                        )
                        parts = [f"Codex Discovery: {name}."]
                        meta_bits = [b for b in (cat, sub, region) if b]
                        if meta_bits:
                            parts.append(f"Classification: {' / '.join(meta_bits)}.")
                        if sys_name:
                            parts.append(f"Logged in {sys_name}.")
                        if isinstance(traits, list) and traits:
                            parts.append(f"Traits: {', '.join(str(t) for t in traits)}.")
                        body_text = " ".join(parts)
                        matched_eids = vault.match_entities(f"{name} {body_text}")[:6]
                        vault.upsert_record(
                            record_id=rid,
                            source_kind="codex",
                            epistemic_status="public_record",
                            canonical_ref=f"Codex Discovery // {sub or cat or 'Entry'}",
                            title=name,
                            body_text=body_text,
                            license_origin="user_local_journal",
                            source_attribution="Local Commander Journal (CodexEntry)",
                            year_galactic=gyear,
                            date_iso=date_iso,
                            arc_id=(
                                "trailblazers_hip88323"
                                if sys_name.upper() == "HIP 88323"
                                else None
                            ),
                            entity_ids=matched_eids,
                        )
                        counts["codex"] += 1

                    elif kind == "ScanOrganic":
                        if ev.get("ScanType") != "Analyse":
                            continue
                        genus = str(
                            ev.get("Genus_Localised") or ev.get("Genus") or ""
                        ).strip()
                        species = str(
                            ev.get("Species_Localised") or ev.get("Species") or ""
                        ).strip()
                        variant = str(
                            ev.get("Variant_Localised") or ev.get("Variant") or ""
                        ).strip()
                        title = variant or species or genus
                        if not title:
                            continue
                        sys_name = current_system or "Unknown System"
                        rid = (
                            "journal_bio_"
                            + hashlib.sha1(
                                f"{title}|{sys_name}|{ev.get('Body', '')}".encode()
                            ).hexdigest()[:12]
                        )
                        body_text = (
                            f"Completed exobiology genetic analysis of {title}"
                            f" (Genus: {genus or 'Unknown'}, Species: {species or 'Unknown'})"
                            f" in {sys_name}."
                        )
                        vault.upsert_record(
                            record_id=rid,
                            source_kind="codex",
                            epistemic_status="public_record",
                            canonical_ref=f"Exobiology Log // {sys_name}",
                            title=title,
                            body_text=body_text,
                            license_origin="user_local_journal",
                            source_attribution="Local Commander Journal (ScanOrganic)",
                            year_galactic=gyear,
                            date_iso=date_iso,
                            arc_id=(
                                "trailblazers_hip88323"
                                if sys_name.upper() == "HIP 88323"
                                else None
                            ),
                        )
                        counts["organics"] += 1

                    elif kind == "DatalinkScan":
                        msg = str(
                            ev.get("Message_Localised") or ev.get("Message") or ""
                        ).strip()
                        if not msg or len(msg) < 30:
                            continue
                        src_kind = classify_datalink_kind(msg)
                        first_line = msg.splitlines()[0].strip()[:90]
                        sys_name = current_system or "Unknown System"
                        rid = (
                            "journal_dl_"
                            + hashlib.sha1(f"{sys_name}|{msg[:120]}".encode()).hexdigest()[
                                :12
                            ]
                        )
                        matched_eids = vault.match_entities(f"{sys_name} {msg}")[:8]
                        vault.upsert_record(
                            record_id=rid,
                            source_kind=src_kind,
                            epistemic_status="recovered_log",
                            canonical_ref=f"Datalink Scan // {sys_name}",
                            title=first_line or f"Datalink Log ({sys_name})",
                            body_text=msg,
                            license_origin="user_local_journal",
                            source_attribution="Local Commander Journal (DatalinkScan)",
                            year_galactic=gyear,
                            date_iso=date_iso,
                            entity_ids=matched_eids,
                        )
                        counts["datalinks"] += 1

                    elif kind == "ReceiveText":
                        chan = str(ev.get("Channel", "")).lower()
                        from_loc = str(
                            ev.get("From_Localised") or ev.get("From") or ""
                        ).strip()
                        msg = str(
                            ev.get("Message_Localised") or ev.get("Message") or ""
                        ).strip()
                        if not msg or len(msg) < 40:
                            continue
                        if chan == "npc" and any(
                            tag in from_loc.lower()
                            for tag in (
                                "beacon",
                                "listening",
                                "comms",
                                "log",
                                "settlement",
                                "generation",
                            )
                        ):
                            rid = (
                                "journal_beacon_"
                                + hashlib.sha1(
                                    f"{from_loc}|{msg[:80]}".encode()
                                ).hexdigest()[:12]
                            )
                            matched_eids = vault.match_entities(
                                f"{from_loc} {msg}"
                            )[:6]
                            vault.upsert_record(
                                record_id=rid,
                                source_kind="tourist_beacon",
                                epistemic_status="recovered_log",
                                canonical_ref=f"Local Scan // {from_loc}",
                                title=from_loc,
                                body_text=msg,
                                license_origin="user_local_journal",
                                source_attribution="Local Commander Journal (ReceiveText)",
                                year_galactic=gyear,
                                date_iso=date_iso,
                                entity_ids=matched_eids,
                            )
                            counts["beacons"] += 1
        except OSError:
            continue

    vault.conn.commit()
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build/update local Narrative Lore Vault SQLite from seed + ED journals."
    )
    parser.add_argument(
        "--db",
        default=str(
            Path(__file__).resolve().parent.parent / "work" / "relic_lore_v1.sqlite"
        ),
    )
    parser.add_argument("--journals", default=str(DEFAULT_JOURNAL_DIR))
    parser.add_argument("--skip-journals", action="store_true")
    parser.add_argument("--skip-seed", action="store_true")
    args = parser.parse_args()

    db_path = Path(args.db)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    vault = NarrativeLoreVault(db_path)
    seeded = {} if args.skip_seed else vault.load_seed_json(SEED_PATH)
    journal_stats = {
        "files": 0,
        "codex": 0,
        "organics": 0,
        "datalinks": 0,
        "beacons": 0,
    }
    if not args.skip_journals:
        journal_stats = ingest_local_journals(vault, Path(args.journals))
    vault.close()
    if seeded:
        print(f"Seeded Track A arcs/entities/records: {seeded}")
    print(f"Local journal extraction: {journal_stats}")
    print(f"Vault saved to: {db_path}")


if __name__ == "__main__":
    main()
