---
id: "107"
title: "Zaonce-Scale Corporate Economy, Server-Client Boundary & Deep Schema Formalization"
status: done
target_version: "v2.3"
priority: P1
ai_connectivity: low
depends_on:
  - "[[99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty]]"
  - "[[101-yke-network-legacy-data-audit-and-recovery]]"
  - "[[106-element-normalization-workspace-taxonomy-and-3d-model-viewer]]"
shipped_modules:
  - "docs/DATA_ARCHITECTURE.md"
  - "supabase/migrations/0028_corporate_economy_core.sql"
  - "src/lib/economy/corporateBalanceSheet.ts"
  - "src/components/economy/CorporateTreasuryPanel.tsx"
tags: [plan, economy, finance, schema, postgres, architecture, server-client]
updated: "2027-01-02"
---

# Plan 107: Zaonce-Scale Corporate Economy, Server-Client Boundary & Deep Schema Formalization

> **Antigravity Prompt (Standalone):**
> Implement Plan 107 ([`plans/backlog/107-zaonce-scale-corporate-economy-and-deep-schema.md`](plans/backlog/107-zaonce-scale-corporate-economy-and-deep-schema.md)):
> 1. **Server-vs-Client Architecture Blueprint:** Formalize the exact boundary between Local Client SQLite (high-frequency journal telemetry, personal flight logs, private inventory, offline lore) and Shared Server Postgres (authoritative squadron ledger, collective markets/BGS, corporate treasury, RBAC/social), incorporating proven relational schema patterns recovered from `.temp/YKE-Network-main`.
> 2. **Deep Normalized Economic Schema (`0028_corporate_economy_core.sql` + SQLite mirror):** Model real double-entry corporate accounting (credits + physical commodity inventory + carrier stock + ship/module asset valuation), time-series market snapshots, and Squadron Equity / Dividend / Contribution share units grounded in real journal transactions.
> 3. **Dedicated Economy Category & Corporate Treasury Terminal:** Unify Trade Desk, Commodities, Markets, System Economy, and YTEC Corporate Balance Sheet under one coherent `Economy` category with genuine financial mechanics (cost-basis P&L, net asset value, commodity supply-chain flows, dividend/share ledgers) instead of surface fintech labels.

> **Status:** Planned (v2.3)
> **Goal:** Move from ad-hoc per-feature tables to a rigorous, normalized client/server schema powering an EVE-Online-grade corporate financial and commodity planning engine for YKE Technologies.

---

## 1. Core Architectural Pillars

1. **Explicit Client vs. Server Contract:**
   - **Client (Local SQLite + Rust):** Owns raw Elite Dangerous journal ingestion, personal ship/module/material ledgers, offline Lore Archive, and optimistic write queues. Never stalls UI rendering on remote Postgres round-trips (always returns SQLite cache immediately and syncs via watermark delta + cooldown circuit-breaker).
   - **Server (Supabase Postgres -> Future Self-Hosted Postgres per Plan 99):** Owns authoritative multi-user state (RBAC, shared colony plans, collective station markets, BGS time-series, corporate treasury ledger, social/media).
2. **Deep Schema Audit (incorporating `.temp/YKE-Network-main`):**
   - Audit existing SQLite (`schema.rs`) and Postgres (`0001..0026`) schemas for normalization, foreign-key integrity, time-series indexing, and clean separation of *observed game facts* vs. *squadron operational intent*.
3. **Real Corporate Economics (Zaonce-Scale):**
   - **Unified Asset Balance Sheet:** Liquid credits (personal + squadron bank + fleet carrier bank) + marked-to-market commodity inventory + ship/module hull valuation.
   - **Double-Entry Squadron Ledger:** Every hauling delivery, carrier transfer, donation, and trade profit can book into auditable corporate accounts (Revenue, Logistics Cost, Carrier Upkeep, CapEx Construction).
   - **Internal Corporate Shares & Valuation (Roleplay + Real Data):** Squadron contribution index & internal YTEC share valuation driven by real colony output, BGS control, and treasury NAV.

---

## 2. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M107.1 — Schema & Server/Client Architecture Audit** | Inspect `.temp/YKE-Network-main` + live `schema.rs` + Supabase Postgres; publish canonical ERD & client/server contract doc (`docs/DATA_ARCHITECTURE.md`). | Zero blocking UI-path Supabase calls; full FK/index coverage audit. |
| **M107.2 — Corporate Double-Entry & NAV Engine** | Implement normalized treasury, asset valuation, and time-series market/supply-chain tables in SQLite + Postgres (`0028`). | Unit tests verifying double-entry balance invariants and NAV math. |
| **M107.3 — Unified Economy Category & Corporate Exchange UI** | Consolidate Trade, Commodities, System Economy, and Corporate Balance Sheet / Share Terminal under `Economy`. | Full `tsc`, `vitest`, and `cargo test` green. |

---

## 3. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/107-zaonce-scale-corporate-economy-and-deep-schema.md`](plans/backlog/107-zaonce-scale-corporate-economy-and-deep-schema.md). Start with M107.1 by auditing `.temp/YKE-Network-main`, `src-tauri/src/db/schema.rs`, and `supabase/migrations/` to produce `docs/DATA_ARCHITECTURE.md` before authoring any schema migrations.
