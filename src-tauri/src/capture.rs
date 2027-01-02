//! Plan 53 M53.3 — WebView2 `ICoreWebView2::CapturePreview` screenshot capture.
//!
//! Captures AI-Relic's own rendered WebView2 surface directly to PNG (working even
//! when another window covers AI-Relic), with `CopyFromScreen` kept strictly as a
//! labelled fallback when WebView2 capture fails. Also enforces Plan 53 D4 retention
//! (newest 50 bridge captures, never deleting `*_annotated.png` or `DEV_NOTES.md`).

use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Manager, WebviewWindow};

pub const BRIDGE_CAPTURE_RETENTION_LIMIT: usize = 50;
/// Filename prefix that marks a PNG (and its `.json` sidecar) as created by the Local Control Bridge.
pub const BRIDGE_CAPTURE_PREFIX: &str = "bridge_";
pub const CAPTURE_PREVIEW_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureOutcome {
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub captured_at: String,
    pub method: String,
}

pub fn resolve_ui_captures_dir() -> PathBuf {
    let candidates = [
        std::env::current_dir().ok(),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf())),
    ];
    for start in candidates.into_iter().flatten() {
        let mut cur = Some(start.as_path());
        while let Some(dir) = cur {
            if dir.join("package.json").is_file() && dir.join("src-tauri").is_dir() {
                return dir.join("ui-captures");
            }
            cur = dir.parent();
        }
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata)
            .join("YTEC")
            .join("YKE-Network")
            .join("ui-captures");
    }
    PathBuf::from("ui-captures")
}

/// Reads pixel `(width, height)` from a PNG's 24-byte IHDR header without extra crates.
pub fn read_png_dimensions(path: &Path) -> Option<(u32, u32)> {
    let bytes = fs::read(path).ok()?;
    if bytes.len() < 24 {
        return None;
    }
    if &bytes[0..8] != b"\x89PNG\r\n\x1a\n" {
        return None;
    }
    if &bytes[12..16] != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Some((width, height))
}

#[cfg(target_os = "windows")]
pub async fn capture_webview_png(
    win: &WebviewWindow,
    out_path: &Path,
    timeout: Duration,
) -> Result<(), String> {
    use std::sync::{Arc, Mutex};
    use tokio::sync::oneshot;
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
    use windows::Win32::System::Com::{
        STGC_DEFAULT, STGM_CREATE, STGM_SHARE_DENY_NONE, STGM_WRITE,
    };
    use windows::Win32::UI::Shell::SHCreateStreamOnFileEx;

    let path_str = out_path.to_string_lossy().to_string();
    let (tx, rx) = oneshot::channel::<Result<(), String>>();
    let tx_slot: Arc<Mutex<Option<oneshot::Sender<Result<(), String>>>>> =
        Arc::new(Mutex::new(Some(tx)));
    let tx_for_err = tx_slot.clone();

    let schedule_res = win.with_webview(move |webview| {
        let send_once = |res: Result<(), String>| {
            if let Ok(mut guard) = tx_slot.lock() {
                if let Some(sender) = guard.take() {
                    let _ = sender.send(res);
                }
            }
        };
        unsafe {
            let core = match webview.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => {
                    send_once(Err(format!("CoreWebView2 unavailable: {e}")));
                    return;
                }
            };
            let wide_path = HSTRING::from(path_str.as_str());
            let stream = match SHCreateStreamOnFileEx(
                &wide_path,
                STGM_CREATE.0 | STGM_WRITE.0 | STGM_SHARE_DENY_NONE.0,
                FILE_ATTRIBUTE_NORMAL.0,
                true,
                None,
            ) {
                Ok(s) => s,
                Err(e) => {
                    send_once(Err(format!("SHCreateStreamOnFileEx failed: {e}")));
                    return;
                }
            };

            let stream_for_cb = stream.clone();
            let tx_cb = tx_slot.clone();
            let handler = CapturePreviewCompletedHandler::create(Box::new(move |hr| {
                let res = match hr {
                    Ok(()) => {
                        let _ = stream_for_cb.Commit(STGC_DEFAULT);
                        Ok(())
                    }
                    Err(e) => Err(format!("CapturePreview callback failed: {e}")),
                };
                // Drop stream handle inside callback before notifying caller so PNG bytes are flushed
                drop(stream_for_cb);
                if let Ok(mut guard) = tx_cb.lock() {
                    if let Some(sender) = guard.take() {
                        let _ = sender.send(res);
                    }
                }
                Ok(())
            }));

            if let Err(e) = core.CapturePreview(
                COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                &stream,
                &handler,
            ) {
                drop(stream);
                send_once(Err(format!("CapturePreview invocation failed: {e}")));
            }
        }
    });

    if let Err(e) = schedule_res {
        if let Ok(mut guard) = tx_for_err.lock() {
            let _ = guard.take();
        }
        return Err(format!("with_webview failed: {e}"));
    }

    match tokio::time::timeout(timeout, rx).await {
        Ok(Ok(inner)) => inner,
        Ok(Err(_)) => Err("CapturePreview channel closed before completion".to_string()),
        Err(_) => Err(format!(
            "CapturePreview timed out after {}s",
            timeout.as_secs()
        )),
    }
}

#[cfg(not(target_os = "windows"))]
pub async fn capture_webview_png(
    _win: &WebviewWindow,
    _out_path: &Path,
    _timeout: Duration,
) -> Result<(), String> {
    Err("WebView2 CapturePreview is only available on Windows".to_string())
}

#[cfg(target_os = "windows")]
async fn capture_copy_from_screen_fallback(
    win: &WebviewWindow,
    out_path: &Path,
) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let pos = win
        .outer_position()
        .map_err(|e| format!("Failed to read window position: {e}"))?;
    let size = win
        .outer_size()
        .map_err(|e| format!("Failed to read window size: {e}"))?;
    let out_str = out_path.to_string_lossy().to_string();

    tokio::task::spawn_blocking(move || {
        let escaped = out_str.replace('\'', "''");
        let ps_script = format!(
            "Add-Type -AssemblyName System.Drawing; \
             $bmp = New-Object System.Drawing.Bitmap({w}, {h}); \
             $g = [System.Drawing.Graphics]::FromImage($bmp); \
             $g.CopyFromScreen({x}, {y}, 0, 0, $bmp.Size); \
             $bmp.Save('{path}', [System.Drawing.Imaging.ImageFormat]::Png); \
             $g.Dispose(); $bmp.Dispose()",
            w = size.width.max(1),
            h = size.height.max(1),
            x = pos.x,
            y = pos.y,
            path = escaped
        );
        let status = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Failed to spawn CopyFromScreen fallback: {e}"))?;
        if !status.success() {
            return Err("PowerShell CopyFromScreen fallback exited with non-zero status".to_string());
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("CopyFromScreen task join error: {e}"))?
}

#[cfg(not(target_os = "windows"))]
async fn capture_copy_from_screen_fallback(
    _win: &WebviewWindow,
    _out_path: &Path,
) -> Result<(), String> {
    Err("CopyFromScreen fallback is only available on Windows".to_string())
}

/// Captures the main window to a PNG in `ui-captures/`, writes the optional metadata
/// JSON sidecar, and optionally prunes bridge captures per Plan 53 D4.
pub async fn capture_window_snapshot(
    app: &AppHandle,
    view_name: &str,
    telemetry_json: Option<String>,
    prune_after: bool,
) -> Result<CaptureOutcome, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let pos = win
        .outer_position()
        .map_err(|e| format!("Failed to read window position: {e}"))?;
    let size = win
        .outer_size()
        .map_err(|e| format!("Failed to read window size: {e}"))?;

    let dir = resolve_ui_captures_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create ui-captures folder: {e}"))?;

    let clean_view: String = view_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    let clean_view = if clean_view.is_empty() {
        "view".to_string()
    } else {
        clean_view
    };
    let now = Utc::now();
    let stamp = now.format("%Y%m%d_%H%M%S_%3f");
    let file_path = dir.join(if prune_after {
        // Plan 53 D4: tag bridge captures so retention only ever prunes bridge files.
        format!("{BRIDGE_CAPTURE_PREFIX}{clean_view}_{stamp}.png")
    } else {
        format!("{clean_view}_{stamp}.png")
    });
    let out_str = file_path.to_string_lossy().to_string();

    let method = match capture_webview_png(&win, &file_path, CAPTURE_PREVIEW_TIMEOUT).await {
        Ok(()) => "webview2".to_string(),
        Err(wv_err) => {
            crate::diagnostics::log_line(
                "WARN",
                "capture",
                &format!("WebView2 CapturePreview failed ({wv_err}); falling back to CopyFromScreen"),
            );
            capture_copy_from_screen_fallback(&win, &file_path).await?;
            "copy_from_screen_fallback".to_string()
        }
    };

    let (width, height) = read_png_dimensions(&file_path).unwrap_or((size.width, size.height));

    if let Some(raw_json) = telemetry_json {
        let meta_path = file_path.with_extension("json");
        let enriched = match serde_json::from_str::<serde_json::Value>(&raw_json) {
            Ok(mut val) => {
                if let Some(obj) = val.as_object_mut() {
                    obj.insert(
                        "nativeWindow".to_string(),
                        serde_json::json!({
                            "outerX": pos.x,
                            "outerY": pos.y,
                            "outerWidthPx": size.width,
                            "outerHeightPx": size.height,
                            "captureWidthPx": width,
                            "captureHeightPx": height,
                            "captureMethod": method,
                            "screenshotFile": file_path.file_name().and_then(|n| n.to_str()).unwrap_or("")
                        }),
                    );
                }
                serde_json::to_string_pretty(&val).unwrap_or(raw_json)
            }
            Err(_) => raw_json,
        };
        let _ = fs::write(&meta_path, enriched);
    }

    if prune_after {
        let _ = prune_bridge_captures(&dir, BRIDGE_CAPTURE_RETENTION_LIMIT);
    }

    Ok(CaptureOutcome {
        path: out_str,
        width,
        height,
        captured_at: now.to_rfc3339(),
        method,
    })
}


/// Canvas rectangle as fractions (0..1) of the captured viewport.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
pub struct CanvasRectFraction {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Plan 53 F3: returns Some(true) when the canvas region of the PNG is (near) uniform,
/// which indicates a blank WebGL buffer. None when the PNG cannot be decoded.
pub fn canvas_region_is_blank(path: &Path, rect: CanvasRectFraction) -> Option<bool> {
    let file = fs::File::open(path).ok()?;
    let mut decoder = png::Decoder::new(std::io::BufReader::new(file));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let channels = info.color_type.samples();
    if channels == 0 {
        return None;
    }
    let (w, h) = (info.width as f64, info.height as f64);
    // Inset by 4% so borders at the canvas edge do not mask a blank buffer.
    let x0 = ((rect.x + rect.w * 0.04) * w).floor().max(0.0) as u32;
    let y0 = ((rect.y + rect.h * 0.04) * h).floor().max(0.0) as u32;
    let x1 = ((rect.x + rect.w * 0.96) * w).ceil().min(w) as u32;
    let y1 = ((rect.y + rect.h * 0.96) * h).ceil().min(h) as u32;
    if x1 <= x0 + 2 || y1 <= y0 + 2 {
        return None;
    }
    let stride = info.line_size;
    let step_x = ((x1 - x0) / 160).max(1);
    let step_y = ((y1 - y0) / 120).max(1);
    let mut counts: std::collections::HashMap<[u8; 3], u32> = std::collections::HashMap::new();
    let mut total = 0u32;
    let mut y = y0;
    while y < y1 {
        let mut x = x0;
        while x < x1 {
            let off = y as usize * stride + x as usize * channels;
            if off + channels <= info.buffer_size() {
                let px = if channels >= 3 {
                    [buf[off], buf[off + 1], buf[off + 2]]
                } else {
                    [buf[off], buf[off], buf[off]]
                };
                let key = [px[0] >> 3, px[1] >> 3, px[2] >> 3];
                *counts.entry(key).or_insert(0) += 1;
                total += 1;
            }
            x += step_x;
        }
        y += step_y;
    }
    if total == 0 {
        return None;
    }
    let dominant = counts.values().copied().max().unwrap_or(0);
    Some(dominant as f64 / total as f64 >= 0.995)
}

/// Plan 53 D4: prunes bridge PNG captures (`bridge_*.png`, and matching `.json` sidecars) in `dir`
/// down to the newest `keep_newest` files. Never touches dev-widget captures, `*_annotated.png`,
/// or `DEV_NOTES.md`.
pub fn prune_bridge_captures(dir: &Path, keep_newest: usize) -> Result<usize, String> {
    let entries = match fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return Ok(0),
    };

    let mut candidates: Vec<(SystemTime, String, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        if lower == "dev_notes.md" || lower.ends_with("_annotated.png") {
            continue;
        }
        if !lower.starts_with(BRIDGE_CAPTURE_PREFIX) || !lower.ends_with(".png") {
            continue;
        }
        let mtime = entry
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        candidates.push((mtime, name.to_string(), path));
    }

    if candidates.len() <= keep_newest {
        return Ok(0);
    }

    // Sort newest first (mtime descending, tie-break by filename descending)
    candidates.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    let mut removed = 0usize;
    for (_, _, png_path) in candidates.into_iter().skip(keep_newest) {
        if fs::remove_file(&png_path).is_ok() {
            removed += 1;
        }
        let json_sidecar = png_path.with_extension("json");
        if json_sidecar.is_file() {
            let _ = fs::remove_file(&json_sidecar);
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prune_keeps_newest_50_bridge_captures_and_preserves_dev_annotated_and_dev_notes() {
        let tmp = std::env::temp_dir().join(format!(
            "ai_relic_capture_prune_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        fs::write(tmp.join("DEV_NOTES.md"), "# notes").unwrap();
        fs::write(tmp.join("map3d_20260101_000001_annotated.png"), b"ann").unwrap();
        // Annotated bridge capture must survive too.
        fs::write(tmp.join("bridge_map3d_20260101_000002_annotated.png"), b"ann").unwrap();
        // Dev-widget captures share the folder and naming but carry no bridge_ prefix.
        for i in 0..10u32 {
            let stem = format!("construction_20261221_{i:06}");
            fs::write(tmp.join(format!("{stem}.png")), b"dev").unwrap();
            fs::write(tmp.join(format!("{stem}.json")), b"{}").unwrap();
        }

        for i in 0..55u32 {
            let stem = format!("bridge_dashboard_20261228_{i:06}");
            fs::write(tmp.join(format!("{stem}.png")), b"png").unwrap();
            fs::write(tmp.join(format!("{stem}.json")), b"{}").unwrap();
        }

        let removed = prune_bridge_captures(&tmp, BRIDGE_CAPTURE_RETENTION_LIMIT).unwrap();
        assert_eq!(removed, 5);
        assert!(tmp.join("DEV_NOTES.md").is_file());
        assert!(tmp.join("map3d_20260101_000001_annotated.png").is_file());
        // Oldest 5 (000000..000004) removed along with sidecars; newest 50 (000005..000054) kept
        assert!(!tmp.join("bridge_dashboard_20261228_000000.png").exists());
        assert!(!tmp.join("bridge_dashboard_20261228_000000.json").exists());
        assert!(tmp.join("bridge_dashboard_20261228_000054.png").is_file());
        assert!(tmp.join("bridge_dashboard_20261228_000054.json").is_file());

        // Dev-widget captures, annotated files and DEV_NOTES.md are never pruned.
        assert!(tmp.join("bridge_map3d_20260101_000002_annotated.png").is_file());
        for i in 0..10u32 {
            let stem = format!("construction_20261221_{i:06}");
            assert!(tmp.join(format!("{stem}.png")).is_file(), "dev capture {stem}.png deleted");
            assert!(tmp.join(format!("{stem}.json")).is_file(), "dev sidecar {stem}.json deleted");
        }

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn read_png_dimensions_parses_ihdr_header() {
        let tmp = std::env::temp_dir().join(format!(
            "ai_relic_png_dim_{}.png",
            std::process::id()
        ));
        let mut buf = Vec::new();
        buf.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        buf.extend_from_slice(&13u32.to_be_bytes());
        buf.extend_from_slice(b"IHDR");
        buf.extend_from_slice(&1920u32.to_be_bytes());
        buf.extend_from_slice(&1080u32.to_be_bytes());
        fs::write(&tmp, &buf).unwrap();

        assert_eq!(read_png_dimensions(&tmp), Some((1920, 1080)));
        let _ = fs::remove_file(&tmp);
    }
}
