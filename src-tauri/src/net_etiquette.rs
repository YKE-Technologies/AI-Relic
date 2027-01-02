use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Honest, version-synced User-Agent sent on every outbound HTTP request.
pub const APP_USER_AGENT: &str = concat!(
    "YKE-Network/",
    env!("CARGO_PKG_VERSION"),
    " (YKE Technologies; read-only)"
);

const MIN_RETRY_AFTER_SECS: u64 = 15;
const MAX_RETRY_AFTER_SECS: u64 = 300;
const DEFAULT_429_COOLDOWN_SECS: u64 = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HostPolicy {
    pub category: &'static str,
    pub min_interval_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostTrafficStat {
    pub host: String,
    pub category: String,
    pub requests: u64,
    pub ok_2xx: u64,
    pub cache_hits: u64,
    pub cooldown_blocks: u64,
    pub rate_limited_429: u64,
    pub server_errors_5xx: u64,
    pub network_errors: u64,
    pub cooldown_remaining_secs: u64,
    pub last_status: Option<u16>,
    pub last_request_at: Option<String>,
}

#[derive(Debug, Default)]
struct HostState {
    category: &'static str,
    requests: u64,
    ok_2xx: u64,
    cache_hits: u64,
    cooldown_blocks: u64,
    rate_limited_429: u64,
    server_errors_5xx: u64,
    network_errors: u64,
    last_status: Option<u16>,
    last_request_at: Option<DateTime<Utc>>,
    last_sent_instant: Option<Instant>,
    cooldown_until: Option<Instant>,
}

static HOST_REGISTRY: OnceLock<Mutex<HashMap<String, HostState>>> = OnceLock::new();

fn registry() -> &'static Mutex<HashMap<String, HostState>> {
    HOST_REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn normalize_host(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return "unknown".to_string();
    }
    if trimmed.ends_with(".supabase.co") || trimmed == "supabase" {
        return "ytec-supabase".to_string();
    }
    trimmed
}

/// Returns polite minimum pacing and category for known outbound hosts.
pub fn policy_for_host(host: &str) -> HostPolicy {
    let norm = normalize_host(host);
    match norm.as_str() {
        "spansh.co.uk" | "www.spansh.co.uk" => HostPolicy {
            category: "community-api",
            min_interval_ms: 650,
        },
        "api.ardent-insight.com" => HostPolicy {
            category: "community-api",
            min_interval_ms: 650,
        },
        "cms.zaonce.net" => HostPolicy {
            category: "frontier-cms",
            min_interval_ms: 400,
        },
        "companion.orerve.net" | "auth.frontierstore.net" => HostPolicy {
            category: "frontier-capi",
            min_interval_ms: 500,
        },
        "ytec-supabase" => HostPolicy {
            category: "ytec-backend",
            min_interval_ms: 0,
        },
        _ => HostPolicy {
            category: "external",
            min_interval_ms: 250,
        },
    }
}

/// Parses an HTTP `Retry-After` header value (delta seconds) clamped to `[15s, 300s]`.
pub fn parse_retry_after_secs(raw: Option<&str>) -> u64 {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_429_COOLDOWN_SECS;
    };
    if let Ok(secs) = val.parse::<u64>() {
        return secs.clamp(MIN_RETRY_AFTER_SECS, MAX_RETRY_AFTER_SECS);
    }
    if let Ok(dt) = DateTime::parse_from_rfc2822(val) {
        let delta = (dt.with_timezone(&Utc) - Utc::now()).num_seconds();
        if delta > 0 {
            return (delta as u64).clamp(MIN_RETRY_AFTER_SECS, MAX_RETRY_AFTER_SECS);
        }
    }
    DEFAULT_429_COOLDOWN_SECS
}

/// Checks active cooldown and reserves the next polite request slot for `host`.
/// Returns `Ok(Duration::ZERO)` if ready immediately, `Ok(wait)` if pacing sleep is needed,
/// or `Err(cooldown_secs)` if the host is currently in a `429`/`503` backoff window.
pub fn reserve_host_slot(host: &str, now: Instant) -> Result<Duration, u64> {
    let norm = normalize_host(host);
    let policy = policy_for_host(&norm);
    let Ok(mut map) = registry().lock() else {
        return Ok(Duration::ZERO);
    };
    let entry = map.entry(norm).or_insert_with(|| HostState {
        category: policy.category,
        ..Default::default()
    });
    entry.category = policy.category;

    if let Some(until) = entry.cooldown_until {
        if until > now {
            entry.cooldown_blocks += 1;
            let rem = until.saturating_duration_since(now).as_secs().max(1);
            return Err(rem);
        }
        entry.cooldown_until = None;
    }

    let wait = if policy.min_interval_ms > 0 {
        if let Some(prev) = entry.last_sent_instant {
            let min_gap = Duration::from_millis(policy.min_interval_ms);
            let elapsed = now.saturating_duration_since(prev);
            if elapsed < min_gap {
                min_gap - elapsed
            } else {
                Duration::ZERO
            }
        } else {
            Duration::ZERO
        }
    } else {
        Duration::ZERO
    };

    entry.last_sent_instant = Some(now + wait);
    Ok(wait)
}

pub fn record_cache_hit(host: &str) {
    let norm = normalize_host(host);
    let policy = policy_for_host(&norm);
    if let Ok(mut map) = registry().lock() {
        let entry = map.entry(norm).or_insert_with(|| HostState {
            category: policy.category,
            ..Default::default()
        });
        entry.category = policy.category;
        entry.cache_hits += 1;
    }
}

pub fn record_outcome(
    host: &str,
    status: Option<u16>,
    retry_after_header: Option<&str>,
    now: Instant,
) {
    let norm = normalize_host(host);
    let policy = policy_for_host(&norm);
    let Ok(mut map) = registry().lock() else {
        return;
    };
    let entry = map.entry(norm.clone()).or_insert_with(|| HostState {
        category: policy.category,
        ..Default::default()
    });
    entry.category = policy.category;
    entry.requests += 1;
    entry.last_request_at = Some(Utc::now());
    entry.last_status = status;

    match status {
        Some(code) if (200..300).contains(&code) => {
            entry.ok_2xx += 1;
        }
        Some(429) => {
            entry.rate_limited_429 += 1;
            let secs = parse_retry_after_secs(retry_after_header);
            entry.cooldown_until = Some(now + Duration::from_secs(secs));
            crate::diagnostics::log_line(
                "WARN",
                "net.etiquette",
                &format!("HTTP 429 from {norm}; pausing outbound requests to host for {secs}s"),
            );
        }
        Some(code) if code >= 500 => {
            entry.server_errors_5xx += 1;
            if code == 503 && retry_after_header.is_some() {
                let secs = parse_retry_after_secs(retry_after_header);
                entry.cooldown_until = Some(now + Duration::from_secs(secs));
                crate::diagnostics::log_line(
                    "WARN",
                    "net.etiquette",
                    &format!("HTTP 503 Retry-After from {norm}; pausing host for {secs}s"),
                );
            }
        }
        None => {
            entry.network_errors += 1;
        }
        _ => {}
    }
}

/// Sends an outbound request through the shared pooled client with polite per-host
/// spacing, automatic `429`/`503` `Retry-After` cooldown protection, and diagnostics telemetry.
pub async fn polite_send(
    builder: reqwest::RequestBuilder,
) -> Result<reqwest::Response, String> {
    let req = builder
        .build()
        .map_err(|e| format!("build HTTP request: {e}"))?;
    let host = req.url().host_str().unwrap_or("unknown").to_string();

    match reserve_host_slot(&host, Instant::now()) {
        Ok(wait) if !wait.is_zero() => {
            tokio::time::sleep(wait).await;
        }
        Ok(_) => {}
        Err(rem_secs) => {
            return Err(format!(
                "Polite rate-limit cooldown active for {} (retry in {}s)",
                normalize_host(&host),
                rem_secs
            ));
        }
    }

    match crate::shared_http_client().execute(req).await {
        Ok(resp) => {
            let code = resp.status().as_u16();
            let retry_hdr = resp
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .map(str::to_string);
            record_outcome(&host, Some(code), retry_hdr.as_deref(), Instant::now());
            Ok(resp)
        }
        Err(e) => {
            record_outcome(&host, None, None, Instant::now());
            Err(format!("HTTP request to {} failed: {e}", normalize_host(&host)))
        }
    }
}

pub fn snapshot_stats() -> Vec<HostTrafficStat> {
    let now = Instant::now();
    let Ok(map) = registry().lock() else {
        return Vec::new();
    };
    let mut rows: Vec<HostTrafficStat> = map
        .iter()
        .map(|(host, st)| {
            let cooldown_remaining_secs = st
                .cooldown_until
                .filter(|&u| u > now)
                .map(|u| u.saturating_duration_since(now).as_secs().max(1))
                .unwrap_or(0);
            HostTrafficStat {
                host: host.clone(),
                category: st.category.to_string(),
                requests: st.requests,
                ok_2xx: st.ok_2xx,
                cache_hits: st.cache_hits,
                cooldown_blocks: st.cooldown_blocks,
                rate_limited_429: st.rate_limited_429,
                server_errors_5xx: st.server_errors_5xx,
                network_errors: st.network_errors,
                cooldown_remaining_secs,
                last_status: st.last_status,
                last_request_at: st.last_request_at.map(|dt| dt.to_rfc3339()),
            }
        })
        .collect();
    rows.sort_by(|a, b| b.requests.cmp(&a.requests).then_with(|| a.host.cmp(&b.host)));
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_clamps_retry_after_values() {
        assert_eq!(parse_retry_after_secs(None), 30);
        assert_eq!(parse_retry_after_secs(Some("")), 30);
        assert_eq!(parse_retry_after_secs(Some("5")), 15);
        assert_eq!(parse_retry_after_secs(Some("45")), 45);
        assert_eq!(parse_retry_after_secs(Some("9999")), 300);
        assert_eq!(parse_retry_after_secs(Some("not-a-date")), 30);
    }

    #[test]
    fn classifies_hosts_with_expected_politeness_spacing() {
        assert_eq!(policy_for_host("spansh.co.uk").min_interval_ms, 650);
        assert_eq!(policy_for_host("api.ardent-insight.com").min_interval_ms, 650);
        assert_eq!(policy_for_host("cms.zaonce.net").min_interval_ms, 400);
        assert_eq!(policy_for_host("abc123.supabase.co").category, "ytec-backend");
        assert_eq!(policy_for_host("abc123.supabase.co").min_interval_ms, 0);
    }

    #[test]
    fn enforces_429_cooldown_and_tracks_cache_hits() {
        let host = "test-etiquette-host.example";
        let t0 = Instant::now();

        record_outcome(host, Some(429), Some("25"), t0);
        let blocked = reserve_host_slot(host, t0 + Duration::from_secs(5));
        assert!(blocked.is_err());
        assert!(blocked.unwrap_err() >= 19);

        record_cache_hit(host);
        record_cache_hit(host);

        let stats = snapshot_stats();
        let row = stats.iter().find(|s| s.host == host).expect("stat recorded");
        assert_eq!(row.rate_limited_429, 1);
        assert_eq!(row.cooldown_blocks, 1);
        assert_eq!(row.cache_hits, 2);

        // Once cooldown passes, slot reservation succeeds again
        assert!(reserve_host_slot(host, t0 + Duration::from_secs(30)).is_ok());
    }
}
