---
id: "82"
title: "FinTech Trade Desk, Commodity Treasury & Regional Macro Planner"
status: completed
target_version: "v1.8"
priority: p1
ai_connectivity: low
depends_on:
  - "[[09-4d-logistics-economy]]"
  - "[[48-station-outfitting-and-shipyard-catalogue]]"
  - "[[79-galactic-map-navigation-routes-and-journal-layers]]"
  - "[[81-missions-tab-overhaul-and-navrail-placement]]"
shipped_modules: []
tags: [plan, trade, fintech, economy, macro, treasury, carriers, bgs]
updated: 2026-12-30
---

# Plan 82: FinTech Trade Desk, Commodity Treasury & Regional Macro Planner

> **Antigravity Prompt:**
> Implement Plan 82 (`plans/backlog/82-fintech-trade-desk-treasury-and-macro-planner.md`): add a dedicated top-level `trade` workspace (`TradePage.tsx`) inside `Pilot Ops` with 4 institutional-grade tabs (**Trade Desk**, **Market Book**, **Carrier Treasury**, **Macro Planner**). Upgrade `src-tauri/src/journal/docked_market.rs` to retain both Bid (`SellPrice`, `Demand`, `DemandBracket`) and Ask (`BuyPrice`, `Stock`, `StockBracket`) plus `MeanPrice`/`Producer`/`Consumer` from every `Market.json`, add a compact local SQLite `market_book` + delta `market_ticks` ledger (`src-tauri/src/db/trade_market.rs`) with `get_trade_market_book` and `get_commodity_treasury` IPC commands, build pure `f64` quantitative engines (`src/lib/trade/executionMath.ts`, `src/lib/trade/cycleRouter.ts`, `src/lib/trade/macroEconomy.ts`) implementing Bulk Sales Tax optimal lot sizing (`Q <= 0.25 D`), Fleet Carrier Smart Order Routing (SOR) split unloads, physics-timed 2/3/4-hop maximum-ratio cycle routing (`Cr/hr` + Staleness Decay + BGS Tick Horizon + Rebuy VaR), Weighted-Average Cost Basis carrier treasury accounting, and a Leontief Input-Output + HHI Regional Macro Planner ("Rival Zaonce") paired with an economy-colored `<GalaxyMapCard />`. Zero Supabase migrations; zero outbound public telemetry. Verify with `cargo test`, `tsc --noEmit`, `vitest run`, and Plan 74 token compliance.

> **Status:** Ready for Approval (`v1.8`)
> **Depends on:** Plans `09`, `48`, `79`, `81`
> **Research Dossier:** [[fintech-and-quantitative-trade-economics]] (`plans/research/real-world/fintech-and-quantitative-trade-economics.md`), [[bgs-credit-strategies-and-wing-mining-missions]]
> **Goal:** Turn AI-Relic into a legitimate quantitative commodity desk and regional macroeconomic planner capable of designing and operating a Zaonce-grade YTEC commercial hub.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:**
  - `CommoditiesPage.tsx` (in `Archive`) is a static reference codex + Outfitting/Shipyard catalog.
  - `EconomyPage.tsx` (`System & BGS -> Overview`) models single-system Trailblazers sliders and station economy shares.
  - `src-tauri/src/journal/docked_market.rs:80` discards all rows where `Stock <= 0`, throwing away the entire Bid/Demand side (`SellPrice`, `Demand`, `DemandBracket`, `MeanPrice`, `Producer`, `Consumer`) of every visited station's `Market.json`.
  - No multi-station order book, Bulk Sales Tax slippage guard, physics-timed multi-hop cycle router, carrier cost-basis accounting, or multi-system regional Leontief Input-Output planner exists.
- **Non-Goals:**
  - Zero outbound public telemetry (never push YTEC market books or carrier positions to EDDN/Inara; Spansh/Ardent stays one-way read-only).
  - Zero new Supabase migrations in Phase 1 (100% local SQLite first; optional private YTEC-only exchange sync deferred to a later opt-in pass).
  - Zero gimmicky candlestick cartoons or fabricated ML price predictions.

---

## 2. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home
- [x] Zero outbound public telemetry; strictly respects Local-Only Mode (local order book, cycle router, treasury, and macro planner work 100% offline)
- [x] All `f64` distance, jump, supercruise transit, and financial math deterministic and unit-tested
- [x] Completely outside `<AiGate>` (100% Zero-AI safe)
- [x] Plan 74 UI token compliance (zero raw hex / arbitrary px classes)

---

## 3. Architecture, Schema & IPC Surface

- **Rust Backend (`src-tauri/src/journal/docked_market.rs`, `src-tauri/src/db/trade_market.rs`, `commands.rs`, `lib.rs`):**
  - Upgrade `parse_market_json` to keep both Ask (`buy_price`, `stock`, `stock_bracket`) and Bid (`sell_price`, `demand`, `demand_bracket`) plus `mean_price`, `producer`, `consumer` without breaking existing `get_docked_station_market` buyable consumers.
  - New local SQLite tables:
    - `station_market_quotes (market_id, system_address, system_name, station_name, station_type, pad_size, distance_ls, commodity_symbol, commodity_name, buy_price, sell_price, mean_price, stock, demand, stock_bracket, demand_bracket, producer, consumer, updated_at, PRIMARY KEY (market_id, commodity_symbol))`
    - `market_ticks (id, market_id, commodity_symbol, buy_price, sell_price, stock, demand, recorded_at)` — delta-only append (inserted only when price, stock, or demand changes, capped per station/commodity for tiny disk footprint).
  - New IPC commands:
    - `get_trade_market_book()` -> full local two-sided order book + recent ticks (for Z-Score & Stock Drain Velocity).
    - `get_commodity_treasury()` -> double-entry Weighted-Average Cost Basis per commodity computed from local `pilot_finance_events` (`MarketBuy`/`MarketSell`), `carriers` cargo manifests, `CarrierStats` weekly upkeep, and internal vs external Balance of Trade totals (cross-referenced against `managed_systems`).
- **Pure Quantitative Engines (`src/lib/trade/`):**
  - `executionMath.ts`:
    - Bulk Sales Tax safe lot size (`Q_safe = floor(0.25 * demand)`), slippage risk classification (`safe` / `caution` / `bulk_tax_cliff`), and impact-adjusted effective sell price.
    - Fleet Carrier **Smart Order Routing (SOR)** split-unload optimizer: splits `Q_carrier` across top nearby demand stations keeping each tranche `<= 0.25 * demand_i`.
    - Quote staleness decay (`exp(-0.04 * ageHours)`), daily BGS tick horizon countdown (~19:00 UTC), and Rebuy + Cargo Value-at-Risk (VaR).
    - Price Z-Score vs `meanPrice` and Stock Drain Velocity (`dStock / dt` + Time-to-Depletion).
  - `cycleRouter.ts`:
    - Physics-aware supercruise time model from `distanceToArrivalLs` + hyperspace jump count from `f64` star coordinates + docking overhead.
    - Maximum-Ratio Cycle finder over 2-hop, 3-hop, and 4-hop closed loops maximizing **risk-adjusted net Cr/hour** and **Working Capital Velocity** (`Cr/hr` per M Cr invested), respecting ship pad size (`L`/`M`) and cargo capacity.
  - `macroEconomy.ts`:
    - **Leontief Regional Input-Output Matrix** across all `managed_systems` (or any selected `ColonyRegion`): aggregates `Extraction -> Refinery -> Industrial -> High Tech` + `Agriculture / Military / Service` production vs consumption tiers.
    - **Herfindahl-Hirschman Index (HHI)** economy concentration score (`0..1`), monoculture/cannibalization alerts, and **Marginal Build Impact** recommender ("Which next Trailblazers economy closes the largest regional trade gap?").
    - **Carrier Cost-Basis & Squadron Tariff Modeler:** computes break-even price (`costBasis + tritiumOverhead + amortizedUpkeep`), hauler pay split, Squadron Bank reserve split, and campaign ROIC.
- **UI Workspace (`src/components/trade/TradePage.tsx` + NavRail `Pilot Ops`):**
  - Top-level `trade` view in `Pilot Ops` (`Missions`, `Passengers`, `Trade`, `Mining`, `Engineering`), registered in `NavSection`, `VALID_NAV_SECTIONS`, `controlBridge.ts`, `keybinds.ts`, `uiPrefs.ts`, `shareCard.ts`, and `App.tsx`.
  - 4 focused sub-tabs:
    1. **Trade Desk:** Active ship parameters (`cargo`, `jumpRange`, `padSize`, `rebuy`), top risk-adjusted 2/3/4-hop loops (`Cr/hr`, `Cr/t`, `Working Capital Velocity`, `Confidence`, `Bulk-Tax Guard`), BGS State Arbitrage Radar, and 1-click **Share Trade Call** into `#hauling-dispatch` via `<CommsDrawer />`.
    2. **Market Book:** Searchable two-sided visited-station order book with Ask/Bid spread, `MeanPrice` Z-Score anomaly pills (`BUY ZONE` / `SELL SPIKE`), Stock Drain Velocity / Time-to-Depletion, and optional read-only Spansh refresh.
    3. **Carrier Treasury:** Double-entry Weighted-Average Cost Basis per onboard commodity, Tritium + Upkeep break-even calculator, **Smart Order Routing (SOR)** multi-station split-unload planner, and Squadron Tariff margin splitter.
    4. **Macro Planner (Zaonce Blueprint):** Region selector (All YTEC Territory or single Colony Region), Leontief Input-Output supply-chain tier chart, HHI concentration gauge, Marginal Next-Build recommender, Internal vs External Balance of Trade KPIs, and an embedded Economy-colored `<GalaxyMapCard />`.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M82.1** | Upgrade `docked_market.rs` two-sided parser + `db/trade_market.rs` (`station_market_quotes` + delta `market_ticks`) + `get_trade_market_book` / `get_commodity_treasury` IPC | `cargo test` verifying Bid/Ask retention, delta-only tick dedup, and weighted-average cost basis + internal/external trade balance |
| **M82.2** | Pure `src/lib/trade/{executionMath,cycleRouter,macroEconomy}.ts` engines | Vitest suite (`plan82FinTechTrade.test.ts`) verifying Bulk Sales Tax `0.25*D` threshold, SOR multi-station carrier split, 2/3-hop cycle `Cr/hr` ranking, staleness decay, Z-Score, drain velocity, Leontief surplus/deficit, and HHI |
| **M82.3** | `TradePage.tsx` (4 sub-tabs) + NavRail `Pilot Ops` + Control Bridge / keybinds / hideable workspace wiring | `tsc --noEmit`, `vitest run`, Plan 74 zero-raw-hex audit |

---

## 5. Risks & Edge Cases

- **Sparse local market book on first run:** Before a commander visits several stations, the local order book may only contain 1–2 stations; Trade Desk must degrade gracefully with a clear hint ("Visit stations or pull a read-only Spansh neighborhood scan to seed arbitrage edges") rather than showing broken empty tables.
- **Bulk Sales Tax approximation:** Frontier does not publish the exact proprietary curve below 0.25 vs above 0.25 demand; label the 25% threshold clearly as the verified community safe-lot ceiling and never fabricate guaranteed payouts.
- **Carrier transfer vs direct sale:** Cost-basis accounting uses recorded `MarketBuy`/`MarketSell` events; allow manual lot cost override on the Carrier Treasury panel when pre-tracking inventory exists.

---

## Follow-Up Prompt

> Implement Plan 82 (`M82.1` → `M82.3`), run `cargo check --all-targets --jobs 2`, `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`, verify all 4 Trade sub-tabs visually, write `plans/review/82-review.md`, and promote to `plans/completed/`.
