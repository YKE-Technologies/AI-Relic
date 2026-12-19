"""Compiles cached Elite Dangerous MediaWiki pages into the typed v2 Outer-Narrative Graph.

Enforces strict separation of:
  - Political / actor tiers (`superpower`, `powerplay_power`, `institution`, `minor_faction`, `character`)
  - World nodes (`species`, `location`, `incident`, `artifact`)
  - Narrative types (`galactic_politics`, `xeno_history`, `mystery_covert`)
  - Epistemic status (`public_record`, `recovered_log`, `unverified_rumor`)
  - Diegetic firewall: strips `{{Quote}}` / GalNet verbatim blocks and never leaks wiki names
    or URLs into `canonical_ref` or `body_text` (attribution stays strictly in `source_attribution`).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

LAB_ROOT = Path(__file__).resolve().parents[1]
if str(LAB_ROOT) not in sys.path:
    sys.path.insert(0, str(LAB_ROOT))

from rag.graph_store import LoreArc, NarrativeLoreVault

YEAR_RE = re.compile(r"\b(2[0-9]\d{2}|3[0-3]\d{2})\b")
WIKILINK_RE = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]")
REF_TAG_RE = re.compile(r"<ref[^>]*>.*?</ref>|<ref[^/>]*/>", re.IGNORECASE | re.DOTALL)
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
HTML_TAG_RE = re.compile(r"<[^>]+>")
BOLD_ITALIC_RE = re.compile(r"'{2,5}")
MULTI_SPACE_RE = re.compile(r"[ \t]+")
OUT_OF_UNIVERSE_SANITIZE_RE = re.compile(
    r"\b(?:fandom|wikia|wikipedia|inara|edsm|spansh|canonn|reddit|frontier developments)\b",
    re.IGNORECASE,
)

# Generic game-mechanic/glossary pages excluded from acting as world entities
SKIP_META_TITLES = {
    "Powerplay",
    "Superpower",
    "Minor Faction",
    "Reputation",
    "Engineers",
    "Squadrons",
    "GalNet",
    "Lore",
    "Megaships",
    "Thargoids",
    "Guardians",
    "Elite: The Dark Wheel",
}

# Deterministic political/tier overrides so supranational orgs and superpowers
# never get flattened into local `minor_faction` nodes even if the wiki tags them so.
SUPERPOWER_TITLES = {
    "Federation",
    "Empire",
    "Alliance",
    "Independent",
    "Pilots Federation",
    "Galactic Cooperative",
}

POWERPLAY_TITLES = {
    "Aisling Duval",
    "Archon Delaine",
    "Arissa Lavigny-Duval",
    "Denton Patreus",
    "Edmund Mahon",
    "Felicia Winters",
    "Jerome Archer",
    "Li Yong-Rui",
    "Nakato Kaine",
    "Pranav Antal",
    "Yuri Grom",
    "Zemina Torval",
    "Zachary Hudson",
}

POWER_ALLEGIANCE: dict[str, str] = {
    "Aisling Duval": "Empire",
    "Arissa Lavigny-Duval": "Empire",
    "Denton Patreus": "Empire",
    "Zemina Torval": "Empire",
    "Felicia Winters": "Federation",
    "Jerome Archer": "Federation",
    "Zachary Hudson": "Federation",
    "Edmund Mahon": "Alliance",
    "Nakato Kaine": "Alliance",
    "Li Yong-Rui": "Independent",
    "Pranav Antal": "Independent",
    "Archon Delaine": "Independent",
    "Yuri Grom": "Independent",
}

INSTITUTION_OVERRIDES = {
    "Aegis",
    "Azimuth Biotech",
    "Azimuth Biochemicals",
    "Brewer Corporation",
    "Sirius Corporation",
    "INRA",
    "Intergalactic Naval Reserve Arm",
    "Turner Research Group",
    "The Club",
    "The Dark Wheel",
    "Black Flight",
    "Federal Congress",
    "Imperial Senate",
    "Alliance Assembly",
    "Alliance Defence Force",
    "Federal Navy",
    "Imperial Navy",
    "Order of the Far God",
    "Marlinist Colonies",
    "Kumo Crew",
    "Utopia",
    "Colonia Council",
    "Taurus Mining Ventures",
    "Holloway Bioscience Institute",
    "Emperor's Dawn",
    "Jupiter Division",
    "Core Dynamics",
    "Faulcon DeLacy",
    "Gutamaya",
    "Lakon Spaceways",
    "Saud Kruger",
    "Zorgon Peterson",
    "Achilles Corporation",
    "Supratech",
}

SPECIES_TITLES = {
    "Thargoid",
    "Thargoids",
    "Guardian",
    "Guardians",
    "Guardian Construct",
    "Constructs",
}

ARTIFACT_TITLES = {
    "AI Relics",
    "Artificial Intelligence",
    "Raxxla",
    "Proteus Wave",
    "Mycoid",
    "Meta-Alloys",
    "Thargoid Titan",
    "Thargoid Barnacle",
    "Unclassified Relic",
}

RUMOR_TITLES = {
    "Raxxla",
    "The Dark Wheel",
    "The Club",
}

# Outer-narrative macro arcs (strictly galaxy-wide; YTEC / HIP 88323 layered in a separate pass)
OUTER_ARCS: list[dict[str, Any]] = [
    {
        "arc_id": "outer_superpowers_politics",
        "title": "Superpowers, Powerplay & Galactic Governance",
        "narrative_type": "galactic_politics",
        "epistemic_status": "public_record",
        "year_start": 2240,
        "year_end": 3312,
        "summary_spine": (
            "Human space is structured across three Superpowers (the Federation, Empire, and Alliance), "
            "the neutral Pilots' Federation, and Independent worlds. Strategic influence is contested by "
            "twelve Powerplay blocs aligned to Superpower or Independent interests, alongside supranational "
            "megacorporations such as Sirius Corporation and Brewer Corporation."
        ),
        "priority_weight": 1.15,
    },
    {
        "arc_id": "outer_ai_ban_relics",
        "title": "Pre-Ban Artificial Intelligence & Contraband Relics",
        "narrative_type": "mystery_covert",
        "epistemic_status": "public_record",
        "year_start": 2100,
        "year_end": 3312,
        "summary_spine": (
            "Early human conflicts with autonomous thinking machines led all major jurisdictions to "
            "strictly outlaw sentient artificial intelligence. Surviving fragments known as AI Relics "
            "are illegal contraband sought by covert institutions and cults, heavily counterfeited, "
            "and echoed in ancient history by the Guardians' extinction at the hands of their Constructs."
        ),
        "priority_weight": 1.15,
    },
    {
        "arc_id": "outer_guardians_constructs",
        "title": "The Guardians, Ancient War & Synthetic Constructs",
        "narrative_type": "xeno_history",
        "epistemic_status": "recovered_log",
        "year_start": 1000,
        "year_end": 3312,
        "summary_spine": (
            "Millions of years before human spaceflight, the Guardians developed neural networks, "
            "biotechnology, and anti-Thargoid weaponry before splitting in civil war. Their autonomous "
            "Constructs eradicated the organic Guardians. Starting in 3303, Engineer Ram Tah decoded "
            "Guardian ruins and obelisks, enabling hybrid anti-xeno technology."
        ),
        "priority_weight": 1.05,
    },
    {
        "arc_id": "outer_inra_first_thargoid",
        "title": "INRA, Mycoid & The First Thargoid Conflict",
        "narrative_type": "xeno_history",
        "epistemic_status": "recovered_log",
        "year_start": 3125,
        "year_end": 3303,
        "summary_spine": (
            "During humanity's first conflict with the Thargoids, the covert Federal-Imperial agency "
            "INRA developed the Mycoid bioweapon across hidden planetary laboratories. Commander John "
            "Jameson delivered the weapon against a Thargoid hive ship before his vessel was sabotaged. "
            "Abandoned INRA sites and Jameson's crash logs were recovered in 3303."
        ),
        "priority_weight": 1.05,
    },
    {
        "arc_id": "outer_dynasty_mysteries",
        "title": "Project Dynasty, Formidine Rift & Clandestine Cabals",
        "narrative_type": "mystery_covert",
        "epistemic_status": "recovered_log",
        "year_start": 3270,
        "year_end": 3312,
        "summary_spine": (
            "A covert consortium funded Project Dynasty to seed contingency worlds across the Formidine "
            "Rift, Hawking's Gap, and the Conflux. Expedition crews aboard vessels such as the Zurara "
            "were silenced after deploying beacons; later investigations by Rebecca Weston and Kahina "
            "Tijani Loren (Salome) exposed links to a shadow cabal known as The Club, while legends of "
            "Raxxla and The Dark Wheel remain unverified."
        ),
        "priority_weight": 1.0,
    },
    {
        "arc_id": "outer_azimuth_titan_war",
        "title": "Azimuth Biotech, Salvation & The Second Thargoid War",
        "narrative_type": "xeno_history",
        "epistemic_status": "public_record",
        "year_start": 3306,
        "year_end": 3311,
        "summary_spine": (
            "The return of the derelict megaships Adamastor and Hesperus exposed Azimuth Biochemicals' "
            "centuries-old xeno-weapons lineage. Operating as Salvation, Caleb Wycherley fired the "
            "Proteus Wave in HIP 22460 in 3308; its catastrophic backfire drew eight Thargoid Titans "
            "into the core Bubble. Coordinated human counter-offensives destroyed all eight Titans by "
            "late 3310, culminating in the defense of Sol."
        ),
        "priority_weight": 1.2,
    },
    {
        "arc_id": "outer_trailblazers_expansion",
        "title": "Post-War Reconstruction & Brewer Trailblazers Expansion",
        "narrative_type": "galactic_politics",
        "epistemic_status": "public_record",
        "year_start": 3311,
        "year_end": 3312,
        "summary_spine": (
            "Following the defeat of the final Thargoid Titan at Sol in late 3310, Brewer Corporation "
            "launched the Trailblazers colonisation initiative in 3311, enabling independent System "
            "Architects and minor factions to claim uninhabited systems and expand human infrastructure."
        ),
        "priority_weight": 1.1,
    },
]


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")
    return s or "unknown"


def strip_templates(text: str) -> str:
    """Removes balanced `{{...}}` templates (including Quotes and Infoboxes) cleanly."""
    out: list[str] = []
    depth = 0
    i = 0
    n = len(text)
    while i < n:
        if i + 1 < n and text[i] == "{" and text[i + 1] == "{":
            depth += 1
            i += 2
        elif i + 1 < n and text[i] == "}" and text[i + 1] == "}":
            if depth > 0:
                depth -= 1
            i += 2
        else:
            if depth == 0:
                out.append(text[i])
            i += 1
    return "".join(out)


def extract_first_infobox(wikitext: str) -> tuple[str | None, dict[str, str]]:
    """Extracts the primary `{{...Infobox ...}}` template name and key/value parameters."""
    m = re.search(r"\{\{\s*([A-Za-z0-9_ ]*infobox[A-Za-z0-9_ ]*)", wikitext, re.IGNORECASE)
    if not m:
        return None, {}
    tpl_name = m.group(1).strip()
    start = m.start()
    depth = 0
    end = start
    i = start
    n = len(wikitext)
    while i < n:
        if i + 1 < n and wikitext[i] == "{" and wikitext[i + 1] == "{":
            depth += 1
            i += 2
        elif i + 1 < n and wikitext[i] == "}" and wikitext[i + 1] == "}":
            depth -= 1
            i += 2
            if depth == 0:
                end = i
                break
        else:
            i += 1
    if end <= start:
        return tpl_name, {}

    body = wikitext[m.end() : end - 2]
    # Split top-level `|` parameters (ignoring pipes inside nested `[[...]]` or `{{...}}`)
    params: dict[str, str] = {}
    parts: list[str] = []
    buf: list[str] = []
    b_depth = 0
    t_depth = 0
    j = 0
    while j < len(body):
        two = body[j : j + 2]
        if two == "[[":
            b_depth += 1
            buf.append(two)
            j += 2
        elif two == "]]" and b_depth > 0:
            b_depth -= 1
            buf.append(two)
            j += 2
        elif two == "{{":
            t_depth += 1
            buf.append(two)
            j += 2
        elif two == "}}" and t_depth > 0:
            t_depth -= 1
            buf.append(two)
            j += 2
        elif body[j] == "|" and b_depth == 0 and t_depth == 0:
            parts.append("".join(buf))
            buf = []
            j += 1
        else:
            buf.append(body[j])
            j += 1
    if buf:
        parts.append("".join(buf))

    for part in parts:
        if "=" in part:
            k, v = part.split("=", 1)
            key = k.strip().lower().replace(" ", "_")
            val = v.strip()
            if key and val:
                params[key] = val
    return tpl_name, params


def clean_wikitext_plain(text: str) -> str:
    text = HTML_COMMENT_RE.sub(" ", text)
    text = REF_TAG_RE.sub(" ", text)
    text = strip_templates(text)
    # Remove File:/Image:/Category: links completely
    text = re.sub(
        r"\[\[(?:File|Image|Category):[^\]]+\]\]",
        "",
        text,
        flags=re.IGNORECASE,
    )
    text = WIKILINK_RE.sub(lambda m: m.group(2) or m.group(1), text)
    text = HTML_TAG_RE.sub(" ", text)
    text = BOLD_ITALIC_RE.sub("", text)
    text = re.sub(r"\[https?://[^\s\]]+\s*([^\]]*)\]", r"\1", text)
    text = OUT_OF_UNIVERSE_SANITIZE_RE.sub("external archive", text)
    text = MULTI_SPACE_RE.sub(" ", text)
    return text.strip()


def extract_wikilink_targets(raw: str) -> list[str]:
    targets: list[str] = []
    for m in WIKILINK_RE.finditer(raw):
        tgt = m.group(1).strip()
        if not tgt or ":" in tgt:
            continue
        targets.append(tgt)
    return targets


def extract_lead_summary(wikitext: str, max_chars: int = 560) -> str:
    # Stop before first `== Heading ==`
    heading = re.search(r"(?m)^==+", wikitext)
    lead_raw = wikitext[: heading.start()] if heading else wikitext
    plain = clean_wikitext_plain(lead_raw)
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", plain) if len(p.strip()) > 35]
    joined = " ".join(paragraphs[:2]).strip()
    joined = re.sub(r"\s+", " ", joined)
    if len(joined) <= max_chars:
        return joined
    cut = joined[:max_chars].rsplit(".", 1)[0].strip()
    return (cut + ".") if len(cut) > 80 else joined[: max_chars - 3].rstrip() + "..."


def normalize_allegiance(raw: str | None, cats: set[str], title: str) -> str | None:
    if title in POWER_ALLEGIANCE:
        return POWER_ALLEGIANCE[title]
    if title in ("Federation", "Empire", "Alliance", "Independent", "Pilots Federation"):
        return title
    if title in SPECIES_TITLES:
        return "Non-Human"
    low = clean_wikitext_plain(raw or "").lower()
    for candidate in ("Federation", "Empire", "Alliance", "Pilots Federation", "Independent"):
        if candidate.lower() in low:
            return candidate
    if "imperial" in low:
        return "Empire"
    if "federal" in low:
        return "Federation"
    if "Category:Empire" in cats or "Category:Imperial citizens" in cats:
        return "Empire"
    if "Category:Federation" in cats or "Category:Federal citizens" in cats:
        return "Federation"
    if "Category:Alliance" in cats or "Category:Allied citizens" in cats:
        return "Alliance"
    if "Category:Pilots Federation" in cats:
        return "Pilots Federation"
    if "Category:Independent citizens" in cats:
        return "Independent"
    if "Category:Thargoids" in cats or "Category:Guardian" in cats:
        return "Non-Human"
    return None


def classify_entity_kind(
    title: str, infobox_name: str | None, cats: set[str]
) -> str | None:
    if title in SKIP_META_TITLES:
        return None
    if title in SUPERPOWER_TITLES:
        return "superpower"
    if title in POWERPLAY_TITLES or "Category:Power" in cats:
        return "powerplay_power"
    if title in SPECIES_TITLES:
        return "species"
    if title in ARTIFACT_TITLES:
        return "artifact"
    if title in INSTITUTION_OVERRIDES:
        return "institution"

    ib = (infobox_name or "").lower()
    if "superpower" in ib:
        return "superpower"
    if (
        "character" in ib
        or "Category:Characters" in cats
        or "Category:Key people" in cats
        or "Category:Engineers" in cats
    ):
        return "character"
    if (
        "Category:Conflicts" in cats
        or "Category:Events" in cats
        or "Category:Timelines" in cats
        or title.lower().startswith(("battle of ", "second ", "first ", "operation "))
    ):
        return "incident"
    if (
        "Category:Megaships" in cats
        or "Category:Star systems" in cats
        or "Category:Nebulae" in cats
        or "Category:Regions" in cats
        or "megaship" in ib
        or "system" in ib
    ):
        return "location"
    if "corps" in ib or "Category:Corporations" in cats or "Category:Organizations" in cats:
        return "institution"
    if "Category:Minor Factions" in cats:
        return "minor_faction"
    if "Category:Mysteries" in cats:
        return "incident"
    if "Category:Thargoids" in cats or "Category:Guardian" in cats:
        return "artifact"
    return None


def assign_primary_arc(title: str, kind: str, cats: set[str], summary: str) -> tuple[str, str]:
    """Returns `(arc_id, epistemic_status)`."""
    low = f"{title} {summary}".lower()
    if title in RUMOR_TITLES or "raxxla" in low or "dark wheel" in low:
        return ("outer_dynasty_mysteries", "unverified_rumor")
    if title in ("AI Relics", "Artificial Intelligence") or "ai relic" in low or "artificial intelligence" in low:
        return ("outer_ai_ban_relics", "public_record")
    if "Category:Guardian" in cats or "guardian" in low or "ram tah" in low:
        return ("outer_guardians_constructs", "recovered_log")
    if "inra" in low or "mycoid" in low or "john jameson" in low:
        return ("outer_inra_first_thargoid", "recovered_log")
    if "dynasty" in low or "formidine" in low or "zurara" in low or "salome" in low or "rebecca weston" in low or "the club" in low:
        return ("outer_dynasty_mysteries", "recovered_log")
    if (
        "azimuth" in low
        or "salvation" in low
        or "proteus wave" in low
        or "hip 22460" in low
        or "titan" in low
        or "adamastor" in low
        or "hesperus" in low
        or "seo jin-ae" in low
        or "Category:Thargoids" in cats
    ):
        return ("outer_azimuth_titan_war", "public_record")
    if "trailblazers" in low or title == "Brewer Corporation":
        return ("outer_trailblazers_expansion", "public_record")
    if kind in ("superpower", "powerplay_power", "institution", "minor_faction", "character"):
        return ("outer_superpowers_politics", "public_record")
    if "Category:Mysteries" in cats:
        return ("outer_dynasty_mysteries", "recovered_log")
    return ("outer_superpowers_politics", "public_record")


def extract_status_and_era(params: dict[str, str], summary: str) -> tuple[str | None, str | None]:
    raw_status = clean_wikitext_plain(params.get("status", "")).lower()
    status: str | None = None
    for tok in ("deceased", "dead", "killed"):
        if tok in raw_status:
            status = "deceased"
            break
    if status is None:
        if "missing" in raw_status or "unknown" in raw_status:
            status = "missing" if "missing" in raw_status else "unknown"
        elif "alive" in raw_status:
            status = "alive"
        elif params.get("dissolved"):
            status = "defunct"
        elif params.get("founded"):
            status = "active"

    years = sorted(
        {int(y) for y in YEAR_RE.findall(f"{params.get('born','')} {params.get('died','')} {params.get('founded','')} {summary}") if 2000 <= int(y) <= 3315}
    )
    era: str | None = None
    if len(years) >= 2:
        era = f"{years[0]}-{years[-1]}"
    elif len(years) == 1:
        era = str(years[0])
    return status, era


def build_outer_graph(cache_path: Path) -> dict[str, Any]:
    raw = json.loads(cache_path.read_text(encoding="utf-8"))
    pages: list[dict[str, Any]] = raw.get("pages", [])

    entities_by_id: dict[str, dict[str, Any]] = {}
    title_to_eid: dict[str, str] = {}
    records: list[dict[str, Any]] = []
    edges: dict[tuple[str, str, str], dict[str, Any]] = {}

    def add_edge(
        src: str,
        dst: str,
        kind: str,
        weight: float = 1.0,
        year_start: int | None = None,
        year_end: int | None = None,
    ) -> None:
        if src == dst:
            return
        edges[(src, dst, kind)] = {
            "src_id": src,
            "dst_id": dst,
            "edge_kind": kind,
            "weight": weight,
            "year_start": year_start,
            "year_end": year_end,
        }

    # First pass: create typed entities & clean non-verbatim summaries
    parsed_pages: list[tuple[dict[str, Any], str, str | None, dict[str, str], str]] = []
    for p in pages:
        title = p["title"].strip()
        wikitext = p.get("wikitext") or ""
        if not title or len(wikitext.strip()) < 60:
            continue
        cats = set(p.get("categories", []))
        ib_name, ib_params = extract_first_infobox(wikitext)
        lead = extract_lead_summary(wikitext)
        if len(lead) < 40:
            continue

        kind = classify_entity_kind(title, ib_name, cats)
        if kind is None:
            continue
        allegiance = normalize_allegiance(ib_params.get("allegiance"), cats, title)
        arc_id, epistemic = assign_primary_arc(title, kind, cats, lead)
        status, era = extract_status_and_era(ib_params, lead)
        eid = slugify(title)

        first_sentence = lead.split(".", 1)[0].strip()
        short_gloss = (first_sentence + ".") if first_sentence else lead[:180]
        if len(short_gloss) > 220:
            short_gloss = short_gloss[:217].rstrip() + "..."

        # Aliases: strictly this entity's own redirects (never dumping characters into orgs)
        aliases = [
            r.strip()
            for r in p.get("redirects_from", [])
            if r.strip() and r.strip().lower() != title.lower()
        ]

        entities_by_id[eid] = {
            "entity_id": eid,
            "canonical_name": title,
            "entity_kind": kind,
            "allegiance": allegiance,
            "status": status,
            "era": era,
            "primary_arc_id": arc_id,
            "short_gloss": short_gloss,
            "aliases": aliases,
        }
        title_to_eid[title.lower()] = eid
        for a in aliases:
            title_to_eid[a.lower()] = eid

        years = [int(y) for y in YEAR_RE.findall(lead) if 3100 <= int(y) <= 3315]
        year_galactic = min(years) if years else None
        source_kind = "dossier" if kind in ("character", "powerplay_power", "institution", "superpower") else "codex"
        diegetic_ref = (
            f"Galactic Registry // {title}"
            if epistemic == "public_record"
            else f"Recovered Archive // {title}"
            if epistemic == "recovered_log"
            else f"Unverified Dossier // {title}"
        )

        records.append(
            {
                "record_id": f"outer_{eid}",
                "source_kind": source_kind,
                "epistemic_status": epistemic,
                "canonical_ref": diegetic_ref,
                "title": title,
                "year_galactic": year_galactic,
                "date_iso": None,
                "arc_id": arc_id,
                "license_origin": "fandom_cc_by_sa",
                "source_attribution": f"Elite Dangerous Wiki '{title}' rev {p.get('revid')} (CC BY-SA 3.0)",
                "body_text": lead,
                "entity_ids": [eid],
            }
        )
        parsed_pages.append((p, eid, ib_name, ib_params, kind))

    # Second pass: wire typed directed edges from infoboxes & political hierarchy
    for p, eid, _ib_name, ib_params, kind in parsed_pages:
        ent = entities_by_id[eid]
        alleg = ent.get("allegiance")
        if alleg and alleg.lower() in title_to_eid:
            target_sp = title_to_eid[alleg.lower()]
            if kind == "powerplay_power":
                add_edge(eid, target_sp, "power_of", 1.0)
            elif kind in ("character", "institution", "minor_faction", "location"):
                add_edge(eid, target_sp, "allegiance_to", 0.9)

        # Link infobox `homesystem`, `headquarters`, `capital` -> `occurred_at` / `affiliated_with`
        for field_name in ("homesystem", "headquarters", "capital"):
            if field_name in ib_params:
                for link in extract_wikilink_targets(ib_params[field_name]):
                    dst = title_to_eid.get(link.lower())
                    if dst:
                        add_edge(eid, dst, "affiliated_with", 0.85)

        # Link `key_people` / `head_of_state` / `leader` -> `led_by`
        for field_name in ("key_people", "head_of_state", "leader", "founder"):
            if field_name in ib_params:
                for link in extract_wikilink_targets(ib_params[field_name]):
                    dst = title_to_eid.get(link.lower())
                    if dst:
                        add_edge(eid, dst, "led_by", 0.95)

        # Link `affiliation`, `parent`, `subsidiaries`, `relations`, `occupation` -> `affiliated_with`
        for field_name in ("affiliation", "affiliations", "parent", "subsidiaries", "relations", "occupation"):
            if field_name in ib_params:
                for link in extract_wikilink_targets(ib_params[field_name]):
                    dst = title_to_eid.get(link.lower())
                    if dst:
                        add_edge(eid, dst, "affiliated_with", 0.8)

    # Curated mystery/covert entities that may redirect to novels or lack standalone infoboxes
    curated_entities: list[dict[str, Any]] = [
        {
            "entity_id": "the_dark_wheel",
            "canonical_name": "The Dark Wheel",
            "entity_kind": "institution",
            "allegiance": "Independent",
            "status": "unknown",
            "era": "3125-3312",
            "primary_arc_id": "outer_dynasty_mysteries",
            "short_gloss": "Legendary clandestine group of elite pilots rumored to guard the secret of Raxxla and operate from an unverified stealth station.",
            "aliases": ["dark wheel"],
            "record_body": (
                "The Dark Wheel is a rumored clandestine order of elite pilots associated with legends of Raxxla. "
                "While a public minor faction operates under the name in Shinrarta Dezhra, historical archives note "
                "no verified proof connecting that public group to the rumored covert circle or its hidden starport."
            ),
            "epistemic_status": "unverified_rumor",
        },
        {
            "entity_id": "the_club",
            "canonical_name": "The Club",
            "entity_kind": "institution",
            "allegiance": "Independent",
            "status": "unknown",
            "era": "3270-3312",
            "primary_arc_id": "outer_dynasty_mysteries",
            "short_gloss": "Clandestine supranational cabal alleged in Salome's recovered testimonies to manipulate superpower policy and Project Dynasty.",
            "aliases": ["club cabal"],
            "record_body": (
                "Recovered testimonies attributed to Rebecca Weston and Kahina Tijani Loren (Salome) allege that "
                "a shadow consortium known as The Club steered major galactic institutions, seeded Project Dynasty's "
                "contingency corridors, and managed humanity's preparation for Thargoid return from behind the scenes."
            ),
            "epistemic_status": "recovered_log",
        },
        {
            "entity_id": "project_dynasty",
            "canonical_name": "Project Dynasty",
            "entity_kind": "incident",
            "allegiance": "Independent",
            "status": "defunct",
            "era": "3270-3303",
            "primary_arc_id": "outer_dynasty_mysteries",
            "short_gloss": "Clandestine pre-3300 expedition seeding habitable contingency worlds across the Formidine Rift, Hawking's Gap, and the Conflux.",
            "aliases": ["dynasty expedition", "zurara"],
            "record_body": (
                "Project Dynasty was a covert contingency programme launched around 3270 to chart habitable worlds "
                "across the Formidine Rift, Hawking's Gap, and the Conflux ahead of a projected crisis in human space. "
                "Expedition crews aboard vessels such as the megaship Zurara were silenced after deploying navigation beacons."
            ),
            "epistemic_status": "recovered_log",
        },
        {
            "entity_id": "formidine_rift",
            "canonical_name": "Formidine Rift",
            "entity_kind": "location",
            "allegiance": "Independent",
            "status": "active",
            "era": "3270-3312",
            "primary_arc_id": "outer_dynasty_mysteries",
            "short_gloss": "Sparse deep-space frontier region where Project Dynasty navigation beacons and the derelict megaship Zurara were found.",
            "aliases": ["the rift"],
            "record_body": (
                "The Formidine Rift is a sparse outer-arm region beyond the Bubble containing abandoned Project Dynasty "
                "planetary bases, beacon networks, and the derelict megaship Zurara recovered in 3303."
            ),
            "epistemic_status": "recovered_log",
        },
    ]
    for ce in curated_entities:
        cid = ce["entity_id"]
        if cid not in entities_by_id:
            entities_by_id[cid] = {
                "entity_id": cid,
                "canonical_name": ce["canonical_name"],
                "entity_kind": ce["entity_kind"],
                "allegiance": ce["allegiance"],
                "status": ce["status"],
                "era": ce["era"],
                "primary_arc_id": ce["primary_arc_id"],
                "short_gloss": ce["short_gloss"],
                "aliases": ce["aliases"],
            }
            title_to_eid[ce["canonical_name"].lower()] = cid
            for a in ce["aliases"]:
                title_to_eid[a.lower()] = cid
            records.append(
                {
                    "record_id": f"outer_{cid}",
                    "source_kind": "dossier",
                    "epistemic_status": ce["epistemic_status"],
                    "canonical_ref": (
                        f"Unverified Dossier // {ce['canonical_name']}"
                        if ce["epistemic_status"] == "unverified_rumor"
                        else f"Recovered Archive // {ce['canonical_name']}"
                    ),
                    "title": ce["canonical_name"],
                    "year_galactic": 3270 if cid == "the_club" else None,
                    "date_iso": None,
                    "arc_id": ce["primary_arc_id"],
                    "license_origin": "ytec_original",
                    "source_attribution": None,
                    "body_text": ce["record_body"],
                    "entity_ids": [cid],
                }
            )

    # Guarantee key plural/synonym aliases resolve cleanly across outer arcs
    curated_aliases: dict[str, list[str]] = {
        "salvation": ["Caleb Wycherley"],
        "guardian": ["Guardians", "Guardian Constructs", "Constructs"],
        "thargoid": ["Thargoids", "Thargoid Titans", "Titans"],
        "intergalactic_naval_reserve_arm": ["INRA", "Mycoid"],
        "proteus_wave": ["Proteus Wave"],
        "azimuth_biotech": ["Azimuth", "Azimuth Biochemicals"],
        "ai_relics": ["AI Relic", "Pre-Ban AI"],
        "brewer_corporation": ["Brewer Corp", "Trailblazers"],
        "pilots_federation": ["Pilots' Federation"],
    }
    for eid_key, extra_al in curated_aliases.items():
        if eid_key in entities_by_id:
            existing_low = {a.lower() for a in entities_by_id[eid_key]["aliases"]}
            existing_low.add(entities_by_id[eid_key]["canonical_name"].lower())
            for alias in extra_al:
                if alias.lower() not in existing_low:
                    entities_by_id[eid_key]["aliases"].append(alias)
                    title_to_eid[alias.lower()] = eid_key
                    existing_low.add(alias.lower())

    # Curated high-signal cross-arc edges (guarantee causal links across eras)
    curated_links: list[tuple[str, str, str, float, int | None, int | None]] = [
        ("azimuth_biotech", "salvation", "led_by", 1.0, 3306, 3308),
        ("azimuth_biotech", "intergalactic_naval_reserve_arm", "affiliated_with", 0.95, 3125, 3308),
        ("proteus_wave", "hip_22460", "occurred_at", 1.0, 3308, 3308),
        ("azimuth_biotech", "thargoid", "opposed", 1.0, 3306, 3310),
        ("intergalactic_naval_reserve_arm", "thargoid", "opposed", 1.0, 3125, 3151),
        ("aegis", "thargoid", "opposed", 0.95, 3303, 3310),
        ("aegis", "azimuth_biotech", "opposed", 0.9, 3307, 3310),
        ("guardian", "thargoid", "opposed", 0.95, None, None),
        ("ai_relics", "guardian", "affiliated_with", 0.85, None, None),
        ("ram_tah", "guardian", "affiliated_with", 0.95, 3303, 3312),
        ("john_jameson", "intergalactic_naval_reserve_arm", "affiliated_with", 0.95, 3151, 3151),
        ("project_dynasty", "formidine_rift", "occurred_at", 0.95, 3270, 3303),
        ("the_dark_wheel", "raxxla", "affiliated_with", 0.95, None, None),
        ("the_club", "project_dynasty", "affiliated_with", 0.95, 3270, 3303),
        ("the_club", "salome", "opposed", 0.9, 3303, 3303),
    ]
    for src, dst, kind, w, ys, ye in curated_links:
        if src in entities_by_id and dst in entities_by_id:
            add_edge(src, dst, kind, w, ys, ye)

    return {
        "schema_version": 2,
        "scope": "outer_narrative_only",
        "arcs": OUTER_ARCS,
        "entities": sorted(entities_by_id.values(), key=lambda e: (e["entity_kind"], e["canonical_name"])),
        "records": records,
        "edges": list(edges.values()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Compile cached MediaWiki JSON into typed v2 Outer-Narrative Graph JSON + SQLite."
    )
    parser.add_argument(
        "--cache",
        default="relic-lab/work/wiki_cache/pages.json",
        help="Input pages.json produced by fetch_fandom_lore.py",
    )
    parser.add_argument(
        "--json-out",
        default="relic-lab/work/outer_narrative_graph.json",
        help="Output structured JSON graph.",
    )
    parser.add_argument(
        "--db-out",
        default="relic-lab/work/outer_narrative.sqlite",
        help="Output compiled SQLite v2 Narrative Graph database.",
    )
    args = parser.parse_args()

    cache_path = Path(args.cache)
    if not cache_path.exists():
        raise SystemExit(f"Cache file not found: {cache_path}. Run fetch_fandom_lore.py first.")

    graph = build_outer_graph(cache_path)
    json_out = Path(args.json_out)
    json_out.parent.mkdir(parents=True, exist_ok=True)
    json_out.write_text(json.dumps(graph, indent=2, ensure_ascii=False), encoding="utf-8")

    db_out = Path(args.db_out)
    if db_out.exists():
        db_out.unlink()
    vault = NarrativeLoreVault(db_out)
    counts = vault.load_seed_json(json_out)

    kind_counts = Counter(e["entity_kind"] for e in graph["entities"])
    edge_counts = Counter(e["edge_kind"] for e in graph["edges"])
    epistemic_counts = Counter(r["epistemic_status"] for r in graph["records"])

    print(f"Compiled outer-narrative vault -> {db_out}")
    print("Loaded:", counts)
    print("Entities by kind:", dict(sorted(kind_counts.items())))
    print("Edges by kind:", dict(sorted(edge_counts.items())))
    print("Records by epistemic_status:", dict(sorted(epistemic_counts.items())))

    # Quick smoke queries to verify actor/hierarchy separation
    for q in [
        "Who is Aisling Duval and what superpower does she belong to?",
        "What is the connection between Azimuth Biotech, Salvation, and HIP 22460?",
        "What do we know about Raxxla and The Dark Wheel?",
    ]:
        env = vault.query(q, top_k=3, max_arcs=2, token_budget=700)
        print(f"\n--- SMOKE QUERY: {q} ---")
        print("Matched entities:", env.matched_entities)
        print("Relations:", [(r.src_name, r.edge_kind, r.dst_name) for r in env.relations[:5]])
        print("Arcs:", [(a.arc_id, a.narrative_type, a.epistemic_status) for a in env.arcs])
        print("Approx tokens:", env.approx_tokens)

    vault.close()


if __name__ == "__main__":
    main()
