-- AI Relic Core v1 (Schema v2): Chronological Narrative Graph + Hybrid FTS5 / Unit-Sphere Vector Schema
-- Self-contained SQLite database (relic_lore.sqlite) for sub-5ms CPU retrieval.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS lore_arcs (
    arc_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    narrative_type TEXT NOT NULL DEFAULT 'galactic_politics', -- 'galactic_politics' | 'xeno_history' | 'mystery_covert' | 'colony_chronicle'
    epistemic_status TEXT NOT NULL DEFAULT 'public_record',   -- 'public_record' | 'recovered_log' | 'unverified_rumor'
    year_start INTEGER NOT NULL,
    year_end INTEGER NOT NULL,
    summary_spine TEXT NOT NULL,
    priority_weight REAL NOT NULL DEFAULT 1.0
);

CREATE TABLE IF NOT EXISTS lore_entities (
    entity_id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL,
    entity_kind TEXT NOT NULL,  -- Actors: 'superpower' | 'powerplay_power' | 'institution' | 'minor_faction' | 'character'
                                -- World:  'species' | 'location' | 'incident' | 'artifact'
    allegiance TEXT,            -- 'Federation' | 'Empire' | 'Alliance' | 'Independent' | 'Pilots Federation' | 'Non-Human'
    status TEXT,                -- 'alive' | 'deceased' | 'missing' | 'active' | 'defunct' | 'unknown'
    era TEXT,                   -- e.g. '3300-3312'
    primary_arc_id TEXT REFERENCES lore_arcs(arc_id) ON DELETE SET NULL,
    short_gloss TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lore_entity_aliases (
    alias_lower TEXT PRIMARY KEY,
    entity_id TEXT NOT NULL REFERENCES lore_entities(entity_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lore_records (
    record_id TEXT PRIMARY KEY,
    source_kind TEXT NOT NULL,        -- 'galnet' | 'tourist_beacon' | 'codex' | 'gen_ship' | 'listening_post' | 'dossier' | 'user_note' | 'ytec_doc'
    epistemic_status TEXT NOT NULL DEFAULT 'public_record', -- 'public_record' | 'recovered_log' | 'unverified_rumor' | 'user_note' | 'live_telemetry'
    canonical_ref TEXT NOT NULL,      -- Diegetic reference only (never Fandom/Wiki URLs)
    title TEXT NOT NULL,
    year_galactic INTEGER,
    date_iso TEXT,
    arc_id TEXT REFERENCES lore_arcs(arc_id) ON DELETE SET NULL,
    license_origin TEXT NOT NULL,     -- 'ytec_original' | 'user_local_journal' | 'fandom_cc_by_sa' | 'frontier_permitted'
    source_attribution TEXT,          -- Out-of-character credit/provenance; NEVER injected into LLM prompts
    body_text TEXT NOT NULL,
    embedding_f16 BLOB
);

CREATE VIRTUAL TABLE IF NOT EXISTS lore_records_fts USING fts5(
    title,
    canonical_ref,
    body_text,
    content='lore_records',
    content_rowid='rowid',
    tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS lore_records_ai AFTER INSERT ON lore_records BEGIN
    INSERT INTO lore_records_fts(rowid, title, canonical_ref, body_text)
    VALUES (new.rowid, new.title, new.canonical_ref, new.body_text);
END;

CREATE TRIGGER IF NOT EXISTS lore_records_ad AFTER DELETE ON lore_records BEGIN
    INSERT INTO lore_records_fts(lore_records_fts, rowid, title, canonical_ref, body_text)
    VALUES ('delete', old.rowid, old.title, old.canonical_ref, old.body_text);
END;

CREATE TRIGGER IF NOT EXISTS lore_records_au AFTER UPDATE ON lore_records BEGIN
    INSERT INTO lore_records_fts(lore_records_fts, rowid, title, canonical_ref, body_text)
    VALUES ('delete', old.rowid, old.title, old.canonical_ref, old.body_text);
    INSERT INTO lore_records_fts(rowid, title, canonical_ref, body_text)
    VALUES (new.rowid, new.title, new.canonical_ref, new.body_text);
END;

CREATE TABLE IF NOT EXISTS lore_edges (
    src_id TEXT NOT NULL,
    dst_id TEXT NOT NULL,
    edge_kind TEXT NOT NULL, -- 'allegiance_to' | 'power_of' | 'led_by' | 'affiliated_with' | 'opposed' | 'occurred_at' | 'mentions' | 'mentioned_in' | 'belongs_to_arc' | 'precedes' | 'related_to'
    year_start INTEGER,
    year_end INTEGER,
    weight REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY (src_id, dst_id, edge_kind)
);

CREATE INDEX IF NOT EXISTS idx_lore_records_arc_year
    ON lore_records (arc_id, year_galactic ASC);
CREATE INDEX IF NOT EXISTS idx_lore_entities_kind
    ON lore_entities (entity_kind, allegiance);
CREATE INDEX IF NOT EXISTS idx_lore_edges_src
    ON lore_edges (src_id);
CREATE INDEX IF NOT EXISTS idx_lore_edges_dst
    ON lore_edges (dst_id);
