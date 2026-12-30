---
title: "FinTech, Market Microstructure & Regional Macroeconomics Applied to Elite Dangerous"
project: AI-Relic
tags: [research, real-world, fintech, economics, trading, macroeconomics, leontief, sor]
updated: 2026-12-29
---

# FinTech, Market Microstructure & Regional Macroeconomics Applied to Elite Dangerous

> **Scope:** Real-world quantitative finance, execution microstructure, commodity treasury accounting, and regional macroeconomic models that map directly onto deterministic Elite Dangerous mechanics (Bulk Sales Tax, `Market.json` two-sided books, Trailblazers economy links, Fleet Carrier inventory, and daily BGS ticks). Zero gimmicks, zero speculative/toy predictors.
> **Feeds:** [[82-fintech-trade-desk-treasury-and-macro-planner]]

---

## 1. Market Microstructure & Optimal Execution (Bulk Sales Tax)

In institutional electronic trading (Kyle's Lambda; Almgren & Chriss, 2000), submitting a large order relative to displayed depth induces nonlinear price slippage.

Elite Dangerous implements a deterministic analog known as the **Bulk Sales Tax**:
- When a commander sells cargo quantity $Q$ at a station whose displayed Demand is $D$, selling above roughly **25% of Demand** ($Q / D > 0.25$) triggers a sharp downward adjustment to the effective sell price (exact drop depends on commodity category and demand bracket; most severe on high-margin mined metals in Boom where `DemP` jumps ~3.6x while `DemQ` contracts to ~0.14x).
- **Functional Primitives:**
  1. **Two-Sided Local Order Book:** Parse both Ask (`BuyPrice`, `Stock`, `StockBracket`) and Bid (`SellPrice`, `Demand`, `DemandBracket`) plus `MeanPrice`, `Producer`, and `Consumer` from every `Market.json` snapshot.
  2. **Safe Lot Size:** $Q_{\text{safe}} = \lfloor 0.25 \cdot D \rfloor$ (bounded by ship cargo capacity). Flag any proposed drop where $Q > Q_{\text{safe}}$ as exposed to Bulk Sales Tax slippage.
  3. **Smart Order Routing (SOR) for Fleet Carrier Unloads:** Given carrier inventory $Q_{\text{carrier}}$ and candidate buyer stations $i \in \{1..k\}$ within radius $R$, solve the greedy/LP tranche allocation $\sum_i q_i \le Q_{\text{carrier}}$ subject to $q_i \le 0.25 D_i$, maximizing net credits after travel-time cost.

---

## 2. Spatial Arbitrage & Maximum-Ratio Cycle Routing

Classic single-hop ED trade tools rank by $\text{Cr/t}$, which systematically misranks slow high-Ls ports and ignores triangular multi-hop loops.

In combinatorial optimization and FX/commodity arbitrage (Karp's Minimum Mean Cycle; Howard's Policy Iteration; Megiddo's Parametric Search):
- Model stations as vertices $V$ and feasible single-commodity shipments $(u \to v, c)$ as directed edges with net profit $\Delta\text{Cr}(e)$ and real elapsed cycle time $\Delta t(e)$:
  $$\Delta t(u \to v) = t_{\text{dock}} + N_{\text{jumps}}(u, v) \cdot t_{\text{jump}} + t_{\text{sc}}(\text{Ls}_v)$$
  where $N_{\text{jumps}} = \lceil d_{3D}(u, v) / R_{\text{jump}} \rceil$ (in `f64` light-years) and $t_{\text{sc}}(\text{Ls})$ models real Elite supercruise acceleration/deceleration rather than a linear guess.
- Maximize the **time-weighted profit ratio** over closed cycles $C$ of length 2, 3, or 4:
  $$\max_{C} \frac{\sum_{e \in C} \Delta\text{Cr}(e)}{\sum_{e \in C} \Delta t(e)}$$
- Companion metric: **Working Capital Velocity** ($\text{Cr/hr}$ per million credits tied up in cargo hold), which highlights high-turnover routes for lower-capital commanders.

---

## 3. Risk-Adjusted Execution Scoring

Institutional trading desks discount nominal spread by execution and tail risk:
1. **Quote Staleness Decay:** $\text{Confidence}(a) = \exp(-\lambda a)$ where $a$ is snapshot age in hours ($\lambda \approx 0.04\text{ h}^{-1}$ so a 15-minute local `Market.json` scores ~0.99 while a 48-hour external quote scores ~0.15).
2. **BGS Tick Horizon Flag:** Elite runs a daily BGS tick (~18:00–20:00 UTC). Trades relying on volatile states (`Boom`, `Infrastructure Failure`, `Public Holiday`, `Outbreak`, `Famine`) receive an explicit tick-horizon warning when the tick is imminent.
3. **Rebuy Value-at-Risk (VaR):** $\text{Loss}_{\text{tail}} = \text{Rebuy}_{\text{ship}} + Q \cdot P_{\text{buy}}$, weighted by system security class (`High` / `Medium` / `Low` / `Anarchy`) and active `Pirate Attack` / `Civil Unrest` state.

---

## 4. Double-Entry Commodity Treasury & Carrier Cost-Basis Accounting

Physical commodity trading houses (Trafigura, Vitol, Cargill) run strict per-lot inventory accounting so traders always know true break-even cost after freight and storage overhead.

AI-Relic already parses `MarketBuy`, `MarketSell`, `CargoTransfer`, `CarrierStats`, and `CarrierBankTransfer`. Applying **Weighted-Average Cost Basis** per `(carrier_id, commodity)`:
- On inbound purchase / transfer of $q$ tons at unit cost $p$:
  $$\bar{c}_{\text{new}} = \frac{Q_{\text{old}} \bar{c}_{\text{old}} + q p}{Q_{\text{old}} + q}$$
- **Allocated Overhead per Ton:**
  $$o_{\text{carrier}} = \frac{\text{TritiumCost}_{\text{campaign}} + \text{Upkeep}_{\text{weekly}} \cdot \frac{\Delta t_{\text{days}}}{7}}{Q_{\text{cargo}}}$$
- **True Break-Even Sell Price:** $P_{\text{BE}} = \bar{c} + o_{\text{carrier}}$.
- **Squadron Tariff Modeler:** Splits expected margin $M = P_{\text{target}} - P_{\text{BE}}$ explicitly into **Hauler Margin (`Cr/t`)** and **Squadron Bank Reserve (`Cr/t`)**, preventing accidental below-cost carrier orders.
- **Realized PnL & ROIC:** Tracked per closed carrier campaign (`(RealizedNetProfit) / (PeakWorkingCapital)`).

---

## 5. Regional Macroeconomics: Leontief Input-Output & Concentration (Rivaling Zaonce)

Why historic Old Worlds hubs (Zaonce, Lave, Diso, Leesti) act as commercial gravity wells—and how real industrial regions achieve self-sustaining growth:

1. **Leontief Input-Output Balance ($X = AX + d$):**
   - Elite's economy graph follows a clear directed value chain:
     $$\text{Extraction} \to \text{Refinery} \to \text{Industrial} \to \text{High Tech}$$
     supported by $\text{Agriculture} \to \text{Population / Service}$ and $\text{Military}$ demand sinks.
   - Aggregating station primary/secondary economy shares across all systems in a YTEC region (from `managed_systems`, `stations`, and Trailblazers plans) produces a regional **Production vs Consumption Vector** per commodity tier.
2. **Herfindahl-Hirschman Index (HHI) of Economy Concentration:**
   $$\text{HHI} = \sum_{e} s_e^2$$
   where $s_e$ is economy $e$'s share of regional market ports. High HHI ($> 0.35$) flags single-economy monoculture (cannibalization and external import dependence); balanced hubs sit near $0.18\text{–}0.28$.
3. **Marginal Build Impact Forecast:** Simulates adding a candidate Trailblazers port economy (`Refinery`, `Industrial`, `High Tech`, `Extraction`, `Agriculture`) to a region and ranks which build closes the largest regional supply bottleneck without breaking Top-2 economy protection.
4. **Internal Balance of Trade & Regional GDP:** Computed from local `MarketBuy` / `MarketSell` logs categorized by whether `system_address` is inside YTEC's `managed_systems`: tracks **Internal YTEC-to-YTEC Volume**, **External Imports**, **External Exports**, and **Self-Sufficiency Ratio**.

---

## 6. Compact Time-Series Microstructure

Recording compact delta rows (`market_ticks` in local SQLite, appended only when price/stock/demand changes on a `Market.json` read):
- **MeanPrice Z-Score:** $z = \frac{P - P_{\text{mean}}}{\sigma_{\text{commodity}}}$ highlights BGS-distorted buy zones ($z \le -1.5$) and sell spikes ($z \ge +1.5$).
- **Stock Drain Velocity:** $v = \frac{\Delta \text{Stock}}{\Delta t}$ estimates **Time-to-Depletion** ($T_{\text{empty}} = \text{Stock} / |v|$) during colony sprints and WMM carrier loading.
