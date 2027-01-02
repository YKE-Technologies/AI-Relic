"""
Plan 102 M102.3 — Enrich `src-tauri/resources/lore_seed.sqlite` from the
already-ingested CC BY-SA 3.0 Wiki archive:
  1. Adds verbatim Project Seraph logs (Fort Asch, Oaken Point), all 16
     Generation Ship survey/log dossiers, Zurara (Formidine Rift), and
     John Jameson (HIP 12099) into `field_logs`.
  2. Adds 5 modern key figures (Jerome Archer, Nakato Kaine, Salvation /
     Caleb Wycherley, Seo Jin-ae, Zachary Rackham) into `codex_entries`
     under `Individuals`.
  3. Backfills `community_goals.system_name` by parsing real system names
     from each CG's title and body text.
  4. Rebuilds `lore_fts` cleanly.
"""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_DB = REPO_ROOT / "src-tauri" / "resources" / "lore_seed.sqlite"


def clean_lead_bullet(text: str) -> str:
    text = re.sub(r"^\s*-\s*\*([^*]+)\*\*", r"\1", text.strip())
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    return text.strip()


def extract_table_logs(body: str) -> list[tuple[int, str, str]]:
    """Parses markdown tables of the form `| 1/5 | FORT ASCH, LOG 1/5 ... |`."""
    out: list[tuple[int, str, str]] = []
    for line in body.splitlines():
        if not line.strip().startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 2:
            continue
        m = re.match(r"^(\d+)\s*/\s*\d+$", cells[0])
        if not m:
            continue
        part_num = int(m.group(1))
        text = clean_lead_bullet(cells[1])
        if len(text) < 20:
            continue
        out.append((part_num, f"Log {cells[0]}", text))
    return out


def extract_generation_ships(body: str) -> list[tuple[str, str, str, str]]:
    """Returns (slug_id, vessel_name, system_name, summary_body) for all 16 Generation Ships."""
    sys_by_name: dict[str, str] = {}
    loc_idx = body.find("### Locations")
    sum_idx = body.find("### Log Summaries")
    if loc_idx != -1 and sum_idx != -1:
        for line in body[loc_idx:sum_idx].splitlines():
            if not line.strip().startswith("|"):
                continue
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cells) >= 2 and cells[0] != "Vessel" and not cells[0].startswith("---"):
                sys_by_name[cells[0].lower()] = cells[1]

    if sum_idx == -1:
        return []
    end_idx = body.find("## Speculation", sum_idx)
    section = body[sum_idx : end_idx if end_idx != -1 else len(body)]

    chunks = re.split(r"(?m)^####\s+", section)
    results: list[tuple[str, str, str, str]] = []
    for chunk in chunks[1:]:
        lines = chunk.splitlines()
        if not lines:
            continue
        vessel = lines[0].strip()
        text = clean_lead_bullet("\n".join(lines[1:]).strip())
        if len(text) < 60:
            continue
        sys_name = sys_by_name.get(vessel.lower(), "")
        slug = re.sub(r"[^a-z0-9]+", "_", vessel.lower()).strip("_")
        results.append((slug, vessel, sys_name, text))
    return results


CG_STOP_WORDS = {
    "the", "a", "an", "core", "alliance", "federation", "empire", "imperial",
    "federal", "independent", "thargoid", "guardian", "bubble", "nebula",
    "region", "sector", "galactic", "local", "nearby", "surrounding", "target",
    "controlled", "allied", "conflict", "war", "star", "home", "capital",
    "neighbouring", "neighboring", "inhabited", "human", "occupied", "solar",
    "border", "outer", "inner", "various", "multiple", "several", "any",
    "its", "their", "this", "that", "these", "those", "our", "your", "new",
    "old", "main", "primary", "secondary", "targeted", "specified", "selected",
    "colonised", "colonized", "populated", "contested", "frontline", "expansion",
    "delivery", "mining", "trade", "combat", "bounty", "rescue", "relief",
    "defence", "defense", "campaign", "initiative", "effort", "operation",
    "pilots", "federation", "aegis", "azimuth", "sirius", "brewer", "salvation",
}

CATALOG_SYS_RE = re.compile(
    r"\b((?:HIP|HR|HD|LHS|LTT|LP|BD|CD|CPD|Gliese|Wolf|Ross|Lalande|Luyten|Groombridge|Kruger|Lacaille|Tau|Epsilon|Alpha|Beta|Gamma|Delta|Mu|Nu|Xi|Omicron|Pi|Rho|Sigma|Phi|Chi|Psi|Omega)\s+[A-Za-z0-9][A-Za-z0-9\-']{1,20}(?:\s+[A-Za-z0-9\-]{1,12})?)\b"
)

SECTOR_SYS_RE = re.compile(
    r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\s+[A-Z]{2}-[A-Z]\s+[a-z]\d+(?:-\d+)?)\b"
)

NAMED_SYS_RE = re.compile(
    r"\b(?:in|to|at|from|near|around|for)\s+(?:the\s+)?([A-Z][A-Za-z0-9'\-]*(?:\s+[A-Z0-9][A-Za-z0-9'\-]*){0,3})\s+system\b"
)

TITLE_IN_RE = re.compile(
    r"\b(?:in|at|for|to|of)\s+([A-Z][A-Za-z0-9'\-]*(?:\s+[A-Z0-9][A-Za-z0-9'\-]*){0,2})$"
)


def parse_cg_system_name(title: str, body: str) -> str:
    combined = f"{title}\n{body}"

    # 1. Explicit "in/to the <Name> system"
    for m in NAMED_SYS_RE.finditer(combined):
        cand = m.group(1).strip()
        words = [w.lower() for w in cand.split()]
        if words and all(w not in CG_STOP_WORDS for w in words) and len(cand) >= 3:
            return cand

    # 2. Procedural sector code (e.g. "Pleiades Sector IR-W d1-55")
    m = SECTOR_SYS_RE.search(combined)
    if m:
        return m.group(1).strip()

    # 3. Catalog designation (e.g. "HIP 87621", "LHS 3447", "HR 1185")
    m = CATALOG_SYS_RE.search(combined)
    if m:
        cand = re.sub(r"\s+(?:system|sector|starport|station|megaship)$", "", m.group(1).strip(), flags=re.I)
        return cand

    # 4. Title ending with "Begins in Kokoller"
    m = TITLE_IN_RE.search(title.strip())
    if m:
        cand = m.group(1).strip()
        words = [w.lower() for w in cand.split()]
        if words and all(w not in CG_STOP_WORDS for w in words) and len(cand) >= 3:
            return cand

    return ""


def enrich() -> None:
    conn = sqlite3.connect(SEED_DB)
    cur = conn.cursor()

    def wiki_body(slug: str) -> tuple[str, str] | None:
        row = cur.execute(
            "SELECT title, body, source_url FROM wiki_articles WHERE slug = ?",
            (slug,),
        ).fetchone()
        if not row:
            return None
        return row[0], row[1]

    # ------------------------------------------------------------------
    # 1. Enrich field_logs
    # ------------------------------------------------------------------
    inserted_logs = 0

    # 1a. Project Seraph sites: Fort Asch (HIP 22460) & Oaken Point (HIP 26176)
    for slug, series_id, series_title, sys_name, date_lbl in [
        ("fort_asch", "azimuth_fort_asch", "Fort Asch (Project Seraph)", "HIP 22460", "26 AUG 3307"),
        ("oaken_point", "azimuth_oaken_point", "Oaken Point (Project Seraph)", "HIP 26176", "26 AUG 3307"),
    ]:
        wb = wiki_body(slug)
        if not wb:
            continue
        for part_num, log_title, log_text in extract_table_logs(wb[1]):
            log_id = f"{series_id}_{part_num}"
            body_with_attr = f"{log_text}\n\n[Source: Elite Dangerous Wiki ({wb[0]}), CC BY-SA 3.0]"
            cur.execute(
                """INSERT OR REPLACE INTO field_logs
                   (log_id, kind, series_id, series_title, part_num, system_name, date_label, title, body)
                   VALUES (?, 'azimuth_site', ?, ?, ?, ?, ?, ?, ?)""",
                (log_id, series_id, series_title, part_num, sys_name, date_lbl, log_title, body_with_attr),
            )
            inserted_logs += 1

    # 1b. All 16 Generation Ships
    gs_wb = wiki_body("generation_ship")
    if gs_wb:
        for idx, (slug, vessel, sys_name, text) in enumerate(extract_generation_ships(gs_wb[1]), start=1):
            log_id = f"gen_ship_{slug}"
            body_with_attr = f"{text}\n\n[Source: Elite Dangerous Wiki (Generation Ship), CC BY-SA 3.0]"
            cur.execute(
                """INSERT OR REPLACE INTO field_logs
                   (log_id, kind, series_id, series_title, part_num, system_name, date_label, title, body)
                   VALUES (?, 'generation_ship', ?, ?, ?, ?, '3303-3305', ?, ?)""",
                (log_id, f"gen_ship_{slug}", vessel, 1, sys_name, f"Recovered Flight & Crew Dossier", body_with_attr),
            )
            inserted_logs += 1

    # 1c. Zurara (Formidine Rift) & John Jameson Crash Site (HIP 12099)
    for slug, kind, series_id, series_title, sys_name, date_lbl, title_lbl in [
        ("zurara", "formidine_rift", "formidine_zurara", "Megaship Zurara (Formidine Rift)", "Syreadiae JX-F c0", "20 APR 3303", "Dynasty Expedition Megaship Dossier"),
        ("john_jameson", "inra_settlement", "inra_jameson_crash", "CMDR John Jameson (Cobra Mk III Wreck)", "HIP 12099", "09 NOV 3303", "HIP 12099 1 B Crash Site & Mycoid Mission"),
    ]:
        wb = wiki_body(slug)
        if not wb:
            continue
        lead_paragraphs = [p.strip() for p in clean_lead_bullet(wb[1]).split("\n\n") if p.strip() and not p.strip().startswith("##")][:5]
        text = "\n\n".join(lead_paragraphs)
        body_with_attr = f"{text}\n\n[Source: Elite Dangerous Wiki ({wb[0]}), CC BY-SA 3.0]"
        cur.execute(
            """INSERT OR REPLACE INTO field_logs
               (log_id, kind, series_id, series_title, part_num, system_name, date_label, title, body)
               VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)""",
            (f"{series_id}_1", kind, series_id, series_title, sys_name, date_lbl, title_lbl, body_with_attr),
        )
        inserted_logs += 1

    # ------------------------------------------------------------------
    # 2. Enrich codex_entries (5 modern key figures under Individuals)
    # ------------------------------------------------------------------
    max_ind_order = cur.execute(
        "SELECT COALESCE(MAX(sort_order), 500) FROM codex_entries WHERE category = 'Individuals'"
    ).fetchone()[0]
    added_codex = 0
    modern_individuals = [
        ("kb_individuals_jerome_archer", "jerome_archer", "Jerome Archer", 3310),
        ("kb_individuals_nakato_kaine", "nakato_kaine", "Nakato Kaine", 3310),
        ("kb_individuals_caleb_wycherley_salvation", "salvation", "Caleb Wycherley (Salvation)", 3308),
        ("kb_individuals_seo_jin_ae", "seo_jin_ae", "Seo Jin-ae (Subject D-2)", 3309),
        ("kb_individuals_zachary_rackham", "zachary_rackham", "Zachary Rackham", 3309),
    ]
    for offset, (entry_id, wiki_slug, display_title, year_g) in enumerate(modern_individuals, start=1):
        wb = wiki_body(wiki_slug)
        if not wb:
            continue
        paras: list[str] = []
        for p in clean_lead_bullet(wb[1]).split("\n\n"):
            p_clean = p.strip()
            if not p_clean:
                continue
            if p_clean.startswith("##"):
                if len(paras) >= 3:
                    break
                continue
            if p_clean.startswith("|"):
                continue
            paras.append(p_clean)
            if len(paras) >= 6:
                break
        if not paras:
            continue
        body_text = "\n\n".join(paras) + f"\n\nSource: Elite Dangerous Wiki ({wb[0]}), CC BY-SA 3.0."
        cur.execute(
            """INSERT OR REPLACE INTO codex_entries
               (entry_id, category, subcategory, title, body, canonical_ref, year_galactic, sort_order)
               VALUES (?, 'Individuals', ?, ?, ?, ?, ?, ?)""",
            (
                entry_id,
                display_title,
                display_title,
                body_text,
                f"codex:{entry_id}",
                year_g,
                max_ind_order + offset,
            ),
        )
        added_codex += 1

    # ------------------------------------------------------------------
    # 3. Backfill community_goals.system_name
    # ------------------------------------------------------------------
    cg_rows = cur.execute("SELECT cg_id, title, body, system_name FROM community_goals").fetchall()
    cg_filled = 0
    for cg_id, title, body, cur_sys in cg_rows:
        if cur_sys and cur_sys.strip():
            cg_filled += 1
            continue
        parsed = parse_cg_system_name(title or "", body or "")
        if parsed:
            cur.execute(
                "UPDATE community_goals SET system_name = ? WHERE cg_id = ?",
                (parsed, cg_id),
            )
            cg_filled += 1

    # ------------------------------------------------------------------
    # 4. Rebuild lore_fts inside lore_seed.sqlite
    # ------------------------------------------------------------------
    cur.executescript(
        """
        DROP TABLE IF EXISTS lore_fts;
        CREATE VIRTUAL TABLE lore_fts USING fts5(
            ref_id UNINDEXED,
            source UNINDEXED,
            title,
            subtitle,
            date_or_meta,
            body,
            tokenize='porter unicode61'
        );
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'codex:' || entry_id, 'codex', title,
               CASE WHEN subcategory = '' THEN category ELSE category || ' // ' || subcategory END,
               category, body FROM codex_entries;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'beacon:' || beacon_id, 'beacon', '#' || beacon_id || ' · ' || name,
               CASE WHEN distance_ls = '' THEN system_name ELSE system_name || ' (' || distance_ls || ')' END,
               CASE WHEN beacon_set = '' THEN 'Tourist Beacon' ELSE beacon_set END, body FROM tourist_beacons;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'galnet:' || uid, 'galnet', title, 'GalNet Dispatch // ' || galnet_date, galnet_date, body FROM galnet_articles;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'registry:' || entry_id, 'registry', title, 'Galactic Registry // ' || kind,
               COALESCE(CAST(year_galactic AS TEXT), kind), body FROM lore_registry;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'field_log:' || log_id, 'field_log', series_title || ' - ' || title,
               CASE WHEN system_name = '' THEN kind ELSE system_name || ' // ' || kind END,
               CASE WHEN date_label = '' THEN 'Part ' || part_num ELSE date_label END, body FROM field_logs;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'cg:' || cg_id, 'cg', title,
               CASE WHEN system_name = '' THEN 'Community Goal // ' || date_label ELSE system_name || ' // ' || date_label END,
               outcome, body FROM community_goals;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'wiki:' || slug, 'wiki', title, category || ' // ' || tier, license, body FROM wiki_articles;
        """
    )

    conn.commit()
    conn.execute("VACUUM")
    total_logs = cur.execute("SELECT COUNT(*) FROM field_logs").fetchone()[0]
    total_codex = cur.execute("SELECT COUNT(*) FROM codex_entries").fetchone()[0]
    total_ind = cur.execute("SELECT COUNT(*) FROM codex_entries WHERE category = 'Individuals'").fetchone()[0]
    conn.close()
    size_mb = SEED_DB.stat().st_size / (1024 * 1024)

    print(f"Enriched field_logs: +{inserted_logs} entries (total={total_logs})")
    print(f"Enriched codex_entries: +{added_codex} modern individuals (total={total_codex}, Individuals={total_ind})")
    print(f"Backfilled community_goals.system_name: {cg_filled} / {len(cg_rows)}")
    print(f"Compacted lore_seed.sqlite: {size_mb:.2f} MB")


if __name__ == "__main__":
    enrich()
