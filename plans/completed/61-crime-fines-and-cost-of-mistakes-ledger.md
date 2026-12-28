---
id: "61"
title: "Crime, Fines & Cost of Mistakes Breakdown in the Finance Ledger"
status: backlog
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[15-squadron-bank-credits-and-ranks]]"
  - "[[49-live-cockpit-and-incident-log]]"
shipped_modules: []
tags: [plan, grok, finance, economy, crimes, fines, rebuy]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/61-crime-fines-and-cost-of-mistakes-ledger.md in full, then implement Plan 61 (M61.1-M61.3) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 61 in plans/backlog/ for Grok review in plans/review/61-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 61: Crime, Fines & Cost of Mistakes Breakdown in the Finance Ledger

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source changed.
> **Source:** 2026-12-28 read-only inspection of live code, local `relic.db`, and real journal files.

---

## 1. Verified Findings (live code, local DB & journals, 2026-12-28)

### Crime events
- `CommitCrime` (4). Fines are **assessed** here:
  - `{ "timestamp":"2026-12-15T06:03:47Z", "event":"CommitCrime", "CrimeType":"collidedAtSpeedInNoFireZone", "Victim":"Zomb Townshend", "Jurisdictions":[ { "Type":"Faction", "Name":"Avalonian Wayfarers", "FactionID":180146057139751267, "Fine":1000, "Confirmed":true, "Hostile":false } ] }`
  - `"CrimeType":"collidedAtSpeedInNoFireZone_hulldamage"` with `"Fine":5000` (2026-12-20 and 2026-12-23).
  - `{ "timestamp":"2026-12-27T21:04:14Z", "event":"CommitCrime", "CrimeType":"dockingMinorTresspass", "Jurisdictions":[ { "Type":"Faction", "Name":"Xenological Protection Agency", ..., "Fine":1000, "Confirmed":true, "Hostile":false } ] }` (no `Victim`).
- `CrimeBountyPayoff` (5). Fines/bounties are **paid** here:
  - `{ "timestamp":"2026-12-15T06:05:12Z", "event":"CrimeBountyPayoff", "WasGlobalPayoff":0, "Jurisdictions":[ { "Type":"Faction", "Name":"Avalonian Wayfarers", "FactionID":180146057139751267, "CrimeTier":1, "Bounty":0, "Fine":1000 } ] }`
  - `{ "timestamp":"2026-12-18T16:48:35Z", "event":"CrimeBountyPayoff", "WasGlobalPayoff":1, "MaxTierPaidOff":1, "Jurisdictions":[ { ..., "Name":"Purple Fortune Partners", ..., "Bounty":0, "Fine":1071 }, { ..., "Name":"Brewer Corporation", ..., "Bounty":0, "Fine":828 } ] }`
- `PayFines`, `PayBounties`, `PayLegacyFines`, `CrimeVictim`: 0 events on disk, so their fields are not used.

### Rebuy & service costs
- `Resurrect` (1): `{ "timestamp":"2026-12-18T16:36:49Z", "event":"Resurrect", "Option":"rebuy", "Cost":2902999, "Bankrupt":false }`. Already stored by Plan 49 as a `resurrect` incident with `detail.cost`.
- `RefuelAll` (330): `"Cost":6008, "Amount":120.132454`. `RefuelPartial`: 0.
- `RepairAll` (46): `"Cost":3882`. `Repair` (1): `"Items":[ ... ], "Cost":5769`.
- `BuyAmmo` (4): `"Cost":25`.
- `BuyDrones` (1): `"Type":"Drones", "Count":64, "BuyPrice":101, "TotalCost":6464`.
- `RestockVehicle` (6): `"Type":"mev_rhino", "Cost":62254, "Count":1`.

### Finance ledger (Plan 15)
- `pilot_finance_events` (`db/mod.rs:644`): `id, timestamp, event_kind, credits_delta, balance_after, detail`; unique dedup index on `(timestamp, event_kind, credits_delta, COALESCE(detail,''))`.
- Recorded kinds today: `balance_snapshot` (LoadGame credits), `market_buy`, `market_sell`, `mission_completed`, `redeem_voucher`, `carrier_bank_transfer` (`parser.rs:717, 1284-1358`). Local DB kinds: `balance_snapshot` 27, `market_buy` 151, `market_sell` 13, `mission_completed` 1, `redeem_voucher` 1.
- `FinanceSnapshot` (`db/mod.rs:3317`): `pilotCredits, netTradeProfit, tradeCount, missionIncome, voucherIncome, carrierBalance, carrierReserve, recentEvents, squadronBank`.
- UI: `src/components/status/FinanceBankPanel.tsx`, shown on Economy page finance tab (`EconomyPage.tsx:637`), with "Recent Personal Cashflow" (lines 233-256).

---

## 2. Milestones

### M61.1 — Record cost events in a dedicated local table
- New `src-tauri/src/db/cost_ledger.rs` with table `pilot_cost_events`: `id`, `timestamp`, `category TEXT` (`fine_paid` | `bounty_paid` | `fine_assessed` | `rebuy` | `refuel` | `repair` | `ammo` | `drones` | `srv_restock`), `amount INTEGER` (positive credits), `faction TEXT`, `detail TEXT`, `UNIQUE (timestamp, category, amount, COALESCE(faction,''), COALESCE(detail,''))`.
- Keep these out of `pilot_finance_events` so Plan 15 totals (`netTradeProfit`, `missionIncome`, `voucherIncome`, recent cashflow) do not change.
- Mapping, verified fields only:
  - `CrimeBountyPayoff`: per jurisdiction, `Fine` > 0 -> `fine_paid`; `Bounty` > 0 -> `bounty_paid`; faction = `Name`.
  - `CommitCrime`: per jurisdiction, `Fine` > 0 -> `fine_assessed` (not money paid); detail = `CrimeType` (+ `Victim` if present).
  - `Resurrect` with `Option = "rebuy"` -> `rebuy` = `Cost`. Other options are stored with their option in detail only if `Cost` is present.
  - `RefuelAll` -> `refuel` = `Cost`; `RepairAll` / `Repair` -> `repair` = `Cost`; `BuyAmmo` -> `ammo` = `Cost`; `BuyDrones` -> `drones` = `TotalCost`; `RestockVehicle` -> `srv_restock` = `Cost`.
- New journal module `src-tauri/src/journal/cost_ledger.rs`, one dispatch call in `parser.rs`, and an idempotent one-shot backfill (`cost_ledger_backfill_v1`) that does not touch `journal_cursor`.

### M61.2 — "Cost of Mistakes" breakdown in the Finance panel
- Read command `get_cost_of_mistakes()` returning totals per category, counts, and recent rows.
- In `FinanceBankPanel.tsx`, add a "Cost of Mistakes" block: headline total = `fine_paid + bounty_paid + rebuy`; separate lines for service spending (`refuel`, `repair`, `ammo`, `drones`, `srv_restock`) labelled as service costs, not mistakes; and `fine_assessed` shown as "Fines assessed" for comparison, never added to paid totals.
- Show load errors rather than an empty block.

### M61.3 — Tests
- Rust: each real payload above; multi-jurisdiction global payoff sums both jurisdictions; assessed vs paid separation; idempotent replay/backfill; Plan 15 snapshot totals unchanged.
- Vitest: breakdown renders headline and separate service lines.

---

## 3. Locked Decisions

- **D1 — Paid vs assessed:** only `CrimeBountyPayoff` amounts count as paid fines/bounties; `CommitCrime` fines are assessed amounts.
- **D2 — Separate table:** Plan 15 finance rows and totals stay unchanged.
- **D3 — Verified events only:** no `PayFines`/`PayBounties`/`RefuelPartial` handling until real payloads are observed.
- **D4 — Local only;** Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode unchanged. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. Backfill reports fines paid 1,000 + 1,071 + 828 + 5,000 + 1,000 = 8,899 cr and rebuy 2,902,999 cr.
2. Assessed fines from `CommitCrime` are shown separately and not added to paid totals.
3. Existing finance snapshot values are unchanged.
4. Replaying journals does not duplicate cost rows.
5. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
