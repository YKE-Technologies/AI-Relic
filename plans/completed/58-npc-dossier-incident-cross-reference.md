---
id: "58"
title: "NPC Dossier & Incident Log Cross-Reference (Identity-Proven Hostile Flags Only)"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[41-global-npc-encounter-registry]]"
  - "[[49-live-cockpit-and-incident-log]]"
shipped_modules: []
tags: [plan, grok, npc-encounters, incidents, dossier]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/58-npc-dossier-incident-cross-reference.md in full, then implement Plan 58 (M58.1-M58.3) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 58 in plans/backlog/ for Grok review in plans/review/58-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 58: NPC Dossier & Incident Log Cross-Reference

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source changed.
> **Source:** 2026-12-28 read-only inspection of live code, local `relic.db`, and real journal files.

---

## 1. Verified Findings (live code, local DB & journals, 2026-12-28)

### What the incident events actually identify
- `UnderAttack` (20 events): every line is `{ "event":"UnderAttack", "Target":"You" }`. **No attacker name, ship, or ID.** Plan 49 stores it as `detail_json = {"target":"You"}` (`db/incidents.rs:153-157`).
- `Died` (1 event): `{ "timestamp":"2026-12-18T16:35:59Z", "event":"Died", "KillerShip":"outpost_weaponsplatform_depot" }`. **No `KillerName`, `KillerName_Localised`, `KillerRank` or `Killers`.** It follows `DockingDenied` (`Reason":"Hostile"`, Orbital Construction Site: North Terminal), `UnderAttack`, `ShieldState` down and four `HullDamage` lines. The killer is a construction-site weapons platform, not a catalogued NPC pilot.
- `Resurrect` (1 event): `"Option":"rebuy", "Cost":2902999, "Bankrupt":false`.
- Plan 49 incident kinds (`db/incidents.rs:101-119`): `heat_warning`, `heat_damage`, `shields_down`, `shields_up`, `hull_damage`, `under_attack`, `systems_shutdown`, `docking_denied`, `died`, `resurrect`. `died` detail keeps `killerName`, `killerShip`, `killerRank`, `killers` when present (`db/incidents.rs:169-182`).
- `cockpit_incidents` columns: `id, timestamp, kind, system_name, body_name, station_name, detail_json, repeat_count, last_timestamp`.
- Proximity check: no `ShipTargeted` with a pilot name occurs within ±180 s of the `Died` event or of most `UnderAttack` bursts. The only nearby named target is `"System Authority Vessel"` (a role NPC) around the 2026-12-18 22:12-22:14 UTC `UnderAttack` burst, 36-140 s earlier. Time proximity does not prove who fired.

### NPC registry (Plan 41)
- `npc_encounters` (`db/npc_encounters.rs:22`) stores `npc_key`, `npc_kind` (`named_npc` | `role_npc`), `pilot_name_token`, `npc_name`, `ship`, `faction`, `first_seen_at`, `last_seen_at`, `outcome`, `bounty_reward`, `observer_cmdr`, `source`.
- `outcome = 'killed'` means **the commander killed the NPC** (`Bounty` match, `journal/npc_encounters.rs:428-453`), not the reverse. There are 0 `Bounty` events on disk.
- Local DB: 12 encounters, 12 distinct named NPCs, every `outcome` NULL. No NPC is seen more than once.
- `NpcDossier` (`db/npc_encounters.rs:569-580`): `npcName, npcKeys, sightings, distinctCommanders, distinctSystems, firstSeenAt, lastSeenAt, ships, factions, timeline`.
- Commands: `list_npc_encounters`, `get_npc_dossier`, `list_recent_npc_encounters` (`commands.rs:5188-5216`); `get_cockpit_incidents` (`commands.rs:5599`).
- UI: `src/components/status/NpcEncountersTab.tsx` shows encounter rows (line 372 `" · killed"`) and the dossier panel (lines 386-437).

### Conclusion
The current journals contain **no event that names an NPC as the attacker or killer of the commander**. A "this NPC attacked/killed you" flag built from time proximity would be speculative. The only proven identity link available in the data model is a `Died` incident whose stored `killerName` / `killers` names match an NPC dossier name. That link is supported by the existing `died` detail schema but has no matching row today.

---

## 2. Milestones

### M58.1 — Identity-proven killer link (read-only join)
- Add a read-only query (new `db/npc_incidents.rs` or inside `db/npc_encounters.rs`) that, for one NPC (`npc_key` or `npc_name`), returns `died` rows from `cockpit_incidents` whose `detail_json.killerName` equals the NPC `npc_name` (case-insensitive), or whose `detail_json.killers[].Name` / `Name_Localised` equals it.
- Also count the NPC's own encounters (`sightings`) so the UI can say "seen N times" separately from "killed you".
- Never match on `killerShip` alone (a ship type is not an identity), never match `UnderAttack` by time window, and never treat `outcome = 'killed'` as the NPC killing the commander.
- Do not modify `npc_encounters` rows, `outcome`, or sync state.

### M58.2 — Dossier & encounter row display
- Extend `NpcDossier` with optional `killedCommanderCount` and `killedCommanderAt: string[]` (camelCase), filled by M58.1.
- In `NpcEncountersTab.tsx`, show a badge on the dossier only when `killedCommanderCount > 0`: "Killed you ×N", with the death timestamps. Show the same badge on that NPC's encounter rows.
- Add a small neutral line on the dossier: "Attacker identity is not recorded by UnderAttack events." only if it fits existing layout; otherwise omit it. Do not add speculative "hostile" labels.
- Surface load errors instead of silently showing nothing (consistent with Plan 55's error-surfacing direction, without depending on Plan 55).

### M58.3 — Tests
- Rust: `Died` with `KillerName` matching an NPC returns the link; `Died` with only `KillerShip` (the real 2026-12-18 payload) returns no link; `killers` array match; case-insensitive match; `UnderAttack` never produces a link.
- Vitest: badge renders only when count > 0.

---

## 3. Locked Decisions

- **D1 — Identity only:** a hostile/killer flag requires a killer name in the `Died` detail that matches the NPC. No time-proximity inference.
- **D2 — Direction matters:** `outcome = 'killed'` stays "commander killed this NPC" and is never reused as "this NPC killed you".
- **D3 — Read-only:** no schema change to `npc_encounters` or `cockpit_incidents`; no sync changes; Supabase `0013` untouched.
- **D4 — Honest empty state:** with today's data every dossier shows no killer badge, and that is correct.
- **D5 — Scope discipline:** Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode unchanged. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. The real `Died` incident (`killerShip = outpost_weaponsplatform_depot`) produces no NPC flag.
2. A fixture `Died` with `KillerName` equal to a stored NPC name flags that NPC's dossier and rows with the death timestamp.
3. `UnderAttack` rows never flag any NPC.
4. `outcome = 'killed'` display is unchanged.
5. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
