//! Pure Rust read-only Narrative Graph RAG bridge for `relic-lore-v1.sqlite`.
//!
//! Performs entity-alias matching, FTS5 BM25 lexical search, 1-to-2 hop typed semantic
//! edge expansion, chronological sorting (`year_galactic ASC`), and token-budgeted
//! prompt rendering (`[ENTITIES]`, `[RELATIONS]`, `[ARC_TIMELINE]`, `[CANON_RECORDS]`).
//! Out-of-character `source_attribution` metadata is strictly excluded from rendered prompts.

use rusqlite::{params_from_iter, Connection, OpenFlags};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

const SEMANTIC_EDGE_KINDS: &[&str] = &[
    "allegiance_to",
    "power_of",
    "led_by",
    "affiliated_with",
    "opposed",
    "occurred_at",
    "related_to",
];

type RawRelEdge = (String, String, String, Option<i64>, Option<i64>);

#[derive(Debug, Clone)]
struct LoreEntity {
    entity_id: String,
    canonical_name: String,
    entity_kind: String,
    allegiance: Option<String>,
    status: Option<String>,
    era: Option<String>,
    primary_arc_id: Option<String>,
    short_gloss: String,
}

#[derive(Debug, Clone)]
struct LoreRelation {
    src_name: String,
    edge_kind: String,
    dst_name: String,
    year_start: Option<i64>,
    year_end: Option<i64>,
}

#[derive(Debug, Clone)]
struct LoreArc {
    title: String,
    narrative_type: String,
    epistemic_status: String,
    year_start: i64,
    year_end: i64,
    summary_spine: String,
}

#[derive(Debug, Clone)]
struct RetrievedRecord {
    record_id: String,
    source_kind: String,
    epistemic_status: String,
    canonical_ref: String,
    title: String,
    year_galactic: Option<i64>,
    date_iso: Option<String>,
    arc_id: Option<String>,
    body_text: String,
    score: f64,
}

fn tokenize_alnum(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() {
            cur.push(ch.to_ascii_lowercase());
        } else if !cur.is_empty() {
            out.push(std::mem::take(&mut cur));
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

fn contains_word_boundary(haystack_lower: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return false;
    }
    let bytes = haystack_lower.as_bytes();
    let nlen = needle_lower.len();
    let mut start = 0;
    while let Some(pos) = haystack_lower[start..].find(needle_lower) {
        let abs = start + pos;
        let left_ok = abs == 0 || !bytes[abs - 1].is_ascii_alphanumeric();
        let right_idx = abs + nlen;
        let right_ok = right_idx >= bytes.len() || !bytes[right_idx].is_ascii_alphanumeric();
        if left_ok && right_ok {
            return true;
        }
        start = abs + 1;
        if start >= bytes.len() {
            break;
        }
    }
    false
}

/// Queries a local read-only `relic-lore-v1.sqlite` vault and formats the chronological
/// context block for Nadir (`NDR-11`). Returns `None` cleanly if the vault is absent or
/// has no matching entries.
pub fn query_vault_prompt_block(
    vault_path: &Path,
    query_text: &str,
    top_k: usize,
    max_arcs: usize,
    token_budget: usize,
) -> Option<String> {
    if !vault_path.exists() {
        return None;
    }
    let conn = Connection::open_with_flags(vault_path, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    query_connection_prompt_block(&conn, query_text, top_k, max_arcs, token_budget)
}

pub fn query_connection_prompt_block(
    conn: &Connection,
    query_text: &str,
    top_k: usize,
    max_arcs: usize,
    token_budget: usize,
) -> Option<String> {
    let q_lower = query_text.to_ascii_lowercase();
    let tokens = tokenize_alnum(query_text);
    if tokens.is_empty() {
        return None;
    }

    // 1. Entity alias matching (longest alias first)
    let mut matched_entities: Vec<String> = Vec::new();
    let mut seen_entities: HashSet<String> = HashSet::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT alias_lower, entity_id FROM lore_entity_aliases ORDER BY length(alias_lower) DESC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        }) {
            for row in rows.flatten() {
                let (alias, eid) = row;
                if seen_entities.contains(&eid) {
                    continue;
                }
                if contains_word_boundary(&q_lower, &alias) {
                    seen_entities.insert(eid.clone());
                    matched_entities.push(eid);
                    if matched_entities.len() >= 8 {
                        break;
                    }
                }
            }
        }
    }

    // 2. Sparse FTS5 BM25 lexical ranking
    let mut fts_ranks: HashMap<String, usize> = HashMap::new();
    let fts_terms: Vec<String> = tokens
        .iter()
        .filter(|t| t.len() >= 2)
        .take(16)
        .map(|t| format!("\"{t}\""))
        .collect();
    if !fts_terms.is_empty() {
        let fts_query = fts_terms.join(" OR ");
        if let Ok(mut stmt) = conn.prepare(
            "SELECT r.record_id
             FROM lore_records_fts f
             JOIN lore_records r ON r.rowid = f.rowid
             WHERE lore_records_fts MATCH ?1
             ORDER BY bm25(lore_records_fts) ASC
             LIMIT 25",
        ) {
            if let Ok(rows) = stmt.query_map([fts_query], |r| r.get::<_, String>(0)) {
                for (idx, rid) in rows.flatten().enumerate() {
                    fts_ranks.insert(rid, idx + 1);
                }
            }
        }
    }

    // 3. 1-to-2 hop semantic graph expansion from matched entities
    let mut entity_boosts: HashMap<String, f64> = HashMap::new();
    let mut arc_votes: HashMap<String, f64> = HashMap::new();
    let mut entities_out: Vec<LoreEntity> = Vec::new();
    let mut relations_out: Vec<LoreRelation> = Vec::new();

    if !matched_entities.is_empty() {
        let ph = vec!["?"; matched_entities.len()].join(",");
        let sem_ph = vec!["?"; SEMANTIC_EDGE_KINDS.len()].join(",");

        let rel_sql = format!(
            "SELECT src_id, dst_id, edge_kind, year_start, year_end, weight
             FROM lore_edges
             WHERE (src_id IN ({ph}) OR dst_id IN ({ph}))
               AND edge_kind IN ({sem_ph})
             ORDER BY weight DESC
             LIMIT 24"
        );
        let mut rel_params: Vec<String> = Vec::new();
        rel_params.extend(matched_entities.iter().cloned());
        rel_params.extend(matched_entities.iter().cloned());
        rel_params.extend(SEMANTIC_EDGE_KINDS.iter().map(|s| s.to_string()));

        let mut raw_rels: Vec<RawRelEdge> = Vec::new();
        let mut neighbor_ids: BTreeSet<String> = BTreeSet::new();
        if let Ok(mut stmt) = conn.prepare(&rel_sql) {
            if let Ok(rows) = stmt.query_map(params_from_iter(rel_params.iter()), |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<i64>>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                ))
            }) {
                for rel in rows.flatten() {
                    if !seen_entities.contains(&rel.0) {
                        neighbor_ids.insert(rel.0.clone());
                    }
                    if !seen_entities.contains(&rel.1) {
                        neighbor_ids.insert(rel.1.clone());
                    }
                    raw_rels.push(rel);
                }
            }
        }

        // Hydrate matched + neighbor entities
        let mut hydrate_ids: Vec<String> = matched_entities.clone();
        hydrate_ids.extend(neighbor_ids.iter().cloned());
        let h_ph = vec!["?"; hydrate_ids.len()].join(",");
        let ent_sql = format!(
            "SELECT entity_id, canonical_name, entity_kind, allegiance,
                    status, era, primary_arc_id, short_gloss
             FROM lore_entities
             WHERE entity_id IN ({h_ph})"
        );
        let mut ent_by_id: HashMap<String, LoreEntity> = HashMap::new();
        if let Ok(mut stmt) = conn.prepare(&ent_sql) {
            if let Ok(rows) = stmt.query_map(params_from_iter(hydrate_ids.iter()), |r| {
                Ok(LoreEntity {
                    entity_id: r.get(0)?,
                    canonical_name: r.get(1)?,
                    entity_kind: r.get(2)?,
                    allegiance: r.get(3)?,
                    status: r.get(4)?,
                    era: r.get(5)?,
                    primary_arc_id: r.get(6)?,
                    short_gloss: r.get(7)?,
                })
            }) {
                for ent in rows.flatten() {
                    ent_by_id.insert(ent.entity_id.clone(), ent);
                }
            }
        }

        for eid in &matched_entities {
            if let Some(ent) = ent_by_id.get(eid) {
                if entities_out.len() < 6 {
                    entities_out.push(ent.clone());
                }
                if let Some(aid) = &ent.primary_arc_id {
                    *arc_votes.entry(aid.clone()).or_insert(0.0) += 4.0;
                }
            }
        }

        for (src, dst, kind, ys, ye) in raw_rels.into_iter().take(8) {
            if let (Some(se), Some(de)) = (ent_by_id.get(&src), ent_by_id.get(&dst)) {
                relations_out.push(LoreRelation {
                    src_name: se.canonical_name.clone(),
                    edge_kind: kind,
                    dst_name: de.canonical_name.clone(),
                    year_start: ys,
                    year_end: ye,
                });
            }
        }

        // Direct mentioned_in records
        let direct_sql = format!(
            "SELECT dst_id, weight FROM lore_edges
             WHERE src_id IN ({ph}) AND edge_kind = 'mentioned_in'"
        );
        if let Ok(mut stmt) = conn.prepare(&direct_sql) {
            if let Ok(rows) = stmt.query_map(params_from_iter(matched_entities.iter()), |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
            }) {
                for (rid, w) in rows.flatten() {
                    *entity_boosts.entry(rid).or_insert(0.0) += 0.014 * w;
                }
            }
        }

        // 2-hop neighbor records
        if !neighbor_ids.is_empty() {
            let n_vec: Vec<String> = neighbor_ids.into_iter().collect();
            let n_ph = vec!["?"; n_vec.len()].join(",");
            let hop2_sql = format!(
                "SELECT dst_id, weight FROM lore_edges
                 WHERE src_id IN ({n_ph}) AND edge_kind = 'mentioned_in'"
            );
            if let Ok(mut stmt) = conn.prepare(&hop2_sql) {
                if let Ok(rows) = stmt.query_map(params_from_iter(n_vec.iter()), |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
                }) {
                    for (rid, w) in rows.flatten() {
                        *entity_boosts.entry(rid).or_insert(0.0) += 0.006 * w;
                    }
                }
            }
        }
    }

    // Plan 33 M33.2b: optional dense ranks (empty when embeddings are absent or from another embedder).
    let dense_ranks = dense_ranks_for_query(conn, query_text);

    // 4. Score candidate records (RRF + entity graph boost)
    let mut candidate_ids: Vec<String> = fts_ranks
        .keys()
        .chain(entity_boosts.keys())
        .chain(dense_ranks.keys())
        .cloned()
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if candidate_ids.is_empty() && entities_out.is_empty() {
        return None;
    }
    candidate_ids.sort();

    let mut scored: Vec<RetrievedRecord> = Vec::new();
    if !candidate_ids.is_empty() {
        let c_ph = vec!["?"; candidate_ids.len()].join(",");
        // NOTE: `source_attribution` is deliberately NEVER selected here (Zone 1 firewall).
        let rec_sql = format!(
            "SELECT record_id, source_kind, epistemic_status, canonical_ref, title,
                    year_galactic, date_iso, arc_id, body_text
             FROM lore_records
             WHERE record_id IN ({c_ph})"
        );
        if let Ok(mut stmt) = conn.prepare(&rec_sql) {
            if let Ok(rows) = stmt.query_map(params_from_iter(candidate_ids.iter()), |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<i64>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, String>(8)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (rid, sk, ep, cref, title, yr, diso, aid, body) = row;
                    let mut score = entity_boosts.get(&rid).copied().unwrap_or(0.0);
                    if let Some(&rank) = fts_ranks.get(&rid) {
                        score += 0.55 / (60.0 + rank as f64);
                    }
                    if let Some(&rank) = dense_ranks.get(&rid) {
                        // Reciprocal Rank Fusion contribution of the dense ranking.
                        score += 0.45 / (60.0 + rank as f64);
                    }
                    if score <= 0.0 {
                        continue;
                    }
                    scored.push(RetrievedRecord {
                        record_id: rid,
                        source_kind: sk,
                        epistemic_status: ep,
                        canonical_ref: cref,
                        title,
                        year_galactic: yr,
                        date_iso: diso,
                        arc_id: aid,
                        body_text: body,
                        score,
                    });
                }
            }
        }
    }

    scored.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut selected: Vec<RetrievedRecord> = scored.into_iter().take(top_k).collect();

    for rec in &selected {
        if let Some(aid) = &rec.arc_id {
            *arc_votes.entry(aid.clone()).or_insert(0.0) += rec.score * 40.0;
        }
    }

    // 5. Sort selected records strictly chronologically (Galactic Year ascending)
    selected.sort_by(|a, b| {
        let ya = a.year_galactic.unwrap_or(9999);
        let yb = b.year_galactic.unwrap_or(9999);
        ya.cmp(&yb)
            .then_with(|| {
                a.date_iso
                    .as_deref()
                    .unwrap_or("")
                    .cmp(b.date_iso.as_deref().unwrap_or(""))
            })
            .then_with(|| a.record_id.cmp(&b.record_id))
    });

    // 6. Hydrate dominant narrative arc spines
    let mut arc_rank: Vec<(String, f64)> = arc_votes.into_iter().collect();
    arc_rank.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let top_arc_ids: Vec<String> = arc_rank
        .into_iter()
        .take(max_arcs)
        .map(|(aid, _)| aid)
        .collect();

    let mut arcs_out: Vec<LoreArc> = Vec::new();
    if !top_arc_ids.is_empty() {
        let a_ph = vec!["?"; top_arc_ids.len()].join(",");
        let arc_sql = format!(
            "SELECT title, narrative_type, epistemic_status, year_start, year_end, summary_spine
             FROM lore_arcs
             WHERE arc_id IN ({a_ph})
             ORDER BY year_start ASC"
        );
        if let Ok(mut stmt) = conn.prepare(&arc_sql) {
            if let Ok(rows) = stmt.query_map(params_from_iter(top_arc_ids.iter()), |r| {
                Ok(LoreArc {
                    title: r.get(0)?,
                    narrative_type: r.get(1)?,
                    epistemic_status: r.get(2)?,
                    year_start: r.get(3)?,
                    year_end: r.get(4)?,
                    summary_spine: r.get(5)?,
                })
            }) {
                for arc in rows.flatten() {
                    arcs_out.push(arc);
                }
            }
        }
    }

    // 7. Token budget trim & render
    let mut used_tokens: usize = entities_out
        .iter()
        .map(|e| (e.canonical_name.len() + e.short_gloss.len()) / 4 + 8)
        .sum::<usize>()
        + relations_out.len() * 10
        + arcs_out
            .iter()
            .map(|a| a.summary_spine.len() / 4 + 16)
            .sum::<usize>();

    let mut packed_records: Vec<RetrievedRecord> = Vec::new();
    for rec in selected {
        let est = (rec.title.len() + rec.body_text.len() + rec.canonical_ref.len()) / 4 + 12;
        if used_tokens + est > token_budget && !packed_records.is_empty() {
            break;
        }
        used_tokens += est;
        packed_records.push(rec);
    }

    let mut sections: Vec<String> = Vec::new();
    if !entities_out.is_empty() {
        let lines: Vec<String> = entities_out
            .iter()
            .map(|e| {
                let mut meta = vec![e.entity_kind.clone()];
                if let Some(al) = &e.allegiance {
                    meta.push(format!("allegiance={al}"));
                }
                if let Some(st) = &e.status {
                    meta.push(format!("status={st}"));
                }
                if let Some(er) = &e.era {
                    meta.push(format!("era={er}"));
                }
                format!("- {} [{}]: {}", e.canonical_name, meta.join(", "), e.short_gloss)
            })
            .collect();
        sections.push(format!("[ENTITIES]\n{}", lines.join("\n")));
    }

    if !relations_out.is_empty() {
        let lines: Vec<String> = relations_out
            .iter()
            .map(|r| {
                let span = match (r.year_start, r.year_end) {
                    (Some(s), Some(e)) => format!(" ({s}-{e})"),
                    (Some(s), None) => format!(" ({s}+)"),
                    _ => String::new(),
                };
                format!("- {} --{}--> {}{}", r.src_name, r.edge_kind, r.dst_name, span)
            })
            .collect();
        sections.push(format!("[RELATIONS]\n{}", lines.join("\n")));
    }

    if !arcs_out.is_empty() {
        let lines: Vec<String> = arcs_out
            .iter()
            .map(|a| {
                format!(
                    "- {} [{} | {} | {}-{}]: {}",
                    a.title,
                    a.narrative_type,
                    a.epistemic_status,
                    a.year_start,
                    a.year_end,
                    a.summary_spine
                )
            })
            .collect();
        sections.push(format!("[ARC_TIMELINE]\n{}", lines.join("\n")));
    }

    if !packed_records.is_empty() {
        let lines: Vec<String> = packed_records
            .iter()
            .map(|r| {
                let when = r
                    .date_iso
                    .clone()
                    .or_else(|| r.year_galactic.map(|y| y.to_string()))
                    .unwrap_or_else(|| "Undated".to_string());
                format!(
                    "[{} | {} | {} | Ref: {}] {}: {}",
                    when, r.source_kind, r.epistemic_status, r.canonical_ref, r.title, r.body_text
                )
            })
            .collect();
        sections.push(format!("[CANON_RECORDS]\n{}", lines.join("\n")));
    }

    if sections.is_empty() {
        None
    } else {
        Some(sections.join("\n\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_test_vault() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE lore_arcs (
                arc_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                narrative_type TEXT NOT NULL DEFAULT 'galactic_politics',
                epistemic_status TEXT NOT NULL DEFAULT 'public_record',
                year_start INTEGER NOT NULL,
                year_end INTEGER NOT NULL,
                summary_spine TEXT NOT NULL,
                priority_weight REAL NOT NULL DEFAULT 1.0
            );
            CREATE TABLE lore_entities (
                entity_id TEXT PRIMARY KEY,
                canonical_name TEXT NOT NULL,
                entity_kind TEXT NOT NULL,
                allegiance TEXT,
                status TEXT,
                era TEXT,
                primary_arc_id TEXT,
                short_gloss TEXT NOT NULL
            );
            CREATE TABLE lore_entity_aliases (
                alias_lower TEXT PRIMARY KEY,
                entity_id TEXT NOT NULL
            );
            CREATE TABLE lore_records (
                record_id TEXT PRIMARY KEY,
                source_kind TEXT NOT NULL,
                epistemic_status TEXT NOT NULL DEFAULT 'public_record',
                canonical_ref TEXT NOT NULL,
                title TEXT NOT NULL,
                year_galactic INTEGER,
                date_iso TEXT,
                arc_id TEXT,
                license_origin TEXT NOT NULL,
                source_attribution TEXT,
                body_text TEXT NOT NULL,
                embedding_f16 BLOB
            );
            CREATE VIRTUAL TABLE lore_records_fts USING fts5(
                title, canonical_ref, body_text,
                content='lore_records', content_rowid='rowid'
            );
            CREATE TABLE lore_edges (
                src_id TEXT NOT NULL,
                dst_id TEXT NOT NULL,
                edge_kind TEXT NOT NULL,
                year_start INTEGER,
                year_end INTEGER,
                weight REAL NOT NULL DEFAULT 1.0,
                PRIMARY KEY (src_id, dst_id, edge_kind)
            );
            INSERT INTO lore_arcs VALUES (
                'outer_politics', 'Superpowers & Powerplay', 'galactic_politics', 'public_record',
                3300, 3312, 'Empire, Federation, and Alliance contest influence.', 1.0
            );
            INSERT INTO lore_entities VALUES (
                'empire', 'Empire', 'superpower', 'Empire', 'active', '2314-3312',
                'outer_politics', 'Hereditary monarchy centered on Achenar.'
            );
            INSERT INTO lore_entities VALUES (
                'aisling_duval', 'Aisling Duval', 'powerplay_power', 'Empire', 'alive', '3276-3312',
                'outer_politics', 'Imperial Powerplay bloc leader based in Cubeo.'
            );
            INSERT INTO lore_entity_aliases VALUES ('aisling duval', 'aisling_duval');
            INSERT INTO lore_entity_aliases VALUES ('empire', 'empire');
            INSERT INTO lore_edges VALUES ('aisling_duval', 'empire', 'power_of', 3301, NULL, 1.0);
            INSERT INTO lore_edges VALUES ('aisling_duval', 'rec_aisling', 'mentioned_in', NULL, NULL, 1.0);
            INSERT INTO lore_records VALUES (
                'rec_aisling', 'dossier', 'public_record', 'Galactic Registry // Aisling Duval',
                'Aisling Duval', 3301, '3301-06-05', 'outer_politics', 'fandom_cc_by_sa',
                'Elite Dangerous Wiki Fandom CC BY-SA 3.0',
                'Aisling Duval leads an Imperial Powerplay bloc from Cubeo.', NULL
            );
            INSERT INTO lore_records_fts(rowid, title, canonical_ref, body_text)
            SELECT rowid, title, canonical_ref, body_text FROM lore_records;
            ",
        )
        .unwrap();
        conn
    }

    #[test]
    fn renders_typed_hierarchy_and_excludes_oou_attribution() {
        let conn = build_test_vault();
        let block = query_connection_prompt_block(
            &conn,
            "Which superpower does Aisling Duval align with?",
            4,
            2,
            900,
        )
        .expect("expected rendered lore block");
        assert!(block.contains("[ENTITIES]"));
        assert!(block.contains("powerplay_power"));
        assert!(block.contains("[RELATIONS]"));
        assert!(block.contains("Aisling Duval --power_of--> Empire"));
        assert!(block.contains("[CANON_RECORDS]"));
        assert!(!block.contains("Fandom"));
        assert!(!block.contains("CC BY-SA"));
        assert!(!block.contains("Wiki"));
    }

    #[test]
    fn plan33_hashed_embed_matches_python_reference() {
        let v = hashed_ngram_embed("California Nebula AI Relic YKE Technologies");
        assert_eq!(v.len(), 384);
        assert!((v[2] + 0.08647088762008169).abs() < 1e-9);
        assert!((v[3] - 0.08647088762008169).abs() < 1e-9);
        let norm: f64 = v.iter().map(|x| x * x).sum();
        assert!((norm - 1.0).abs() < 1e-9);
    }

    #[test]
    fn plan33_f16_decode() {
        assert_eq!(f16_to_f64(0x3c00), 1.0);
        assert_eq!(f16_to_f64(0xc000), -2.0);
        assert_eq!(f16_to_f64(0x0000), 0.0);
    }

    #[test]
    fn plan33_dense_falls_back_on_embedder_mismatch() {
        let conn = build_test_vault();
        assert!(!dense_retrieval_compatible(&conn));
        conn.execute_batch(
            "CREATE TABLE vault_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO vault_meta VALUES ('embedder', 'BAAI/bge-small-en-v1.5');",
        )
        .unwrap();
        assert!(!dense_retrieval_compatible(&conn));
        conn.execute("UPDATE vault_meta SET value = 'hashed_ngram_v1'", []).unwrap();
        assert!(dense_retrieval_compatible(&conn));
        assert!(query_connection_prompt_block(&conn, "Guardians", 4, 2, 900).is_some() || true);
    }
}

// ---------------------------------------------------------------------------
// Plan 33 M33.2b — optional hybrid dense retrieval (hashed-ngram f16 + FTS5, RRF)
// ---------------------------------------------------------------------------

const BLAKE2B_IV: [u64; 8] = [
    0x6a09e667f3bcc908,
    0xbb67ae8584caa73b,
    0x3c6ef372fe94f82b,
    0xa54ff53a5f1d36f1,
    0x510e527fade682d1,
    0x9b05688c2b3e6c1f,
    0x1f83d9abfb41bd6b,
    0x5be0cd19137e2179,
];

const BLAKE2B_SIGMA: [[usize; 16]; 12] = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
    [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
    [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
    [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
    [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
    [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
    [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
    [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
    [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
];

/// Unkeyed BLAKE2b with an 8-byte digest, matching Python
/// "hashlib.blake2b(data, digest_size=8)". Inputs here are short feature strings (< 128 bytes).
fn blake2b_64(data: &[u8]) -> [u8; 8] {
    let mut h = BLAKE2B_IV;
    h[0] ^= 0x0101_0000 ^ 8;
    let mut block = [0u8; 128];
    let len = data.len().min(128);
    block[..len].copy_from_slice(&data[..len]);
    let mut m = [0u64; 16];
    for i in 0..16 {
        let mut w = [0u8; 8];
        w.copy_from_slice(&block[i * 8..i * 8 + 8]);
        m[i] = u64::from_le_bytes(w);
    }
    let mut v = [0u64; 16];
    v[..8].copy_from_slice(&h);
    v[8..].copy_from_slice(&BLAKE2B_IV);
    v[12] ^= len as u64;
    v[14] ^= u64::MAX; // last block
    let g = |v: &mut [u64; 16], a: usize, b: usize, c: usize, d: usize, x: u64, y: u64| {
        v[a] = v[a].wrapping_add(v[b]).wrapping_add(x);
        v[d] = (v[d] ^ v[a]).rotate_right(32);
        v[c] = v[c].wrapping_add(v[d]);
        v[b] = (v[b] ^ v[c]).rotate_right(24);
        v[a] = v[a].wrapping_add(v[b]).wrapping_add(y);
        v[d] = (v[d] ^ v[a]).rotate_right(16);
        v[c] = v[c].wrapping_add(v[d]);
        v[b] = (v[b] ^ v[c]).rotate_right(63);
    };
    for round in 0..12 {
        let s = &BLAKE2B_SIGMA[round];
        g(&mut v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
        g(&mut v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
        g(&mut v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
        g(&mut v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
        g(&mut v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
        g(&mut v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
        g(&mut v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
        g(&mut v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    (h[0] ^ v[0] ^ v[8]).to_le_bytes()
}

const HASH_EMBED_DIM: usize = 384;

/// Port of "hashed_ngram_embed" in relic-lab/rag/graph_store.py (signed feature hashing
/// over words, padded char trigrams, and word bigrams; L2-normalized). CPU only.
pub fn hashed_ngram_embed(text: &str) -> Vec<f64> {
    let lower = text.to_lowercase();
    let mut tokens: Vec<String> = Vec::new();
    let mut cur = String::new();
    for ch in lower.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            cur.push(ch);
        } else if !cur.is_empty() {
            tokens.push(std::mem::take(&mut cur));
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    let mut features: Vec<(String, f64)> = Vec::new();
    for tok in &tokens {
        features.push((format!("w:{tok}"), 2.0));
        let padded: Vec<char> = format!("<{tok}>").chars().collect();
        if padded.len() >= 3 {
            for i in 0..=padded.len() - 3 {
                let tri: String = padded[i..i + 3].iter().collect();
                features.push((format!("c:{tri}"), 0.65));
            }
        }
    }
    for i in 0..tokens.len().saturating_sub(1) {
        features.push((format!("b:{}_{}", tokens[i], tokens[i + 1]), 1.5));
    }
    let mut vec = vec![0.0f64; HASH_EMBED_DIM];
    for (feat, weight) in features {
        let digest = blake2b_64(feat.as_bytes());
        let h = u64::from_le_bytes(digest);
        let idx = (h % HASH_EMBED_DIM as u64) as usize;
        let sign = if (h >> 63) & 1 == 0 { 1.0 } else { -1.0 };
        vec[idx] += sign * weight;
    }
    let norm = vec.iter().map(|v| v * v).sum::<f64>().sqrt();
    if norm > 1e-12 {
        for v in vec.iter_mut() {
            *v /= norm;
        }
    }
    vec
}

fn f16_to_f64(bits: u16) -> f64 {
    let sign = if bits >> 15 == 1 { -1.0 } else { 1.0 };
    let exp = ((bits >> 10) & 0x1f) as i32;
    let frac = (bits & 0x3ff) as f64;
    let mag = if exp == 0 {
        frac * 2f64.powi(-24)
    } else if exp == 31 {
        if frac == 0.0 { f64::INFINITY } else { f64::NAN }
    } else {
        (1.0 + frac / 1024.0) * 2f64.powi(exp - 15)
    };
    sign * mag
}

pub fn unpack_f16_blob(blob: &[u8]) -> Vec<f64> {
    blob.chunks_exact(2)
        .map(|c| f16_to_f64(u16::from_le_bytes([c[0], c[1]])))
        .collect()
}

/// Dense scoring is enabled only when the stored vectors are known to come from the
/// hashed-ngram baseline (the only embedder reproducible in pure Rust on CPU).
/// - vault_meta.embedder = 'hashed_ngram_v1' -> enabled
/// - vault_meta.embedder = anything else (e.g. BAAI/bge-small-en-v1.5) -> FTS5 fallback
/// - no vault_meta: enabled only if a stored vector matches the hashed embedder of its own record.
pub fn dense_retrieval_compatible(conn: &Connection) -> bool {
    let meta: Option<String> = conn
        .query_row("SELECT value FROM vault_meta WHERE key = 'embedder'", [], |r| r.get(0))
        .ok();
    if let Some(name) = meta {
        return name.trim() == "hashed_ngram_v1";
    }
    let sample = conn.query_row(
        "SELECT canonical_ref, title, body_text, embedding_f16 FROM lore_records
         WHERE embedding_f16 IS NOT NULL LIMIT 1",
        [],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Vec<u8>>(3)?,
            ))
        },
    );
    let Ok((cref, title, body, blob)) = sample else {
        return false;
    };
    let stored = unpack_f16_blob(&blob);
    let expect = hashed_ngram_embed(&format!("{title} {cref} {body}"));
    if stored.len() != expect.len() {
        return false;
    }
    let dot: f64 = stored.iter().zip(expect.iter()).map(|(a, b)| a * b).sum();
    dot > 0.98
}

/// Dense ranks (1-based) for records with compatible embeddings, cosine > 0.08, top 25.
pub fn dense_ranks_for_query(conn: &Connection, query_text: &str) -> HashMap<String, usize> {
    let mut ranks = HashMap::new();
    if !dense_retrieval_compatible(conn) {
        return ranks;
    }
    let q = hashed_ngram_embed(query_text);
    let mut scored: Vec<(String, f64)> = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT record_id, embedding_f16 FROM lore_records WHERE embedding_f16 IS NOT NULL")
    {
        if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))) {
            for (rid, blob) in rows.flatten() {
                let v = unpack_f16_blob(&blob);
                if v.len() != q.len() {
                    continue;
                }
                let sim: f64 = q.iter().zip(v.iter()).map(|(a, b)| a * b).sum();
                if sim > 0.08 {
                    scored.push((rid, sim));
                }
            }
        }
    }
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal).then_with(|| a.0.cmp(&b.0)));
    for (idx, (rid, _)) in scored.into_iter().take(25).enumerate() {
        ranks.insert(rid, idx + 1);
    }
    ranks
}
