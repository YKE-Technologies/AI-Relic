"""Chronological Narrative Graph + Hybrid FTS5 / Unit-Hypersphere Lore Vault (GraphRAG-Lite).

Zero external dependencies required for core SQLite graph storage, FTS5 BM25 search,
IEEE-754 float16 unit-sphere cosine retrieval, Reciprocal Rank Fusion (RRF),
1-to-2 hop entity/arc expansion, and strict chronological context packing.

When `sentence-transformers` is installed in the training/RAG venv, pass
`embedder=SentenceTransformerEmbedder("BAAI/bge-small-en-v1.5")` to upgrade
from the deterministic hashed-subword baseline embedder to dense neural embeddings.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import struct
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable, Sequence

SCHEMA_PATH = Path(__file__).with_name("schema.sql")
DEFAULT_EMBED_DIM = 384

YEAR_RE = re.compile(r"\b(3[1-3]\d{2})\b")
BEACON_RE = re.compile(r"(?:beacon\s*#?\s*|#)(\d{3,4})\b", re.IGNORECASE)
TOKEN_RE = re.compile(r"[a-z0-9]+")

SEMANTIC_EDGE_KINDS: tuple[str, ...] = (
    "allegiance_to",
    "power_of",
    "led_by",
    "affiliated_with",
    "opposed",
    "occurred_at",
    "related_to",
)


def pack_f16_unit_vector(vec: Sequence[float]) -> bytes:
    """L2-normalizes `vec` onto the unit hypersphere S^{d-1} and packs as IEEE-754 float16."""
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        unit = [0.0] * len(vec)
    else:
        inv = 1.0 / norm
        unit = [v * inv for v in vec]
    return struct.pack(f"<{len(unit)}e", *unit)


def unpack_f16_vector(blob: bytes) -> tuple[float, ...]:
    count = len(blob) // 2
    return struct.unpack(f"<{count}e", blob)


def dot_product(a: Sequence[float], b: Sequence[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def hashed_ngram_embed(text: str, dim: int = DEFAULT_EMBED_DIM) -> list[float]:
    """Deterministic local fallback embedder (signed feature hashing over words + char trigrams).

    Produces reproducible L2-normalized vectors on S^{dim-1} with zero external packages.
    """
    vec = [0.0] * dim
    tokens = TOKEN_RE.findall(text.lower())
    features: list[tuple[str, float]] = []
    for tok in tokens:
        features.append((f"w:{tok}", 2.0))
        padded = f"<{tok}>"
        for i in range(max(0, len(padded) - 2)):
            features.append((f"c:{padded[i:i+3]}", 0.65))
    for i in range(len(tokens) - 1):
        features.append((f"b:{tokens[i]}_{tokens[i+1]}", 1.5))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        h = int.from_bytes(digest, "little")
        idx = h % dim
        sign = 1.0 if ((h >> 63) & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 1e-12:
        inv = 1.0 / norm
        vec = [v * inv for v in vec]
    return vec


@dataclass(frozen=True)
class LoreArc:
    arc_id: str
    title: str
    year_start: int
    year_end: int
    summary_spine: str
    priority_weight: float = 1.0
    narrative_type: str = "galactic_politics"
    epistemic_status: str = "public_record"


@dataclass(frozen=True)
class LoreEntity:
    entity_id: str
    canonical_name: str
    entity_kind: str
    allegiance: str | None = None
    status: str | None = None
    era: str | None = None
    primary_arc_id: str | None = None
    short_gloss: str = ""


@dataclass(frozen=True)
class LoreRelation:
    src_name: str
    edge_kind: str
    dst_name: str
    year_start: int | None = None
    year_end: int | None = None


@dataclass(frozen=True)
class RetrievedRecord:
    record_id: str
    source_kind: str
    canonical_ref: str
    title: str
    year_galactic: int | None
    date_iso: str | None
    arc_id: str | None
    license_origin: str
    body_text: str
    score: float
    epistemic_status: str = "public_record"


@dataclass
class NarrativeContextEnvelope:
    query: str
    matched_entities: list[str] = field(default_factory=list)
    expanded_entities: list[str] = field(default_factory=list)
    matched_years: list[int] = field(default_factory=list)
    entities: list[LoreEntity] = field(default_factory=list)
    relations: list[LoreRelation] = field(default_factory=list)
    arcs: list[LoreArc] = field(default_factory=list)
    records: list[RetrievedRecord] = field(default_factory=list)
    approx_tokens: int = 0

    def render_prompt_block(self, hip88323_state: str | None = None) -> str:
        """Formats typed entities, relations, arcs, and chronological records for LLM injection.

        Out-of-character attribution (wiki titles, license strings) is strictly excluded here.
        """
        sections: list[str] = []
        if self.entities:
            ent_lines = []
            for e in self.entities:
                meta = [e.entity_kind]
                if e.allegiance:
                    meta.append(f"allegiance={e.allegiance}")
                if e.status:
                    meta.append(f"status={e.status}")
                if e.era:
                    meta.append(f"era={e.era}")
                ent_lines.append(
                    f"- {e.canonical_name} [{', '.join(meta)}]: {e.short_gloss}"
                )
            sections.append("[ENTITIES]\n" + "\n".join(ent_lines))

        if self.relations:
            rel_lines = []
            for rel in self.relations:
                span = ""
                if rel.year_start and rel.year_end:
                    span = f" ({rel.year_start}-{rel.year_end})"
                elif rel.year_start:
                    span = f" ({rel.year_start}+)"
                rel_lines.append(
                    f"- {rel.src_name} --{rel.edge_kind}--> {rel.dst_name}{span}"
                )
            sections.append("[RELATIONS]\n" + "\n".join(rel_lines))

        if self.arcs:
            arc_lines = [
                f"- {a.title} [{a.narrative_type} | {a.epistemic_status} | {a.year_start}-{a.year_end}]: {a.summary_spine}"
                for a in self.arcs
            ]
            sections.append("[ARC_TIMELINE]\n" + "\n".join(arc_lines))

        if self.records:
            rec_lines = []
            for r in self.records:
                when = r.date_iso or (str(r.year_galactic) if r.year_galactic else "Undated")
                rec_lines.append(
                    f"[{when} | {r.source_kind} | {r.epistemic_status} | Ref: {r.canonical_ref}] {r.title}: {r.body_text}"
                )
            sections.append("[CANON_RECORDS]\n" + "\n".join(rec_lines))
        else:
            sections.append("[CANON_RECORDS]\n(No verified archive records matched this query.)")

        if hip88323_state:
            sections.append(f"[HIP_88323_STATE]\n{hip88323_state.strip()}")

        return "\n\n".join(sections)


class NarrativeLoreVault:
    def __init__(
        self,
        db_path: str | Path = ":memory:",
        embedder: Callable[[str], Sequence[float]] | None = None,
    ) -> None:
        self.db_path = str(db_path)
        self.embedder = embedder or hashed_ngram_embed
        self.conn = sqlite3.connect(self.db_path)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))

    def close(self) -> None:
        self.conn.close()

    def upsert_arc(self, arc: LoreArc) -> None:
        self.conn.execute(
            """
            INSERT INTO lore_arcs (
                arc_id, title, narrative_type, epistemic_status,
                year_start, year_end, summary_spine, priority_weight
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(arc_id) DO UPDATE SET
                title = excluded.title,
                narrative_type = excluded.narrative_type,
                epistemic_status = excluded.epistemic_status,
                year_start = excluded.year_start,
                year_end = excluded.year_end,
                summary_spine = excluded.summary_spine,
                priority_weight = excluded.priority_weight
            """,
            (
                arc.arc_id,
                arc.title,
                arc.narrative_type,
                arc.epistemic_status,
                arc.year_start,
                arc.year_end,
                arc.summary_spine,
                arc.priority_weight,
            ),
        )

    def upsert_entity(
        self,
        entity_id: str,
        canonical_name: str,
        entity_kind: str,
        primary_arc_id: str | None,
        short_gloss: str,
        aliases: Iterable[str] = (),
        *,
        allegiance: str | None = None,
        status: str | None = None,
        era: str | None = None,
    ) -> None:
        self.conn.execute(
            """
            INSERT INTO lore_entities (
                entity_id, canonical_name, entity_kind, allegiance,
                status, era, primary_arc_id, short_gloss
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(entity_id) DO UPDATE SET
                canonical_name = excluded.canonical_name,
                entity_kind = excluded.entity_kind,
                allegiance = COALESCE(excluded.allegiance, lore_entities.allegiance),
                status = COALESCE(excluded.status, lore_entities.status),
                era = COALESCE(excluded.era, lore_entities.era),
                primary_arc_id = COALESCE(excluded.primary_arc_id, lore_entities.primary_arc_id),
                short_gloss = excluded.short_gloss
            """,
            (
                entity_id,
                canonical_name,
                entity_kind,
                allegiance,
                status,
                era,
                primary_arc_id,
                short_gloss,
            ),
        )
        all_aliases = {canonical_name.strip().lower(), *(a.strip().lower() for a in aliases if a.strip())}
        for alias in all_aliases:
            self.conn.execute(
                """
                INSERT INTO lore_entity_aliases (alias_lower, entity_id)
                VALUES (?, ?)
                ON CONFLICT(alias_lower) DO UPDATE SET entity_id = excluded.entity_id
                """,
                (alias, entity_id),
            )
        if primary_arc_id:
            self.add_edge(entity_id, primary_arc_id, "belongs_to_arc", 1.0)

    def add_edge(
        self,
        src_id: str,
        dst_id: str,
        edge_kind: str,
        weight: float = 1.0,
        *,
        year_start: int | None = None,
        year_end: int | None = None,
    ) -> None:
        self.conn.execute(
            """
            INSERT INTO lore_edges (src_id, dst_id, edge_kind, year_start, year_end, weight)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(src_id, dst_id, edge_kind) DO UPDATE SET
                year_start = COALESCE(excluded.year_start, lore_edges.year_start),
                year_end = COALESCE(excluded.year_end, lore_edges.year_end),
                weight = excluded.weight
            """,
            (src_id, dst_id, edge_kind, year_start, year_end, weight),
        )

    def upsert_record(
        self,
        *,
        record_id: str,
        source_kind: str,
        canonical_ref: str,
        title: str,
        body_text: str,
        license_origin: str,
        epistemic_status: str = "public_record",
        source_attribution: str | None = None,
        year_galactic: int | None = None,
        date_iso: str | None = None,
        arc_id: str | None = None,
        entity_ids: Iterable[str] = (),
    ) -> None:
        embed_input = f"{title} {canonical_ref} {body_text}"
        emb_blob = pack_f16_unit_vector(self.embedder(embed_input))
        self.conn.execute(
            """
            INSERT INTO lore_records (
                record_id, source_kind, epistemic_status, canonical_ref, title,
                year_galactic, date_iso, arc_id, license_origin, source_attribution,
                body_text, embedding_f16
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(record_id) DO UPDATE SET
                source_kind = excluded.source_kind,
                epistemic_status = excluded.epistemic_status,
                canonical_ref = excluded.canonical_ref,
                title = excluded.title,
                year_galactic = excluded.year_galactic,
                date_iso = excluded.date_iso,
                arc_id = excluded.arc_id,
                license_origin = excluded.license_origin,
                source_attribution = excluded.source_attribution,
                body_text = excluded.body_text,
                embedding_f16 = excluded.embedding_f16
            """,
            (
                record_id,
                source_kind,
                epistemic_status,
                canonical_ref,
                title,
                year_galactic,
                date_iso,
                arc_id,
                license_origin,
                source_attribution,
                body_text,
                emb_blob,
            ),
        )
        if arc_id:
            self.add_edge(record_id, arc_id, "belongs_to_arc", 1.0)
        for eid in entity_ids:
            self.add_edge(record_id, eid, "mentions", 1.0)
            self.add_edge(eid, record_id, "mentioned_in", 1.0)

    def load_seed_json(self, seed_path: str | Path) -> dict[str, int]:
        payload = json.loads(Path(seed_path).read_text(encoding="utf-8"))
        for a in payload.get("arcs", []):
            self.upsert_arc(LoreArc(**a))
        for e in payload.get("entities", []):
            self.upsert_entity(
                entity_id=e["entity_id"],
                canonical_name=e["canonical_name"],
                entity_kind=e["entity_kind"],
                primary_arc_id=e.get("primary_arc_id"),
                short_gloss=e["short_gloss"],
                aliases=e.get("aliases", ()),
                allegiance=e.get("allegiance"),
                status=e.get("status"),
                era=e.get("era"),
            )
        for r in payload.get("records", []):
            self.upsert_record(
                record_id=r["record_id"],
                source_kind=r["source_kind"],
                epistemic_status=r.get("epistemic_status", "public_record"),
                canonical_ref=r["canonical_ref"],
                title=r["title"],
                body_text=r["body_text"],
                license_origin=r.get("license_origin", "ytec_original"),
                source_attribution=r.get("source_attribution"),
                year_galactic=r.get("year_galactic"),
                date_iso=r.get("date_iso"),
                arc_id=r.get("arc_id"),
                entity_ids=r.get("entity_ids", ()),
            )
        for edge in payload.get("edges", []):
            self.add_edge(
                edge["src_id"],
                edge["dst_id"],
                edge["edge_kind"],
                float(edge.get("weight", 1.0)),
                year_start=edge.get("year_start"),
                year_end=edge.get("year_end"),
            )
        self.conn.commit()
        return {
            "arcs": len(payload.get("arcs", [])),
            "entities": len(payload.get("entities", [])),
            "records": len(payload.get("records", [])),
            "edges": len(payload.get("edges", [])),
        }

    def match_entities(self, query: str) -> list[str]:
        q_lower = f" {query.lower()} "
        rows = self.conn.execute(
            "SELECT alias_lower, entity_id FROM lore_entity_aliases ORDER BY length(alias_lower) DESC"
        ).fetchall()
        matched: list[str] = []
        seen: set[str] = set()
        for row in rows:
            alias = row["alias_lower"]
            eid = row["entity_id"]
            if eid in seen:
                continue
            if re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", q_lower):
                matched.append(eid)
                seen.add(eid)
        return matched

    def query(
        self,
        query_text: str,
        *,
        top_k: int = 5,
        max_arcs: int = 2,
        token_budget: int = 1400,
    ) -> NarrativeContextEnvelope:
        matched_entities = self.match_entities(query_text)
        matched_years = sorted({int(y) for y in YEAR_RE.findall(query_text)})
        beacon_nums = BEACON_RE.findall(query_text)

        # 1. Sparse FTS5 lexical ranking
        clean_terms = TOKEN_RE.findall(query_text.lower())
        fts_ranks: dict[str, int] = {}
        if clean_terms:
            fts_query = " OR ".join(f'"{t}"' for t in clean_terms[:16])
            rows = self.conn.execute(
                """
                SELECT r.record_id
                FROM lore_records_fts f
                JOIN lore_records r ON r.rowid = f.rowid
                WHERE lore_records_fts MATCH ?
                ORDER BY bm25(lore_records_fts) ASC
                LIMIT 25
                """,
                (fts_query,),
            ).fetchall()
            for idx, row in enumerate(rows, start=1):
                fts_ranks[row["record_id"]] = idx

        # 2. Dense unit-hypersphere cosine similarity (only when query embedder matches stored vector space)
        stored_embedder = None
        try:
            meta_row = self.conn.execute(
                "SELECT value FROM vault_meta WHERE key = 'embedder'"
            ).fetchone()
            if meta_row:
                stored_embedder = str(meta_row["value"])
        except sqlite3.OperationalError:
            stored_embedder = None

        using_default_hash = self.embedder is hashed_ngram_embed
        vec_compatible = (
            stored_embedder is None
            or (using_default_hash and stored_embedder == "hashed_ngram_v1")
            or (not using_default_hash and stored_embedder != "hashed_ngram_v1")
        )

        all_records = self.conn.execute(
            """
            SELECT record_id, source_kind, epistemic_status, canonical_ref, title,
                   year_galactic, date_iso, arc_id, license_origin, body_text, embedding_f16
            FROM lore_records
            """
        ).fetchall()
        rec_by_id = {r["record_id"]: r for r in all_records}

        vec_ranks: dict[str, int] = {}
        if vec_compatible:
            q_vec = self.embedder(query_text)
            q_norm = math.sqrt(sum(v * v for v in q_vec))
            if q_norm > 1e-12:
                q_unit = [v / q_norm for v in q_vec]
            else:
                q_unit = list(q_vec)

            vec_scored: list[tuple[str, float]] = []
            for r in all_records:
                blob = r["embedding_f16"]
                if not blob:
                    continue
                r_vec = unpack_f16_vector(blob)
                if len(r_vec) != len(q_unit):
                    continue
                sim = dot_product(q_unit, r_vec)
                if sim > 0.08:
                    vec_scored.append((r["record_id"], sim))
            vec_scored.sort(key=lambda pair: pair[1], reverse=True)
            vec_ranks = {rid: idx for idx, (rid, _) in enumerate(vec_scored[:25], start=1)}

        # 3. 1-to-2 hop graph expansion from matched entities across all typed semantic edges
        entity_boosts: dict[str, float] = {}
        arc_votes: dict[str, float] = {}
        expanded_entities: list[str] = []
        entities_out: list[LoreEntity] = []
        relations_out: list[LoreRelation] = []

        if matched_entities:
            placeholders = ",".join("?" for _ in matched_entities)
            sem_placeholders = ",".join("?" for _ in SEMANTIC_EDGE_KINDS)
            # 1-hop related entities (symmetric traversal across typed edges)
            rel_rows = self.conn.execute(
                f"""
                SELECT src_id, dst_id, edge_kind, year_start, year_end, weight
                FROM lore_edges
                WHERE (src_id IN ({placeholders}) OR dst_id IN ({placeholders}))
                  AND edge_kind IN ({sem_placeholders})
                ORDER BY weight DESC
                LIMIT 24
                """,
                matched_entities + matched_entities + list(SEMANTIC_EDGE_KINDS),
            ).fetchall()
            matched_set = set(matched_entities)
            neighbor_ids: set[str] = set()
            for r in rel_rows:
                if r["src_id"] not in matched_set:
                    neighbor_ids.add(r["src_id"])
                if r["dst_id"] not in matched_set:
                    neighbor_ids.add(r["dst_id"])
            expanded_entities = sorted(neighbor_ids)

            # Hydrate matched entity cards + neighbor names for compact relation lines
            hydrate_ids = list(matched_set | neighbor_ids)
            h_ph = ",".join("?" for _ in hydrate_ids)
            ent_rows = self.conn.execute(
                f"""
                SELECT entity_id, canonical_name, entity_kind, allegiance,
                       status, era, primary_arc_id, short_gloss
                FROM lore_entities
                WHERE entity_id IN ({h_ph})
                """,
                hydrate_ids,
            ).fetchall()
            ent_by_id = {r["entity_id"]: LoreEntity(**dict(r)) for r in ent_rows}
            entities_out = [ent_by_id[eid] for eid in matched_entities if eid in ent_by_id][:6]

            for r in rel_rows[:8]:
                s_ent = ent_by_id.get(r["src_id"])
                d_ent = ent_by_id.get(r["dst_id"])
                if s_ent and d_ent:
                    relations_out.append(
                        LoreRelation(
                            src_name=s_ent.canonical_name,
                            edge_kind=r["edge_kind"],
                            dst_name=d_ent.canonical_name,
                            year_start=r["year_start"],
                            year_end=r["year_end"],
                        )
                    )

            # Direct records mentioning matched entities
            direct = self.conn.execute(
                f"""
                SELECT dst_id AS record_id, weight
                FROM lore_edges
                WHERE src_id IN ({placeholders}) AND edge_kind = 'mentioned_in'
                """,
                matched_entities,
            ).fetchall()
            for row in direct:
                rid = row["record_id"]
                entity_boosts[rid] = entity_boosts.get(rid, 0.0) + 0.014 * float(row["weight"])

            # Primary arcs for matched entities
            for eid in matched_entities:
                ent = ent_by_id.get(eid)
                if ent and ent.primary_arc_id:
                    arc_votes[ent.primary_arc_id] = arc_votes.get(ent.primary_arc_id, 0.0) + 4.0

            # 2-hop related entities -> records
            if expanded_entities:
                exp_ph = ",".join("?" for _ in expanded_entities)
                hop2 = self.conn.execute(
                    f"""
                    SELECT dst_id AS record_id, weight
                    FROM lore_edges
                    WHERE src_id IN ({exp_ph}) AND edge_kind = 'mentioned_in'
                    """,
                    expanded_entities,
                ).fetchall()
                for row in hop2:
                    rid = row["record_id"]
                    entity_boosts[rid] = entity_boosts.get(rid, 0.0) + 0.006 * float(row["weight"])

        # 4. Reciprocal Rank Fusion + Temporal / Beacon boosts
        candidate_ids = set(fts_ranks) | set(vec_ranks) | set(entity_boosts)
        scored: list[RetrievedRecord] = []
        k = 60.0
        for rid in candidate_ids:
            row = rec_by_id.get(rid)
            if row is None:
                continue
            score = 0.0
            if rid in fts_ranks:
                score += 0.55 / (k + fts_ranks[rid])
            if rid in vec_ranks:
                score += 0.45 / (k + vec_ranks[rid])
            score += entity_boosts.get(rid, 0.0)

            year = row["year_galactic"]
            if year is not None and matched_years:
                if year in matched_years:
                    score += 0.012
                elif any(abs(year - y) <= 2 for y in matched_years):
                    score += 0.005

            if beacon_nums:
                ref_low = (row["canonical_ref"] or "").lower()
                if any(bn in ref_low for bn in beacon_nums):
                    score += 0.025

            if score <= 0.0:
                continue

            scored.append(
                RetrievedRecord(
                    record_id=row["record_id"],
                    source_kind=row["source_kind"],
                    epistemic_status=row["epistemic_status"],
                    canonical_ref=row["canonical_ref"],
                    title=row["title"],
                    year_galactic=year,
                    date_iso=row["date_iso"],
                    arc_id=row["arc_id"],
                    license_origin=row["license_origin"],
                    body_text=row["body_text"],
                    score=score,
                )
            )

        scored.sort(key=lambda r: r.score, reverse=True)
        selected = scored[:top_k]

        for rec in selected:
            if rec.arc_id:
                arc_votes[rec.arc_id] = arc_votes.get(rec.arc_id, 0.0) + rec.score * 40.0

        # 5. Strictly sort selected records chronologically (Galactic Year ascending)
        selected.sort(
            key=lambda r: (
                r.year_galactic if r.year_galactic is not None else 9999,
                r.date_iso or "",
                r.record_id,
            )
        )

        # 6. Fetch dominant narrative arc spines
        ranked_arc_ids = [
            aid for aid, _ in sorted(arc_votes.items(), key=lambda kv: kv[1], reverse=True)
        ][:max_arcs]
        arcs: list[LoreArc] = []
        if ranked_arc_ids:
            placeholders = ",".join("?" for _ in ranked_arc_ids)
            arc_rows = self.conn.execute(
                f"""
                SELECT arc_id, title, narrative_type, epistemic_status,
                       year_start, year_end, summary_spine, priority_weight
                FROM lore_arcs
                WHERE arc_id IN ({placeholders})
                ORDER BY year_start ASC
                """,
                ranked_arc_ids,
            ).fetchall()
            arcs = [LoreArc(**dict(r)) for r in arc_rows]

        # 7. Token budget trim (rough 1 token ~= 4 chars)
        packed_records: list[RetrievedRecord] = []
        used_tokens = (
            sum((len(e.canonical_name) + len(e.short_gloss)) // 4 + 8 for e in entities_out)
            + len(relations_out) * 10
            + sum(len(a.summary_spine) // 4 + 16 for a in arcs)
        )
        for rec in selected:
            est = (len(rec.title) + len(rec.body_text) + len(rec.canonical_ref)) // 4 + 12
            if used_tokens + est > token_budget and packed_records:
                break
            packed_records.append(rec)
            used_tokens += est

        return NarrativeContextEnvelope(
            query=query_text,
            matched_entities=matched_entities,
            expanded_entities=expanded_entities,
            matched_years=matched_years,
            entities=entities_out,
            relations=relations_out,
            arcs=arcs,
            records=packed_records,
            approx_tokens=used_tokens,
        )
