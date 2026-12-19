"""Stage 1C: Strictly One-Way Read-Only Live GalNet Ingestor (Local SQLite RAG Only).

Pulls official GalNet dispatches from Frontier's public JSON:API feed
(`https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article`) into the local SQLite
Narrative Lore Vault (`source_kind='galnet'`, `epistemic_status='public_record'`,
`license_origin='frontier_galnet_rag_only'`).

IP & Guardrail boundary:
  - Strictly one-way read-only HTTP GET; transmits zero user/YTEC telemetry.
  - Stored ONLY in local SQLite RAG for runtime lookup; NEVER exported into SFT/DPO
    training datasets or neural weights.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

LAB_ROOT = Path(__file__).resolve().parents[1]
if str(LAB_ROOT) not in sys.path:
    sys.path.insert(0, str(LAB_ROOT))

from rag.graph_store import NarrativeLoreVault

GALNET_API_BASE = "https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article"
USER_AGENT = "AI-Relic-Local-Archive/1.0 (Read-Only GalNet Sync)"
TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")
DATE_RE = re.compile(r"(\d{4})-(\d{2})-(\d{2})")


def strip_html_clean(raw: str) -> str:
    text = re.sub(r"</p\s*>", "\n", raw, flags=re.IGNORECASE)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = TAG_RE.sub(" ", text)
    text = html.unescape(text)
    lines = [WS_RE.sub(" ", ln).strip() for ln in text.splitlines()]
    return " ".join(ln for ln in lines if ln)


def earth_to_galactic_date(iso_str: str | None) -> tuple[int | None, str | None]:
    if not iso_str:
        return None, None
    m = DATE_RE.search(iso_str)
    if not m:
        return None, None
    gyear = int(m.group(1)) + 1286
    return gyear, f"{gyear}-{m.group(2)}-{m.group(3)}"


def infer_arc_id(title: str, body: str) -> str:
    low = f"{title} {body}".lower()
    if any(k in low for k in ("trailblazer", "brewer", "colonis", "coloniz", "system architect")):
        return "outer_trailblazers_expansion"
    if any(k in low for k in ("thargoid", "titan", "azimuth", "salvation", "aegis", "seo jin-ae", "proteus")):
        return "outer_azimuth_titan_war"
    if any(k in low for k in ("guardian", "ram tah", "construct")):
        return "outer_guardians_constructs"
    if any(k in low for k in ("ai relic", "artificial intelligence")):
        return "outer_ai_ban_relics"
    if any(k in low for k in ("raxxla", "dark wheel", "dynasty", "formidine")):
        return "outer_dynasty_mysteries"
    return "outer_superpowers_politics"


def fetch_galnet_articles(limit: int = 80, timeout: int = 20) -> list[dict]:
    articles: list[dict] = []
    page_size = min(50, max(1, limit))
    next_url: str | None = (
        f"{GALNET_API_BASE}?sort=-published_at&page[limit]={page_size}"
    )

    while next_url and len(articles) < limit:
        req = urllib.request.Request(
            next_url,
            headers={"User-Agent": USER_AGENT, "Accept": "application/vnd.api+json"},
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        data = payload.get("data", [])
        if not data:
            break
        articles.extend(data)
        next_link = (payload.get("links") or {}).get("next")
        if isinstance(next_link, dict):
            next_url = next_link.get("href")
        elif isinstance(next_link, str):
            next_url = next_link
        else:
            next_url = None

    return articles[:limit]


def ingest_galnet_into_vault(vault: NarrativeLoreVault, limit: int = 80) -> dict[str, int]:
    raw_items = fetch_galnet_articles(limit=limit)
    ingested = 0
    linked_edges = 0

    for item in raw_items:
        attrs = item.get("attributes") or {}
        slug = str(attrs.get("field_slug") or item.get("id") or "").strip()
        title = str(attrs.get("title") or "").strip()
        body_obj = attrs.get("body") or {}
        raw_body = body_obj.get("processed") or body_obj.get("value") or ""
        body_text = strip_html_clean(str(raw_body))
        if not title or len(body_text) < 30:
            continue

        # Trim very long GalNet articles cleanly to keep SQLite compact & prompt-friendly
        if len(body_text) > 1200:
            cut = body_text[:1200].rsplit(".", 1)[0].strip()
            body_text = (cut + ".") if len(cut) > 200 else body_text[:1197].rstrip() + "..."

        pub = attrs.get("published_at") or attrs.get("created") or ""
        gyear, gdate = earth_to_galactic_date(str(pub))
        arc_id = infer_arc_id(title, body_text)
        matched_eids = vault.match_entities(f"{title} {body_text}")[:8]

        vault.upsert_record(
            record_id=f"galnet_{slug[:48]}",
            source_kind="galnet",
            epistemic_status="public_record",
            canonical_ref=f"GalNet Dispatch // {gdate or 'Archive'}",
            title=title,
            body_text=body_text,
            license_origin="frontier_galnet_rag_only",
            source_attribution=f"Frontier Developments GalNet ({slug})",
            year_galactic=gyear,
            date_iso=gdate,
            arc_id=arc_id,
            entity_ids=matched_eids,
        )
        ingested += 1
        linked_edges += len(matched_eids)

    vault.conn.commit()
    return {"fetched": len(raw_items), "ingested": ingested, "entity_links": linked_edges}


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest read-only live GalNet feed into SQLite vault")
    parser.add_argument("--db", default="relic-lab/work/relic_lore_v1.sqlite")
    parser.add_argument("--limit", type=int, default=80)
    args = parser.parse_args()

    vault = NarrativeLoreVault(args.db)
    try:
        stats = ingest_galnet_into_vault(vault, limit=args.limit)
        print("Live GalNet ingest:", stats)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"GalNet live endpoint unavailable ({exc}); keeping existing vault intact.")
    finally:
        vault.close()


if __name__ == "__main__":
    main()
