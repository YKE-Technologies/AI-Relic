# YKE Network Data Architecture: Client SQLite vs. Shared Postgres Boundary

**Canonical Reference (Plan 107 M107.1)** — Last updated `2027-01-02`.

## 1. Core Ownership Principle

YKE Network separates **Observed Game Facts** (immutable or monotonic readings from Elite Dangerous journals, `Status.json`, and read-only Spansh/Ardent lookups) from **Squadron Operational Intent** (colony build plans, hauler claims, initiatives, events, corporate treasury journals, and E2EE comms).

UI views **never block on remote Postgres round-trips**: every workspace reads immediately from local SQLite (`%APPDATA%\YTEC\YKE-Network\yke-network.db`, WAL mode), while background sync (`sync_global_state`) reconciles deltas via SHA-256 push-digest skipping and `updated_at` watermark pulls (Plan 99).

## 2. Client vs. Server Responsibility Matrix

| Domain | Local Client (SQLite + Rust) | Shared Server (Supabase / Self-Hosted Postgres) | Privacy / Sync Rule |
|---|---|---|---|
| **Raw ED Journals & Telemetry** | `pilot_state`, `flight_history_jumps`, `pilot_missions`, `hangar_ships`, `mining_yield_events`, `engineer_craft_events`, `finance_ledger`, `cockpit_incidents` | Never uploaded raw | Strictly local-first; opt-in aggregates only |
| **Offline Lore & Localization** | `lore_seed.sqlite` (2,326 Wiki, 5,863 GalNet, 729 Beacons, 53 Field Logs), `comms_translation_cache`, `%APPDATA%\lang\` | `ytec_lore_media` (Admin/Mod portraits), `ytec_text_highlights` (`global` scope only) | Local highlights stay private; `global` requires Moderator+ |
| **Trailblazers & Territory** | `managed_systems`, `bodies`, `construction_depots`, `construction_plans`, `colony_regions`, `asset_planned_names` | `managed_systems`, `hip88323_plans`, `hip88323_depots`, `hauler_claims`, `colony_regions` | Monotonic depot resource merge (`GREATEST`) prevents rollback under clock skew |
| **Collective BGS & Markets** | Local snapshots + `squadron_faction_donations` cache | `ytec_system_bgs_snapshots`, `ytec_station_markets`, `ytec_system_stations`, `ytec_pilot_activity_totals`, `ytec_pilot_faction_donations` | Owner-partitioned or freshest-timestamp merge; `corp_share_payouts` guards credit figures |
| **Corporate Economy (Plan 107)** | Personal cashflow, hangar hull valuation, carrier cargo cost basis | `ytec_corp_accounts`, `ytec_corp_journal_entries`, `ytec_corp_journal_lines`, `ytec_corp_nav_snapshots` | Double-entry balanced (`SUM(debit) = SUM(credit)`); Architect/Admin ledger writes |
| **Social, Events & RBAC** | Decrypted message cache, X25519 identity in Windows Credential Manager | `ytec_members` (4-tier RBAC), `ytec_comms_messages` (ciphertext only), `squadron_initiatives`, `squadron_events`, `discord_routes` | E2EE ciphertext only; `anon` fully revoked on all tables |

## 3. Hard Non-Negotiable Invariants
1. **Local-Only Mode Guarantee:** When `local_only_mode = true`, zero outbound HTTP requests leave the desktop binary (guarded at the Rust command layer via `db::require_online_mode`).
2. **RLS Defense in Depth:** Every exposed Postgres table revokes `anon` grants, enables RLS, and uses `(SELECT auth.uid())` initPlan expressions with `SECURITY DEFINER` role helpers (`is_approved_ytec_member()`, `is_ytec_architect()`, `is_ytec_moderator_or_above()`, `is_ytec_admin()`).
3. **Rack Portability:** All Postgres migrations (`0001..0028`) use standard PostgreSQL 15+ SQL with zero proprietary cloud lock-in, enabling 1:1 migration to YTEC's self-hosted rack (Plan 99 Phase 2).
