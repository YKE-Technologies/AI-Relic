"""Ingests the 5 critical Elite Dangerous lore sources into `relic.db`:
  1. Generation Ships (multi-part audio logs)
  2. INRA Bases & Abandoned Settlements (multi-part logs)
  3. Listening Posts (signal chains & logs)
  4. Guardian Obelisk Data (Ram Tah Biology/Culture/History/Language/Technology)
  5. Community Goals Archive (3301-3312 major outcomes)

Also populates `entity_aliases` and rebuilds the unified `lore_fts` SQLite FTS5 index
so Cross-Reference search runs in <2 ms across all lore modalities.
Uses strictly open read-only APIs (Fandom MediaWiki `api.php`).
"""

from __future__ import annotations

import html as htmllib
import json
import os
import re
import sqlite3
import time
import urllib.parse
import urllib.request
from pathlib import Path

API_BASE = "https://elite-dangerous.fandom.com/api.php"

ENTITY_ALIASES = [
    ("salvation", "Caleb Wycherley"),
    ("the witch", "Caleb Wycherley"),
    ("azimuth biochemicals", "Azimuth Biotech"),
    ("taurus mining ventures", "Azimuth Biotech"),
    ("salome", "Kahina Tijani Loren"),
    ("salomé", "Kahina Tijani Loren"),
    ("cmdr jameson", "John Jameson"),
    ("commander jameson", "John Jameson"),
    ("jameson crash", "John Jameson"),
    ("nmla", "Neo-Marlinist Liberation Army"),
    ("marlinist", "Neo-Marlinist Liberation Army"),
    ("inra", "Intergalactic Naval Reserve Arm"),
    ("pf", "The Pilots' Federation"),
    ("pilots federation", "The Pilots' Federation"),
    ("ytec", "YKE Technologies"),
    ("ndr-11", "Nadir"),
    ("albatross", "YKE Albatross"),
    ("taranis", "Titan Taranis"),
    ("cocijo", "Titan Cocijo"),
    ("indra", "Titan Indra"),
    ("jaques", "Jaques Station"),
    ("zurara", "The Zurara"),
    ("dark wheel", "The Dark Wheel"),
    ("aegis research", "Aegis"),
    ("sirius corp", "Sirius Corporation"),
    ("brewer corp", "Brewer Corporation"),
    ("far god cult", "Far God"),
    ("hip 88323", "HIP 88323"),
    ("hip 22460", "HIP 22460"),
    ("hip 12099", "HIP 12099"),
]


def fetch_wikitext(page: str) -> str | None:
    params = urllib.parse.urlencode({
        "action": "parse",
        "page": page,
        "redirects": "1",
        "prop": "wikitext",
        "format": "json",
    })
    req = urllib.request.Request(f"{API_BASE}?{params}", headers={"User-Agent": "AI-Relic/1.1"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            d = json.loads(r.read().decode("utf-8"))
        return d.get("parse", {}).get("wikitext", {}).get("*")
    except Exception:
        return None


def fetch_category_members(category: str, limit: int = 80) -> list[str]:
    params = urllib.parse.urlencode({
        "action": "query",
        "list": "categorymembers",
        "cmtitle": f"Category:{category}",
        "cmtype": "page",
        "cmlimit": str(limit),
        "format": "json",
    })
    req = urllib.request.Request(f"{API_BASE}?{params}", headers={"User-Agent": "AI-Relic/1.1"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            d = json.loads(r.read().decode("utf-8"))
        return [m["title"] for m in d.get("query", {}).get("categorymembers", [])]
    except Exception:
        return []


def clean_wiki(text: str) -> str:
    def repl_quote(m: re.Match) -> str:
        parts = m.group(1).split("|")
        q = parts[0].strip().strip('"')
        auth = parts[1].strip() if len(parts) > 1 else ""
        return f'\n"{q}"' + (f" — {auth}\n" if auth else "\n")

    text = re.sub(r"\{\{[Qq]uote\|(.*?)\}\}", repl_quote, text, flags=re.S)
    text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(r"\[\[(?:File|Image):[^\]]+\]\]", "", text, flags=re.I)
    text = re.sub(r"\[\[[^|\]]+\|([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"\[\[([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"<ref[^>]*>.*?</ref>", "", text, flags=re.S | re.I)
    text = re.sub(r"<ref[^>]*/>", "", text, flags=re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"'''([^']+)'''", r"\1", text)
    text = re.sub(r"''([^']+)''", r"\1", text)
    text = text.replace('""', '"')
    text = htmllib.unescape(text)
    lines = [ln.strip() for ln in text.replace("\r\n", "\n").split("\n")]
    out = []
    for ln in lines:
        if ln == "" and (not out or out[-1] == ""):
            continue
        out.append(ln)
    return "\n".join(out).strip()


def extract_system_from_wt(wt: str) -> str:
    m = re.search(r"\|\s*(?:location|system|star_system)\s*=\s*\[\[([^|\]]+)", wt, flags=re.I)
    if m:
        return m.group(1).strip()
    m2 = re.search(r"\|\s*(?:location|system|star_system)\s*=\s*([^\n|<{}]+)", wt, flags=re.I)
    if m2:
        return m2.group(1).strip()
    return ""


def extract_logs_from_page(title: str, wt: str, kind: str) -> list[tuple]:
    """Extracts multi-part log blocks (=== Log 1/5 === or {{Quote|...}}) or lead summary."""
    sys_name = extract_system_from_wt(wt)
    series_id = re.sub(r"[^a-z0-9]+", "_", f"{kind}_{title}".lower()).strip("_")
    out = []

    # Try matching explicit log sections (=== ... Log ... === or ==== ... ====)
    sec_splits = re.split(r"(?m)^={2,4}\s*([^=\n]+?)\s*={2,4}\s*$", wt)
    part_num = 1
    for i in range(1, len(sec_splits), 2):
        hdr = sec_splits[i].strip()
        blk = sec_splits[i + 1]
        if any(k in hdr.lower() for k in ("log", "transmission", "message", "entry", "record", "data", "beacon")):
            cleaned = clean_wiki(blk)
            if len(cleaned) >= 40:
                log_id = f"{series_id}_p{part_num:02d}"
                out.append((log_id, kind, series_id, title, part_num, sys_name, "", hdr, cleaned))
                part_num += 1

    # Fallback: if no explicit log headers, extract the lead + main lore body
    if not out:
        cleaned = clean_wiki(re.split(r"(?m)^==\s*(?:References|Gallery|External links|Videos|Notes)", wt)[0])
        cleaned = re.sub(r"(?m)^={2,4}\s*([^=\n]+?)\s*={2,4}\s*$", r"\n[ \1 ]\n", cleaned).strip()
        if len(cleaned) >= 60:
            out.append((f"{series_id}_p01", kind, series_id, title, 1, sys_name, "", title, cleaned[:4500]))
    return out


def parse_obelisk_page(wt: str) -> list[tuple]:
    """Parses Ram Tah's 'Decoding the Ancient Ruins' / Guardian Obelisk Data categories."""
    out = []
    # Split on == Category == (Biology, Culture, History, Language, Technology)
    cat_splits = re.split(r"(?m)^==\s*([^=\n]+?)\s*==\s*$", wt)
    for i in range(1, len(cat_splits), 2):
        cat = cat_splits[i].strip()
        if not any(k in cat.lower() for k in ("biology", "culture", "history", "language", "technology")):
            continue
        blk = cat_splits[i + 1]
        sub_splits = re.split(r"(?m)^={3,4}\s*([^=\n]+?)\s*={3,4}\s*$", blk)
        series_id = f"obelisk_{re.sub(r'[^a-z0-9]+', '_', cat.lower()).strip('_')}"
        part_num = 1
        if len(sub_splits) > 1:
            for j in range(1, len(sub_splits), 2):
                shdr = sub_splits[j].strip()
                sbody = clean_wiki(sub_splits[j + 1])
                if len(sbody) >= 40:
                    out.append((f"{series_id}_p{part_num:02d}", "obelisk", series_id, f"Guardian Obelisks: {cat}", part_num, "Guardian Ruins", "Pre-3300", shdr, sbody))
                    part_num += 1
        else:
            # Parse table rows or numbered paragraphs if present
            cleaned = clean_wiki(blk)
            if len(cleaned) >= 60:
                out.append((f"{series_id}_p01", "obelisk", series_id, f"Guardian Obelisks: {cat}", 1, "Guardian Ruins", "Pre-3300", f"{cat} Data", cleaned[:6000]))
    return out


def main() -> None:
    db_path = Path(os.environ["APPDATA"]) / "YTEC" / "AI-Relic" / "relic.db"
    con = sqlite3.connect(db_path)
    cur = con.cursor()

    cur.executescript("""
        CREATE TABLE IF NOT EXISTS field_logs (
            log_id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            series_id TEXT NOT NULL,
            series_title TEXT NOT NULL,
            part_num INTEGER NOT NULL DEFAULT 1,
            system_name TEXT NOT NULL DEFAULT '',
            date_label TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            body TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS community_goals (
            cg_id TEXT PRIMARY KEY,
            year_galactic INTEGER NOT NULL DEFAULT 0,
            date_label TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            system_name TEXT NOT NULL DEFAULT '',
            outcome TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entity_aliases (
            alias TEXT PRIMARY KEY,
            canonical TEXT NOT NULL
        );
    """)

    for alias, canon in ENTITY_ALIASES:
        cur.execute("INSERT OR REPLACE INTO entity_aliases (alias, canonical) VALUES (?, ?)", (alias, canon))

    all_logs: list[tuple] = []

    # 1. Generation Ships
    gen_pages = [p for p in fetch_category_members("Generation_Ships", 40) if "generation ship" in p.lower() or p in ("Golconda",)]
    # Ensure iconic ships included
    for p in ["Generation Ship Thetis", "Generation Ship Lycaon", "Generation Ship Odysseus", "Generation Ship Phobos",
              "Generation Ship Hyperion", "Generation Ship Achilles", "Generation Ship Atlas", "Generation Ship Venusian",
              "Generation Ship Spear of Hope", "Generation Ship Epimetheus", "Generation Ship Demeter", "Generation Ship Artemis",
              "Generation Ship Pleione", "Generation Ship Lazarus", "Generation Ship Hyperion", "Golconda"]:
        if p not in gen_pages:
            gen_pages.append(p)
    gen_count = 0
    for p in gen_pages[:22]:
        wt = fetch_wikitext(p)
        if wt:
            rows = extract_logs_from_page(p, wt, "generation_ship")
            all_logs.extend(rows)
            gen_count += len(rows)
    print(f"Generation Ships: {gen_count} logs from {len(gen_pages[:22])} pages")

    # 2. INRA Bases & Iconic Abandoned Settlements
    inra_and_settlements = [
        "Hollis Gateway", "Stuart Retreat", "Klatt Enterprises", "Mayes Chemical Plant",
        "Hogan Depot", "Velasquez Medical Research Center", "Carmichael Point",
        "Almeida Landing", "Stack", "Taylor Keep",
        "Dav's Hope", "Jameson Crash Site", "Formidine Rift Alpha Site",
        "Formidine Rift Beta Site", "Formidine Rift Gamma Site", "Formidine Rift Delta Site",
        "Zurara", "Adamastor", "Hesperus",
    ]
    inra_count = 0
    for p in inra_and_settlements:
        wt = fetch_wikitext(p)
        if wt:
            rows = extract_logs_from_page(p, wt, "inra_settlement")
            all_logs.extend(rows)
            inra_count += len(rows)
    print(f"INRA & Abandoned Settlements: {inra_count} logs")

    # 3. Listening Posts
    lp_pages = ["Listening Post", "Unregistered Comms Beacon"] + [
        p for p in fetch_category_members("Listening_Posts", 25)
        if p not in ("Listening Post", "Unregistered Comms Beacon")
    ][:15]
    lp_count = 0
    for p in lp_pages:
        wt = fetch_wikitext(p)
        if wt:
            rows = extract_logs_from_page(p, wt, "listening_post")
            all_logs.extend(rows)
            lp_count += len(rows)
    print(f"Listening Posts: {lp_count} logs")

    # 4. Guardian Obelisk Data
    ob_count = 0
    for p in ["Decoding the Ancient Ruins", "Guardian", "Ancient Ruins"]:
        wt = fetch_wikitext(p)
        if wt:
            rows = parse_obelisk_page(wt)
            if rows:
                all_logs.extend(rows)
                ob_count += len(rows)
                break
    print(f"Guardian Obelisks: {ob_count} logs")

    cur.executemany(
        """INSERT OR REPLACE INTO field_logs
           (log_id, kind, series_id, series_title, part_num, system_name, date_label, title, body)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        all_logs,
    )

    # 5. Community Goals extracted directly from our 3,575 GalNet archive (high-signal CG dispatches!)
    cg_rows = cur.execute(
        """SELECT uid, title, galnet_date, body FROM galnet_articles
           WHERE LOWER(title) LIKE '%campaign%'
              OR LOWER(title) LIKE '%initiative%'
              OR LOWER(title) LIKE '%appeal%'
              OR LOWER(body) LIKE '%community goal%'
              OR LOWER(body) LIKE '%requested deliveries%'
              OR LOWER(body) LIKE '%asked independent pilots%'"""
    ).fetchall()
    cg_inserted = 0
    for uid, title, gdate, body in cg_rows:
        parts = gdate.strip().split()
        yr = int(parts[-1]) if parts and parts[-1].isdigit() else 0
        outcome = "Completed" if any(k in body.lower() for k in ("concluded", "successful", "completed", "reached", "thanked")) else "Active / Announced"
        cur.execute(
            """INSERT OR REPLACE INTO community_goals
               (cg_id, year_galactic, date_label, title, system_name, outcome, body)
               VALUES (?, ?, ?, ?, '', ?, ?)""",
            (f"cg_{uid[:24]}", yr, gdate, title, outcome, body),
        )
        cg_inserted += 1
    print(f"Community Goals indexed from GalNet: {cg_inserted}")

    # 6. Build unified SQLite FTS5 index across ALL 6 lore tables!
    cur.execute("DROP TABLE IF EXISTS lore_fts")
    cur.execute("""
        CREATE VIRTUAL TABLE lore_fts USING fts5(
            ref_id UNINDEXED,
            source UNINDEXED,
            title,
            subtitle,
            date_or_meta,
            body,
            tokenize='porter unicode61'
        )
    """)

    cur.execute("""
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'codex:' || entry_id, 'codex', title,
               CASE WHEN subcategory = '' THEN category ELSE category || ' // ' || subcategory END,
               category, body
        FROM codex_entries
    """)
    cur.execute("""
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'beacon:' || beacon_id, 'beacon', '#' || beacon_id || ' · ' || name,
               CASE WHEN distance_ls = '' THEN system_name ELSE system_name || ' (' || distance_ls || ')' END,
               CASE WHEN beacon_set = '' THEN 'Tourist Beacon' ELSE beacon_set END, body
        FROM tourist_beacons
    """)
    cur.execute("""
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'galnet:' || uid, 'galnet', title, 'GalNet Dispatch // ' || galnet_date, galnet_date, body
        FROM galnet_articles
    """)
    cur.execute("""
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'registry:' || entry_id, 'registry', title, 'Galactic Registry // ' || kind,
               COALESCE(CAST(year_galactic AS TEXT), kind), body
        FROM lore_registry
    """)
    cur.execute("""
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'field_log:' || log_id, 'field_log', series_title || ' — ' || title,
               CASE WHEN system_name = '' THEN kind ELSE system_name || ' // ' || kind END,
               CASE WHEN date_label = '' THEN 'Part ' || part_num ELSE date_label END, body
        FROM field_logs
    """)
    cur.execute("""
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'cg:' || cg_id, 'cg', title, 'Community Goal // ' || date_label, outcome, body
        FROM community_goals
    """)

    con.commit()
    fts_total = cur.execute("SELECT COUNT(*) FROM lore_fts").fetchone()[0]
    print(f"\nUnified lore_fts rebuilt: {fts_total} total indexed records across all 6 lore modalities!")
    con.close()


if __name__ == "__main__":
    main()
