---
id: "16"
title: "Galactic Lore Timeline (2026-3312) & Cross-Reference Archive"
status: done
target_version: "v1.1.1"
priority: p1
ai_connectivity: core
depends_on:
  - "[[00-ai-relic-v1-foundation-roadmap]]"
shipped_modules:
  - src/components/status/TimelineView.tsx
  - src/components/status/LoreArchivePage.tsx
  - src-tauri/resources/lore_seed.sqlite
tags: [plan, lore, timeline, archive, nadir]
updated: 2026-12-27
---

# Plan 16: Galactic Lore Timeline (2026–3312)

## Goal
Provide a chronological `2026` to `3312` Elite Dangerous history spine inside **Galactic > Lore Archive > Timeline** that separates dated historical turning points from non-event background context, tags recurring story elements into four clean buckets (`Person`, `Organization`, `System`, `Artifact / Vessel`), and links every event directly to its primary local archive sources (`Codex`, `Elite History` Tourist Beacons, and `GalNet`).

## Guardrails
- **Zero NavRail Bloat:** Lives as a sub-tab inside `Lore Archive` (`Timeline | Cross-Reference | GalNet | Tourist Beacons | Codex`).
- **Independent of Nadir:** Stored directly in `relic.db` (`timeline_events`), works identically with AI Core off.
- **No Over-Classification:** Strictly 4 entity buckets (`persons`, `orgs`, `systems`, `artifacts`), reserving `artifacts` for named story objects (e.g., *Jameson's Cobra*, *The Zurara*, *Jaques Station*, *Proteus Wave*, *Titan Taranis*, *NDR-11*).

## Data Pipeline & Schema
- Extractor script: `relic-lab/scripts/build_lore_timeline.py`
- SQLite table: `timeline_events (event_id, year_start, month_num, day_num, date_label, era, significance, title, summary, entities_json, sources_json)`
- Tauri commands: `list_timeline_events`, `get_lore_source_record`

## Verification Gate
- `343` events spanning all 5 eras (`2026–2299`, `2300–3099`, `3100–3299`, `3300–3305`, `3306–3312`) populated in `relic.db`.
- `cargo test`, `npm.cmd run test`, and `npm.cmd run build` pass with zero errors.
