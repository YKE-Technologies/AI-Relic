use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::{Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

pub const MIN_UI_ZOOM: f64 = 0.75;
pub const MAX_UI_ZOOM: f64 = 2.00;
const CHANGE_DEBOUNCE: Duration = Duration::from_millis(180);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub fingerprint: String,
    pub name: String,
    pub is_primary: bool,
    pub physical_width: u32,
    pub physical_height: u32,
    pub position_x: i32,
    pub position_y: i32,
    pub scale_factor: f64,
    pub work_area_width: u32,
    pub work_area_height: u32,
}

pub fn clamp_ui_zoom(scale: f64) -> f64 {
    if !scale.is_finite() {
        return 1.0;
    }
    (scale.clamp(MIN_UI_ZOOM, MAX_UI_ZOOM) * 100.0).round() / 100.0
}

pub fn build_display_fingerprint(
    name: &str,
    physical_width: u32,
    physical_height: u32,
    scale_factor: f64,
) -> String {
    let clean_name = name.trim();
    let label = if clean_name.is_empty() {
        "DISPLAY"
    } else {
        clean_name
    };
    let scale_pct = (scale_factor.clamp(0.5, 6.0) * 100.0).round() as u32;
    format!("{label}|{physical_width}x{physical_height}@{scale_pct}")
}

/// Computes rectangle intersection area in physical pixels between two `(x, y, w, h)` rects.
pub fn rect_overlap_area(
    win: (i32, i32, u32, u32),
    mon: (i32, i32, u32, u32),
) -> i64 {
    let (win_x, win_y, win_w, win_h) = win;
    let (mon_x, mon_y, mon_w, mon_h) = mon;
    let x1 = (win_x as i64).max(mon_x as i64);
    let y1 = (win_y as i64).max(mon_y as i64);
    let x2 = (win_x as i64 + win_w as i64).min(mon_x as i64 + mon_w as i64);
    let y2 = (win_y as i64 + win_h as i64).min(mon_y as i64 + mon_h as i64);
    let dx = (x2 - x1).max(0);
    let dy = (y2 - y1).max(0);
    dx * dy
}

fn monitor_to_display_info(
    m: &Monitor,
    primary_name: Option<&str>,
    primary_pos: Option<(i32, i32)>,
) -> DisplayInfo {
    let raw_name = m
        .name()
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("DISPLAY@{},{}", m.position().x, m.position().y));
    let size = m.size();
    let pos = m.position();
    let scale_factor = m.scale_factor();
    let work = m.work_area();
    let is_primary = match primary_name {
        Some(pn) if !pn.is_empty() => pn == raw_name,
        _ => primary_pos == Some((pos.x, pos.y)),
    };
    let fingerprint = build_display_fingerprint(&raw_name, size.width, size.height, scale_factor);
    DisplayInfo {
        fingerprint,
        name: raw_name,
        is_primary,
        physical_width: size.width,
        physical_height: size.height,
        position_x: pos.x,
        position_y: pos.y,
        scale_factor,
        work_area_width: work.size.width,
        work_area_height: work.size.height,
    }
}

pub fn list_window_displays(window: &WebviewWindow) -> Vec<DisplayInfo> {
    let primary = window.primary_monitor().ok().flatten();
    let primary_name = primary.as_ref().and_then(|m| m.name().cloned());
    let primary_pos = primary
        .as_ref()
        .map(|m| (m.position().x, m.position().y));

    let monitors = window.available_monitors().unwrap_or_default();
    let mut out: Vec<DisplayInfo> = monitors
        .iter()
        .map(|m| monitor_to_display_info(m, primary_name.as_deref(), primary_pos))
        .collect();
    out.sort_by(|a, b| b.is_primary.cmp(&a.is_primary).then_with(|| a.name.cmp(&b.name)));
    out
}

/// Resolves the monitor holding the largest overlap area of `window` (falling back to
/// `current_monitor()` then `primary_monitor()`), preventing oscillation when straddling displays.
pub fn resolve_current_display(window: &WebviewWindow) -> Option<DisplayInfo> {
    let primary = window.primary_monitor().ok().flatten();
    let primary_name = primary.as_ref().and_then(|m| m.name().cloned());
    let primary_pos = primary
        .as_ref()
        .map(|m| (m.position().x, m.position().y));

    if let (Ok(pos), Ok(size), Ok(monitors)) = (
        window.outer_position(),
        window.outer_size(),
        window.available_monitors(),
    ) {
        if !monitors.is_empty() && size.width > 0 && size.height > 0 {
            let mut best: Option<(&Monitor, i64)> = None;
            for m in &monitors {
                let area = rect_overlap_area(
                    (pos.x, pos.y, size.width, size.height),
                    (m.position().x, m.position().y, m.size().width, m.size().height),
                );
                if area > best.map(|(_, a)| a).unwrap_or(-1) {
                    best = Some((m, area));
                }
            }
            if let Some((m, area)) = best {
                if area > 0 {
                    return Some(monitor_to_display_info(
                        m,
                        primary_name.as_deref(),
                        primary_pos,
                    ));
                }
            }
        }
    }

    window
        .current_monitor()
        .ok()
        .flatten()
        .or(primary)
        .map(|m| monitor_to_display_info(&m, primary_name.as_deref(), primary_pos))
}

/// Relaxes minimum window dimensions when the effective logical work area is tight and clamps
/// non-maximized windows inside the active display's work area.
pub fn adapt_window_bounds_for_display(window: &WebviewWindow, zoom: f64) -> Result<(), String> {
    let Some(monitor) = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
    else {
        return Ok(());
    };
    let work = monitor.work_area();
    let scale = monitor.scale_factor().max(0.5);
    let logical_work_w = (work.size.width as f64) / scale;
    let logical_work_h = (work.size.height as f64) / scale;
    let eff_w = logical_work_w / clamp_ui_zoom(zoom);
    let eff_h = logical_work_h / clamp_ui_zoom(zoom);

    let (min_w, min_h) = if eff_w < 1050.0 || eff_h < 640.0 || logical_work_w < 1280.0 {
        (600.0_f64.min(logical_work_w * 0.9), 420.0_f64.min(logical_work_h * 0.9))
    } else {
        (800.0, 540.0)
    };
    let _ = window.set_min_size(Some(tauri::LogicalSize::new(min_w, min_h)));

    let is_maximized = window.is_maximized().unwrap_or(false);
    if is_maximized {
        return Ok(());
    }

    if let (Ok(outer_pos), Ok(outer_size)) = (window.outer_position(), window.outer_size()) {
        let clamped_w = outer_size.width.min(work.size.width);
        let clamped_h = outer_size.height.min(work.size.height);
        if clamped_w != outer_size.width || clamped_h != outer_size.height {
            let _ = window.set_size(PhysicalSize::new(clamped_w, clamped_h));
        }

        let min_x = work.position.x;
        let min_y = work.position.y;
        let max_x = work.position.x + (work.size.width as i32 - clamped_w as i32).max(0);
        let max_y = work.position.y + (work.size.height as i32 - clamped_h as i32).max(0);
        let clamped_x = outer_pos.x.clamp(min_x, max_x);
        let clamped_y = outer_pos.y.clamp(min_y, max_y);
        if clamped_x != outer_pos.x || clamped_y != outer_pos.y {
            let _ = window.set_position(PhysicalPosition::new(clamped_x, clamped_y));
        }
    }
    Ok(())
}

/// Outcome of feeding a freshly resolved display into [`DisplayTracker::observe`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DisplayDecision {
    /// Nothing to do (same display as last emitted, or a stale re-check).
    None,
    /// Emit `display://changed` for the observed display now.
    Emit,
    /// The change landed inside the debounce window. Spawn one delayed re-check carrying
    /// `generation`; only the newest generation is allowed to emit.
    Schedule { generation: u64 },
}

/// Tracks the last emitted display fingerprint and debounces rapid changes with a trailing edge,
/// so a change suppressed inside the debounce window is still delivered by a delayed re-check
/// instead of being dropped (Plan 30 F2).
#[derive(Debug, Default)]
pub struct DisplayTracker {
    last_fingerprint: Option<String>,
    last_emit_at: Option<Instant>,
    generation: u64,
    recheck_pending: bool,
}

impl DisplayTracker {
    /// Records the display emitted at startup without debouncing.
    pub fn seed(&mut self, info: &DisplayInfo, now: Instant) {
        self.last_fingerprint = Some(info.fingerprint.clone());
        self.last_emit_at = Some(now);
    }

    /// Observes the currently active display after a move / resize / scale change.
    pub fn observe(&mut self, info: &DisplayInfo, now: Instant) -> DisplayDecision {
        if self.last_fingerprint.as_deref() == Some(info.fingerprint.as_str()) {
            // Back on (or still on) the emitted display: cancel any pending trailing re-check.
            if self.recheck_pending {
                self.generation = self.generation.wrapping_add(1);
                self.recheck_pending = false;
            }
            return DisplayDecision::None;
        }

        let within_window = match (self.last_emit_at, self.last_fingerprint.as_ref()) {
            (Some(prev_at), Some(_)) => now.duration_since(prev_at) < CHANGE_DEBOUNCE,
            _ => false,
        };

        if within_window {
            // Trailing-edge debounce: remember that a re-check is owed and invalidate older ones.
            self.generation = self.generation.wrapping_add(1);
            self.recheck_pending = true;
            return DisplayDecision::Schedule {
                generation: self.generation,
            };
        }

        self.last_fingerprint = Some(info.fingerprint.clone());
        self.last_emit_at = Some(now);
        // Any scheduled re-check is superseded by this immediate emit.
        self.generation = self.generation.wrapping_add(1);
        self.recheck_pending = false;
        DisplayDecision::Emit
    }

    /// Called when a delayed re-check fires with the display that is active *now*.
    /// Returns true when `display://changed` should be emitted for `current`.
    pub fn take_recheck_emit(
        &mut self,
        generation: u64,
        current: &DisplayInfo,
        now: Instant,
    ) -> bool {
        if generation != self.generation || !self.recheck_pending {
            return false;
        }
        self.recheck_pending = false;
        if self.last_fingerprint.as_deref() == Some(current.fingerprint.as_str()) {
            return false;
        }
        self.last_fingerprint = Some(current.fingerprint.clone());
        self.last_emit_at = Some(now);
        true
    }

    /// Delay a scheduled re-check should wait before re-reading the active display.
    pub fn recheck_delay() -> Duration {
        CHANGE_DEBOUNCE
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_display(name: &str, w: u32, h: u32, scale: f64, primary: bool) -> DisplayInfo {
        DisplayInfo {
            fingerprint: build_display_fingerprint(name, w, h, scale),
            name: name.to_string(),
            is_primary: primary,
            physical_width: w,
            physical_height: h,
            position_x: 0,
            position_y: if primary { 0 } else { 1080 },
            scale_factor: scale,
            work_area_width: w,
            work_area_height: h - 40,
        }
    }

    #[test]
    fn fingerprints_distinguish_identical_resolution_displays_and_debounce_moves() {
        let d1 = mk_display(r"\\.\DISPLAY1", 1920, 1080, 1.0, true);
        let d2 = mk_display(r"\\.\DISPLAY2", 1920, 1080, 1.0, false);
        assert_ne!(d1.fingerprint, d2.fingerprint);
        assert_eq!(d2.fingerprint, r"\\.\DISPLAY2|1920x1080@100");

        let t0 = Instant::now();
        let mut tracker = DisplayTracker::default();
        tracker.seed(&d1, t0);
        // Moving within DISPLAY1 emits nothing
        assert_eq!(
            tracker.observe(&d1, t0 + Duration::from_secs(1)),
            DisplayDecision::None
        );
        // Crossing after debounce emits once
        assert_eq!(
            tracker.observe(&d2, t0 + Duration::from_secs(2)),
            DisplayDecision::Emit
        );
        assert_eq!(
            tracker.observe(&d2, t0 + Duration::from_secs(3)),
            DisplayDecision::None
        );
    }

    #[test]
    fn overlap_area_selects_display_holding_majority_of_window() {
        // Window (1000x700) positioned mostly on DISPLAY2 (y: 1080..2160)
        let on_d1 = rect_overlap_area((400, 900, 1000, 700), (0, 0, 1920, 1080));
        let on_d2 = rect_overlap_area((400, 900, 1000, 700), (0, 1080, 1920, 1080));
        assert!(on_d2 > on_d1);
        assert_eq!(on_d1, 1000 * 180);
        assert_eq!(on_d2, 1000 * 520);
    }

    #[test]
    fn clamp_ui_zoom_supports_75_to_200_percent() {
        assert_eq!(clamp_ui_zoom(0.5), 0.75);
        assert_eq!(clamp_ui_zoom(1.5), 1.5);
        assert_eq!(clamp_ui_zoom(2.0), 2.0);
        assert_eq!(clamp_ui_zoom(2.5), 2.0);
        assert_eq!(clamp_ui_zoom(f64::NAN), 1.0);
    }

    #[test]
    fn change_suppressed_inside_debounce_window_is_delivered_by_trailing_recheck() {
        let d1 = mk_display(r"\\.\DISPLAY1", 1920, 1080, 1.0, true);
        let d2 = mk_display(r"\\.\DISPLAY2", 1920, 1080, 1.0, false);
        let t0 = Instant::now();
        let mut tracker = DisplayTracker::default();
        tracker.seed(&d1, t0);

        // Quick Win+Shift+Arrow: DISPLAY2 arrives 50 ms after the DISPLAY1 emit.
        let generation = match tracker.observe(&d2, t0 + Duration::from_millis(50)) {
            DisplayDecision::Schedule { generation } => generation,
            other => panic!("expected a scheduled re-check, got {other:?}"),
        };
        // The trailing re-check re-reads DISPLAY2 and delivers it.
        assert!(tracker.take_recheck_emit(generation, &d2, t0 + Duration::from_millis(230)));
        // Delivered once only.
        assert!(!tracker.take_recheck_emit(generation, &d2, t0 + Duration::from_millis(240)));
        assert_eq!(
            tracker.observe(&d2, t0 + Duration::from_millis(500)),
            DisplayDecision::None
        );
    }

    #[test]
    fn stale_or_bounced_back_rechecks_do_not_emit() {
        let d1 = mk_display(r"\\.\DISPLAY1", 1920, 1080, 1.0, true);
        let d2 = mk_display(r"\\.\DISPLAY2", 1920, 1080, 1.0, false);
        let t0 = Instant::now();
        let mut tracker = DisplayTracker::default();
        tracker.seed(&d1, t0);

        let first = match tracker.observe(&d2, t0 + Duration::from_millis(40)) {
            DisplayDecision::Schedule { generation } => generation,
            other => panic!("expected a scheduled re-check, got {other:?}"),
        };
        // A second suppressed event supersedes the first re-check.
        let second = match tracker.observe(&d2, t0 + Duration::from_millis(80)) {
            DisplayDecision::Schedule { generation } => generation,
            other => panic!("expected a scheduled re-check, got {other:?}"),
        };
        assert_ne!(first, second);
        assert!(!tracker.take_recheck_emit(first, &d2, t0 + Duration::from_millis(220)));
        assert!(tracker.take_recheck_emit(second, &d2, t0 + Duration::from_millis(260)));

        // Bounce to DISPLAY2 inside the window, then back to DISPLAY1 before the re-check fires.
        let bounced = match tracker.observe(&d1, t0 + Duration::from_millis(300)) {
            DisplayDecision::Schedule { generation } => generation,
            other => panic!("expected a scheduled re-check, got {other:?}"),
        };
        assert_eq!(
            tracker.observe(&d2, t0 + Duration::from_millis(320)),
            DisplayDecision::None
        );
        assert!(!tracker.take_recheck_emit(bounced, &d2, t0 + Duration::from_millis(480)));
    }
}
