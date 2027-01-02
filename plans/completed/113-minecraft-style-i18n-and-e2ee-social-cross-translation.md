---
id: "113"
title: "Multi-Language Localization Engine (Minecraft-Style JSON) & Privacy-First E2EE Social Cross-Translation"
status: done
target_version: "v2.3"
priority: P1
ai_connectivity: low
depends_on:
  - "[[94-canonical-terminology-name-normalization-and-faction-hierarchy]]"
  - "[[95-social-and-voice-wing-fidelity-v2]]"
  - "[[104-yke-network-full-rebrand-and-data-migration]]"
shipped_modules:
  - "src/locales/en_us.json"
  - "src/lib/i18n/index.ts"
  - "src/lib/i18n/glossaryShield.ts"
  - "src/lib/i18n/langDetect.ts"
  - "src/lib/i18n/commsTranslator.ts"
  - "src-tauri/src/commands/i18n.rs"
  - "src/components/settings/LanguageAndTranslationPanel.tsx"
  - "src/components/social/CommsMessageTranslator.tsx"
tags: [plan, i18n, localization, translation, comms, e2ee, social, bergamot, global-cooperation]
updated: "2027-01-02"
---

# Plan 113: Multi-Language Localization Engine (`en_us.json`) & E2EE Social Cross-Translation

> **Antigravity Prompt (Standalone):**
> Implement Plan 113 ([`plans/backlog/113-minecraft-style-i18n-and-e2ee-social-cross-translation.md`](plans/backlog/113-minecraft-style-i18n-and-e2ee-social-cross-translation.md)) in clean, verified stages (`M113.1`–`M113.5`):
> 1. **Minecraft-Style Localization Engine (`src/lib/i18n/`, `src/locales/en_us.json`):** Build a zero-dependency TypeScript localization engine with flat dot-keys (`nav.hauling`, `missions.status.complete`), `{var}` interpolation, `Intl` number/date formatting, compile-time `TranslationKey` type safety, bundled starter packs (`en_us.json`, `de_de.json`, `fr_fr.json`, `es_es.json`, `pt_br.json`, `ru_ru.json`), and hot-loadable user override packs in `%APPDATA%\YTEC\YKE-Network\lang\*.json`.
> 2. **Live GalNet & Frontier Journal Locale Alignment:** Pass the active locale to Frontier's multi-language GalNet CMS feed (`en`, `de`, `fr`, `es`, `ru`, `pt-BR`) and keep `nameNormalizer.ts` respecting Frontier `*_Localised` journal fields while leaving static 24 MB English `lore_seed.sqlite` wiki prose untouched with a clear language badge.
> 3. **Privacy-First E2EE Social Cross-Translation (`src/lib/i18n/commsTranslator.ts`, `glossaryShield.ts`, SQLite `comms_translation_cache`):** Add client-side post-decryption translation in `CommsPage.tsx` so international pilots cooperate seamlessly without ever exposing plaintext to Supabase or third-party servers. Protect Elite proper nouns (`HIP 88323`, `CMM Composite`, `Evangelisti Reach`, carrier callsigns, CMDR names) with a placeholder **Elite Glossary Shield** before translation, cache translations locally in SQLite, support **Tier A Offline Neural Translation** (Firefox Bergamot/Marian WASM models, 0 MB VRAM, 100% Zero-AI & Local-Only compatible) plus optional **Tier B Self-Hosted LibreTranslate**, and localize structured tactical share cards natively via UI keys.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

> **Status:** Planned (v2.3)
> **Goal:** Make **YKE Network** a genuinely global squadron operations platform where commanders speaking different languages use the UI natively (via Minecraft-style flat JSON packs) and communicate in real time across encrypted channels with zero cloud plaintext leakage.

---

## 1. Motivation & Strategic Advantage Over Discord

Discord has no built-in real-time message translation and forces international squadrons either to split into isolated language channels or paste messages manually into browser translators. Because YKE Network owns both the **desktop UI** and the **E2EE Comms client**, we can solve both layers cleanly:
1. **Minecraft-Style Flat JSON UI Packs (`en_us.json` + `%APPDATA%\YTEC\YKE-Network\lang\`):** Any bilingual pilot or community contributor can translate or customize the entire app in one flat JSON file with zero React or Rust knowledge, and drop custom packs into `%APPDATA%\YTEC\YKE-Network\lang\` just like our existing Sound Packs and `.relic-theme.json` themes.
2. **Client-Side Post-Decryption Comms Translation:** Encrypted channel and DM messages decrypt locally on the pilot's machine first, pass through an **Elite Glossary Shield** so star systems, commodities, and callsigns are never mangled, and translate locally on CPU (0 MB VRAM, zero outbound telemetry) so a German hauler, a Brazilian carrier captain, and an English architect can coordinate a single depot in one shared channel seamlessly.
3. **Zero-Translation Structured Tactical Cards:** Shared `Hauling Shortage`, `Carrier Jump`, `Wing Request`, and `Mission Share` cards transmit structured JSON keys inside E2EE envelopes and render natively in every recipient's own UI language with 100% accuracy and zero ML latency.

---

## 2. Non-Negotiable Guardrails

- **E2EE Integrity Preserved:** Supabase (`ytec_comms_messages`) continues storing strictly `X25519` + `AES-256-GCM` ciphertext. Language tags (`lang: "de"`) live *inside* the encrypted JSON payload, never as plaintext database columns.
- **Zero Outbound Public Telemetry:** Default translation (Tier A Offline Bergamot/Marian WASM) runs 100% locally on CPU with SHA-256 verified model files stored in `%APPDATA%\YTEC\YKE-Network\lang_models\`. Nothing is downloaded until the pilot opts into a language pair.
- **Zero-AI & Local-Only Compatible:** Works completely outside `<AiGate>` with 0 MB GPU VRAM impact alongside Elite Dangerous, and functions offline in Local-Only Mode once language models are installed.
- **Graceful Fallback:** Any missing key in a non-English pack silently falls back to `en_us.json` (never renders raw `undefined` or crashes).

---

## 3. Part A — Minecraft-Style UI Localization Engine (`en_us.json`)

### 3.1 File Layout & Community Override Layer
- **Bundled locales (`src/locales/`):**
  - `en_us.json` (canonical source of truth; drives TypeScript `TranslationKey` union)
  - Starter packs: `de_de.json`, `fr_fr.json`, `es_es.json`, `pt_br.json`, `ru_ru.json`
- **User / Community Override Packs (`%APPDATA%\YTEC\YKE-Network\lang\`):**
  - Any `<locale_code>.json` (e.g. `pl_pl.json`, `ja_jp.json`, or a custom `en_us.json` override) placed in `%APPDATA%\YTEC\YKE-Network\lang\` is discovered by Rust (`list_language_packs`, `load_language_pack`, `open_language_packs_folder`) and merged over the bundled dictionary at boot — identical to Minecraft resource packs and our existing `soundpacks/` + `themes/` workflow.
  - Optional `_meta` object inside each JSON file:
    ```json
    {
      "_meta.name": "Deutsch (Deutschland)",
      "_meta.code": "de_de",
      "_meta.galnetLang": "de",
      "_meta.author": "YTEC Community",
      "nav.dashboard": "Übersicht",
      "nav.hauling": "Frachtlogistik",
      "hauling.trips_remaining": "~{count} Flüge bei {capacity} t"
    }
    ```

### 3.2 Core TypeScript Engine (`src/lib/i18n/index.ts`)
- Zero external runtime dependencies (~150 lines):
  - `t(key: TranslationKey, vars?: Record<string, string | number>): string`
  - `useI18n()` React hook subscribed to active locale changes (instant hot-swap without app reload).
  - `formatNumber(n, opts)`, `formatCredits(n)`, `formatDate(iso, opts)` delegating to native `Intl.NumberFormat` / `Intl.DateTimeFormat` using the active BCP-47 locale tag (`de-DE`, `fr-FR`, `en-US`, etc.).
  - **Missing-Key Dev Highlighter:** In `tauri dev` only, an optional toggle highlights untranslated fallback strings so contributors can spot gaps visually.
  - **Vitest Coverage Gate (`src/lib/i18n/__tests__/locales.test.ts`):** Validates JSON syntax, placeholder parity (`{count}`, `{system}` match `en_us.json`), and reports translation coverage % per bundled locale.

### 3.3 Elite Dangerous Domain Alignment
- **Frontier Journal `*_Localised`:** `src/lib/elite/nameNormalizer.ts` already prioritizes Frontier's localized journal strings (`itemLocalised`, `shipTypeLocalised`) before English fallbacks, so ship/module/commodity names automatically match the pilot's Elite Dangerous language.
- **Live GalNet Multi-Language Sync:** Update `src-tauri/src/sourcing/` GalNet fetcher to accept the pilot's `galnetLang` (`en`, `de`, `fr`, `es`, `ru`, `pt-BR`) from Frontier's official CMS API (`cms.zaonce.net/<lang>/jsonapi/node/galnet_article`).
- **Static Lore Archive (`lore_seed.sqlite`):** The 24 MB offline Wiki (2,326 articles), Beacons (729), and Field Logs (53) remain in English with a subtle `EN Archive` indicator so we never ship bloated machine-translated lore dumps.
- **Layout Expansion Discipline:** German/Russian/French UI strings run 25–35% longer than English. All NavRail labels, TabBar buttons, and table headers enforce `truncate` + `<IconTooltip />` and compose cleanly with Plan 92's `--relic-elem-scale`.

---

## 4. Part B — Privacy-First E2EE Social Cross-Translation

### 4.1 Encrypted Payload Language Hint (Zero Metadata Leakage)
Extend the existing **encrypted** Comms JSON payload (inside `AES-256-GCM` ciphertext — zero Supabase schema change required!):
```json
{
  "v": 2,
  "body": "Brauche noch 720t CMM Composite bei Evangelisti Reach in HIP 88323.",
  "lang": "de",
  "card": null
}
```
- Legacy `v1` plain-string messages without `lang` are handled seamlessly via lightweight client-side trigram language detection (`src/lib/i18n/langDetect.ts`, ~60 lines, zero deps).

### 4.2 Elite Glossary Shield (`src/lib/i18n/glossaryShield.ts`)
Neural translators routinely mangle Elite Dangerous proper nouns (`HIP 88323`, `CMM Composite`, `Evangelisti Reach`, `Panther Clipper Mk II`, `FSD`, `SCO`, `BGS`, `YTEC`, `CMDR Dylan Duval`, `[Q2B-88Z]`).
1. **Mask pass (pre-translation):** Scans the decrypted message against:
   - Active system names (`managedSystems`), station/depot names, Fleet Carrier callsigns (`[XXX-XXX]`), squadron roster CMDR names, and a curated Elite acronym/commodity/ship lexicon (`FSD`, `SCO`, `BGS`, `AX`, `SRV`, `SLF`, `CMM Composite`, `Insulating Membrane`, `YTEC`, `HIP \d+`, `Col \d+ Sector ...`).
   - Replaces each match with stable opaque tokens (`__ELITE_0__`, `__ELITE_1__`, ...).
2. **Translate pass:** Runs the masked sentence through the active local/self-hosted translator.
3. **Restore pass (post-translation):** Substitutes `__ELITE_N__` back verbatim with the exact original Elite string.

### 4.3 Three-Tier Pluggable Translation Engine (`src/lib/i18n/commsTranslator.ts`)
| Tier | Engine | Privacy & Requirements | Cost / VRAM | Default |
|---|---|---|---|---|
| **Tier A (Recommended)** | **Local Offline NMT (Bergamot / Marian WASM)** | 100% offline on CPU; SHA-256 verified ~20 MB language pair packs in `%APPDATA%\YTEC\YKE-Network\lang_models\` | 0 MB VRAM, ~25 ms/msg | Opt-in pack download |
| **Tier B (Squadron Rack)** | **Self-Hosted LibreTranslate Relay** | Connects only to YTEC's own configured server URL (Plan 99 Phase 2); blocked in Local-Only Mode | 0 MB local disk | Optional Admin URL |
| **Tier C (BYO Key)** | **Personal DeepL / Cloud Key** | User's own API key in Windows Credential Manager; explicit opt-in warning; blocked in Local-Only Mode | User's quota | OFF by default |

### 4.4 Local SQLite Translation Cache
Add a local-only table in `src-tauri/src/db/schema.rs` (never synced to Supabase):
```sql
CREATE TABLE IF NOT EXISTS comms_translation_cache (
  message_id TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  engine TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (message_id, target_lang)
);
```
Scrolling back through channel history hits SQLite in < 1 ms and never re-runs translation.

### 4.5 Dual-Text Comms UX (`CommsPage.tsx` & `CommsDrawer.tsx`)
- **Two User Modes in Settings -> Language & Translation:**
  - `Auto-translate incoming foreign messages` (default once a language pack is installed)
  - `Manual (click Translate icon per message)`
- **Message Rendering:**
  - Translated messages display the pilot's native language in primary ink (`text-ink`), with a quiet micro footer (`DE -> EN · Show original`).
  - Clicking `Show original` toggles the original verbatim message inline (or shows both stacked for bilingual pilots).
- **Pre-Send Confidence Preview:** Optional subtle `Preview in EN / DE` button in the Comms composer so pilots can verify critical hauling numbers before sending to an international wing.
- **Native Localized Tactical Cards:** Structured share cards (`Hauling Shortage`, `Carrier Jump`, `Wing Request`, `Depot Complete`) render via `t("comms.card.*")` directly in every reader's locale — zero ML ambiguity on tonnage, pad size, or jump countdowns!

---

## 5. Milestones & Phased Delivery

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M113.1 — Core i18n Engine, `en_us.json` & Shell Extraction** | Build `src/lib/i18n/index.ts`, Rust `lang/` folder discovery (`%APPDATA%\YTEC\YKE-Network\lang\`), Settings -> Language selector, `en_us.json` + starter `de_de.json`/`es_es.json`, and extract TitleBar, NavRail, FlightStatusStrip, Settings, and WelcomeSignInModal. | `locales.test.ts` passes placeholder/key parity; hot-swap locale updates shell instantly without reload. |
| **M113.2 — Full Workspace String Extraction & Live GalNet Locale** | Extract operational workspace strings (`Dashboard`, `Planning`, `Hauling`, `Carriers`, `Missions`, `Trade`, `Economy`, `Factions`, `Comms`, `Squadron`) into `en_us.json` and wire `galnetLang` into GalNet sync. | Zero raw missing keys; layout smoke check with 35%-expanded pseudo-locale (`pseudo_xl`). |
| **M113.3 — Elite Glossary Shield & SQLite Translation Cache** | Build `glossaryShield.ts`, `langDetect.ts`, encrypted `v2` payload `lang` hint, and SQLite `comms_translation_cache` + Rust IPC. | Unit tests proving `HIP 88323`, `CMM Composite`, `[Q2B-88Z]`, and `Evangelisti Reach` survive round-trip masking untouched. |
| **M113.4 — Offline Neural Translator (Tier A Bergamot) & Tier B Relay** | Wire SHA-256 verified offline language-pair model manager (`%APPDATA%\YTEC\YKE-Network\lang_models\`) + optional self-hosted LibreTranslate connector, hard-gated by Local-Only Mode. | Offline translation benchmark (< 50 ms/msg on CPU, 0 MB VRAM) + Local-Only Mode zero-network test. |
| **M113.5 — Dual-Text Comms UX & Native Tactical Cards** | Render inline `Translated from XX · Show original` controls in `CommsPage.tsx` / `CommsDrawer.tsx`, pre-send translation preview, and natively localized tactical share cards. | E2E unit tests for mixed-language thread rendering, original toggle, and zero plaintext metadata in Supabase payloads. |

---

## 6. Verification Checklist

- [ ] `npx.cmd tsc --noEmit` exits `0` with strict `TranslationKey` checking enabled.
- [ ] `npx.cmd vitest run` passes `locales.test.ts`, `glossaryShield.test.ts`, and `commsTranslator.test.ts`.
- [ ] `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` passes `lang/` pack loader and `comms_translation_cache` SQLite tests.
- [ ] Dropping a custom `xx_yy.json` into `%APPDATA%\YTEC\YKE-Network\lang\` appears immediately in Settings -> Language without rebuilding.
- [ ] Pseudo-locale (`+35%` string length) produces zero horizontal overflow across NavRail, TitleBar, Missions, and Hauling.
- [ ] E2EE Comms messages remain 100% encrypted on Supabase (`lang` hint stays inside ciphertext), and Tier A offline translation works with network unplugged.

---

## 7. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/113-minecraft-style-i18n-and-e2ee-social-cross-translation.md`](plans/backlog/113-minecraft-style-i18n-and-e2ee-social-cross-translation.md) completely, then implement Milestones `M113.1` through `M113.5` sequentially:
> 1. Start with `M113.1`: build `src/lib/i18n/index.ts`, `src/locales/en_us.json`, `%APPDATA%\YTEC\YKE-Network\lang\` Rust loader, and extract shell chrome + Settings Language panel with `locales.test.ts`.
> 2. Proceed to `M113.2` (workspace string extraction + multi-language GalNet sync + pseudo-locale overflow check).
> 3. Implement `M113.3`–`M113.5` (Elite Glossary Shield, encrypted `v2` `lang` hint, SQLite `comms_translation_cache`, offline Bergamot WASM / self-hosted LibreTranslate engine, and dual-text `Show original` Comms UX with natively localized tactical cards).
> Verify `tsc --noEmit`, `vitest run`, and `cargo test --jobs 4` at every milestone.
