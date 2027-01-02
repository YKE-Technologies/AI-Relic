---
id: "109"
title: "Context-Based Roleplay Document Typography & Dev Font Audition Lab"
status: planned
target_version: "v2.2"
priority: P2
ai_connectivity: none
depends_on:
  - "[[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]]"
  - "[[106-element-normalization-workspace-taxonomy-and-3d-model-viewer]]"
shipped_modules: []
tags: [plan, typography, fonts, roleplay, documents, chronicles, dev-tools, woff2]
updated: "2027-01-01"
---

# Plan 109: Context-Based Roleplay Document Typography & Dev Font Audition Lab

> **Antigravity Prompt (Standalone):**
> Implement Plan 109 ([`plans/backlog/109-context-based-document-fonts-and-roleplay-typography-studio.md`](plans/backlog/109-context-based-document-fonts-and-roleplay-typography-studio.md)):
> 1. **Dev-Only Font Pack Audition Lab (`IS_DEV_BRIDGE_BUILD`):** Add a dev-only Font Audition drawer/tab that loads `.temp/FontPack01..03` (72 `.ttf` files / 60 families) dynamically over local dev asset serving (strictly excluded from production bundles) and lets the maintainer preview every font side-by-side on realistic Elite Dangerous roleplay document templates (Neo-Corporate Memo, Cyberpunk Salvage Terminal, Recovered Black-Box Typewriter, Imperial Charter, Handwritten Captain's Log, Barcode Cargo Manifest) and shortlist winners.
> 2. **Curated `.woff2` Document Style Packs (`public/fonts/doc-styles/` + `src/lib/appearance/docStyles.ts`):** Convert only the shortlisted winners (6 to 8 fonts, ~300–450 KB total in `.woff2`) with preserved `OFL.txt` attribution and map them to named in-universe `doc_style` presets (`standard`, `neo-corporate`, `cyberpunk-terminal`, `field-typewriter`, `imperial-charter`, `captains-script`).
> 3. **Context-Based Document Rendering & Optional Local Drop-In (`%APPDATA%\YTEC\AI-Relic\fonts\`):** Add a `doc_style` selector to Squadron Flight Chronicles (and future Roleplay Document Studio) so each authored document renders in its chosen in-universe typography for all pilots, while keeping global cockpit UI strictly locked to Plan 91's ergonomic reading scale.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and a `dist/assets/` check confirming zero `.temp` fonts leak into production builds.

> **Status:** Planned (v2.2)
> **Goal:** Let YKE Technologies pilots author and read in-universe roleplay documents in distinct, atmospheric typography styles (antique charter, handwritten captain's log, neo-corporate memo, cyberpunk terminal) selected by document context without bloating the installer or hurting global cockpit readability.

---

## 1. Current Codebase Gap & Guardrails

- **Current Gap:** `.temp/FontPack01`, `FontPack02`, and `FontPack03` hold 72 `.ttf` files (19.22 MB uncompressed) across 60 families (including Pack 3's cursive/script collection), but there is no live way to audition them in context on real Elite Dangerous roleplay documents or attach a `doc_style` preset to Squadron Flight Chronicles.
- **Guardrails:**
  - Never bundle all 72 raw `.ttf` files (19.22 MB) into the public release installer.
  - Keep cursive, blackletter, barcode, and display fonts strictly scoped to **document reading/authoring surfaces** — never override Plan 91's global cockpit UI typography.
  - Preserve `OFL.txt` / license attribution for every shortlisted font shipped in `public/fonts/doc-styles/`.
  - Compile the 60-font `.temp/` audition harness strictly behind `IS_DEV_BRIDGE_BUILD` so zero dev font loaders leak into Zero-AI release builds.

---

## 2. Candidate In-Universe Document Archetypes (From `.temp/FontPack01..03`)

| Document Style (`doc_style`) | Context / Lore Use Case | Candidate Fonts to Audition |
|---|---|---|
| `neo-corporate` | YKE Technologies board memos, colony charters, Brewer contracts | `Quantico`, `Aldrich`, `Share Tech`, `Goldman` |
| `cyberpunk-terminal` | Salvage black-site dumps, Azimuth intercepts, manifest stamps | `VT323`, `Syne Mono`, `Geo`, `Silkscreen`, `Libre Barcode 128 Text` |
| `field-typewriter` | Recovered planetary expedition logs, INRA / Generation Ship transcripts | `Special Elite` |
| `imperial-charter` | Formal Imperial / Senatorial decrees, historical plaques | `Castoro Titling`, `Playfair Display SC`, `UnifrakturCook` (drop-cap) |
| `captains-script` | Handwritten personal journals, letters, off-the-record notes | `Tangerine`, `Parisienne`, `Great Vibes`, `Pinyon Script`, `Beau Rivage`, `Italianno` |

---

## 3. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M109.1 — Dev-Only Font Audition Lab** | Dev-only workspace/drawer scanning `.temp/FontPack01..03`, registering `@font-face` dynamically via Vite dev middleware, rendering all 60 families against 5 live roleplay document templates with a Star/Shortlist export button. | Verified excluded from `npm.cmd run build` (`dist/assets/` clean). |
| **M109.2 — Curated `.woff2` Conversion & `docStyles.ts`** | Python `fonttools` script converting only shortlisted winners to `.woff2` (~300–450 KB total) into `public/fonts/doc-styles/` with `LICENSES.md`, plus `docStyles.ts` CSS class/variable registry. | Total bundled font payload `< 600 KB`; all licenses accounted for. |
| **M109.3 — Context-Based Document Styling & `%APPDATA%\fonts\` Drop-In** | Add `doc_style` column/selector to `FlightChroniclePanel.tsx` (+ SQLite/Supabase `flight_log_entries` metadata) and optional local `%APPDATA%\YTEC\AI-Relic\fonts\` loader for personal experimentation. | `tsc --noEmit`, `vitest run`, `cargo test --jobs 4` green. |

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/109-context-based-document-fonts-and-roleplay-typography-studio.md`](plans/backlog/109-context-based-document-fonts-and-roleplay-typography-studio.md). Start with M109.1 (dev-only Font Audition Lab over `.temp/FontPack01..03` compiled out of production builds) so Dylan can audition all 60 families live and pick the exact shortlist before converting winners to `.woff2` in M109.2 and wiring `doc_style` into Flight Chronicles in M109.3.
