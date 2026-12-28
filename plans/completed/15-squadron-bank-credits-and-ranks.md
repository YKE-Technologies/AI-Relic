---
id: "15"
title: "Personal Credits, Carrier Finance & Manual Vanguards Squadron Bank"
status: done
target_version: "v1.1.1"
priority: p1
ai_connectivity: low
depends_on:
  - "[[14-mining-materials-rhino]]"
shipped_modules:
  - src/components/status/FinanceBankPanel.tsx
  - src/components/social/ProfileRosterPage.tsx
tags: [plan, finance, squadron-bank, credits]
updated: 2026-12-27
---

# Phase 15: Vanguards Squadron Bank, Personal Credits, Perks & Multi-Discipline Ranks

- **Status:** `Planned (v1.2+)`
- **Target Area:** Rust Backend (`journal/parser.rs`, `db/mod.rs`, `commands.rs`) + Supabase (`0007` optional) + Frontend (`EconomyPage`, `ProfileRosterPage`, `SettingsPage`)
- **Depends On:** `v1.1.0` Shipped Baseline (Mining & Materials, Passive Hauler Stats, Split Roster/Profile)

## 1. Goal
Mirror the key **Elite Dangerous: Vanguards (Squadrons 2.0)** group logistics surfaces inside AI-Relic while staying honest about what Frontier's Player Journals expose automatically vs what requires a lightweight manual ledger.

## 2. Vanguards Reference: Automatic Journal Data vs Manual Ledger

### Available Automatically from Player Journals / cAPI
- **Squadron Identity & Rank Index:** `SquadronStartup`, `SquadronCreated`, `JoinedSquadron`, `LeftSquadron`, `SquadronPromotion`, `SquadronDemotion`, `SharedBookmarkToSquadron`.
- **Personal Credits & Cashflow:** `LoadGame.Credits` (running balance), `MarketBuy`, `MarketSell`, `MissionCompleted`, `RedeemVoucher`, `CarrierBankTransfer`, `CarrierDepositFuel`.
- **Squadron / Fleet Carrier Finance & Hold:** `CarrierStats` (`Finance.CarrierBalance`, `ReserveBalance`, `AvailableBalance`, weekly upkeep ~10M cr base on Squadron Carriers) + `CargoTransfer` + `Market.json`.

### Not Exposed in Journals (Manual Entry / Shared YTEC Ledger)
- **Squadron Bank Credit Ledger:** Pooled squadron credits balance and member deposit/withdrawal log.
- **Active Squadron Perks:** Currently equipped passive perks (e.g., synthesis discounts, trade/mining bonuses) and 24-hour swap cooldown timer.
- **Shared Ship Stash:** Unengineered, non-Powerplay squadron ships available to borrow from the Squadron Carrier.
- **15 Custom Rank Names & Permissions:** Mapping Frontier's numeric `SquadronStartup` rank index to human-readable YTEC rank labels.

## 3. Planned Scope

### A. Per-User Credits & Economy Ledger (`EconomyPage`)
- Track personal credit balance history (`pilot_credits_history` in SQLite, 1 snapshot per journal session + net cashflow deltas from trades/missions/bounties).
- Surface Carrier bank balance & weekly upkeep runway alongside a clean **Squadron Bank** inset panel (manual balance/deposit log shared via Supabase when online).
- Optional **Active Squadron Perks** & **Shared Ship Stash** quick-reference cards on the Squadron/Economy view.

### B. Role System Audit & Multi-Discipline Squadron Ranking (`Roster`)
- Audit `architect` / `officer` / `hauler` permission checks cleanly across both `LOCAL` sandbox and `GLOBAL` Supabase sessions so local vs cloud role warnings are unambiguous.
- Extend the passive **HIP 88323 Colony Haulage Ledger** into polite multi-discipline stats per commander:
  - **Colony Hauling:** Delivered depot tonnage & completed builds (`depot_contributions`, `construction_plans`).
  - **Mining:** Session/lifetime refined tons, raw elements collected, and cores cracked (`mining_yield_events`).
  - **Trade:** Net trade volume & profit from journal `MarketBuy` / `MarketSell`.
  - **Exploration:** Bodies scanned (`Scan`), DSS mappings (`SAAScanComplete`), and exobiology scans (`ScanOrganic`).

## 4. Guardrails Check
- [ ] Hard-scoped to YTEC / HIP 88323 operations; zero outbound public telemetry.
- [ ] Personal credits remain **private by default** (opt-in toggle before sharing any personal balance on YTEC cloud).
- [ ] Passive, polite statistics only (zero intrusive gamification or nag popups).

## 5. Verification Gate
1. `cargo test` covers `LoadGame.Credits`, `SquadronStartup`, `MarketBuy`/`MarketSell`, and `CarrierBankTransfer` fixtures.
2. `npm.cmd run test` and `npm.cmd run build` pass with zero warnings.
3. Visual review on `1920x1080` and `1280x760` confirms clean layout density with Layout X-Ray.
