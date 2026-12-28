---
title: "AI-Relic Engineering & Lore Research Vault"
tags: [moc, research, hip88323, trailblazers, nadir]
updated: 2026-12-27
---

# AI-Relic Engineering & Lore Research Vault

Deep domain references that ground `plans/backlog/` and `plans/completed/` without duplicating live operational specifications.

This vault keeps a crystal-clear top-level boundary between two kinds of research:

- **Real-World Scientific & Engineering Research (`real-world/`)** — ground truth from real life: NASA/university STEM, astrophysics, and peer-reviewed ML papers. Never mixed with game fiction.
- **Elite Dangerous Domain & Lore Research (`elite-dangerous/` + `docs/`)** — in-game mechanics, Stellar Forge, Trailblazers, BGS, Fandom/Canonn/EDCD datasets, and Nadir lore.

```
plans/research/
├── README.md
├── real-world/
│   ├── stem/stem-nasa-and-university-reference-vault.md
│   └── nadir-ml/34-nadir-moonshot-research-dossier.md
└── elite-dangerous/
    └── elite-data-tendrils-and-research-gaps.md
```

## Real-World Scientific & Engineering Research (`real-world/`)

Ground truth from real life — NASA/university STEM, astrophysics, and peer-reviewed ML papers. Never mixed with game fiction.

| Dossier | Identity | Feeds | Scope |
|---|---|---|---|
| `real-world/nadir-ml/` · [[34-nadir-moonshot-research-dossier]] | Grok | [[34-nadir-moonshot-research-synthesis]] | Verified 2024–2026 ML research for Nadir: Sleep-time Compute, Absolute Zero self-play, Dr. GRPO, LoraHub, Arrow, SEAL, Titans, MemGPT, HippoRAG / HippoRAG 2, speculative decoding; plus read-only local runtime facts (`llama-server` build 13304 LoRA/speculative flags, `qwen35` GGUF missing MTP tensors) |
| `real-world/stem/` · [[stem-nasa-and-university-reference-vault]] | Grok | [[34-nadir-moonshot-research-synthesis]], [[33-nadir-frontier-grade-domain-intelligence]], [[35-shell-nadir-ambient-weave-and-zero-ai-mode]] | Verified broad STEM reference vault: 16 NASA sources (Systems Engineering Handbook `NASA/SP-2016-6105 Rev 2`, JPL Horizons, NAIF SPICE, ADS/SciX, NASA Exoplanet Archive, NTRS, planetary constants, Basics of Spaceflight, GMAT, HSI Handbook, HIDH) plus university references sorted across 9 institutions (Caltech, Cambridge, Cornell, Harvard/CfA, MIT, Oxford, Princeton, Stanford, UC Berkeley), mapped to the `f64` orbital engine, logistics optimization, cockpit human factors, and Nadir's scientific corpus |

## Elite Dangerous Domain & Lore Research (`elite-dangerous/` + `docs/`)

In-game mechanics, Stellar Forge, Trailblazers, BGS, Fandom/Canonn/EDCD datasets, and Nadir lore.

### Dossiers in `elite-dangerous/`

| Dossier | Identity | Feeds | Scope |
|---|---|---|---|
| `elite-dangerous/` · [[elite-data-tendrils-and-research-gaps]] | Grok | [[33-nadir-frontier-grade-domain-intelligence]], [[34-nadir-moonshot-research-synthesis]] | Gap scout of the runtime lore vault (`relic-lore-v1.sqlite`, 3,815 records: GalNet 2,661 through 3312-12-17, tourist beacons 729, Fandom CC BY-SA dossiers/Codex 415, YTEC 6) against verified external tendrils: Fandom MediaWiki API and CC BY-SA 3.0 targeted material/exobiology pages, EDCD `FDevIDs` `material.csv` (28 raw materials), Canonn BioForge `samples.json` (815 exobiology entries), USGS/NASA PDS planetary geology, Spansh/EDSM dump sizes and filtered-subset guidance, EDCD Coriolis/EDDN, and GalNet (already current); ranked top 3 next pulls |

### Core Domain Dossiers (`docs/`)

| Area | Source Document | Scope |
|---|---|---|
| **Astrometry & `f64` Physics** | `docs/HIP_88323_SURVEY.md` | Exact orbital extremes (`5 x 10^12 : 1` ladder), barycentre parent reconstruction rules, calibrated ED clockwise true-anomaly sign convention, and `f64` precision proof |
| **Colony Master Plan** | `docs/HIP_88323_COLONY_PLAN.md` | **The Two-Light Accord**: 4-era, 77-slot zero-cannibalization HIP 88323 blueprint, distance physics, and four trade arteries |
| **Trailblazers Mechanics** | `docs/TRAILBLAZERS_MANUAL.md` | Port escalation (`3->3->5->7` / `6->6->12->18`), Update 3+ Strong/Weak market links, planetary traits, and Top-Two economy protection |
| **BGS & Colonisation** | `docs/BGS_AND_TRAILBLAZERS.md` | Permanent colony architecture vs daily BGS tick inertia, 18 states, and activity buckets |
| **Lore & Visual Identity** | `docs/LORE_IDENTITY.md` | Canonical AI Relic salvage provenance, Nadir (`NDR-11`) voice, monochrome containment chassis, and Wien blackbody spectrum |
| **Territory Scale Blueprint** | `docs/ytec-space/YTEC_TERRITORY_SCALE_SPEC.md` | Two-tier SQLite + Supabase scaling architecture from 1 colony to 300+ YTEC systems |
| **Nadir AI Core R&D** | `docs/nadir/README.md` | Decoupled Qwen3.5-4B thinking core, temporal lore graph, voice/vision pipeline, MCP server blueprint, and persona anchors |
| **Cockpit Hardware** | `docs/hardware/COCKPIT_BLUEPRINT.md` | Staged low-budget cockpit mounts, RP2040 USB-C switch pod, and Fusion Core LED telemetry console |
