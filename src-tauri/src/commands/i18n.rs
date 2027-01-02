//! Plan 113 — Minecraft-Style User Language Pack Loader (`%APPDATA%\YTEC\YKE-Network\lang\`)
//! and Local-Only SQLite E2EE Comms Translation Cache.

use super::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLanguagePackInfo {
    pub code: String,
    pub name: String,
    pub bcp47: String,
    pub galnet_lang: String,
    pub author: String,
    pub file_path: String,
    pub key_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedCommsTranslation {
    pub message_id: String,
    pub target_lang: String,
    pub source_lang: String,
    pub translated_text: String,
    pub engine: String,
}

pub fn ensure_translation_cache_schema(conn: &rusqlite::Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS comms_translation_cache (
          message_id TEXT NOT NULL,
          target_lang TEXT NOT NULL,
          source_lang TEXT NOT NULL,
          translated_text TEXT NOT NULL,
          engine TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (message_id, target_lang)
        );
        "#,
    )
    .map_err(|e| format!("ensure_translation_cache_schema: {e}"))
}

fn lang_dir_from_db_path(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("lang")
}

pub fn is_safe_locale_code(code: &str) -> bool {
    let trimmed = code.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 24
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub fn discover_language_packs_in_dir(dir: &Path) -> Vec<UserLanguagePackInfo> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case("json")) != Some(true) {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if !is_safe_locale_code(stem) {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(dict) = serde_json::from_str::<BTreeMap<String, String>>(&raw) else {
            continue;
        };
        let code = dict
            .get("_meta.code")
            .cloned()
            .unwrap_or_else(|| stem.to_ascii_lowercase());
        let name = dict.get("_meta.name").cloned().unwrap_or_else(|| code.clone());
        let bcp47 = dict
            .get("_meta.bcp47")
            .cloned()
            .unwrap_or_else(|| code.replace('_', "-"));
        let galnet_lang = dict
            .get("_meta.galnetLang")
            .cloned()
            .unwrap_or_else(|| "en".to_string());
        let author = dict
            .get("_meta.author")
            .cloned()
            .unwrap_or_else(|| "Local Override".to_string());
        let key_count = dict.keys().filter(|k| !k.starts_with("_meta.")).count();
        out.push(UserLanguagePackInfo {
            code,
            name,
            bcp47,
            galnet_lang,
            author,
            file_path: path.to_string_lossy().to_string(),
            key_count,
        });
    }
    out.sort_by(|a, b| a.code.cmp(&b.code));
    out
}

#[tauri::command]
pub fn list_language_packs(state: State<'_, AppState>) -> Result<Vec<UserLanguagePackInfo>, String> {
    let dir = lang_dir_from_db_path(&state.db_path);
    Ok(discover_language_packs_in_dir(&dir))
}

#[tauri::command]
pub fn load_language_pack(
    state: State<'_, AppState>,
    code: String,
) -> Result<BTreeMap<String, String>, String> {
    let clean = code.trim().to_ascii_lowercase();
    if !is_safe_locale_code(&clean) {
        return Err("Invalid locale code.".to_string());
    }
    let path = lang_dir_from_db_path(&state.db_path).join(format!("{clean}.json"));
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read language pack '{clean}': {e}"))?;
    serde_json::from_str::<BTreeMap<String, String>>(&raw)
        .map_err(|e| format!("Invalid JSON in language pack '{clean}': {e}"))
}

#[tauri::command]
pub fn open_language_packs_folder(state: State<'_, AppState>) -> Result<String, String> {
    let dir = lang_dir_from_db_path(&state.db_path);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create lang directory: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe").arg(&dir).spawn();
    }
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_cached_comms_translation(
    state: State<'_, AppState>,
    message_id: String,
    target_lang: String,
) -> Result<Option<CachedCommsTranslation>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    ensure_translation_cache_schema(&conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT message_id, target_lang, source_lang, translated_text, engine
             FROM comms_translation_cache
             WHERE message_id = ?1 AND target_lang = ?2",
        )
        .map_err(|e| format!("prepare get_cached_comms_translation: {e}"))?;
    let mut rows = stmt
        .query_map(params![message_id, target_lang], |r| {
            Ok(CachedCommsTranslation {
                message_id: r.get(0)?,
                target_lang: r.get(1)?,
                source_lang: r.get(2)?,
                translated_text: r.get(3)?,
                engine: r.get(4)?,
            })
        })
        .map_err(|e| format!("query get_cached_comms_translation: {e}"))?;
    Ok(rows.next().and_then(Result::ok))
}

#[tauri::command]
pub fn put_cached_comms_translation(
    state: State<'_, AppState>,
    message_id: String,
    target_lang: String,
    source_lang: String,
    translated_text: String,
    engine: String,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    ensure_translation_cache_schema(&conn)?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO comms_translation_cache (message_id, target_lang, source_lang, translated_text, engine, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(message_id, target_lang) DO UPDATE SET
           source_lang = excluded.source_lang,
           translated_text = excluded.translated_text,
           engine = excluded.engine,
           created_at = excluded.created_at",
        params![message_id, target_lang, source_lang, translated_text, engine, now],
    )
    .map_err(|e| format!("put_cached_comms_translation: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal_locale_codes() {
        assert!(is_safe_locale_code("en_us"));
        assert!(is_safe_locale_code("pt_br"));
        assert!(!is_safe_locale_code("../secrets"));
        assert!(!is_safe_locale_code("en/us"));
        assert!(!is_safe_locale_code(""));
    }

    #[test]
    fn discovers_user_lang_packs_and_caches_comms_translations() {
        let tmp = std::env::temp_dir().join(format!(
            "yke_lang_test_{}",
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(
            tmp.join("ja_jp.json"),
            r#"{"_meta.name":"日本語","_meta.code":"ja_jp","nav.hauling":"輸送"}"#,
        )
        .unwrap();

        let packs = discover_language_packs_in_dir(&tmp);
        assert_eq!(packs.len(), 1);
        assert_eq!(packs[0].code, "ja_jp");
        assert_eq!(packs[0].key_count, 1);
        let _ = std::fs::remove_dir_all(&tmp);

        let conn = rusqlite::Connection::open_in_memory().unwrap();
        ensure_translation_cache_schema(&conn).unwrap();
        conn.execute(
            "INSERT INTO comms_translation_cache (message_id, target_lang, source_lang, translated_text, engine, created_at)
             VALUES ('msg-1', 'en', 'de', 'Need 720t CMM Composite at HIP 88323', 'offline_local', '2027-01-02T00:00:00Z')",
            [],
        )
        .unwrap();
        let text: String = conn
            .query_row(
                "SELECT translated_text FROM comms_translation_cache WHERE message_id = 'msg-1' AND target_lang = 'en'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(text.contains("HIP 88323"));
    }
}
