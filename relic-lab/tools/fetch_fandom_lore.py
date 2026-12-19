"""Polite, resumable MediaWiki Action API fetcher for Elite Dangerous outer-narrative research.

Pulls curated lore, superpower, Powerplay, character, institution, conflict, mystery,
and timeline pages from `elite-dangerous.fandom.com/api.php` into gitignored
`relic-lab/work/wiki_cache/pages.json`, quarantining verbatim `Category:GalNet`
articles and emitting out-of-character CC BY-SA 3.0 attribution to
`relic-lab/work/SOURCES_ATTRIBUTION.md`.

Zero external dependencies (pure Python 3 stdlib).
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

API_URL = "https://elite-dangerous.fandom.com/api.php"
USER_AGENT = "AI-Relic-Lab-Research/0.2 (non-commercial offline narrative graph research)"

DEFAULT_CATEGORIES: tuple[str, ...] = (
    "Category:Galactic Superpower",
    "Category:Power",
    "Category:Key people",
    "Category:Corporations",
    "Category:Organizations",
    "Category:Mysteries",
    "Category:Conflicts",
    "Category:Events",
    "Category:Timelines",
    "Category:Thargoids",
    "Category:Guardian",
    "Category:Megaships",
    "Category:Engineers",
)

# High-value outer-narrative anchors guaranteed to be fetched even if uncategorized
CORE_ANCHOR_TITLES: tuple[str, ...] = (
    "Federation",
    "Empire",
    "Alliance",
    "Independent",
    "Pilots Federation",
    "Galactic Cooperative",
    "Superpower",
    "Minor Faction",
    "Powerplay",
    "AI Relics",
    "Artificial Intelligence",
    "Salvation",
    "Caleb Wycherley",
    "Seo Jin-ae",
    "John Jameson",
    "Rebecca Weston",
    "Kahina Tijani Loren",
    "Salome",
    "Ram Tah",
    "Alba Tesreau",
    "Aden Tanner",
    "Aegis",
    "INRA",
    "Intergalactic Naval Reserve Arm",
    "Azimuth Biotech",
    "Azimuth Biochemicals",
    "Brewer Corporation",
    "Sirius Corporation",
    "Turner Research Group",
    "The Club",
    "The Dark Wheel",
    "Black Flight",
    "Raxxla",
    "Formidine Rift",
    "Project Dynasty",
    "California Nebula",
    "HIP 22460",
    "Proteus Wave",
    "Mycoid",
    "Thargoid",
    "Guardian",
    "Guardian Construct",
    "Second Thargoid War",
    "Thargoid Titan",
    "Adamastor",
    "Hesperus",
    "Zurara",
    "Sol",
    "Achenar",
    "Alioth",
)

# Categories excluded from Track A outer-narrative extraction
EXCLUDED_CATEGORIES = {
    "Category:GalNet",
    "Category:Player Minor Faction",
    "Category:Squadrons",
    "Category:Independent squadrons",
    "Category:Ships",
    "Category:Modules",
    "Category:Commodities",
    "Category:Controls",
    "Category:Real world",
}

FICTION_CATEGORY = "Category:Fiction"


def mw_api_get(params: dict[str, Any], timeout: int = 20) -> dict[str, Any]:
    q = dict(params, format="json")
    url = f"{API_URL}?{urllib.parse.urlencode(q)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def list_category_pages(category: str, delay_s: float = 0.2) -> list[str]:
    titles: list[str] = []
    cmcontinue: str | None = None
    while True:
        params: dict[str, Any] = {
            "action": "query",
            "list": "categorymembers",
            "cmtitle": category,
            "cmtype": "page",
            "cmlimit": "500",
        }
        if cmcontinue:
            params["cmcontinue"] = cmcontinue
        data = mw_api_get(params)
        for member in data.get("query", {}).get("categorymembers", []):
            if member.get("ns") == 0 and member.get("title"):
                titles.append(member["title"])
        cmcontinue = data.get("continue", {}).get("cmcontinue")
        if not cmcontinue:
            break
        time.sleep(delay_s)
    return titles


def fetch_pages_batch(titles: list[str]) -> list[dict[str, Any]]:
    """Fetches revisions, URLs, redirects, and complete categories for a batch of titles."""
    pages_acc: dict[str, dict[str, Any]] = {}
    redirects_to: dict[str, set[str]] = {}
    cont: dict[str, str] = {}

    while True:
        params: dict[str, Any] = {
            "action": "query",
            "titles": "|".join(titles),
            "redirects": "1",
            "prop": "revisions|categories|info",
            "rvprop": "ids|timestamp|content",
            "rvslots": "main",
            "cllimit": "max",
            "inprop": "url",
        }
        params.update(cont)
        data = mw_api_get(params)
        query = data.get("query", {})

        for redir in query.get("redirects", []):
            src = redir.get("from")
            dst = redir.get("to")
            if src and dst:
                redirects_to.setdefault(dst, set()).add(src)

        for page in query.get("pages", {}).values():
            if "missing" in page:
                continue
            title = page.get("title")
            if not title:
                continue
            entry = pages_acc.setdefault(
                title,
                {
                    "pageid": page.get("pageid"),
                    "title": title,
                    "fullurl": page.get("fullurl", ""),
                    "revid": None,
                    "timestamp": "",
                    "categories": set(),
                    "redirects_from": set(),
                    "wikitext": "",
                },
            )
            if page.get("fullurl"):
                entry["fullurl"] = page["fullurl"]
            revs = page.get("revisions") or []
            if revs and not entry["wikitext"]:
                rev = revs[0]
                entry["revid"] = rev.get("revid")
                entry["timestamp"] = rev.get("timestamp", "")
                entry["wikitext"] = rev.get("slots", {}).get("main", {}).get("*", "")
            for c in page.get("categories", []):
                if c.get("title"):
                    entry["categories"].add(c["title"])

        next_cont = data.get("continue")
        if not next_cont:
            break
        cont = {k: str(v) for k, v in next_cont.items() if k != "continue"}

    results: list[dict[str, Any]] = []
    for title, entry in pages_acc.items():
        results.append(
            {
                "pageid": entry["pageid"],
                "title": title,
                "fullurl": entry["fullurl"],
                "revid": entry["revid"],
                "timestamp": entry["timestamp"],
                "categories": sorted(entry["categories"]),
                "redirects_from": sorted(redirects_to.get(title, set())),
                "wikitext": entry["wikitext"],
            }
        )
    return results


def write_attribution_doc(pages: list[dict[str, Any]], out_path: Path) -> None:
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    lines = [
        "# Outer-Narrative Research Source Attribution (Out-of-Character)",
        "",
        f"Generated: `{now}`",
        "",
        "Structured entity metadata and historical summaries in the local research cache",
        "were compiled from community-authored articles on the Elite Dangerous Wiki",
        "(`https://elite-dangerous.fandom.com/`), licensed under **CC BY-SA 3.0**",
        "(https://creativecommons.org/licenses/by-sa/3.0/).",
        "",
        "Elite Dangerous lore, factions, characters, and terminology are copyright",
        "Frontier Developments plc. Verbatim GalNet articles and quoted Frontier prose",
        "are excluded/quarantined from Track A extraction.",
        "",
        "**Diegetic Firewall Rule:** None of the attribution strings or wiki URLs below",
        "are ever injected into the AI Relic's in-character prompt or dialogue.",
        "",
        f"## Cached Articles ({len(pages)})",
        "",
    ]
    for p in sorted(pages, key=lambda x: x["title"].lower()):
        lines.append(
            f"- [{p['title']}]({p.get('fullurl', '')}) (rev `{p.get('revid')}`, `{p.get('timestamp', '')}`)"
        )
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fetch curated Elite Dangerous outer-narrative pages via MediaWiki API."
    )
    parser.add_argument(
        "--out-dir",
        default="relic-lab/work/wiki_cache",
        help="Gitignored cache directory for raw JSON pages.",
    )
    parser.add_argument(
        "--attribution-out",
        default="relic-lab/work/SOURCES_ATTRIBUTION.md",
        help="Out-of-character CC BY-SA attribution file.",
    )
    parser.add_argument(
        "--include-fiction",
        action="store_true",
        help="Include Category:Fiction novel pages (excluded by default).",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.25,
        help="Polite delay in seconds between API requests.",
    )
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    discovered: set[str] = set(CORE_ANCHOR_TITLES)
    for cat in DEFAULT_CATEGORIES:
        members = list_category_pages(cat, delay_s=args.delay)
        print(f"  {cat}: {len(members)} pages")
        discovered.update(members)
        time.sleep(args.delay)

    sorted_titles = sorted(discovered)
    print(f"Fetching {len(sorted_titles)} unique candidate pages in batches of 40...")

    by_title: dict[str, dict[str, Any]] = {}
    quarantined_galnet = 0
    excluded_count = 0

    batch_size = 20
    for i in range(0, len(sorted_titles), batch_size):
        batch = sorted_titles[i : i + batch_size]
        pages = fetch_pages_batch(batch)
        for p in pages:
            cats = set(p["categories"])
            if "Category:GalNet" in cats:
                quarantined_galnet += 1
                continue
            if not args.include_fiction and FICTION_CATEGORY in cats:
                excluded_count += 1
                continue
            if cats & EXCLUDED_CATEGORIES and p["title"] not in CORE_ANCHOR_TITLES:
                excluded_count += 1
                continue
            existing = by_title.get(p["title"])
            if existing:
                existing["redirects_from"] = sorted(
                    set(existing["redirects_from"]) | set(p["redirects_from"])
                )
            else:
                by_title[p["title"]] = p
        time.sleep(args.delay)

    kept = sorted(by_title.values(), key=lambda x: x["title"].lower())
    cache_path = out_dir / "pages.json"
    cache_path.write_text(
        json.dumps(
            {
                "fetched_at": datetime.now(timezone.utc).isoformat(),
                "source": API_URL,
                "license": "CC BY-SA 3.0 (community articles); verbatim Frontier quotes quarantined",
                "page_count": len(kept),
                "quarantined_galnet": quarantined_galnet,
                "excluded_non_outer": excluded_count,
                "pages": kept,
            },
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    write_attribution_doc(kept, Path(args.attribution_out))
    print(
        f"Saved {len(kept)} outer-narrative pages to {cache_path} "
        f"(quarantined GalNet: {quarantined_galnet}, excluded non-outer: {excluded_count})."
    )


if __name__ == "__main__":
    main()
