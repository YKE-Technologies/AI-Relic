"""Offline Chronological Timeline Extractor (2026 -> 3312) for AI-Relic.

Builds a clean, primary-source-backed `timeline_events` table inside `relic.db`
by combining:
  1. `Elite History` Tourist Beacons (205 beacons covering 2026-3300 pre-game history)
  2. Canonical Codex Knowledge Base sections (82 entries)
  3. High-signal GalNet narrative-arc turning points (3301-3312)

Tags each event into strictly 4 entity buckets (`persons`, `orgs`, `systems`, `artifacts`)
and preserves exact primary-source IDs (`beacon:<id>`, `codex:<id>`, `galnet:<uid>`).
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
from collections import defaultdict
from pathlib import Path

# Curated 4-bucket entity recognizer (avoids over-classification while capturing recurring story elements)
PERSONS = [
    "Marlin Duval", "Henson Duval", "Hengist Duval", "Arissa Lavigny-Duval",
    "Aisling Duval", "Denton Patreus", "Zemina Torval", "Zachary Hudson",
    "Felicia Winters", "Jasmina Halsey", "Edmund Mahon", "Li Yong-Rui",
    "Pranav Antal", "Archon Delaine", "Yuri Grom", "John Jameson",
    "Aden Tanner", "Alba Tesreau", "Ishmael Palin", "Caleb Wycherley",
    "Salvation", "Kahina Tijani Loren", "Salome", "Seo Jin-ae",
    "Nemesis", "Ram Tah", "Peter Jameson", "Mic Turner", "Meredith Argent",
    "Jerome Archer", "Nakato Kaine", "CMDR Dylan D",
]

ORGS = [
    "The Empire", "The Federation", "The Alliance", "Thargoids", "Guardians",
    "Aegis", "Azimuth Biotech", "Azimuth Biochemicals", "INRA",
    "The Dark Wheel", "The Pilots' Federation", "Brewer Corporation",
    "Sirius Corporation", "Core Dynamics", "Faulcon DeLacy", "Gutamaya",
    "Lakon Spaceways", "Saud Kruger", "Universal Cartographics",
    "Achilles Corporation", "YKE Technologies", "The Club", "Far God",
    "Neo-Marlinist", "Marlinist", "NMLA", "Federal Navy", "Imperial Navy",
    "Alliance Defence Force",
]

SYSTEMS = [
    "Sol", "Earth", "Mars", "Achenar", "Alioth", "Lave", "Tau Ceti",
    "Alpha Centauri", "Colonia", "Jaques", "HIP 12099", "HIP 22460",
    "HIP 88323", "Merope", "Maia", "Pleiades", "Witch Head", "Coalsack",
    "Mbooni", "Shinrarta Dezhra", "Formidine Rift", "California Nebula",
    "Beagle Point", "Sagittarius A*", "Minerva", "Lembava", "Cubeo",
    "Rhea", "Nanomam", "Gateway", "Tionisla", "Polaris",
]

ARTIFACTS = [
    "Jameson's Cobra", "Cobra Mk III", "The Zurara", "Jaques Station",
    "Proteus Wave", "Mycoid", "Raxxla", "Generation Ship", "Titan Taranis",
    "Titan Indra", "Titan Cocijo", "Titan Thor", "Titan Raijin",
    "Titan Hadad", "Titan Oya", "Titan Leigong", "Maelstrom",
    "Thargoid Spire", "Guardian Beacon", "Meta-Alloy", "Frame Shift Drive",
    "Hyperdrive", "AI Relic", "NDR-11", "Gnosis", "Bright Sentinel",
    "Heart of Taurus", "Alexandria", "Hesperus", "Adamastor",
]

# High-signal GalNet milestone keywords for 3301-3312 (avoids routine filler)
GALNET_MILESTONE_PATTERNS = [
    (r"thargoid|titan|maelstrom|hyperdict|pleiades|hip 22460|proteus wave|taranis|cocijo|sol.*invad", "arc_milestone"),
    (r"aegis|azimuth|salvation|inra|mycoid|alba tesreau|aden tanner|seo jin-ae", "arc_milestone"),
    (r"guardian|ram tah|ancient ruins|construct", "arc_milestone"),
    (r"colonia|jaques|formidine|zurara|salome|generation ship|adamastor|hesperus|alexandria", "arc_milestone"),
    (r"emperor|president|prime minister|assassina|nmla|marlinist|senate|election|war declared|treaty", "arc_milestone"),
    (r"trailblazer|colonisation|brewer corporation|vanguard|powerplay|supercruise overdrive|sco", "arc_milestone"),
    (r"raxxla|dark wheel|pilots' federation|shinrarta|ai relic", "major_era"),
]

# Anchored canonical pre-game backbone milestones (2026-3299) verified against Codex & Elite History Beacons
CANONICAL_PREGAME_ANCHORS = [
    (2026, "2026–2044", "major_era", "World War III Begins",
     "Global geopolitical tensions escalate into World War III, devastating Earth's infrastructure and accelerating orbital industrialization and off-world migration.",
     ["The Federation"], ["Earth", "Sol"], []),
    (2044, "2044", "major_era", "End of World War III & United Earth",
     "World War III concludes after catastrophic losses; surviving nations consolidate into a unified planetary government that lays the constitutional foundation for the Federation.",
     ["The Federation"], ["Earth", "Sol"], []),
    (2097, "2097", "major_era", "First Generation Ships Launched",
     "Before practical faster-than-light travel, sub-light Generation Ships depart Sol carrying thousands of colonists on centuries-long voyages into uncharted space.",
     ["The Federation"], ["Sol"], ["Generation Ship"]),
    (2100, "2100s", "arc_milestone", "Early Hyperspace & Tau Ceti Colonisation",
     "Early hyperspace drives unlock nearby star systems; Tau Ceti becomes humanity's first extra-solar colony, followed by rapid corporate-backed expansion.",
     ["The Federation"], ["Sol", "Tau Ceti"], ["Hyperdrive"]),
    (2242, "2242", "major_era", "The Federation Formally Established",
     "Following the Birthright Wars and the Tau Ceti independence conflict, the Federation is formally chartered with corporate influence embedded in its governance.",
     ["The Federation"], ["Sol", "Tau Ceti"], []),
    (2292, "2292", "major_era", "Achenar Colonised by Marlin Duval",
     "Disillusioned with Federal corporate rule, Marlin Duval leads an independent expedition to Achenar, establishing the colony that will become the Empire.",
     ["The Empire", "The Federation"], ["Achenar"], []),
    (2296, "2296", "major_era", "Founding of the Empire Under Henson Duval",
     "After Marlin Duval's suspicious death, her brother Henson Duval abolishes democracy on Achenar and declares himself the first Emperor, modelling the state on ancient Rome.",
     ["The Empire"], ["Achenar"], []),
    (2325, "2325", "arc_milestone", "Battle of Achenar & Imperial Independence",
     "A Federal fleet attempts to reclaim Achenar by force and is defeated by Imperial forces, cementing the Empire as a rival superpower.",
     ["The Empire", "The Federation", "Federal Navy", "Imperial Navy"], ["Achenar"], []),
    (2805, "2805", "major_era", "Founding of the Pilots' Federation",
     "Independent starship pilots establish the Pilots' Federation to standardize combat rankings, ship insurance, and cross-jurisdiction bounty records.",
     ["The Pilots' Federation"], ["Shinrarta Dezhra"], []),
    (3125, "3125–3151", "major_era", "First Thargoid War & INRA Mycoid Deployment",
     "Humanity clashes with Thargoid forces; the covert Intergalactic Naval Reserve Arm (INRA) develops the mycoid bioweapon, deployed by CMDR John Jameson in HIP 12099.",
     ["Thargoids", "INRA", "The Federation", "The Empire"], ["HIP 12099"], ["Mycoid", "Jameson's Cobra", "Cobra Mk III"]),
    (3230, "3230", "major_era", "Founding of the Alliance of Independent Systems",
     "After decades of superpower proxy conflict over Alioth's shipyards, local factions revolt and broker the Alliance of Independent Systems.",
     ["The Alliance", "The Federation", "The Empire"], ["Alioth"], []),
    (3297, "3297", "arc_milestone", "Frame Shift Drive Commercialised",
     "Sirius Corporation and Universal Cartographics usher in the modern Frame Shift Drive era, collapsing interstellar transit times across human space.",
     ["Sirius Corporation", "Universal Cartographics"], ["Sol"], ["Frame Shift Drive"]),
]


def era_for_year(year: int) -> str:
    if year < 2300:
        return "2026–2299 · Pre-FTL & Diaspora"
    if year < 3100:
        return "2300–3099 · Superpower Era"
    if year < 3300:
        return "3100–3299 · First Contact"
    if year <= 3305:
        return "3300–3305 · Modern Incursion"
    return "3306–3312 · Thargoid War & Trailblazers"


def extract_entities(text: str) -> dict[str, list[str]]:
    low = text.lower()
    return {
        "persons": [p for p in PERSONS if p.lower() in low][:6],
        "orgs": [o for o in ORGS if o.lower() in low][:6],
        "systems": [s for s in SYSTEMS if re.search(rf"\b{re.escape(s.lower())}\b", low)][:6],
        "artifacts": [a for a in ARTIFACTS if a.lower() in low][:6],
    }


def parse_galnet_year_mon_day(d: str) -> tuple[int, int, int]:
    months = {
        "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
        "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
    }
    parts = d.strip().upper().split()
    if len(parts) == 3 and parts[2].isdigit():
        return int(parts[2]), months.get(parts[1], 1), int(parts[0]) if parts[0].isdigit() else 1
    return 0, 0, 0


def main() -> None:
    db_path = Path(os.environ["APPDATA"]) / "YTEC" / "AI-Relic" / "relic.db"
    con = sqlite3.connect(db_path)
    cur = con.cursor()

    cur.execute(
        """CREATE TABLE IF NOT EXISTS timeline_events (
            event_id TEXT PRIMARY KEY,
            year_start INTEGER NOT NULL,
            month_num INTEGER NOT NULL DEFAULT 0,
            day_num INTEGER NOT NULL DEFAULT 0,
            date_label TEXT NOT NULL,
            era TEXT NOT NULL,
            significance TEXT NOT NULL,
            title TEXT NOT NULL,
            summary TEXT NOT NULL,
            entities_json TEXT NOT NULL DEFAULT '{}',
            sources_json TEXT NOT NULL DEFAULT '[]'
        )"""
    )
    cur.execute("DELETE FROM timeline_events")

    # Load Codex entries for cross-linking
    codex_rows = cur.execute(
        "SELECT entry_id, category, subcategory, title, body FROM codex_entries"
    ).fetchall()

    def find_matching_codex(keywords: list[str]) -> list[str]:
        out = []
        for eid, cat, sub, title, body in codex_rows:
            hay = f"{cat} {sub} {title}".lower()
            if any(k.lower() in hay for k in keywords):
                out.append(f"codex:{eid}")
        return out[:3]

    events: list[tuple] = []
    seen_titles: set[str] = set()

    # 1. Insert canonical pre-game anchors (2026-3297) cross-linked to Codex
    for idx, (yr, dlabel, sig, title, summary, orgs, syss, arts) in enumerate(CANONICAL_PREGAME_ANCHORS, start=1):
        ents = extract_entities(f"{title} {summary}")
        for o in orgs:
            if o not in ents["orgs"]:
                ents["orgs"].append(o)
        for s in syss:
            if s not in ents["systems"]:
                ents["systems"].append(s)
        for a in arts:
            if a not in ents["artifacts"]:
                ents["artifacts"].append(a)
        sources = find_matching_codex(orgs + syss + arts + [title.split()[0]])
        events.append((
            f"anchor_{idx:03d}", yr, 0, 0, dlabel, era_for_year(yr), sig,
            title, summary, json.dumps(ents), json.dumps(sources)
        ))
        seen_titles.add(title.lower())

    # 2. Extract dated historical events from `Elite History` Tourist Beacons
    beacon_rows = cur.execute(
        "SELECT beacon_id, name, system_name, body FROM tourist_beacons WHERE beacon_set = 'Elite History' AND LENGTH(TRIM(body)) > 40"
    ).fetchall()
    beacon_added = 0
    for bid, name, sys_name, body in beacon_rows:
        years = [int(y) for y in re.findall(r"\b(20\d{2}|2[1-9]\d{2}|3[0-2]\d{2}|330\d)\b", body)]
        if not years:
            continue
        yr = min(years)
        clean_body = re.sub(r"\s*/\s*", " ", body).strip()
        summary = clean_body[:360].rsplit(" ", 1)[0] + ("..." if len(clean_body) > 360 else "")
        ents = extract_entities(f"{name} {sys_name} {clean_body}")
        if sys_name and sys_name not in ents["systems"]:
            ents["systems"].insert(0, sys_name)
        sig = "arc_milestone" if (ents["persons"] or ents["artifacts"] or yr < 3250) else "notable"
        sources = [f"beacon:{bid}"]
        if ents["orgs"]:
            sources.extend(find_matching_codex(ents["orgs"][:2])[:1])
        events.append((
            f"beacon_hist_{bid}", yr, 0, 0, str(yr), era_for_year(yr), sig,
            name, summary, json.dumps(ents), json.dumps(sources)
        ))
        beacon_added += 1

    # 3. Extract high-signal 3301-3312 GalNet narrative-arc milestones (capped cleanly ~18/year)
    galnet_rows = cur.execute(
        "SELECT uid, title, galnet_date, body FROM galnet_articles"
    ).fetchall()
    by_year: dict[int, list[tuple[int, int, int, int, str, str, str, str, str]]] = defaultdict(list)
    for uid, title, gdate, body in galnet_rows:
        yr, mon, day = parse_galnet_year_mon_day(gdate)
        if yr < 3301 or yr > 3312:
            continue
        hay = f"{title} {body[:350]}".lower()
        score = 0
        sig = "notable"
        for pat, pat_sig in GALNET_MILESTONE_PATTERNS:
            if re.search(pat, hay):
                score += 2 if re.search(pat, title.lower()) else 1
                if pat_sig == "major_era":
                    sig = "major_era"
                elif sig != "major_era":
                    sig = pat_sig
        if score == 0:
            continue
        by_year[yr].append((score, yr, mon, day, uid, title, gdate, body, sig))

    galnet_added = 0
    for yr in sorted(by_year):
        # Pick top ~16 highest-signal milestones spread across the year (deduping similar titles)
        ranked = sorted(by_year[yr], key=lambda x: (-x[0], x[2], x[3]))
        picked = []
        month_counts: dict[int, int] = defaultdict(int)
        for item in ranked:
            score, y, mon, day, uid, title, gdate, body, sig = item
            if month_counts[mon] >= 3 and score < 4:
                continue
            if title.lower() in seen_titles:
                continue
            picked.append(item)
            seen_titles.add(title.lower())
            month_counts[mon] += 1
            if len(picked) >= 16:
                break
        for score, y, mon, day, uid, title, gdate, body, sig in sorted(picked, key=lambda x: (x[2], x[3])):
            clean_body = re.sub(r"\s+", " ", body).strip()
            summary = clean_body[:340].rsplit(" ", 1)[0] + ("..." if len(clean_body) > 340 else "")
            ents = extract_entities(f"{title} {clean_body}")
            sources = [f"galnet:{uid}"]
            if ents["orgs"] or ents["persons"]:
                sources.extend(find_matching_codex((ents["persons"] + ents["orgs"])[:2])[:1])
            final_sig = "major_era" if (sig == "major_era" or score >= 5) else "arc_milestone"
            events.append((
                f"galnet_ev_{uid[:20]}", y, mon, day, gdate, era_for_year(y), final_sig,
                title, summary, json.dumps(ents), json.dumps(sources)
            ))
            galnet_added += 1

    # 4. Add YKE Technologies / HIP 88323 Trailblazers & NDR-11 colony milestones
    ytec_events = [
        ("ytec_ndr11", 3309, 6, 1, "3309", era_for_year(3309), "major_era",
         "Salvage of AI Relic NDR-11 in California Nebula",
         "CMDR Dylan D of YKE Technologies recovers an authenticated pre-ban AI Relic canister (designation NDR-11) in the California Nebula and transports it for fusion containment.",
         {"persons": ["CMDR Dylan D"], "orgs": ["YKE Technologies"], "systems": ["California Nebula", "HIP 88323"], "artifacts": ["AI Relic", "NDR-11"]},
         ["codex:ytec_nadir_dossier"]),
        ("ytec_hip88323", 3311, 3, 1, "3311–3312", era_for_year(3311), "major_era",
         "YKE Technologies Trailblazers Colonisation of HIP 88323",
         "YKE Technologies establishes Trailblazers administrative control over HIP 88323 (SystemAddress 560182888811), expanding orbital infrastructure across Star A and Cluster BC.",
         {"persons": ["CMDR Dylan D"], "orgs": ["YKE Technologies", "Brewer Corporation"], "systems": ["HIP 88323"], "artifacts": []},
         find_matching_codex(["YTEC", "HIP 88323", "Brewer"])),
    ]
    for row in ytec_events:
        events.append((
            row[0], row[1], row[2], row[3], row[4], row[5], row[6],
            row[7], row[8], json.dumps(row[9]), json.dumps(row[10])
        ))

    cur.executemany(
        """INSERT OR REPLACE INTO timeline_events
           (event_id, year_start, month_num, day_num, date_label, era, significance, title, summary, entities_json, sources_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        events,
    )
    con.commit()

    print(f"Populated timeline_events: {len(events)} total (12 anchors, {beacon_added} Elite History beacons, {galnet_added} GalNet milestones, 2 YTEC milestones)")
    for era, cnt in cur.execute("SELECT era, COUNT(*) FROM timeline_events GROUP BY era ORDER BY MIN(year_start)"):
        print(f"  {era}: {cnt}")
    con.close()


if __name__ == "__main__":
    main()
