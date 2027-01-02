//! Plan 91 M91.4 — Universal Human-Friendly Appearance Config (`%APPDATA%\YTEC\AI-Relic\appearance.json`)
//! and shareable `.relic-theme.json` pack loader under `%APPDATA%\YTEC\AI-Relic\themes\`.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const MAX_CONFIG_BYTES: usize = 64 * 1024;
const MAX_CUSTOM_THEMES: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceLoadResult {
    pub exists: bool,
    pub path: String,
    pub raw_json: Option<String>,
    pub parse_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeEntry {
    pub file_name: String,
    pub raw_json: String,
}

pub fn appearance_root_dir(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn appearance_config_path(db_path: &Path) -> PathBuf {
    appearance_root_dir(db_path).join("appearance.json")
}

pub fn custom_themes_dir(db_path: &Path) -> PathBuf {
    appearance_root_dir(db_path).join("themes")
}

pub fn load_appearance_config_file(db_path: &Path) -> Result<AppearanceLoadResult, String> {
    let path = appearance_config_path(db_path);
    let path_str = path.to_string_lossy().to_string();
    if !path.exists() {
        return Ok(AppearanceLoadResult {
            exists: false,
            path: path_str,
            raw_json: None,
            parse_error: None,
        });
    }
    let meta = std::fs::metadata(&path).map_err(|e| format!("stat appearance.json: {e}"))?;
    if meta.len() as usize > MAX_CONFIG_BYTES {
        return Ok(AppearanceLoadResult {
            exists: true,
            path: path_str,
            raw_json: None,
            parse_error: Some("appearance.json exceeds 64 KB limit.".to_string()),
        });
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("read appearance.json: {e}"))?;
    match serde_json::from_str::<serde_json::Value>(&raw) {
        Ok(_) => Ok(AppearanceLoadResult {
            exists: true,
            path: path_str,
            raw_json: Some(raw),
            parse_error: None,
        }),
        Err(e) => Ok(AppearanceLoadResult {
            exists: true,
            path: path_str,
            raw_json: None,
            parse_error: Some(format!("JSON syntax error at line {}: {e}", e.line())),
        }),
    }
}

pub fn save_appearance_config_file(db_path: &Path, raw_json: &str) -> Result<String, String> {
    if raw_json.len() > MAX_CONFIG_BYTES {
        return Err("appearance.json payload exceeds 64 KB limit.".to_string());
    }
    let parsed: serde_json::Value =
        serde_json::from_str(raw_json).map_err(|e| format!("invalid appearance JSON: {e}"))?;
    let pretty = serde_json::to_string_pretty(&parsed)
        .map_err(|e| format!("format appearance JSON: {e}"))?;

    let path = appearance_config_path(db_path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("create config dir: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, format!("{pretty}\n")).map_err(|e| format!("write tmp appearance: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("commit appearance.json: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

pub fn list_custom_theme_files(db_path: &Path) -> Result<Vec<CustomThemeEntry>, String> {
    let dir = custom_themes_dir(db_path);
    if !dir.exists() {
        let _ = std::fs::create_dir_all(&dir);
        return Ok(Vec::new());
    }
    let mut entries: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map_err(|e| format!("read themes dir: {e}"))?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|s| s.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("json"))
                    .unwrap_or(false)
        })
        .collect();
    entries.sort();

    let mut out = Vec::new();
    for path in entries.into_iter().take(MAX_CUSTOM_THEMES) {
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if meta.len() as usize > MAX_CONFIG_BYTES {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        if serde_json::from_str::<serde_json::Value>(&raw).is_err() {
            continue;
        }
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            out.push(CustomThemeEntry {
                file_name: name.to_string(),
                raw_json: raw,
            });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_loads_and_preserves_malformed_user_drafts_safely() {
        let dir = std::env::temp_dir().join(format!(
            "ai_relic_appearance_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let fake_db = dir.join("relic.db");

        // Missing file returns exists=false cleanly
        let initial = load_appearance_config_file(&fake_db).unwrap();
        assert!(!initial.exists);
        assert!(initial.raw_json.is_none());

        // Atomic save + reload
        save_appearance_config_file(&fake_db, r#"{"schemaVersion":1,"profileName":"Test"}"#)
            .unwrap();
        let loaded = load_appearance_config_file(&fake_db).unwrap();
        assert!(loaded.exists);
        assert!(loaded.parse_error.is_none());
        assert!(loaded.raw_json.unwrap().contains("\"Test\""));

        // Broken hand-edited JSON reports parse_error without crashing or clobbering
        std::fs::write(appearance_config_path(&fake_db), "{ broken json").unwrap();
        let broken = load_appearance_config_file(&fake_db).unwrap();
        assert!(broken.exists);
        assert!(broken.parse_error.is_some());
        assert!(broken.raw_json.is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
