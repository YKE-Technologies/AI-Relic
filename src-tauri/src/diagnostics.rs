use chrono::Utc;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024; // 5 MB per file (Plan 52 D2)
pub const MAX_ROTATED_FILES: usize = 5; // app.log + .1 .. .4 (25 MB max)
pub const SLOW_DB_LOCK_MS: u128 = 200;
pub const SLOW_IPC_MS: u128 = 500;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootStageEntry {
    pub elapsed_ms: u64,
    pub stage: String,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableCountEntry {
    pub table: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackfillFlagEntry {
    pub key: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsSummary {
    pub app_version: String,
    pub logs_dir: String,
    pub db_size_bytes: u64,
    pub wal_size_bytes: u64,
    pub shm_size_bytes: u64,
    pub table_counts: Vec<TableCountEntry>,
    pub backfill_flags: Vec<BackfillFlagEntry>,
    pub boot_stages: Vec<BootStageEntry>,
    pub boot_log_tail: Vec<String>,
    pub app_log_tail: Vec<String>,
    pub crash_log_present: bool,
    pub crash_log_tail: Vec<String>,
    #[serde(default)]
    pub network_etiquette: Vec<crate::net_etiquette::HostTrafficStat>,
}

static LOG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static BOOT_STAGES: OnceLock<Mutex<Vec<BootStageEntry>>> = OnceLock::new();

fn log_mutex() -> &'static Mutex<()> {
    LOG_LOCK.get_or_init(|| Mutex::new(()))
}

fn boot_stages_mutex() -> &'static Mutex<Vec<BootStageEntry>> {
    BOOT_STAGES.get_or_init(|| Mutex::new(Vec::new()))
}

pub fn app_data_root() -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata).join("YTEC").join("YKE-Network");
    }
    PathBuf::from(".")
}

pub fn logs_dir() -> PathBuf {
    app_data_root().join("logs")
}

pub fn boot_log_path() -> PathBuf {
    app_data_root().join("boot.log")
}

pub fn boot_prev_log_path() -> PathBuf {
    app_data_root().join("boot.prev.log")
}

pub fn app_log_path() -> PathBuf {
    logs_dir().join("app.log")
}

pub fn crash_log_path() -> PathBuf {
    logs_dir().join("crash.log")
}

/// Redacts bearer tokens, JWTs, query/header secrets, and Windows user profile paths
/// so logs and copied diagnostic bundles stay strictly sanitized.
pub fn sanitize_text(input: &str) -> String {
    let mut out = input.to_string();

    // Redact Windows user home path (case-insensitive for C:\Users\<name> or %USERPROFILE%)
    if let Ok(profile) = std::env::var("USERPROFILE") {
        if !profile.is_empty() {
            out = replace_ascii_case_insensitive(&out, &profile, "C:\\Users\\<redacted>");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.is_empty() && home != "/" {
            out = out.replace(&home, "/home/<redacted>");
        }
    }
    out = redact_windows_user_segments(&out);
    out = redact_bearer_tokens(&out);
    out = redact_jwt_tokens(&out);
    out = redact_key_value_secrets(&out);
    out
}

fn replace_ascii_case_insensitive(haystack: &str, needle: &str, replacement: &str) -> String {
    if needle.is_empty() {
        return haystack.to_string();
    }
    let lower_hay = haystack.to_ascii_lowercase();
    let lower_needle = needle.to_ascii_lowercase();
    let mut result = String::with_capacity(haystack.len());
    let mut last = 0usize;
    for (idx, _) in lower_hay.match_indices(&lower_needle) {
        if idx >= last {
            result.push_str(&haystack[last..idx]);
            result.push_str(replacement);
            last = idx + needle.len();
        }
    }
    result.push_str(&haystack[last..]);
    result
}

fn redact_windows_user_segments(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let lower = input.to_ascii_lowercase();
    let mut i = 0usize;
    while i < bytes.len() {
        let rest_lower = &lower[i..];
        let prefix_len = if rest_lower.starts_with("c:\\users\\") {
            Some(9usize)
        } else if rest_lower.starts_with("c:/users/") {
            Some(9usize)
        } else {
            None
        };
        if let Some(plen) = prefix_len {
            let sep = input.as_bytes()[i + 2] as char;
            out.push_str(&input[i..i + plen]);
            let mut j = i + plen;
            while j < bytes.len() {
                let b = bytes[j];
                if b == b'\\' || b == b'/' || b.is_ascii_whitespace() || b == b'"' || b == b'\'' || b == b')' || b == b']' {
                    break;
                }
                j += 1;
            }
            if j > i + plen {
                let seg = &input[i + plen..j];
                if seg.eq_ignore_ascii_case("<redacted>") {
                    out.push_str(seg);
                } else {
                    out.push_str("<redacted>");
                }
                let _ = sep;
                i = j;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_bearer_tokens(input: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if lower[i..].starts_with("bearer ") {
            out.push_str(&input[i..i + 7]);
            let mut j = i + 7;
            while j < bytes.len() {
                let b = bytes[j];
                if b.is_ascii_whitespace() || b == b'"' || b == b'\'' || b == b',' || b == b'}' || b == b')' {
                    break;
                }
                j += 1;
            }
            out.push_str("<redacted>");
            i = j;
            continue;
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_jwt_tokens(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if input[i..].starts_with("eyJ") {
            let mut j = i;
            let mut dots = 0usize;
            while j < bytes.len() {
                let b = bytes[j];
                if b == b'.' {
                    dots += 1;
                    j += 1;
                } else if b.is_ascii_alphanumeric() || b == b'_' || b == b'-' {
                    j += 1;
                } else {
                    break;
                }
            }
            if dots >= 2 && j - i >= 20 {
                out.push_str("<jwt-redacted>");
                i = j;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_key_value_secrets(input: &str) -> String {
    const KEYS: &[&str] = &[
        "apikey=",
        "api_key=",
        "access_token=",
        "refresh_token=",
        "token=",
        "\"token\":",
        "\"bearertoken\":",
        "authorization:",
    ];
    let lower = input.to_ascii_lowercase();
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0usize;
    while i < bytes.len() {
        let mut matched: Option<usize> = None;
        for key in KEYS {
            if lower[i..].starts_with(key) {
                matched = Some(key.len());
                break;
            }
        }
        if let Some(klen) = matched {
            out.push_str(&input[i..i + klen]);
            let mut j = i + klen;
            while j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'"') {
                out.push(bytes[j] as char);
                j += 1;
            }
            while j < bytes.len() {
                let b = bytes[j];
                if b == b'&' || b.is_ascii_whitespace() || b == b'"' || b == b'\'' || b == b',' || b == b'}' {
                    break;
                }
                j += 1;
            }
            out.push_str("<redacted>");
            i = j;
            continue;
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Preserves the previous launch's boot.log as boot.prev.log before starting a new boot log.
pub fn reset_boot_log() {
    let p = boot_log_path();
    if let Some(parent) = p.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(meta) = fs::metadata(&p) {
        if meta.len() > 0 {
            let prev = boot_prev_log_path();
            let _ = fs::copy(&p, &prev);
        }
    }
    if let Ok(mut stages) = boot_stages_mutex().lock() {
        stages.clear();
    }
    let header = format!(
        "=== YKE Network Boot Log ({}) ===\n",
        Utc::now().to_rfc3339()
    );
    let _ = fs::write(&p, header);
}

pub fn record_boot_stage(t0: std::time::Instant, stage: &str) {
    let ms = t0.elapsed().as_millis() as u64;
    let clean_stage = sanitize_text(stage);
    let line = format!("[+{ms:>5} ms] {clean_stage}\n");
    #[cfg(debug_assertions)]
    eprint!("[BOOT] {line}");
    if let Ok(mut stages) = boot_stages_mutex().lock() {
        if stages.len() < 128 {
            stages.push(BootStageEntry {
                elapsed_ms: ms,
                stage: clean_stage.clone(),
                recorded_at: Utc::now().to_rfc3339(),
            });
        }
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(boot_log_path()) {
        let _ = f.write_all(line.as_bytes());
    }
    log_line("INFO", "boot", &format!("[+{ms} ms] {clean_stage}"));
}

/// Appends a sanitized structured log line to `logs/app.log` with size-based rotation.
pub fn log_line(level: &str, scope: &str, message: &str) {
    // Unit tests share the real APPDATA log dir; never write test output into the user's app.log.
    if cfg!(test) {
        return;
    }
    let path = app_log_path();
    let _ = append_rotating_log(&path, MAX_LOG_BYTES, MAX_ROTATED_FILES, level, scope, message);
}

pub fn warn_if_slow_lock(scope: &str, elapsed_ms: u128) {
    if elapsed_ms >= SLOW_DB_LOCK_MS {
        log_line(
            "WARN",
            "db.lock",
            &format!("{scope} held DB lock for {elapsed_ms} ms (>= {SLOW_DB_LOCK_MS} ms)"),
        );
    }
}

pub fn warn_if_slow_ipc(cmd: &str, elapsed_ms: u128) {
    if elapsed_ms >= SLOW_IPC_MS {
        log_line(
            "WARN",
            "ipc.slow",
            &format!("{cmd} took {elapsed_ms} ms (>= {SLOW_IPC_MS} ms)"),
        );
    }
}

pub fn append_rotating_log(
    path: &Path,
    max_bytes: u64,
    max_files: usize,
    level: &str,
    scope: &str,
    message: &str,
) -> Result<(), String> {
    let _guard = log_mutex().lock().map_err(|_| "log lock poisoned".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create logs dir: {e}"))?;
    }
    let clean = sanitize_text(message).replace('\r', " ").replace('\n', " | ");
    let line = format!(
        "{} [{}] [{}] {}\n",
        Utc::now().to_rfc3339(),
        level.to_ascii_uppercase(),
        scope,
        clean
    );

    if let Ok(meta) = fs::metadata(path) {
        if meta.len().saturating_add(line.len() as u64) > max_bytes {
            rotate_log_files(path, max_files);
        }
    }

    let mut f = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("open log: {e}"))?;
    f.write_all(line.as_bytes())
        .map_err(|e| format!("write log: {e}"))
}

fn rotate_log_files(base: &Path, max_files: usize) {
    if max_files <= 1 {
        let _ = fs::remove_file(base);
        return;
    }
    // Keep base + .1 .. .(max_files - 1) => total max_files files
    let oldest = max_files - 1;
    let oldest_path = rotated_path(base, oldest);
    let _ = fs::remove_file(&oldest_path);
    for idx in (1..oldest).rev() {
        let src = rotated_path(base, idx);
        let dst = rotated_path(base, idx + 1);
        if src.exists() {
            let _ = fs::rename(&src, &dst);
        }
    }
    if base.exists() {
        let _ = fs::rename(base, rotated_path(base, 1));
    }
}

fn rotated_path(base: &Path, index: usize) -> PathBuf {
    let mut s = base.as_os_str().to_os_string();
    s.push(format!(".{index}"));
    PathBuf::from(s)
}

/// Installs a global Rust panic hook writing sanitized crash reports to `logs/crash.log`
/// and `logs/app.log` so release panics under `windows_subsystem = "windows"` never vanish.
pub fn install_panic_hook() {
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let thread_name = std::thread::current()
            .name()
            .unwrap_or("unnamed")
            .to_string();
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_string()
        };
        let bt = std::backtrace::Backtrace::force_capture();
        let report = sanitize_text(&format!(
            "=== YKE Network Rust Panic ({}) ===\nThread: {thread_name}\nLocation: {location}\nMessage: {payload}\nBacktrace:\n{bt}\n\n",
            Utc::now().to_rfc3339()
        ));
        let crash_path = crash_log_path();
        if let Some(parent) = crash_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&crash_path) {
            let _ = f.write_all(report.as_bytes());
        }
        log_line(
            "ERROR",
            "panic",
            &format!("thread={thread_name} at {location}: {payload}"),
        );
        prev(info);
    }));
}

fn read_tail_lines(path: &Path, max_lines: usize) -> Vec<String> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let all: Vec<&str> = raw.lines().collect();
    let start = all.len().saturating_sub(max_lines);
    all[start..].iter().map(|l| sanitize_text(l)).collect()
}

/// Plan 53: reads the sanitized tail of `app.log`, `boot.log`, or `crash.log` for `read_diagnostics`.
pub fn read_sanitized_log_tail(file_kind: &str, max_lines: usize) -> Result<Vec<String>, String> {
    let clamped = max_lines.clamp(1, 500);
    let path = match file_kind.trim().to_ascii_lowercase().as_str() {
        "" | "app" => app_log_path(),
        "boot" => boot_log_path(),
        "crash" => crash_log_path(),
        other => {
            return Err(format!(
                "Invalid log file '{other}'. Expected one of: app, boot, crash."
            ))
        }
    };
    Ok(read_tail_lines(&path, clamped))
}

pub fn build_diagnostics_summary(conn: &Connection) -> DiagnosticsSummary {
    let db_path = crate::db::resolve_db_path(None);
    let db_size_bytes = fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
    let mut wal_os = db_path.as_os_str().to_os_string();
    wal_os.push("-wal");
    let wal_size_bytes = fs::metadata(PathBuf::from(wal_os)).map(|m| m.len()).unwrap_or(0);
    let mut shm_os = db_path.as_os_str().to_os_string();
    shm_os.push("-shm");
    let shm_size_bytes = fs::metadata(PathBuf::from(shm_os)).map(|m| m.len()).unwrap_or(0);

    const TABLES: &[&str] = &[
        "journal_cursor",
        "system_bodies",
        "system_bgs_snapshots",
        "hangar_ships",
        "hangar_stored_modules",
        "pilot_missions",
        "colonization_events",
        "career_snapshots",
        "engineering_crafts",
        "cockpit_incidents",
        "npc_encounters",
        "galnet_articles",
    ];
    let mut table_counts = Vec::with_capacity(TABLES.len());
    for tbl in TABLES {
        let count: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {tbl}"), [], |r| r.get(0))
            .unwrap_or(-1);
        if count >= 0 {
            table_counts.push(TableCountEntry {
                table: (*tbl).to_string(),
                count,
            });
        }
    }

    const FLAGS: &[&str] = &[
        "nav_route_backfill_v1",
        crate::db::HANGAR_BACKFILL_KEY,
        crate::db::BGS_MISSIONS_BACKFILL_KEY,
        crate::db::COLONIZATION_TIMELINE_BACKFILL_KEY,
        crate::db::CAREER_BACKFILL_KEY,
        crate::db::ENGINEERING_BACKFILL_KEY,
        crate::db::INCIDENTS_BACKFILL_KEY,
        crate::db::NPC_BACKFILL_KEY,
    ];
    let backfill_flags = FLAGS
        .iter()
        .map(|k| BackfillFlagEntry {
            key: (*k).to_string(),
            done: crate::db::get_setting_bool(conn, k).unwrap_or(false),
        })
        .collect();

    let boot_stages = boot_stages_mutex()
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default();

    let crash_path = crash_log_path();
    let crash_log_present = crash_path.is_file()
        && fs::metadata(&crash_path).map(|m| m.len() > 0).unwrap_or(false);

    DiagnosticsSummary {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        logs_dir: sanitize_text(&logs_dir().to_string_lossy()),
        db_size_bytes,
        wal_size_bytes,
        shm_size_bytes,
        table_counts,
        backfill_flags,
        boot_stages,
        boot_log_tail: read_tail_lines(&boot_log_path(), 80),
        app_log_tail: read_tail_lines(&app_log_path(), 150),
        crash_log_present,
        crash_log_tail: if crash_log_present {
            read_tail_lines(&crash_path, 40)
        } else {
            Vec::new()
        },
        network_etiquette: crate::net_etiquette::snapshot_stats(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_redacts_tokens_jwts_and_user_paths() {
        let sample = "Auth failed: Bearer secret_abc_123 eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature12345 at C:\\Users\\YTEC\\AppData\\Roaming apikey=topsecret99";
        let clean = sanitize_text(sample);
        assert!(!clean.contains("secret_abc_123"), "bearer leaked: {clean}");
        assert!(!clean.contains("eyJhbGci"), "jwt leaked: {clean}");
        assert!(!clean.contains("YTEC"), "username leaked: {clean}");
        assert!(!clean.contains("topsecret99"), "apikey leaked: {clean}");
        assert!(clean.contains("<redacted>"));
        assert!(clean.contains("<jwt-redacted>"));
    }

    #[test]
    fn rotating_log_writer_caps_file_size_and_rolls_files() {
        let tmp = std::env::temp_dir().join(format!(
            "ai_relic_diag_rot_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        let log_file = tmp.join("app.log");
        // Write 30 lines (~100 bytes each) with 400-byte cap and 3 max files
        for i in 0..30 {
            append_rotating_log(
                &log_file,
                400,
                3,
                "INFO",
                "test",
                &format!("payload line {i} padding_padding_padding_padding"),
            )
            .expect("append log");
        }
        assert!(log_file.is_file());
        assert!(rotated_path(&log_file, 1).is_file());
        assert!(rotated_path(&log_file, 2).is_file());
        assert!(!rotated_path(&log_file, 3).exists(), "must cap at 3 total files");
        let cur_len = fs::metadata(&log_file).unwrap().len();
        assert!(cur_len <= 400, "current log exceeded cap: {cur_len}");
        let _ = fs::remove_dir_all(&tmp);
    }
}
