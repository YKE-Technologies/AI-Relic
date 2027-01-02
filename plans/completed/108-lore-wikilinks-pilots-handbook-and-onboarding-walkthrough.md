---
id: "108"
title: "Lore Archive Inline Entity Wikilinks, Codex Pilot's Handbook, Onboarding Walkthrough & Dev Planning Studio"
status: done
target_version: "v2.2"
priority: P2
ai_connectivity: low
depends_on:
  - "[[102-rbac-codex-portraits-and-context-native-lore-archive]]"
  - "[[103-universal-text-highlighter-local-and-global-annotations]]"
shipped_modules:
  - "src/lib/archive/entityLinker.ts"
  - "src/components/archive/LinkedLoreText.tsx"
  - "src/lib/archive/pilotsHandbook.ts"
  - "src/components/shell/PilotWalkthroughModal.tsx"
  - "src/components/dev/DevPlanningStudioModal.tsx"
tags: [plan, lore-archive, wikilinks, codex, onboarding, dev-tools, roleplay]
updated: "2027-01-02"
---

# Plan 108: Lore Inline Wikilinks, Codex Pilot's Handbook, Onboarding Walkthrough & Dev Planning Studio

> **Antigravity Prompt (Standalone):**
> Implement Plan 108 ([`plans/backlog/108-lore-wikilinks-pilots-handbook-and-onboarding-walkthrough.md`](plans/backlog/108-lore-wikilinks-pilots-handbook-and-onboarding-walkthrough.md)):
> 1. **Obsidian-Style Inline `[[Entity]]` Links in Lore Archive (`src/lib/archive/entityLinker.ts`):** Build a fast Aho-Corasick/Trie entity recognizer indexed from Codex Individuals, Corporations, Wiki slugs, and Timeline milestones so recognized entities inside GalNet, Codex, Field Logs, Beacons, and Wiki prose render as subtle clickable inline links with hover preview cards and 1-click jump to the target dossier (coexisting cleanly with Plan 103's Highlighter).
> 2. **Official Codex Hub Structure & Pilot's Handbook:** Align Codex navigation with Elite's official 4-branch Hub (`Commander`, `Discoveries`, `Knowledge Base`, `Pilot's Handbook`), ingest the Pilot's Handbook articles from the WikiDump, and adopt official industrial sub-categories for Corporations (`Shipbuilders`, `Weapon & Suit Manufacturers`, `Megacorporations`, `Research & Biotech`, `Financial & Cartographic`).
> 3. **First-Time Pilot Walkthrough Guide:** Add a concise, medium-pace, skippable interactive walkthrough for first-time squadron pilots covering Journal auto-detection, YTEC Cloud sign-in/approval, Planning -> Hauling workflow, and Squadron Comms.
> 4. **Dev-Server Intimate Planning Studio (Dev-Only):** Add a dev-only Planning Studio view reading `plans/backlog/`, `plans/ROADMAP.md`, `plans/_scratch/scratch.md`, and `ui-captures/DEV_NOTES.md` so maintainer + agent can triage backlog plans, promote scratchpad items, and mark annotated screenshots `OPEN`/`SHIPPED` directly inside the running dev app.

> **Status:** Planned (v2.2)
> **Goal:** Turn the Lore Archive into a genuinely hyperlinked knowledge graph with official Codex/Corporate taxonomy, onboard new pilots smoothly, and streamline dev-side planning inside the app.

---

## 1. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M108.1 — Obsidian-Style Inline Entity Linker** | Build `entityLinker.ts` + `<LinkedLoreText />` with hover preview popover and 1-click cross-tab navigation across GalNet, Codex, Wiki, Beacons, and Field Logs. | Vitest suite verifying longest-match precedence, no link nesting inside existing links/highlights, and <2 ms render cost per article. |
| **M108.2 — Official Codex Hub, Pilot's Handbook & Corp Sub-Types** | Ingest Pilot's Handbook entries into `lore_seed.sqlite`, structure Codex Hub tabs, and tag all 24 Corporations with official industrial sub-categories. | SQLite seed audit + Codex/Corporations UI verification. |
| **M108.3 — First-Time Pilot Walkthrough Guide** | Concise 5-step dismissible walkthrough triggered on first boot (re-launchable from Settings -> Help). | Unit tests for first-run persistence and instant skip/re-open. |
| **M108.4 — Dev-Server Planning Studio (Dev-Only)** | Strictly gated behind `IS_DEV_BRIDGE_BUILD` (compiled out of main release): live browser for `plans/backlog/`, `scratch.md`, and `OPEN`/`SHIPPED` capture triage. | Verified compiled out of Zero-AI `dist/` bundle; `tsc` + `vitest` green. |

---

## 2. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/108-lore-wikilinks-pilots-handbook-and-onboarding-walkthrough.md`](plans/backlog/108-lore-wikilinks-pilots-handbook-and-onboarding-walkthrough.md). Implement M108.1 through M108.4 cleanly, ensuring M108.4 is strictly compiled out of main Zero-AI release builds.
