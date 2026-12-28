//! Plan 29 — Relic Core resource budget while Elite Dangerous is running.
//!
//! Pure decision helpers (thread cap, idle unload, VRAM headroom, voice teardown,
//! background-compute deferral, Zero-AI restart guard) plus small, event-driven OS probes.
//! Nothing here starts a process unless Nadir is opted in; every probe is read-only and local.

use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};

/// Default idle period before the sidecar is unloaded (weights freed) while Nadir stays enabled.
pub const DEFAULT_IDLE_UNLOAD_MINUTES: u32 = 10;
/// Default free-VRAM floor (MiB) required before a Vulkan sidecar start while Elite is running.
pub const DEFAULT_VRAM_FLOOR_MIB: u32 = 2048;
/// Free physical RAM (MiB) below which the machine counts as under memory pressure.
pub const MEMORY_PRESSURE_FREE_RAM_MIB: u64 = 1536;
/// Upper bound accepted for a user thread-cap override.
pub const MAX_THREAD_CAP: u32 = 256;
/// Upper bound accepted for the idle-unload period (24 h).
pub const MAX_IDLE_UNLOAD_MINUTES: u32 = 24 * 60;

/// Error text returned to the chat UI when a pending reply is cancelled.
pub const QUERY_CANCELLED_MESSAGE: &str = "Nadir query cancelled by commander.";

// ---------------------------------------------------------------------------
// Thread cap (M29.1)
// ---------------------------------------------------------------------------

/// Default sidecar thread count: leave at least half the logical cores (minimum 2) for the game.
/// Always at least 1 thread.
pub fn default_thread_cap(logical_cores: usize) -> usize {
    let cores = logical_cores.max(1);
    let reserved_for_game = (cores / 2).max(2);
    cores.saturating_sub(reserved_for_game).max(1)
}

/// Resolves the thread count actually passed as `--threads`.
/// `override_threads` of `None` or `0` means "auto" (the default calculation).
pub fn resolve_thread_cap(logical_cores: usize, override_threads: Option<u32>) -> usize {
    let cores = logical_cores.max(1);
    match override_threads {
        Some(n) if n >= 1 => (n as usize).min(cores).max(1),
        _ => default_thread_cap(cores),
    }
}

pub fn logical_core_count() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
}

/// Normalizes a user-supplied thread override: `0`/negative-like values become auto (`None`).
pub fn sanitize_thread_override(value: Option<u32>) -> Option<u32> {
    value.filter(|n| *n >= 1).map(|n| n.min(MAX_THREAD_CAP))
}

pub fn sanitize_idle_minutes(value: u32) -> u32 {
    value.min(MAX_IDLE_UNLOAD_MINUTES)
}

pub fn sanitize_vram_floor_mib(value: u32) -> u32 {
    value.clamp(256, 8192)
}

// ---------------------------------------------------------------------------
// Idle unload (M29.2)
// ---------------------------------------------------------------------------

/// Snapshot of the runtime flags the idle timer inspects.
#[derive(Debug, Clone, Copy)]
pub struct IdleCheck {
    pub enabled: bool,
    pub running: bool,
    pub starting: bool,
    pub in_flight_queries: u32,
    pub idle_unload_minutes: u32,
    pub idle_for: Option<Duration>,
}

/// True when the idle timer should unload the sidecar. Never while Zero-AI Mode is active,
/// never during startup, never while a reply is pending, and never when idle unload is `0` (off).
pub fn should_idle_unload(check: &IdleCheck) -> bool {
    if !check.enabled || !check.running || check.starting || check.in_flight_queries > 0 {
        return false;
    }
    if check.idle_unload_minutes == 0 {
        return false;
    }
    match check.idle_for {
        Some(idle) => idle >= Duration::from_secs(u64::from(check.idle_unload_minutes) * 60),
        None => false,
    }
}

/// Zero-AI restart guard: the next query may transparently restart an idle-unloaded sidecar only
/// when Nadir is still opted in, the sidecar was unloaded by the idle timer (not by the user's
/// Stop), and no start is already in flight.
pub fn idle_restart_allowed(
    enabled: bool,
    idle_unloaded: bool,
    manually_stopped: bool,
    starting: bool,
) -> bool {
    enabled && idle_unloaded && !manually_stopped && !starting
}

// ---------------------------------------------------------------------------
// VRAM headroom (M29.4)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComputeDecision {
    /// "cpu" | "vulkan" actually used for `--n-gpu-layers`.
    pub effective_mode: String,
    pub reason: String,
}

/// Chooses the compute mode for a sidecar start/restart.
/// Vulkan is kept only when requested; while Elite Dangerous is running it additionally requires
/// sampled free VRAM at or above the floor. Unknown VRAM while the game runs falls back to CPU.
pub fn decide_compute_mode(
    requested_mode: &str,
    elite_running: bool,
    free_vram_mib: Option<u64>,
    vram_floor_mib: u32,
) -> ComputeDecision {
    if requested_mode != "vulkan" {
        return ComputeDecision {
            effective_mode: "cpu".to_string(),
            reason: "CPU mode selected".to_string(),
        };
    }
    if !elite_running {
        return ComputeDecision {
            effective_mode: "vulkan".to_string(),
            reason: "Vulkan offload (Elite Dangerous not running)".to_string(),
        };
    }
    match free_vram_mib {
        Some(free) if free >= u64::from(vram_floor_mib) => ComputeDecision {
            effective_mode: "vulkan".to_string(),
            reason: format!("Vulkan offload ({free} MiB VRAM free >= {vram_floor_mib} MiB floor)"),
        },
        Some(free) => ComputeDecision {
            effective_mode: "cpu".to_string(),
            reason: format!(
                "CPU fallback: only {free} MiB VRAM free while Elite Dangerous is running (floor {vram_floor_mib} MiB)"
            ),
        },
        None => ComputeDecision {
            effective_mode: "cpu".to_string(),
            reason: "CPU fallback: free VRAM could not be sampled while Elite Dangerous is running"
                .to_string(),
        },
    }
}

/// Parses `nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits` output (first GPU).
pub fn parse_nvidia_smi_free_mib(stdout: &str) -> Option<u64> {
    stdout
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .and_then(|l| l.split_whitespace().next())
        .and_then(|n| n.parse::<u64>().ok())
}

/// True when `tasklist` CSV output lists the Elite Dangerous game process.
pub fn tasklist_lists_elite(stdout: &str) -> bool {
    let lower = stdout.to_ascii_lowercase();
    lower.contains("elitedangerous64.exe") || lower.contains("elitedangerous.exe")
}

fn hide_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

/// Event-driven, read-only check whether Elite Dangerous is running (called only on sidecar
/// start/restart or when a background hook asks). Never polls.
pub fn elite_dangerous_running() -> bool {
    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = Command::new("tasklist");
        c.args(["/FO", "CSV", "/NH"]);
        c
    } else {
        Command::new("ps")
    };
    if !cfg!(target_os = "windows") {
        cmd.args(["-A", "-o", "comm"]);
    }
    cmd.stdin(Stdio::null()).stderr(Stdio::null());
    hide_window(&mut cmd);
    match cmd.output() {
        Ok(out) => tasklist_lists_elite(&String::from_utf8_lossy(&out.stdout)),
        Err(_) => false,
    }
}

/// Event-driven free VRAM sample (MiB) via `nvidia-smi`. `None` when unavailable.
pub fn sample_free_vram_mib() -> Option<u64> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args([
        "--query-gpu=memory.free",
        "--format=csv,noheader,nounits",
    ])
    .stdin(Stdio::null())
    .stderr(Stdio::null());
    hide_window(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    parse_nvidia_smi_free_mib(&String::from_utf8_lossy(&out.stdout))
}

/// Resolves the effective compute mode for a spawn, sampling the game process and (only for a
/// Vulkan request while the game runs) free VRAM.
pub fn resolve_compute_mode_for_spawn(requested_mode: &str, vram_floor_mib: u32) -> ComputeDecision {
    if requested_mode != "vulkan" {
        return decide_compute_mode(requested_mode, false, None, vram_floor_mib);
    }
    let elite = elite_dangerous_running();
    let free = if elite { sample_free_vram_mib() } else { None };
    decide_compute_mode(requested_mode, elite, free, vram_floor_mib)
}

// ---------------------------------------------------------------------------
// Memory pressure
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
pub fn available_ram_mib() -> Option<u64> {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }
    extern "system" {
        fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
    }
    let mut status = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };
    // SAFETY: `status` is a valid, correctly sized MEMORYSTATUSEX with dw_length set.
    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok == 0 {
        None
    } else {
        Some(status.ull_avail_phys / (1024 * 1024))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn available_ram_mib() -> Option<u64> {
    let raw = std::fs::read_to_string("/proc/meminfo").ok()?;
    raw.lines()
        .find(|l| l.starts_with("MemAvailable:"))
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|kb| kb.parse::<u64>().ok())
        .map(|kb| kb / 1024)
}

pub fn memory_pressure_from_available(available_mib: Option<u64>) -> bool {
    matches!(available_mib, Some(mib) if mib < MEMORY_PRESSURE_FREE_RAM_MIB)
}

pub fn memory_pressure_detected() -> bool {
    memory_pressure_from_available(available_ram_mib())
}

// ---------------------------------------------------------------------------
// Layer 2 voice teardown + background compute deferral hooks (M29.5)
// ---------------------------------------------------------------------------

/// Plan 35 Layer 2 voice (Kokoro TTS / Whisper STT) processes register here when that plan lands.
static VOICE_PROCESSES_ACTIVE: AtomicU32 = AtomicU32::new(0);
static VOICE_TEARDOWN_REQUESTED: AtomicBool = AtomicBool::new(false);

pub fn register_voice_process() {
    VOICE_PROCESSES_ACTIVE.fetch_add(1, Ordering::SeqCst);
    VOICE_TEARDOWN_REQUESTED.store(false, Ordering::SeqCst);
}

pub fn unregister_voice_process() {
    let _ = VOICE_PROCESSES_ACTIVE.try_update(Ordering::SeqCst, Ordering::SeqCst, |n| {
        Some(n.saturating_sub(1))
    });
}

pub fn voice_processes_active() -> u32 {
    VOICE_PROCESSES_ACTIVE.load(Ordering::SeqCst)
}

/// Marks registered voice processes for teardown. Plan 35 Layer 2 owners poll
/// `voice_teardown_requested()` and stop their Kokoro / Whisper children.
pub fn request_voice_teardown() {
    VOICE_TEARDOWN_REQUESTED.store(true, Ordering::SeqCst);
}

pub fn voice_teardown_requested() -> bool {
    VOICE_TEARDOWN_REQUESTED.load(Ordering::SeqCst)
}

/// Voice processes must stop when Nadir is disabled or memory pressure is detected.
pub fn should_teardown_voice(enabled: bool, memory_pressure: bool) -> bool {
    !enabled || memory_pressure
}

/// Voice processes may (re)start only while Nadir is enabled and memory is available.
pub fn voice_restart_allowed(enabled: bool, memory_pressure: bool) -> bool {
    enabled && !memory_pressure
}

/// Coarse game activity used by the Plan 34 background sleep-time compute hook.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameActivity {
    /// Elite Dangerous is not running.
    Closed,
    /// Game running and the commander is docked (idle).
    Docked,
    /// Game running and the commander is flying / on foot / otherwise active.
    Active,
    /// Game running and the commander is in danger / combat.
    Combat,
}

/// Derives activity from process presence plus `Status.json` flags.
/// `FLAG_DOCKED` = bit 0, `IsInDanger` = bit 22 (Frontier Status.json Flags).
pub fn classify_game_activity(
    elite_running: bool,
    status_flags: Option<u64>,
    telemetry_mode: Option<&str>,
) -> GameActivity {
    if !elite_running {
        return GameActivity::Closed;
    }
    const FLAG_DOCKED: u64 = 1 << 0;
    const FLAG_IN_DANGER: u64 = 1 << 22;
    if let Some(flags) = status_flags {
        if flags & FLAG_IN_DANGER != 0 {
            return GameActivity::Combat;
        }
        if flags & FLAG_DOCKED != 0 {
            return GameActivity::Docked;
        }
        return GameActivity::Active;
    }
    match telemetry_mode {
        Some("docked") => GameActivity::Docked,
        Some("offline") | None => GameActivity::Active,
        Some(_) => GameActivity::Active,
    }
}

/// Plan 34 background sleep-time compute may run only while Nadir is enabled, without memory
/// pressure, and while the game is closed or the commander is docked.
pub fn background_compute_allowed(
    enabled: bool,
    activity: GameActivity,
    memory_pressure: bool,
) -> bool {
    enabled
        && !memory_pressure
        && matches!(activity, GameActivity::Closed | GameActivity::Docked)
}

pub fn idle_duration(last_activity: Option<Instant>, now: Instant) -> Option<Duration> {
    last_activity.map(|t| now.saturating_duration_since(t))
}

// ---------------------------------------------------------------------------
// Persisted per-account budget prefs (mirrored in memory for unlocked spawns)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BudgetPrefs {
    pub thread_cap_override: Option<u32>,
    pub idle_unload_minutes: u32,
    pub vram_floor_mib: u32,
}

impl Default for BudgetPrefs {
    fn default() -> Self {
        Self {
            thread_cap_override: None,
            idle_unload_minutes: DEFAULT_IDLE_UNLOAD_MINUTES,
            vram_floor_mib: DEFAULT_VRAM_FLOOR_MIB,
        }
    }
}

static THREAD_OVERRIDE: AtomicU32 = AtomicU32::new(0);
static VRAM_FLOOR_MIB: AtomicU32 = AtomicU32::new(DEFAULT_VRAM_FLOOR_MIB);

pub fn publish_budget_prefs(prefs: &BudgetPrefs) {
    THREAD_OVERRIDE.store(prefs.thread_cap_override.unwrap_or(0), Ordering::SeqCst);
    VRAM_FLOOR_MIB.store(prefs.vram_floor_mib, Ordering::SeqCst);
}

/// Thread count for the next sidecar spawn (reads the published per-account budget).
pub fn spawn_thread_count() -> usize {
    let raw = THREAD_OVERRIDE.load(Ordering::SeqCst);
    let over = if raw == 0 { None } else { Some(raw) };
    resolve_thread_cap(logical_core_count(), over)
}

pub fn published_vram_floor_mib() -> u32 {
    VRAM_FLOOR_MIB.load(Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_thread_cap_leaves_half_the_cores_minimum_two_for_the_game() {
        assert_eq!(default_thread_cap(1), 1);
        assert_eq!(default_thread_cap(2), 1);
        assert_eq!(default_thread_cap(4), 2);
        assert_eq!(default_thread_cap(8), 4);
        assert_eq!(default_thread_cap(12), 6);
        assert_eq!(default_thread_cap(16), 8);
        assert_eq!(default_thread_cap(0), 1);
    }

    #[test]
    fn thread_override_is_clamped_and_zero_means_auto() {
        assert_eq!(resolve_thread_cap(8, None), 4);
        assert_eq!(resolve_thread_cap(8, Some(0)), 4);
        assert_eq!(resolve_thread_cap(8, Some(2)), 2);
        assert_eq!(resolve_thread_cap(8, Some(64)), 8);
        assert_eq!(sanitize_thread_override(Some(0)), None);
        assert_eq!(sanitize_thread_override(Some(9999)), Some(MAX_THREAD_CAP));
    }

    #[test]
    fn idle_unload_respects_enabled_running_inflight_and_timeout() {
        let base = IdleCheck {
            enabled: true,
            running: true,
            starting: false,
            in_flight_queries: 0,
            idle_unload_minutes: 10,
            idle_for: Some(Duration::from_secs(601)),
        };
        assert!(should_idle_unload(&base));
        assert!(!should_idle_unload(&IdleCheck { enabled: false, ..base }));
        assert!(!should_idle_unload(&IdleCheck { running: false, ..base }));
        assert!(!should_idle_unload(&IdleCheck { starting: true, ..base }));
        assert!(!should_idle_unload(&IdleCheck { in_flight_queries: 1, ..base }));
        assert!(!should_idle_unload(&IdleCheck { idle_unload_minutes: 0, ..base }));
        assert!(!should_idle_unload(&IdleCheck {
            idle_for: Some(Duration::from_secs(60)),
            ..base
        }));
        assert!(!should_idle_unload(&IdleCheck { idle_for: None, ..base }));
    }

    #[test]
    fn idle_restart_never_fires_in_zero_ai_mode_or_after_manual_stop() {
        assert!(idle_restart_allowed(true, true, false, false));
        assert!(!idle_restart_allowed(false, true, false, false));
        assert!(!idle_restart_allowed(true, false, false, false));
        assert!(!idle_restart_allowed(true, true, true, false));
        assert!(!idle_restart_allowed(true, true, false, true));
    }

    #[test]
    fn vulkan_falls_back_to_cpu_when_vram_headroom_is_low_in_game() {
        assert_eq!(decide_compute_mode("cpu", true, Some(100), 2048).effective_mode, "cpu");
        assert_eq!(decide_compute_mode("vulkan", false, None, 2048).effective_mode, "vulkan");
        assert_eq!(decide_compute_mode("vulkan", true, Some(4096), 2048).effective_mode, "vulkan");
        assert_eq!(decide_compute_mode("vulkan", true, Some(1024), 2048).effective_mode, "cpu");
        assert_eq!(decide_compute_mode("vulkan", true, None, 2048).effective_mode, "cpu");
    }

    #[test]
    fn parses_nvidia_smi_and_tasklist_output() {
        assert_eq!(parse_nvidia_smi_free_mib("3210\n"), Some(3210));
        assert_eq!(parse_nvidia_smi_free_mib("3210 MiB\r\n"), Some(3210));
        assert_eq!(parse_nvidia_smi_free_mib(""), None);
        assert!(tasklist_lists_elite("\"EliteDangerous64.exe\",\"1234\",\"Console\""));
        assert!(!tasklist_lists_elite("INFO: No tasks are running which match the specified criteria."));
    }

    #[test]
    fn voice_and_background_hooks_yield_to_zero_ai_game_and_pressure() {
        assert!(should_teardown_voice(false, false));
        assert!(should_teardown_voice(true, true));
        assert!(!should_teardown_voice(true, false));
        assert!(voice_restart_allowed(true, false));
        assert!(!voice_restart_allowed(false, false));

        assert_eq!(classify_game_activity(false, Some(1), None), GameActivity::Closed);
        assert_eq!(classify_game_activity(true, Some(1), None), GameActivity::Docked);
        assert_eq!(classify_game_activity(true, Some(1 << 22), None), GameActivity::Combat);
        assert_eq!(classify_game_activity(true, Some(0), None), GameActivity::Active);
        assert_eq!(classify_game_activity(true, None, Some("docked")), GameActivity::Docked);

        assert!(background_compute_allowed(true, GameActivity::Closed, false));
        assert!(background_compute_allowed(true, GameActivity::Docked, false));
        assert!(!background_compute_allowed(true, GameActivity::Active, false));
        assert!(!background_compute_allowed(true, GameActivity::Combat, false));
        assert!(!background_compute_allowed(false, GameActivity::Closed, false));
        assert!(!background_compute_allowed(true, GameActivity::Docked, true));
        assert!(memory_pressure_from_available(Some(512)));
        assert!(!memory_pressure_from_available(Some(8192)));
        assert!(!memory_pressure_from_available(None));
    }
}
