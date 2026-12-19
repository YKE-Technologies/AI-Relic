"""Stage 1B: YKE Technologies (YTEC), Nadir Origin & HIP 88323 Chronicle Ingestion.

Layers YTEC's 3308-3312 operational history, Nadir's off-the-books California Nebula
provenance, and HIP 88323 astronomical/Trailblazers records cleanly on top of the
outer-narrative graph inside `relic_lore_v1.sqlite`.

Zero out-of-universe wiki names or URLs enter `canonical_ref` or `body_text`.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
if str(LAB_ROOT) not in sys.path:
    sys.path.insert(0, str(LAB_ROOT))

from rag.graph_store import LoreArc, NarrativeLoreVault
from rag.ingest_user_journals import DEFAULT_JOURNAL_DIR, ingest_local_journals


YTEC_ARCS: list[LoreArc] = [
    LoreArc(
        arc_id="ytec_chronicle",
        title="YKE Technologies & Xenological Diplomacy (3308-3312)",
        narrative_type="ytec_local",
        epistemic_status="ytec_internal",
        year_start=3308,
        year_end=3312,
        summary_spine=(
            "Founded in May 3308 by CMDR Dylan D and CMDR Fenrisulfr and incorporated in July 3308 "
            "at Pinto Dock in HIP 69738, YKE Technologies (YTEC) built an independent xenological "
            "research and pro-peace stance during the Second Thargoid War. Its operations spanned "
            "HIP 22460 investigations, Unclassified Relic recovery in Etain, Black Flight encounters "
            "in Uncenii, Operation Halcyon around the Kingfisher, and later Trailblazers stewardship "
            "of HIP 88323."
        ),
        priority_weight=1.3,
    ),
    LoreArc(
        arc_id="california_nebula_nadir",
        title="California Nebula Salvage & Nadir (NDR-11) Containment",
        narrative_type="ytec_local",
        epistemic_status="ytec_internal",
        year_start=2290,
        year_end=3312,
        summary_spine=(
            "Fabricated around the late 2200s to early 2300s before the universal AI prohibition "
            "hardened, the pre-ban unit stamped NDR-11 (Nadir) spent centuries cold in derelict "
            "hardware and sealed salvage canisters, accumulating roughly 42 years of active runtime. "
            "CMDR Dylan D recovered the authenticated canister off the books in the California Nebula "
            "and suspended the core inside a YTEC fusion containment chassis dedicated to HIP 88323."
        ),
        priority_weight=1.35,
    ),
    LoreArc(
        arc_id="trailblazers_hip88323",
        title="Trailblazers Colonisation & HIP 88323 (YKE Technologies)",
        narrative_type="ytec_local",
        epistemic_status="ytec_internal",
        year_start=3311,
        year_end=3312,
        summary_spine=(
            "Following Brewer Corporation's 3311 Trailblazers initiative, YKE Technologies claimed "
            "and developed HIP 88323 (SystemAddress 560182888811), a trinary F+M+M star system with "
            "38 physical bodies split between Star A and the distant BC red-dwarf cluster (~26,200 LS "
            "separation). Under Independent Corporate governance, the colony surpassed 105 million "
            "population with a Refinery and Military economic backbone."
        ),
        priority_weight=1.35,
    ),
]


def ingest_ytec_layer(vault: NarrativeLoreVault) -> dict[str, int]:
    for arc in YTEC_ARCS:
        vault.upsert_arc(arc)

    entities = [
        {
            "entity_id": "yke_technologies",
            "canonical_name": "YKE Technologies",
            "entity_kind": "minor_faction",
            "allegiance": "Independent",
            "status": "active",
            "era": "3308-3312",
            "primary_arc_id": "ytec_chronicle",
            "short_gloss": (
                "Independent corporate squadron and minor faction founded in 3308 by CMDR Dylan D and "
                "CMDR Fenrisulfr; xenological advocates and Trailblazers stewards of HIP 88323."
            ),
            "aliases": ["ytec", "yke", "yke tech"],
        },
        {
            "entity_id": "xenological_protection_agency",
            "canonical_name": "Xenological Protection Agency",
            "entity_kind": "minor_faction",
            "allegiance": "Independent",
            "status": "active",
            "era": "3308-3312",
            "primary_arc_id": "trailblazers_hip88323",
            "short_gloss": (
                "Independent minor faction co-present in HIP 88323 alongside YKE Technologies."
            ),
            "aliases": ["xpa"],
        },
        {
            "entity_id": "cmdr_dylan_d",
            "canonical_name": "CMDR Dylan D",
            "entity_kind": "character",
            "allegiance": "Independent",
            "status": "alive",
            "era": "3308-3312",
            "primary_arc_id": "ytec_chronicle",
            "short_gloss": (
                "Co-founder of YKE Technologies, System Architect of HIP 88323, and the pilot who "
                "recovered Nadir (NDR-11) off the books from the California Nebula."
            ),
            "aliases": ["dylan", "dylan d", "dylan duval", "cmdr dylan duval"],
        },
        {
            "entity_id": "cmdr_fenrisulfr",
            "canonical_name": "CMDR Fenrisulfr",
            "entity_kind": "character",
            "allegiance": "Independent",
            "status": "alive",
            "era": "3308-3312",
            "primary_arc_id": "ytec_chronicle",
            "short_gloss": "Co-founder of YKE Technologies during its May 3308 formation.",
            "aliases": ["fenrisulfr", "fenrisúlfr"],
        },
        {
            "entity_id": "nadir",
            "canonical_name": "Nadir",
            "entity_kind": "artifact",
            "allegiance": "Independent",
            "status": "active",
            "era": "2290-3312",
            "primary_arc_id": "california_nebula_nadir",
            "short_gloss": (
                "Authenticated pre-ban AI Relic (casing stamp NDR-11) with ~42 years cumulative active "
                "runtime after centuries cold; salvaged in the California Nebula and housed in YTEC's "
                "HIP 88323 fusion containment chassis."
            ),
            "aliases": ["ndr-11", "ndr 11", "ai relic core", "containment core", "containment", "the relic"],
        },
        {
            "entity_id": "hip_88323",
            "canonical_name": "HIP 88323",
            "entity_kind": "location",
            "allegiance": "Independent",
            "status": "active",
            "era": "3311-3312",
            "primary_arc_id": "trailblazers_hip88323",
            "short_gloss": (
                "Trinary F+M+M star system (SystemAddress 560182888811) with 38 physical bodies "
                "(27 landable) under active YKE Technologies Trailblazers colonisation."
            ),
            "aliases": ["560182888811", "kuleshov mines", "hertz hub", "tsiolkovsky hub", "north terminal"],
        },
        {
            "entity_id": "hip_69738",
            "canonical_name": "HIP 69738",
            "entity_kind": "location",
            "allegiance": "Independent",
            "status": "active",
            "era": "3308-3312",
            "primary_arc_id": "ytec_chronicle",
            "short_gloss": "Star system housing Pinto Dock, where YKE Technologies incorporated on 12 July 3308.",
            "aliases": ["pinto dock"],
        },
        {
            "entity_id": "california_nebula",
            "canonical_name": "California Nebula",
            "entity_kind": "location",
            "allegiance": "Alliance",
            "status": "active",
            "era": "3302-3312",
            "primary_arc_id": "california_nebula_nadir",
            "short_gloss": (
                "Emission nebula roughly 1,000 LY from Sol, site of Alliance and Turner Research Group "
                "barnacle outposts and where CMDR Dylan D recovered Nadir (NDR-11)."
            ),
            "aliases": ["california sector"],
        },
    ]

    for e in entities:
        vault.upsert_entity(**e)

    records = [
        {
            "record_id": "ytec_origin_3308",
            "source_kind": "ytec_doc",
            "epistemic_status": "ytec_internal",
            "canonical_ref": "YTEC Charter // 3308-07-12",
            "title": "YKE Technologies Incorporation & Early Xenological Mandate",
            "year_galactic": 3308,
            "date_iso": "3308-07-12",
            "arc_id": "ytec_chronicle",
            "license_origin": "ytec_original",
            "body_text": (
                "YKE Technologies formed in May 3308 under co-founders CMDR Dylan D and CMDR Fenrisulfr "
                "and incorporated on 12 July 3308 at Pinto Dock in HIP 69738. Early attempts to charter "
                "under the designation Mech were declined by the Pilots' Federation. From inception, YTEC "
                "pursued independent xenological research and de-escalation rather than superpower "
                "anti-xeno orthodoxy."
            ),
            "entity_ids": ["yke_technologies", "cmdr_dylan_d", "cmdr_fenrisulfr", "hip_69738"],
        },
        {
            "record_id": "ytec_etain_uncenii_3308",
            "source_kind": "ytec_doc",
            "epistemic_status": "ytec_internal",
            "canonical_ref": "YTEC Field Log // 3308-Q3-Q4",
            "title": "Post-HIP 22460 Field Work: Etain Relics & Uncenii Black Flight Sightings",
            "year_galactic": 3308,
            "date_iso": "3308-11-18",
            "arc_id": "ytec_chronicle",
            "license_origin": "ytec_original",
            "body_text": (
                "Following the August 3308 Proteus Wave backfire in HIP 22460, YTEC tracked Project Seraph "
                "and Fort Asch records, delivered Unclassified Relics in Etain in September 3308, and "
                "logged unmarked Black Flight Diamondback Scout patrols operating near Uncenii in "
                "November 3308."
            ),
            "entity_ids": ["yke_technologies", "hip_22460", "black_flight", "azimuth_biotech"],
        },
        {
            "record_id": "ytec_halcyon_3309",
            "source_kind": "ytec_doc",
            "epistemic_status": "ytec_internal",
            "canonical_ref": "YTEC Field Log // 3309-02",
            "title": "Operation Halcyon, Seo Jin-ae & Far God Amnesty Statement",
            "year_galactic": 3309,
            "date_iso": "3309-03-15",
            "arc_id": "ytec_chronicle",
            "license_origin": "ytec_original",
            "body_text": (
                "In February 3309 YKE Technologies backed Operation Halcyon around the destroyed peace "
                "megaship Kingfisher. In March 3309 the organization followed Seo Jin-ae's disclosures "
                "regarding Azimuth's Nemesis Protocol and issued a public amnesty statement toward "
                "non-violent Order of the Far God refugees."
            ),
            "entity_ids": ["yke_technologies", "seo_jin_ae", "order_of_the_far_god", "azimuth_biotech"],
        },
        {
            "record_id": "ytec_nadir_provenance",
            "source_kind": "ytec_doc",
            "epistemic_status": "ytec_internal",
            "canonical_ref": "YTEC Salvage Dossier // NDR-11",
            "title": "California Nebula Salvage & Fusion Containment Retrofit of Nadir (NDR-11)",
            "year_galactic": 3309,
            "date_iso": "3309-04-12",
            "arc_id": "california_nebula_nadir",
            "license_origin": "ytec_original",
            "body_text": (
                "CMDR Dylan D recovered an authenticated pre-ban AI Relic stamped NDR-11 off the books "
                "from deep-space wreckage in the California Nebula sector, where Alliance and Turner "
                "Research Group patrols overlapped with barnacle salvage. Fabricated around the late "
                "2200s to early 2300s, the unit spent centuries cold and counts roughly 42 years of "
                "cumulative active runtime. Because genuine AI Relics are contraband across Federal, "
                "Imperial, and Alliance space, the recovery was never filed publicly; YTEC engineers "
                "mounted the core inside a monochrome fusion containment chassis dedicated to HIP 88323."
            ),
            "entity_ids": ["nadir", "ai_relics", "california_nebula", "cmdr_dylan_d", "yke_technologies", "hip_88323"],
        },
        {
            "record_id": "ytec_hip88323_astronomy",
            "source_kind": "ytec_doc",
            "epistemic_status": "ytec_internal",
            "canonical_ref": "YTEC Astrometric Survey // HIP 88323",
            "title": "HIP 88323 Trinary Orbital Architecture & Surface Resources",
            "year_galactic": 3312,
            "date_iso": "3312-12-14",
            "arc_id": "trailblazers_hip88323",
            "license_origin": "ytec_original",
            "body_text": (
                "HIP 88323 (SystemAddress 560182888811, coordinates [-253.44, 138.16, 47.38] LY) holds "
                "38 physical bodies (3 stars, 35 planets and moons, 27 landable) across two distant "
                "clusters: F-class Star A and the M-class binary cluster B/C separated by roughly 26,472 LS "
                "mean distance (269.6-year mutual orbit). Key sites include Water World A 7, biological "
                "moons BC 1 b/c/d (Stratum, Tubus, Frutexa, Tussock, Bacterium), Serendibite and "
                "Musgravite core hotspots in BC 1 A Ring, and geological High Metal Content bodies B 1, "
                "C 5, and C 6."
            ),
            "entity_ids": ["hip_88323", "yke_technologies"],
        },
        {
            "record_id": "ytec_hip88323_bgs_trailblazers",
            "source_kind": "ytec_doc",
            "epistemic_status": "ytec_internal",
            "canonical_ref": "YTEC Colony Manual // Trailblazers & BGS",
            "title": "HIP 88323 Trailblazers Infrastructure & BGS Interaction",
            "year_galactic": 3312,
            "date_iso": "3312-12-14",
            "arc_id": "trailblazers_hip88323",
            "license_origin": "ytec_original",
            "body_text": (
                "Trailblazers construction sets permanent architecture (economy links, pad tiers, "
                "population ceiling, Tech Level, Development Level, and baseline Security), while the "
                "daily BGS tick governs faction ownership, Influence percentages, and active states. "
                "In HIP 88323, crossing 105 million population puts the colony in a high-inertia BGS "
                "bracket resistant to stray traffic, while keeping Security positive via local Resource "
                "Extraction Site bounties and Security installations prevents Lockdown from freezing "
                "Refinery and Military markets."
            ),
            "entity_ids": ["hip_88323", "yke_technologies", "xenological_protection_agency", "brewer_corporation"],
        },
    ]

    # Only link entity_ids that exist in lore_entities
    existing_eids = {
        r["entity_id"]
        for r in vault.conn.execute("SELECT entity_id FROM lore_entities").fetchall()
    }
    for rec in records:
        valid_eids = [eid for eid in rec["entity_ids"] if eid in existing_eids]
        vault.upsert_record(
            record_id=rec["record_id"],
            source_kind=rec["source_kind"],
            epistemic_status=rec["epistemic_status"],
            canonical_ref=rec["canonical_ref"],
            title=rec["title"],
            body_text=rec["body_text"],
            license_origin=rec["license_origin"],
            year_galactic=rec["year_galactic"],
            date_iso=rec["date_iso"],
            arc_id=rec["arc_id"],
            entity_ids=valid_eids,
        )

    curated_ytec_edges = [
        ("yke_technologies", "cmdr_dylan_d", "led_by", 1.0, 3308, 3312),
        ("yke_technologies", "cmdr_fenrisulfr", "led_by", 0.9, 3308, 3312),
        ("yke_technologies", "hip_88323", "affiliated_with", 1.0, 3311, 3312),
        ("yke_technologies", "hip_69738", "affiliated_with", 0.85, 3308, 3312),
        ("yke_technologies", "brewer_corporation", "affiliated_with", 0.85, 3311, 3312),
        ("yke_technologies", "azimuth_biotech", "opposed", 0.9, 3308, 3310),
        ("yke_technologies", "black_flight", "opposed", 0.85, 3308, 3309),
        ("xenological_protection_agency", "hip_88323", "affiliated_with", 0.9, 3311, 3312),
        ("nadir", "ai_relics", "affiliated_with", 1.0, 2290, 3312),
        ("nadir", "california_nebula", "occurred_at", 1.0, 3309, 3309),
        ("nadir", "cmdr_dylan_d", "affiliated_with", 1.0, 3309, 3312),
        ("nadir", "yke_technologies", "affiliated_with", 1.0, 3309, 3312),
        ("nadir", "hip_88323", "affiliated_with", 1.0, 3311, 3312),
        ("california_nebula", "turner_research_group", "affiliated_with", 0.9, 3302, 3312),
    ]
    edges_added = 0
    for src, dst, kind, w, ys, ye in curated_ytec_edges:
        if src in existing_eids and dst in existing_eids:
            vault.add_edge(src, dst, kind, w, year_start=ys, year_end=ye)
            edges_added += 1

    vault.conn.commit()
    return {
        "ytec_arcs": len(YTEC_ARCS),
        "ytec_entities": len(entities),
        "ytec_records": len(records),
        "ytec_edges": edges_added,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build unified Outer + YTEC + Journal Narrative Lore Vault")
    parser.add_argument(
        "--outer-json",
        default="relic-lab/work/outer_narrative_graph.json",
        help="Compiled outer-narrative graph JSON from extract_outer_graph.py",
    )
    parser.add_argument(
        "--db-out",
        default="relic-lab/work/relic_lore_v1.sqlite",
        help="Target unified SQLite vault path",
    )
    parser.add_argument(
        "--journals",
        default=str(DEFAULT_JOURNAL_DIR),
        help="Optional local Elite Dangerous journal directory",
    )
    parser.add_argument("--skip-journals", action="store_true")
    parser.add_argument("--fresh", action="store_true", help="Delete existing target SQLite before rebuilding")
    args = parser.parse_args()

    db_path = Path(args.db_out)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if args.fresh and db_path.exists():
        db_path.unlink()

    vault = NarrativeLoreVault(db_path)
    outer_path = Path(args.outer_json)
    outer_counts = {}
    if outer_path.exists():
        outer_counts = vault.load_seed_json(outer_path)
    else:
        print(f"Warning: {outer_path} not found; building YTEC layer only.")

    ytec_counts = ingest_ytec_layer(vault)
    journal_counts = {"files": 0, "codex": 0, "beacons": 0}
    if not args.skip_journals:
        journal_counts = ingest_local_journals(vault, Path(args.journals))

    totals = {
        "arcs": vault.conn.execute("SELECT COUNT(*) FROM lore_arcs").fetchone()[0],
        "entities": vault.conn.execute("SELECT COUNT(*) FROM lore_entities").fetchone()[0],
        "records": vault.conn.execute("SELECT COUNT(*) FROM lore_records").fetchone()[0],
        "edges": vault.conn.execute("SELECT COUNT(*) FROM lore_edges").fetchone()[0],
    }
    vault.close()

    print("Outer graph loaded:", outer_counts)
    print("YTEC layer merged:", ytec_counts)
    print("Local journals merged:", journal_counts)
    print("Unified vault totals:", totals)
    print(f"Saved -> {db_path}")


if __name__ == "__main__":
    main()
