//! Plan 103 M103.1 — Local SQLite storage for Universal Multi-Tab Text Highlights
//! (per-user Local & Admin/Moderator Global annotations with soft-delete tombstones).

use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextHighlightRecord {
    pub id: String,
    pub scope: String,
    pub owner_user_id: String,
    pub owner_cmdr: String,
    pub category: String,
    pub nav_view: String,
    pub doc_key: String,
    pub doc_title: String,
    pub exact_text: String,
    pub prefix: String,
    pub suffix: String,
    pub block_index: Option<i64>,
    pub color_key: String,
    pub note: String,
    pub tags: Vec<String>,
    pub synced: bool,
    pub deleted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTextHighlightInput {
    pub id: Option<String>,
    pub scope: Option<String>,
    pub category: Option<String>,
    pub nav_view: Option<String>,
    pub doc_key: String,
    pub doc_title: Option<String>,
    pub exact_text: String,
    pub prefix: Option<String>,
    pub suffix: Option<String>,
    pub block_index: Option<i64>,
    pub color_key: Option<String>,
    pub note: Option<String>,
    pub tags: Option<Vec<String>>,
}

pub fn normalize_highlight_color(raw: Option<&str>) -> &'static str {
    match raw.unwrap_or("amber").trim().to_ascii_lowercase().as_str() {
        "blue" => "blue",
        "emerald" => "emerald",
        "crimson" => "crimson",
        _ => "amber",
    }
}

pub fn normalize_highlight_scope(raw: Option<&str>) -> &'static str {
    match raw.unwrap_or("local").trim().to_ascii_lowercase().as_str() {
        "global" => "global",
        _ => "local",
    }
}

pub fn list_text_highlights_db(
    conn: &Connection,
    owner_user_id: &str,
    doc_key: Option<&str>,
    category: Option<&str>,
    scope: Option<&str>,
) -> Result<Vec<TextHighlightRecord>, String> {
    let mut sql = String::from(
        "SELECT id, scope, owner_user_id, owner_cmdr, category, nav_view, doc_key, doc_title,
                exact_text, prefix, suffix, block_index, color_key, note, tags_json, synced,
                deleted_at, created_at, updated_at
         FROM text_highlights
         WHERE deleted_at IS NULL
           AND (scope = 'global' OR owner_user_id = ?1)",
    );
    let mut bind_vals: Vec<String> = vec![owner_user_id.to_string()];

    if let Some(dk) = doc_key.map(str::trim).filter(|s| !s.is_empty()) {
        bind_vals.push(dk.to_string());
        sql.push_str(&format!(" AND doc_key = ?{}", bind_vals.len()));
    }
    if let Some(cat) = category.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        bind_vals.push(cat.to_string());
        sql.push_str(&format!(" AND category = ?{}", bind_vals.len()));
    }
    if let Some(sc) = scope.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        bind_vals.push(sc.to_string());
        sql.push_str(&format!(" AND scope = ?{}", bind_vals.len()));
    }
    sql.push_str(" ORDER BY updated_at DESC LIMIT 500");

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare list_text_highlights: {e}"))?;
    let params_refs: Vec<&dyn rusqlite::ToSql> =
        bind_vals.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let rows = stmt
        .query_map(params_refs.as_slice(), |r| {
            let tags_raw: String = r.get(14)?;
            let tags: Vec<String> = serde_json::from_str(&tags_raw).unwrap_or_default();
            Ok(TextHighlightRecord {
                id: r.get(0)?,
                scope: r.get(1)?,
                owner_user_id: r.get(2)?,
                owner_cmdr: r.get(3)?,
                category: r.get(4)?,
                nav_view: r.get(5)?,
                doc_key: r.get(6)?,
                doc_title: r.get(7)?,
                exact_text: r.get(8)?,
                prefix: r.get(9)?,
                suffix: r.get(10)?,
                block_index: r.get(11)?,
                color_key: r.get(12)?,
                note: r.get(13)?,
                tags,
                synced: r.get::<_, i64>(15)? != 0,
                deleted_at: r.get(16)?,
                created_at: r.get(17)?,
                updated_at: r.get(18)?,
            })
        })
        .map_err(|e| format!("query list_text_highlights: {e}"))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("row text_highlights: {e}"))?);
    }
    Ok(out)
}

pub fn upsert_text_highlight_db(
    conn: &Connection,
    owner_user_id: &str,
    owner_cmdr: &str,
    input: &UpsertTextHighlightInput,
    synced: bool,
) -> Result<TextHighlightRecord, String> {
    let exact = input.exact_text.trim();
    if exact.is_empty() || exact.chars().count() > 1200 {
        return Err("Highlight exact_text must be between 1 and 1200 characters.".to_string());
    }
    let note = input.note.as_deref().unwrap_or("").trim();
    if note.chars().count() > 1000 {
        return Err("Highlight note cannot exceed 1000 characters.".to_string());
    }
    let prefix: String = input
        .prefix
        .as_deref()
        .unwrap_or("")
        .chars()
        .take(64)
        .collect();
    let suffix: String = input
        .suffix
        .as_deref()
        .unwrap_or("")
        .chars()
        .take(64)
        .collect();

    let scope = normalize_highlight_scope(input.scope.as_deref()).to_string();
    let color_key = normalize_highlight_color(input.color_key.as_deref()).to_string();
    let category = input
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("lore")
        .to_string();
    let nav_view = input
        .nav_view
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("codex")
        .to_string();
    let doc_key = input.doc_key.trim().to_string();
    if doc_key.is_empty() {
        return Err("Highlight doc_key cannot be empty.".to_string());
    }
    let doc_title = input
        .doc_title
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let tags = input.tags.clone().unwrap_or_default();
    let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
    let now = Utc::now().to_rfc3339();
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("hl_{}_{}", Utc::now().timestamp_millis(), rand::random::<u32>()));

    conn.execute(
        "INSERT INTO text_highlights (
            id, scope, owner_user_id, owner_cmdr, category, nav_view, doc_key, doc_title,
            exact_text, prefix, suffix, block_index, color_key, note, tags_json, synced,
            deleted_at, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, NULL, ?17, ?17)
        ON CONFLICT(id) DO UPDATE SET
            scope = excluded.scope,
            color_key = excluded.color_key,
            note = excluded.note,
            tags_json = excluded.tags_json,
            synced = excluded.synced,
            deleted_at = NULL,
            updated_at = excluded.updated_at",
        params![
            id,
            scope,
            owner_user_id,
            owner_cmdr,
            category,
            nav_view,
            doc_key,
            doc_title,
            exact,
            prefix,
            suffix,
            input.block_index,
            color_key,
            note,
            tags_json,
            if synced { 1 } else { 0 },
            now,
        ],
    )
    .map_err(|e| format!("upsert text_highlight: {e}"))?;

    Ok(TextHighlightRecord {
        id,
        scope,
        owner_user_id: owner_user_id.to_string(),
        owner_cmdr: owner_cmdr.to_string(),
        category,
        nav_view,
        doc_key,
        doc_title,
        exact_text: exact.to_string(),
        prefix,
        suffix,
        block_index: input.block_index,
        color_key,
        note: note.to_string(),
        tags,
        synced,
        deleted_at: None,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub fn soft_delete_text_highlight_db(
    conn: &Connection,
    id: &str,
    owner_user_id: &str,
    can_manage_global: bool,
) -> Result<bool, String> {
    let now = Utc::now().to_rfc3339();
    let changed = if can_manage_global {
        conn.execute(
            "UPDATE text_highlights SET deleted_at = ?1, updated_at = ?1, synced = 0
             WHERE id = ?2 AND (owner_user_id = ?3 OR scope = 'global')",
            params![now, id, owner_user_id],
        )
    } else {
        conn.execute(
            "UPDATE text_highlights SET deleted_at = ?1, updated_at = ?1, synced = 0
             WHERE id = ?2 AND owner_user_id = ?3 AND scope = 'local'",
            params![now, id, owner_user_id],
        )
    }
    .map_err(|e| format!("delete text_highlight: {e}"))?;
    Ok(changed > 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    #[test]
    fn enforces_local_isolation_global_visibility_and_tombstone_delete() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let local_a = upsert_text_highlight_db(
            &conn,
            "user-a",
            "CMDR Alpha",
            &UpsertTextHighlightInput {
                id: Some("hl-local-a".into()),
                scope: Some("local".into()),
                category: Some("lore".into()),
                nav_view: Some("codex".into()),
                doc_key: "codex:fed-intro".into(),
                doc_title: Some("The Federation".into()),
                exact_text: "For I dipped into the future".into(),
                prefix: None,
                suffix: None,
                block_index: Some(0),
                color_key: Some("amber".into()),
                note: Some("Opening quote".into()),
                tags: None,
            },
            false,
        )
        .unwrap();
        assert_eq!(local_a.scope, "local");

        let _global_hl = upsert_text_highlight_db(
            &conn,
            "admin-1",
            "CMDR Admin",
            &UpsertTextHighlightInput {
                id: Some("hl-global-1".into()),
                scope: Some("global".into()),
                category: Some("lore".into()),
                nav_view: Some("codex".into()),
                doc_key: "codex:fed-intro".into(),
                doc_title: Some("The Federation".into()),
                exact_text: "oldest of the galaxy's three superpowers".into(),
                prefix: None,
                suffix: None,
                block_index: Some(1),
                color_key: Some("emerald".into()),
                note: Some("Canon reference".into()),
                tags: None,
            },
            true,
        )
        .unwrap();

        // user-b sees global highlights but NEVER user-a's private local highlights
        let for_b = list_text_highlights_db(&conn, "user-b", Some("codex:fed-intro"), None, None)
            .unwrap();
        assert_eq!(for_b.len(), 1);
        assert_eq!(for_b[0].id, "hl-global-1");

        // Non-moderator user-b cannot delete global highlight
        let deleted_by_b =
            soft_delete_text_highlight_db(&conn, "hl-global-1", "user-b", false).unwrap();
        assert!(!deleted_by_b);

        // user-a deletes own local highlight via tombstone
        let deleted_by_a =
            soft_delete_text_highlight_db(&conn, "hl-local-a", "user-a", false).unwrap();
        assert!(deleted_by_a);
        let for_a_after =
            list_text_highlights_db(&conn, "user-a", Some("codex:fed-intro"), None, Some("local"))
                .unwrap();
        assert!(for_a_after.is_empty());
    }
}
