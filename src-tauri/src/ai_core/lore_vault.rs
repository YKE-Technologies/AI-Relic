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

    // 4. Score candidate records (RRF + entity graph boost)
    let mut candidate_ids: Vec<String> = fts_ranks
        .keys()
        .chain(entity_boosts.keys())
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
}
