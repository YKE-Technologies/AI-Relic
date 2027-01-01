"""Plan 93 — Elite Dangerous WikiDump Ingestion & Dual-Channel Nadir Corpus Pipeline.

Reads a Fandom-exported Obsidian vault (default: sibling
`../Elite_Dangerous/WikiDump/elite_dangerous_vault`, ignoring `Attachments/`) and produces:
  1. `wiki_articles` + `wiki_links` tables inside `src-tauri/resources/lore_seed.sqlite`
     (preserving all existing primary Frontier lore tables).
  2. `relic-lab/work/wiki_corpus_attributed.jsonl` — section-chunked, diegetically cleaned
     corpus ready for Nadir RAG (`relic_lore_v1.sqlite`) and verifier-gated SFT/DPO,
     preserving out-of-character CC BY-SA 3.0 attribution (`source_url`, `contributors`,
     `external_refs`) on every chunk.
  3. `relic-lab/work/WIKI_DUMP_ATTRIBUTION.md` — full CC BY-SA 3.0 contributor & source ledger.
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

LICENSE_NAME = "CC BY-SA 3.0"
LICENSE_URL = "https://creativecommons.org/licenses/by-sa/3.0/"
WIKI_SOURCE_NAME = "Elite Dangerous Wiki (Fandom)"

TIER_A_FOLDERS = {
    "Lore & Factions",
    "Corporations",
    "Galaxy",
    "Alien life",
    "Organizations",
    "Federation",
    "Empire",
    "Alliance",
    "Megaships",
    "Capital Ships",
    "Powerplay",
    "Engineers",
    "Events",
    "Guardian",
    "Thargoids",
    "Galactic region",
    "Listening posts",
    "Planetary Outposts",
    "Stations",
    "Celestials",
    "Moons",
    "Points of Interest",
    "Anomaly",
    "Conflicts",
    "Constellations",
    "Galaxies",
    "Congressmen",
    "Federal key people",
    "Government agencies",
    "Pilots Federation",
    "Minor Factions",
    "Independent squadrons",
    "Imperial squadrons",
    "Federal squadrons",
    "Squadrons",
    "Community Expeditions",
    "Fiction",
    "Installation",
    "NPC Units",
    "Vessels",
    "Robots",
}

TIER_B_FOLDERS = {
    "Ships",
    "Equipment",
    "Core Internals",
    "Weapons",
    "AX Equipment",
    "Engineer Upgrades",
    "Engineer Upgrades for Pilot Equipment",
    "Pilot Equipment",
    "Experimental Effects",
    "Economy",
    "Chemical commodities",
    "Commerce",
    "Consumables",
    "Assets",
    "Data",
    "Material sources",
    "Signal Sources",
    "Surface Recon Vehicles",
    "Powerplay module",
    "Technology",
    "Interaction objects",
    "Elite Dangerous",
    "Elite Dangerous_ Odyssey",
    "Gameplay",
    "Guides",
    "Lists",
}

TIER_C_EXCLUDED_FOLDERS = {
    "Attachments",
    "Article stubs",
    "Disambiguations",
    "Uncategorized",
    "Citations needed",
    "Development",
    "Elite series",
    "Modding",
    "GUI",
    "User interface",
    "CQC",
    "Wookieepedia Featured articles",
    "Wookieepedia Good articles",
    "{{SITENAME}}",
    "Art Images",
    "Player Communities",
    "Player Minor Faction",
}

# Out-of-universe terms filtered out of Nadir's Zone 1 diegetic text chunks
OOU_SENTENCE_RE = re.compile(
    r"\b(fandom|wikia|wikipedia|elite dangerous wiki|reddit|frontier forums|frontier developments|"
    r"canonn\.science|inara|edsm|youtube|twitch|twitter|discord|patch \d|update \d+|"
    r"horizons? \d\.\d|odyssey alpha|beta \d|release notes|click the |right-side panel|"
    r"left-hand panel|in-game screen|gameplay mechanic|dlc|expansion pack|arx store|"
    r"developer livestream|dev diary|community manager)\b",
    re.IGNORECASE,
)

WIKILINK_RE = re.compile(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]")
EMBED_RE = re.compile(r"!\[\[[^\]]+\]\]")
REF_RE = re.compile(r"<ref[^>]*>(.*?)</ref>", re.IGNORECASE | re.DOTALL)
REF_SELF_RE = re.compile(r"<ref[^>]*/\s*>", re.IGNORECASE)
GALLERY_RE = re.compile(r"<gallery[^>]*>.*?</gallery>", re.IGNORECASE | re.DOTALL)
NOINCLUDE_RE = re.compile(r"<noinclude[^>]*>.*?</noinclude>", re.IGNORECASE | re.DOTALL)
TABBER_RE = re.compile(r"</?tabber[^>]*>", re.IGNORECASE)
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
HTML_TAG_RE = re.compile(
    r"</?(?:div|span|small|big|sup|sub|center|font|br|nowiki|references|table|tr|td|th|"
    r"abbr|p|code|u|blockquote|em|b|i|s|math|texturesize|includeonly|onlyinclude|hr)[^>]*>",
    re.IGNORECASE,
)
MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")
RAW_URL_RE = re.compile(r"https?://[^\s<>)\]]+")


def slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", name.strip()).strip("_").lower()
    return s or "untitled"


def parse_frontmatter(raw: str) -> tuple[dict[str, Any], str]:
    """Parses simple YAML frontmatter (scalars + bullet lists) using stdlib only."""
    if not raw.startswith("---"):
        return {}, raw
    lines = raw.splitlines()
    end_idx = None
    for i in range(1, min(len(lines), 400)):
        if lines[i].strip() == "---":
            end_idx = i
            break
    if end_idx is None:
        return {}, raw

    meta: dict[str, Any] = {}
    current_list_key: str | None = None
    for line in lines[1:end_idx]:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and current_list_key:
            val = stripped[2:].strip().strip('"').strip("'")
            if val:
                meta[current_list_key].append(val)
            continue
        m = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", stripped)
        if not m:
            continue
        key, val = m.group(1), m.group(2).strip()
        if val == "":
            meta[key] = []
            current_list_key = key
        else:
            current_list_key = None
            meta[key] = val.strip('"').strip("'")

    body = "\n".join(lines[end_idx + 1 :]).lstrip("\n")
    return meta, body


def strip_templates(text: str) -> str:
    """Removes MediaWiki {{...}} template invocations including shallow nesting."""
    out: list[str] = []
    i = 0
    depth = 0
    n = len(text)
    while i < n:
        if i + 1 < n and text[i] == "{" and text[i + 1] == "{":
            depth += 1
            i += 2
            continue
        if i + 1 < n and text[i] == "}" and text[i + 1] == "}" and depth > 0:
            depth -= 1
            i += 2
            continue
        if depth == 0:
            out.append(text[i])
        i += 1
    return "".join(out)


def convert_wikitables(text: str) -> str:
    """Converts MediaWiki `{| ... |}` tables into clean Markdown tables."""
    lines = text.splitlines()
    out: list[str] = []
    in_table = False
    headers: list[str] = []
    rows: list[list[str]] = []
    cur_row: list[str] = []

    def flush_table() -> None:
        nonlocal headers, rows, cur_row
        if cur_row:
            rows.append(cur_row)
            cur_row = []
        if not headers and rows:
            headers = rows.pop(0)
        # Drop empty columns (often stripped image columns)
        col_count = max([len(headers)] + [len(r) for r in rows], default=0)
        if col_count == 0:
            headers = []
            rows = []
            return
        norm_headers = [(headers[i] if i < len(headers) else "").strip() for i in range(col_count)]
        norm_rows = [[(r[i] if i < len(r) else "").strip() for i in range(col_count)] for r in rows]
        keep_cols = [
            idx
            for idx in range(col_count)
            if (norm_headers[idx] and norm_headers[idx].lower() != "image")
            or any(r[idx] for r in norm_rows)
        ]
        if not keep_cols:
            headers = []
            rows = []
            return
        h_cells = [norm_headers[i] or f"Col {i + 1}" for i in keep_cols]
        out.append("")
        out.append("| " + " | ".join(h_cells) + " |")
        out.append("| " + " | ".join(["---"] * len(h_cells)) + " |")
        for r in norm_rows:
            cells = [r[i].replace("|", "/") for i in keep_cols]
            if any(cells):
                out.append("| " + " | ".join(cells) + " |")
        out.append("")
        headers = []
        rows = []

    for line in lines:
        s = line.strip()
        if s.startswith("{|"):
            in_table = True
            headers = []
            rows = []
            cur_row = []
            continue
        if in_table:
            if s.startswith("|}"):
                flush_table()
                in_table = False
                continue
            if s.startswith("|-") or s.startswith("|+"):
                if cur_row:
                    rows.append(cur_row)
                    cur_row = []
                continue
            if s.startswith("!"):
                parts = [p.strip() for p in s[1:].split("!!")]
                for p in parts:
                    cell = p.split("|")[-1].strip() if "|" in p else p
                    headers.append(cell)
                continue
            if s.startswith("|"):
                parts = [p.strip() for p in s[1:].split("||")]
                for p in parts:
                    # Strip MediaWiki cell attributes like `colspan="2" | Text`
                    if "|" in p and not p.startswith("[["):
                        left, right = p.split("|", 1)
                        if "=" in left:
                            p = right.strip()
                    cur_row.append(p.strip())
                continue
            # Continuation line inside a cell
            if cur_row and s:
                cur_row[-1] = (cur_row[-1] + " " + s).strip()
            continue
        out.append(line)

    if in_table:
        flush_table()
    return "\n".join(out)


def clean_article_body(raw_body: str) -> tuple[str, list[dict[str, str]], list[str]]:
    """Cleans MediaWiki syntax, returning (markdown_body, references, outbound_link_titles)."""
    text = HTML_COMMENT_RE.sub("", raw_body)
    text = GALLERY_RE.sub("", text)
    text = NOINCLUDE_RE.sub("", text)
    text = TABBER_RE.sub("\n", text)
    text = EMBED_RE.sub("", text)

    references: list[dict[str, str]] = []
    seen_ref_urls: set[str] = set()

    def collect_ref(match: re.Match[str]) -> str:
        inner = match.group(1).strip()
        for label, url in MD_LINK_RE.findall(inner):
            if url not in seen_ref_urls:
                seen_ref_urls.add(url)
                references.append({"label": label.strip(), "url": url.strip()})
        if not MD_LINK_RE.search(inner):
            for url in RAW_URL_RE.findall(inner):
                if url not in seen_ref_urls:
                    seen_ref_urls.add(url)
                    references.append({"label": url.strip(), "url": url.strip()})
        return ""

    text = REF_RE.sub(collect_ref, text)
    text = REF_SELF_RE.sub("", text)
    text = strip_templates(text)
    text = re.sub(r"__[A-Z]+__", "", text)
    text = HTML_TAG_RE.sub(" ", text)

    outbound_links: list[str] = []
    seen_links: set[str] = set()

    def replace_wikilink(match: re.Match[str]) -> str:
        target = match.group(1).strip()
        label = (match.group(2) or target).strip()
        # Strip anchor fragments for slug linking
        base_target = target.split("#", 1)[0].strip()
        if base_target and not base_target.lower().startswith(("file:", "category:", "image:", "user:")):
            key = base_target.lower()
            if key not in seen_links:
                seen_links.add(key)
                outbound_links.append(base_target)
        return label

    text = WIKILINK_RE.sub(replace_wikilink, text)
    text = convert_wikitables(text)
    # Convert any leftover MediaWiki bold/italic apostrophes and stray braces
    text = re.sub(r"'''([^'\n]+)'''", r"**\1**", text)
    text = re.sub(r"''([^'\n]+)''", r"*\1*", text)
    text = text.replace("{{", "").replace("}}", "").replace("{|", "").replace("|}", "")

    # Trim trailing References / Gallery / Videos empty sections
    lines = [ln.rstrip() for ln in text.splitlines()]
    cleaned_lines: list[str] = []
    skip_section = False
    for ln in lines:
        hdr = re.match(r"^#{2,4}\s+(.*)$", ln.strip())
        if hdr:
            h_low = hdr.group(1).strip().lower()
            if h_low in {"gallery", "videos", "references", "external links", "media"}:
                skip_section = True
                continue
            skip_section = False
        if not skip_section:
            cleaned_lines.append(ln)

    cleaned = "\n".join(cleaned_lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned, references, outbound_links


def make_diegetic_text(text: str) -> str:
    """Removes out-of-universe sentences/URLs so Nadir Zone 1 RAG chunks stay strictly in-universe."""
    text = MD_LINK_RE.sub(r"\1", text)
    text = RAW_URL_RE.sub("", text)
    out_paras: list[str] = []
    for para in text.split("\n\n"):
        p = para.strip()
        if not p:
            continue
        if p.startswith("|") or p.startswith("#"):
            if not OOU_SENTENCE_RE.search(p):
                out_paras.append(p)
            continue
        sentences = re.split(r"(?<=[.!?])\s+", p)
        kept = [s for s in sentences if s.strip() and not OOU_SENTENCE_RE.search(s)]
        if kept:
            out_paras.append(" ".join(kept))
    return "\n\n".join(out_paras).strip()


def split_sections(title: str, body: str) -> list[tuple[str, str]]:
    """Splits a cleaned article into heading-scoped chunks (~1500 chars max per chunk)."""
    sections: list[tuple[str, list[str]]] = [("Overview", [])]
    for ln in body.splitlines():
        m = re.match(r"^#{2,3}\s+(.+)$", ln.strip())
        if m:
            sections.append((m.group(1).strip(), []))
        else:
            sections[-1][1].append(ln)

    chunks: list[tuple[str, str]] = []
    for heading, lines in sections:
        content = "\n".join(lines).strip()
        if len(content) < 40:
            continue
        if len(content) <= 1600:
            chunks.append((heading, content))
        else:
            buf: list[str] = []
            buf_len = 0
            part = 1
            for para in content.split("\n\n"):
                if buf_len + len(para) > 1500 and buf:
                    chunks.append((f"{heading} ({part})", "\n\n".join(buf)))
                    buf = []
                    buf_len = 0
                    part += 1
                buf.append(para)
                buf_len += len(para)
            if buf:
                lbl = heading if part == 1 else f"{heading} ({part})"
                chunks.append((lbl, "\n\n".join(buf)))
    return chunks


def extract_summary(body: str) -> str:
    # Prefer the first prose paragraph; fall back to first non-heading bullet/line
    for para in body.split("\n\n"):
        p = para.strip()
        if not p or p.startswith("#") or p.startswith("|") or p.startswith("- "):
            continue
        plain = re.sub(r"\*{1,3}([^*]+)\*{1,3}", r"\1", p)
        plain = re.sub(r"\s+", " ", plain).strip()
        if len(plain) >= 20:
            return plain[:280] + ("..." if len(plain) > 280 else "")
    for ln in body.splitlines():
        s = ln.strip().lstrip("-* ").strip()
        if not s or s.startswith("#") or s.startswith("|---"):
            continue
        if s.startswith("|"):
            s = " · ".join(c.strip() for c in s.strip("|").split("|") if c.strip())
        plain = re.sub(r"\*{1,3}([^*]+)\*{1,3}", r"\1", s)
        plain = re.sub(r"\s+", " ", plain).strip()
        if len(plain) >= 12:
            return plain[:280] + ("..." if len(plain) > 280 else "")
    return ""


def classify_folder(folder: str) -> str:
    if folder in TIER_A_FOLDERS:
        return "lore"
    if folder in TIER_B_FOLDERS:
        return "reference"
    if folder in TIER_C_EXCLUDED_FOLDERS:
        return "excluded"
    return "reference"


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest Elite Dangerous WikiDump into lore_seed.sqlite & Nadir corpus.")
    parser.add_argument(
        "--vault",
        type=Path,
        default=Path("../Elite_Dangerous/WikiDump/elite_dangerous_vault"),
        help="Path to elite_dangerous_vault directory.",
    )
    parser.add_argument(
        "--seed-db",
        type=Path,
        default=Path("src-tauri/resources/lore_seed.sqlite"),
        help="Path to bundled lore_seed.sqlite to update.",
    )
    parser.add_argument(
        "--corpus-out",
        type=Path,
        default=Path("relic-lab/work/wiki_corpus_attributed.jsonl"),
        help="Output path for Nadir-trainable attributed section chunks JSONL.",
    )
    parser.add_argument(
        "--attribution-out",
        type=Path,
        default=Path("relic-lab/work/WIKI_DUMP_ATTRIBUTION.md"),
        help="Output path for CC BY-SA attribution summary.",
    )
    args = parser.parse_args()

    vault_root: Path = args.vault.resolve()
    if not vault_root.is_dir():
        raise SystemExit(f"Vault directory not found: {vault_root}")

    articles: dict[str, dict[str, Any]] = {}
    title_to_slug: dict[str, str] = {}
    raw_links: list[tuple[str, str]] = []
    tier_counts: Counter[str] = Counter()
    folder_counts: Counter[str] = Counter()
    contributor_counts: Counter[str] = Counter()

    for md_path in sorted(vault_root.rglob("*.md")):
        rel = md_path.relative_to(vault_root)
        parts = rel.parts
        if len(parts) == 1:
            # Skip root-level attribution index files
            continue
        folder = parts[0]
        if folder == "Attachments" or folder.startswith("."):
            continue

        tier = classify_folder(folder)
        if tier == "excluded":
            tier_counts["excluded"] += 1
            continue

        try:
            raw = md_path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue

        meta, raw_body = parse_frontmatter(raw)
        title = str(meta.get("title") or md_path.stem).strip()
        if not title:
            continue
        slug = slugify(title)

        body, refs, links = clean_article_body(raw_body)
        words = len(body.split())
        if words < 25:
            tier_counts["too_short"] += 1
            continue

        source_url = str(
            meta.get("source")
            or f"https://elite-dangerous.fandom.com/wiki/{title.replace(' ', '_')}"
        ).strip()
        tags = meta.get("tags") if isinstance(meta.get("tags"), list) else [folder]
        contributors = (
            meta.get("contributors") if isinstance(meta.get("contributors"), list) else []
        )
        if not contributors:
            contributors = ["Elite Dangerous Wiki Community"]

        # Deduplicate by slug keeping the richer article
        if slug in articles and articles[slug]["word_count"] >= words:
            continue

        articles[slug] = {
            "slug": slug,
            "title": title,
            "category": folder,
            "tier": tier,
            "summary": extract_summary(body),
            "body": body,
            "tags": tags,
            "contributors": contributors,
            "references": refs,
            "source_url": source_url,
            "license": LICENSE_NAME,
            "word_count": words,
        }
        title_to_slug[title.lower()] = slug
        for tgt in links:
            raw_links.append((slug, tgt))

    # Count finalized tiers, folders, contributors
    for a in articles.values():
        tier_counts[a["tier"]] += 1
        folder_counts[a["category"]] += 1
        for c in a["contributors"]:
            contributor_counts[c] += 1

    # Resolve internal wikilink edges between ingested articles
    edges: set[tuple[str, str]] = set()
    for from_slug, target_title in raw_links:
        to_slug = title_to_slug.get(target_title.lower()) or slugify(target_title)
        if to_slug in articles and to_slug != from_slug:
            edges.add((from_slug, to_slug))

    # 1. Update src-tauri/resources/lore_seed.sqlite
    seed_db: Path = args.seed_db
    seed_db.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(seed_db)
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS wiki_articles (
            slug TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            tier TEXT NOT NULL DEFAULT 'lore',
            summary TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL,
            tags_json TEXT NOT NULL DEFAULT '[]',
            contributors_json TEXT NOT NULL DEFAULT '[]',
            references_json TEXT NOT NULL DEFAULT '[]',
            source_url TEXT NOT NULL,
            license TEXT NOT NULL DEFAULT 'CC BY-SA 3.0',
            word_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_wiki_articles_cat ON wiki_articles (category, title);
        CREATE TABLE IF NOT EXISTS wiki_links (
            from_slug TEXT NOT NULL,
            to_slug TEXT NOT NULL,
            PRIMARY KEY (from_slug, to_slug)
        );
        CREATE INDEX IF NOT EXISTS idx_wiki_links_to ON wiki_links (to_slug);
        DELETE FROM wiki_articles;
        DELETE FROM wiki_links;
        """
    )
    conn.executemany(
        """
        INSERT INTO wiki_articles (
            slug, title, category, tier, summary, body,
            tags_json, contributors_json, references_json,
            source_url, license, word_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                a["slug"],
                a["title"],
                a["category"],
                a["tier"],
                a["summary"],
                a["body"],
                json.dumps(a["tags"], ensure_ascii=False),
                json.dumps(a["contributors"], ensure_ascii=False),
                json.dumps(a["references"], ensure_ascii=False),
                a["source_url"],
                a["license"],
                a["word_count"],
            )
            for a in sorted(articles.values(), key=lambda x: x["title"].lower())
        ],
    )
    conn.executemany(
        "INSERT OR IGNORE INTO wiki_links (from_slug, to_slug) VALUES (?, ?)",
        sorted(edges),
    )
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    seed_mb = seed_db.stat().st_size / (1024 * 1024)

    # 2. Emit Nadir-trainable dual-channel JSONL corpus
    args.corpus_out.parent.mkdir(parents=True, exist_ok=True)
    outbound_by_slug: dict[str, list[str]] = defaultdict(list)
    for f_slug, t_slug in edges:
        outbound_by_slug[f_slug].append(t_slug)

    chunk_count = 0
    with args.corpus_out.open("w", encoding="utf-8") as fh:
        for a in sorted(articles.values(), key=lambda x: x["title"].lower()):
            diegetic_full = make_diegetic_text(a["body"])
            if len(diegetic_full.split()) < 20:
                continue
            for heading, chunk_text in split_sections(a["title"], diegetic_full):
                if len(chunk_text.split()) < 15:
                    continue
                sec_slug = slugify(heading)
                record = {
                    "ref_id": f"WIKI-ARCHIVE/{a['slug']}#{sec_slug}",
                    "slug": a["slug"],
                    "title": a["title"],
                    "category": a["category"],
                    "tier": a["tier"],
                    "section": heading,
                    "diegetic_text": chunk_text,
                    "outbound_links": sorted(outbound_by_slug.get(a["slug"], []))[:24],
                    "provenance": {
                        "source_name": WIKI_SOURCE_NAME,
                        "source_url": a["source_url"],
                        "license": LICENSE_NAME,
                        "license_url": LICENSE_URL,
                        "contributors": a["contributors"],
                        "external_refs": a["references"],
                    },
                }
                fh.write(json.dumps(record, ensure_ascii=False) + "\n")
                chunk_count += 1

    # 3. Emit CC BY-SA attribution manifest
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    top_contribs = contributor_counts.most_common(60)
    attr_lines = [
        "# Elite Dangerous Wiki Dump Attribution (CC BY-SA 3.0)",
        "",
        f"Generated: `{now_iso}`",
        "",
        f"Articles in `wiki_articles` and `wiki_corpus_attributed.jsonl` are adapted from the "
        f"**[{WIKI_SOURCE_NAME}](https://elite-dangerous.fandom.com/)** under **[{LICENSE_NAME}]({LICENSE_URL})**.",
        "",
        "Elite Dangerous lore, factions, ships, and terminology are copyright Frontier Developments plc.",
        "Every article row and Nadir corpus chunk retains its exact canonical wiki URL and per-page contributor list.",
        "",
        "## Corpus Summary",
        f"- **Ingested Articles:** {len(articles):,} (`lore`: {tier_counts['lore']:,}, `reference`: {tier_counts['reference']:,})",
        f"- **Excluded Meta/Stub Pages:** {tier_counts['excluded']:,} (+ {tier_counts['too_short']:,} < 25 words)",
        f"- **Internal Wikilink Graph Edges:** {len(edges):,}",
        f"- **Nadir Diegetic Section Chunks:** {chunk_count:,}",
        f"- **Bundled `lore_seed.sqlite` Size:** {seed_mb:.2f} MB",
        "",
        "## Top Categories",
        *[f"- `{cat}`: {cnt} articles" for cat, cnt in folder_counts.most_common(25)],
        "",
        "## Top Wiki Contributors Credited (by Article Count)",
        *[
            f"- [{name}](https://elite-dangerous.fandom.com/wiki/User:{name.replace(' ', '_')}) ({cnt} articles)"
            for name, cnt in top_contribs
        ],
        "",
    ]
    args.attribution_out.write_text("\n".join(attr_lines), encoding="utf-8")

    print(f"Ingested {len(articles)} wiki articles ({tier_counts['lore']} lore, {tier_counts['reference']} reference)")
    print(f"Excluded {tier_counts['excluded']} meta/stub pages + {tier_counts['too_short']} short pages")
    print(f"Built {len(edges)} wikilink graph edges")
    print(f"Exported {chunk_count} Nadir diegetic chunks -> {args.corpus_out}")
    print(f"Updated {seed_db} -> {seed_mb:.2f} MB")


if __name__ == "__main__":
    main()
