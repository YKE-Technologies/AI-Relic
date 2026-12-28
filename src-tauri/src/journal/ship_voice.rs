//! Plan 35 M35.3a — Layer 1 deterministic ship voice journal feed.
//!
//! Keeps a small in-memory ring of recent ship-voice-relevant journal events so the
//! frontend can map them to pre-recorded callouts. Zero-AI, no schema changes.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::Mutex;

const RING_CAP: usize = 48;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShipVoiceJournalEvent {
    pub seq: u64,
    pub event: String,
    pub timestamp: String,
    pub detail: Option<String>,
}

#[derive(Debug, Default)]
struct Ring {
    seq: u64,
    events: VecDeque<ShipVoiceJournalEvent>,
}

static RING: Mutex<Ring> = Mutex::new(Ring {
    seq: 0,
    events: VecDeque::new(),
});

/// Journal events that can produce a Layer 1 callout.
pub fn is_ship_voice_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "DockingRequested"
            | "DockingGranted"
            | "Docked"
            | "Undocked"
            | "Touchdown"
            | "ColonisationContribution"
            | "CargoTransfer"
    )
}

/// For CargoTransfer, records "tocarrier" when any transfer moves cargo onto the carrier.
fn event_detail(event_name: &str, ev: &Value) -> Option<String> {
    if event_name != "CargoTransfer" {
        return None;
    }
    let to_carrier = ev
        .get("Transfers")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter().any(|t| {
                t.get("Direction")
                    .and_then(Value::as_str)
                    .map(|d| d.eq_ignore_ascii_case("tocarrier"))
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false);
    Some(if to_carrier { "tocarrier" } else { "other" }.to_string())
}

/// Records a parsed journal event if it is relevant to the ship voice.
pub fn record_journal_event(event_name: &str, ev: &Value) {
    if !is_ship_voice_event(event_name) {
        return;
    }
    let timestamp = ev
        .get("timestamp")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let detail = event_detail(event_name, ev);
    if let Ok(mut ring) = RING.lock() {
        ring.seq += 1;
        let seq = ring.seq;
        ring.events.push_back(ShipVoiceJournalEvent {
            seq,
            event: event_name.to_string(),
            timestamp,
            detail,
        });
        while ring.events.len() > RING_CAP {
            ring.events.pop_front();
        }
    }
}

/// Snapshot of the ring (oldest first) plus the latest sequence number.
pub fn recent_events() -> (Vec<ShipVoiceJournalEvent>, u64) {
    match RING.lock() {
        Ok(ring) => (ring.events.iter().cloned().collect(), ring.seq),
        Err(_) => (Vec::new(), 0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cargo_transfer_direction_is_recorded() {
        let ev = json!({"timestamp":"2026-12-27T00:00:00Z","event":"CargoTransfer","Transfers":[{"Direction":"tocarrier"}]});
        assert_eq!(event_detail("CargoTransfer", &ev).as_deref(), Some("tocarrier"));
        let ev2 = json!({"event":"CargoTransfer","Transfers":[{"Direction":"toship"}]});
        assert_eq!(event_detail("CargoTransfer", &ev2).as_deref(), Some("other"));
        assert!(!is_ship_voice_event("FSDJump"));
        assert!(is_ship_voice_event("DockingGranted"));
    }
}
