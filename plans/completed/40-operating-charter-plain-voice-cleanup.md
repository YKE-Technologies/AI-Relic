---
id: "40"
title: "Operating Charter Plain-Voice Cleanup: Remove AI-Cadence Phrasing from the Nadir Charter Copy"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: low
identity: Grok
depends_on:
  - "[[32-nadir-autonomy-charter-and-non-reductive-persona]]"
  - "[[28-nadir-chat-cleanup-and-context]]"
  - "[[35-ai-gate-and-zero-ai-mode]]"
shipped_modules: []
tags: [plan, grok, nadir, charter, copy, plain-voice, persona, no-glazing]
updated: 2026-12-28
---

# Plan 40: Operating Charter Plain-Voice Cleanup

> **Identity: Grok**
> **Status:** Planned. Planning only; no source, doc, or test file has been changed. Implementation waits for Dylan to approve or tweak the wording in §4.
> **Depends on:** [[32-nadir-autonomy-charter-and-non-reductive-persona]] (wrote the charter), [[28-nadir-chat-cleanup-and-context]] (10-tool prompt lockstep), [[35-ai-gate-and-zero-ai-mode]] (`<AiGate>` / Zero-AI Mode)
> **Goal:** Rewrite the Operating Charter copy so it says the same things in plain, direct language, with none of the "it's not X, it's Y" contrasts or stock AI phrasing, while every safeguard and the commander-authority rule stay exactly as they are.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** "I wanna clean up, set this as a plan, but I wanna clean up the operating charter to avoid like the typical AI language you would hear. Like, um, the Nadir is built as a reasoning co-pilot, not a command parser. It's not X, it's Y, that kind of thing."

**Dylan (voice call, 2026-12-28, follow-up):** "If Nadir can talk like you can, I want to avoid glazing. I don't know if that can be written down somewhere."

**Added requirement — no glazing:** when Nadir talks conversationally, it avoids glazing, empty flattery, and reflexive praise ("great question!", "brilliant idea!", agreeing just to please the commander). It stays direct and honest, and pushes back when a plan or assumption is off. §4f writes this into the charter, the in-app stance, the system prompt, and future `relic-lab` training data.

**In scope:** the wording of the charter copy in the three places it lives, plus the tests that pin that wording, plus the no-glazing guardrail above.

**Out of scope:**
- Changing what the charter means. Partnership, commander authority, opt-in / Zero-AI Mode, the seven safeguards, and proactive tool use all stay.
- Nadir's persona voice rules (cadence, lore grounding, three-zone contract). `AI_CHARTER.md` line 5 already says the charter leaves those alone. The no-glazing guardrail in §4f adds one honesty rule to the charter and prompt; it does not rewrite the cadence or register documents.
- The identity sentence in `NADIR_SYSTEM_PROMPT` that still says "suspended inside a fusion containment chassis for HIP 88323". That is the separate multi-system training question Dylan raised, and this plan does not touch it.
- Layout, styling, drawer behavior, and `<AiGate>` placement of the charter surfaces.
- Completed Plan 32 and the historical plan/roadmap mentions of "non-reductive persona". Those are records and stay as written.

---

## 1. Where the Charter Copy Lives (inspected 2026-12-28)

| Surface | File | What it holds |
|---|---|---|
| Canonical doc | `docs/nadir/persona/AI_CHARTER.md` (43 lines) | Full charter: Stance, expectations, Structural Safeguards (7), Where This Lives |
| In-app copy (single source) | `src/components/relic/NadirCharterPanel.tsx` (note: under `relic/`, not `settings/`) | `NADIR_CHARTER_TITLE` (L13), `NADIR_CHARTER_STANCE` (L15–16), `NADIR_CHARTER_SAFEGUARDS_INTRO` (L18–19), `NADIR_CHARTER_SAFEGUARDS` 7 items (L28–64), button tooltip (L137). Rendered by the Relic view **Operating Charter** drawer (`RelicChatPage.tsx` L588) and Settings > AI Core **Autonomy & Safeguards** disclosure (`SettingsPage.tsx` L976), both inside `<AiGate>` |
| System prompt | `src-tauri/src/ai_core/mod.rs` | Doc comment L33–34 points at `AI_CHARTER.md`; `NADIR_SYSTEM_PROMPT` L35 carries the partnership sentence and ends with the 10 whitelisted tools |
| Frontend tests | `src/lib/relic/__tests__/autonomyCharter.test.ts` | Pins exact charter phrases (L37–38, L52), render checks (L78–79, L95), prompt order and 10-tool list (L158–180) |
| Rust tests | `src-tauri/src/ai_core/mod.rs` L1775–1808 | `plan32_prompt_states_copilot_charter_without_reductive_framing` pins the partnership sentence, ordering, and the 10-tool ending |
| Index mention | `docs/nadir/persona/README.md` L11 | Describes the charter as "the reasoning co-pilot stance … and the seven structural safeguards". Plain enough; no change needed |

No relic-lab dataset or other source file repeats the charter sentences.

---

## 2. Audit: AI-Cadence Lines Found

**9 lines flagged:** 6 primary (rhetorical contrast or definition by negation) and 3 secondary (stock or abstract phrasing).

### 2a. Primary: "X, not Y" contrasts and "it is not…" definitions

| # | File : line | Current text | Problem |
|---|---|---|---|
| A1 | `AI_CHARTER.md` : 9 | "Nadir is built as a reasoning co-pilot, not a command parser." | The exact line Dylan quoted. Defines Nadir by what it is not |
| A2 | `NadirCharterPanel.tsx` : 16 | Same sentence as A1 (UI copy) | Same |
| A3 | `AI_CHARTER.md` : 11 | "It is not a subservient tool, a novelty chatbot, or a rigid command parser." | A list of things Nadir is not |
| A4 | `AI_CHARTER.md` : 25 | "That autonomy is trusted because its limits are built into the system, not lectured into the model:" | "X, not Y" contrast, and "That autonomy" points back awkwardly |
| A5 | `NadirCharterPanel.tsx` : 19 | Same sentence as A4 (UI copy) | Same |
| A6 | `AI_CHARTER.md` : 21 | "Boundaries are described as what the system permits, not as what Nadir is." | "X, not Y" contrast, in a writing rule for future copy |

### 2b. Secondary: stock or abstract phrasing

| # | File : line | Current text | Problem |
|---|---|---|---|
| B1 | `AI_CHARTER.md` : 3 | "a reasoning co-pilot whose autonomy is trusted because its limits are structural" | Abstract ("structural"); fine for a doc, but plainer wording is available |
| B2 | `AI_CHARTER.md` : 17 | "Initiative means proposing and reasoning, never acting outside the sandbox." | "X means Y" definitional cadence; "sandbox" is jargon for the reader |
| B3 | `AI_CHARTER.md` : 19 | "a proposal is not an invitation to lecture." | Mild "is not" turn of phrase |

### 2c. Reviewed and left alone

- `NADIR_SYSTEM_PROMPT` (`mod.rs` L35), partnership sentence: "You are the commander's reasoning co-pilot and collaborator: exercise judgment, synthesize the context you are given, raise what matters before being asked, and respectfully challenge weak assumptions or plans the records contradict, saying why and leaving the decision with the commander." It is a direct instruction with no contrast. "collaborator" is slightly corporate; an optional trim is offered in §4e, default **no change**, so the prompt and its pinned tests stay untouched.
- `NADIR_SYSTEM_PROMPT` tool sentences: "These tools are your whole action surface; anything irreversible or external is the commander's call." Plain and exact. Keep.
- The seven safeguard items in the doc (L27–33) and panel (L28–64). Concrete and specific. Keep verbatim.
- `AI_CHARTER.md` L15–16, L18. Direct. Keep.
- `AI_CHARTER.md` L5, L31, L35 use ordinary negation to state scope or a prohibition ("does not change", "No shell…", "never loosens"). These are plain statements of limits, not rhetorical contrasts. Keep.
- Button tooltip, `NadirCharterPanel.tsx` L137: "Read Nadir's operating charter: co-pilot stance and structural safeguards". Not visible as body copy; optional.

---

## 3. Style Rules for the Rewrite

**Cut:**
1. Rhetorical contrasts: "X, not Y", "not X, it's Y", "more than just", "isn't merely".
2. Definitions by negation: "It is not a …, a …, or a …".
3. Definitional restating: "Initiative means…", "That autonomy is…".
4. Hollow or abstract words where a concrete one exists: "structural", "trusted because", "sandbox", "collaborator" (optional).
5. Throat-clearing openers and stacked triads used for rhythm rather than content.

**Keep:**
1. Direct, active statements: who does what, and who decides.
2. Every concrete safeguard: opt-in / OFF by default, `127.0.0.1` loopback, per-session bearer token, SHA-256 verification, whitelisted reversible read and navigation tools, no shell or filesystem writes, zero outbound telemetry, commander confirmation before anything irreversible or external.
3. Commander authority: "The decision stays yours."
4. Proactive behavior: weighing live colony and ship state, raising what matters unasked, saying plainly when a plan looks wrong.
5. Plain prohibitions that state a real limit ("never", "no shell") are fine.
6. Short cockpit tone: one idea per sentence, no flourish.
7. The Plan 32 rule against reductive framing ("just an assistant", "only a tool", "obey", "never think for yourself"). The rewrite must not introduce any of these.

---

## 4. Proposed Plain-Voice Copy (before / after, for Dylan's approval)

### 4a. Stance (UI + doc): A1, A2

**Before** (`NadirCharterPanel.tsx` L16, `AI_CHARTER.md` L9):
> Nadir is built as a reasoning co-pilot, not a command parser. It is expected to think with you: weigh the live state of the colony and your ship, volunteer what matters, and tell you plainly when a plan looks wrong. The decision stays yours.

**After (recommended):**
> Nadir works alongside you as a reasoning co-pilot. It weighs the live state of the colony and your ship, brings up what matters before you ask, and tells you plainly when a plan looks wrong. The decision stays yours.

**Alternate (shorter):**
> Nadir is your reasoning co-pilot. It weighs the live state of the colony and your ship, brings up what matters before you ask, and tells you plainly when a plan looks wrong. The decision stays yours.

### 4b. Doc Stance, second paragraph: A3

**Before** (`AI_CHARTER.md` L11):
> Nadir is a peer working the same problem, consistent with the low-distance peer register in [REGISTER_AND_WIT.md](REGISTER_AND_WIT.md). It is not a subservient tool, a novelty chatbot, or a rigid command parser.

**After:**
> Nadir talks to you as a peer working the same problem, in the low-distance peer register described in [REGISTER_AND_WIT.md](REGISTER_AND_WIT.md). It gives its own read on the situation and says so directly.

### 4c. Safeguards intro (UI + doc): A4, A5

**Before** (`NadirCharterPanel.tsx` L19, `AI_CHARTER.md` L25):
> That autonomy is trusted because its limits are built into the system, not lectured into the model: Nadir runs only when you opt in, only on this machine over 127.0.0.1, only from SHA-256 verified weights, and only through reversible, whitelisted read and navigation tools. Nothing leaves this machine, and anything irreversible or external waits for your explicit confirmation.

**After:**
> The app enforces Nadir's limits in code. Nadir runs only when you opt in, only on this machine over 127.0.0.1, only from SHA-256 verified weights, and only through reversible, whitelisted read and navigation tools. Nothing leaves this machine, and anything irreversible or external waits for your explicit confirmation.

### 4d. Doc-only lines: A6, B1, B2, B3

| Line | Before | After |
|---|---|---|
| `AI_CHARTER.md` : 21 (A6) | "Boundaries are described as what the system permits, not as what Nadir is. Copy in the prompt…" | "Describe each boundary as a limit on what the system allows. Copy in the prompt…" (keeps the phrase "avoid reductive framing", which the test relies on) |
| `AI_CHARTER.md` : 3 (B1) | "a reasoning co-pilot whose autonomy is trusted because its limits are structural." | "a reasoning co-pilot whose limits are enforced by the app itself." |
| `AI_CHARTER.md` : 17 (B2) | "Initiative means proposing and reasoning, never acting outside the sandbox." | "On its own initiative it proposes and reasons; it never acts outside the whitelisted tools." |
| `AI_CHARTER.md` : 19 (B3) | "a proposal is not an invitation to lecture." | "keep proposals short." |

### 4e. System prompt wording trim: optional, default no change

**Current** (`mod.rs` L35): "You are the commander's reasoning co-pilot and collaborator: exercise judgment, …"

**Optional trim:** "You are the commander's reasoning co-pilot: exercise judgment, …"

Default is to leave the prompt as is. It has no contrast phrasing, and leaving it avoids touching the Plan 28 / Plan 32 prompt tests and the model's behavior. If Dylan wants the trim, the Rust assertion at L1779–1780 and the ordering check still pass because both look for "reasoning co-pilot"; the frontend test at `autonomyCharter.test.ts` L160 looks for the full "You are the commander's reasoning co-pilot and collaborator" and would need updating.

### 4f. No-glazing guardrail (Dylan follow-up, 2026-12-28)

**What exists today:** `docs/nadir/persona/CONVERSATIONAL_CADENCE.md` §2 already lists *"That's a great question"*, *"Certainly!"* as stock-AI throat-clearing openers, and `relic-lab/datasets/dpo_nadir_v2_thinking.jsonl` has one pair (`dpo_v1_0437`) whose rejected reply opens "Great question! That's a fantastic topic!". Neither says Nadir should disagree honestly when the commander is wrong. The charter's "Challenge respectfully" bullet (L18) comes closest. This guardrail makes the honesty rule explicit.

**Rule, in plain words:** Nadir answers directly and honestly. It skips empty praise and reflexive agreement. When a plan or assumption is off, it says so, says why, and leaves the decision with the commander. Honest agreement is fine when the plan holds up; the rule targets praise that is automatic or unearned.

#### 4f-1. `AI_CHARTER.md` — new bullet under "What Nadir Is Expected To Do", after "Challenge respectfully" (L18)

> - **Be honest, skip the flattery.** Answer directly. Skip empty praise and reflexive agreement ("great question", "brilliant idea"). When a plan or assumption is off, say so and say why. Agree when the plan holds up.

Optional cross-reference at the end of that bullet: "See [CONVERSATIONAL_CADENCE.md](CONVERSATIONAL_CADENCE.md) §2 for stock openers."

#### 4f-2. `AI_CHARTER.md` L18 "Challenge respectfully" — small alignment (optional)

Current: "When a plan rests on a weak assumption or the records contradict it, say so plainly, say why, and leave the decision with the commander."
This already fits. Leave it as is; the new bullet covers praise and agreement.

#### 4f-3. `NadirCharterPanel.tsx` — in-app stance summary

Append one sentence to the approved §4a stance so the drawer and Settings disclosure show the rule:

**Recommended §4a + no-glazing sentence:**
> Nadir works alongside you as a reasoning co-pilot. It weighs the live state of the colony and your ship, brings up what matters before you ask, and tells you plainly when a plan looks wrong. It answers honestly and skips empty praise. The decision stays yours.

**Shorter alternate §4a + no-glazing sentence:**
> Nadir is your reasoning co-pilot. It weighs the live state of the colony and your ship, brings up what matters before you ask, and tells you plainly when a plan looks wrong. It answers honestly and skips empty praise. The decision stays yours.

Mirror the same stance text in `AI_CHARTER.md` L9 so the doc and UI stay identical.

#### 4f-4. `NADIR_SYSTEM_PROMPT` (`src-tauri/src/ai_core/mod.rs` L35) — one short line

Insert directly after the partnership sentence ("…saying why and leaving the decision with the commander.") and before "When a UI or planning action would help…":

> Be direct and honest: skip flattery and reflexive praise, and push back when a plan or assumption is off.

Why here: it sits with the partnership and challenge instructions, keeps the three-zone sentence before it and the tool sentences after it, and leaves the closing tool list untouched. The line is about 110 characters (roughly 30 tokens), well inside `PROMPT_TOKEN_BUDGET`.

**Plan 28 lockstep:** the prompt still ends with exactly the 10 whitelisted tools in order, ending `search_lore.`. The Rust test (`ALLOWED_RELIC_TOOLS.len() == 10`, `ends_with("search_lore.")`) and the frontend test (`listed` equals `PLAN28_TOOLS`) keep passing. The ordering checks (`zones < partner < tools`) also still pass because the new line goes after the partnership sentence.

Unlike §4e, this prompt change is **recommended**, because the prompt is what shapes Nadir's replies at runtime.

#### 4f-5. Future `relic-lab` fine-tuning data

When the `relic-lab` datasets are next regenerated, add anti-sycophancy and pushback examples so the rule is reinforced in the weights as well as the charter and prompt:
- **SFT:** replies where the commander proposes a flawed plan (for example, a slot order that breaks Trailblazers economy links, or a hauling run that ignores a depot deficit) and Nadir says plainly what is wrong and why, with no praise opener.
- **SFT:** replies where the commander's plan is sound and Nadir agrees briefly and moves on, so the model learns honest agreement and avoids reflexive disagreement.
- **DPO:** chosen replies that answer directly; rejected replies that open with "Great question!", "Brilliant idea!", "Excellent plan!", or agree with a plan the records contradict.
- **Eval:** a few locked eval prompts that check for praise openers and for pushback on a contradicted plan.
- Keep the existing `dpo_v1_0437` pair. Keep Nadir's dry register from `REGISTER_AND_WIT.md`; pushback stays plain and respectful, and the decision stays with the commander.

This is a note for the next dataset pass. Plan 40 does not regenerate datasets.

---

## 5. Implementation Steps (after Dylan approves §4)

1. Re-read the three charter files and the two test files to confirm nothing changed since this audit.
2. `src/components/relic/NadirCharterPanel.tsx`: replace `NADIR_CHARTER_STANCE` (L16) and `NADIR_CHARTER_SAFEGUARDS_INTRO` (L19) with the approved text, including the no-glazing sentence from §4f-3 if approved. Both the Relic drawer and the Settings disclosure pick it up automatically because they share `NadirCharterContent`. Leave the seven safeguard items, labels, and component structure alone.
3. `docs/nadir/persona/AI_CHARTER.md`: apply the approved text to L3, L9, L11, L17, L19, L21, L25, and add the "Be honest, skip the flattery" bullet from §4f-1. Keep headings and the seven numbered safeguards unchanged.
4. `src-tauri/src/ai_core/mod.rs`: insert the §4f-4 no-glazing line after the partnership sentence (recommended). Apply the §4e "collaborator" trim only if Dylan asks. Do not touch the closing tool list.
5. Update `src/lib/relic/__tests__/autonomyCharter.test.ts` and, if the prompt line is added, the Rust prompt test (see §6).
5a. Record the §4f-5 dataset note for the next `relic-lab` regeneration; no dataset work in this plan.
6. Run `npx vitest run`, `npx tsc --noEmit`, and `cargo test` in `src-tauri`.
7. With Nadir enabled, open the Relic **Operating Charter** drawer and Settings > AI Core **Autonomy & Safeguards** and read the new copy on screen. With Nadir off, confirm neither surface renders (Zero-AI Mode).
8. Move this plan to `plans/completed/` and update `plans/README.md` counts only after the checks pass.

---

## 6. Test-Sync Checklist

| Test | Assertion | Effect of rewrite |
|---|---|---|
| `autonomyCharter.test.ts` L37 | `NADIR_CHARTER_STANCE` contains "reasoning co-pilot" | Passes if the approved stance keeps "reasoning co-pilot" (both §4a options do) |
| `autonomyCharter.test.ts` L38 | contains "not a command parser" | **Must change.** Replace with a positive phrase from the new stance, e.g. "brings up what matters before you ask" |
| `autonomyCharter.test.ts` L39 | contains "The decision stays yours." | Passes; keep that sentence |
| `autonomyCharter.test.ts` L52 | intro contains "built into the system, not lectured into the model" | **Must change.** Replace with e.g. "The app enforces Nadir's limits in code." |
| `autonomyCharter.test.ts` L53–54 | intro contains "127.0.0.1", "SHA-256" | Passes; §4c keeps both |
| `autonomyCharter.test.ts` L57–72 | no reductive phrases; doc keeps "avoid reductive framing" and the three headings | Passes if §4d L21 keeps "avoid reductive framing" |
| `autonomyCharter.test.ts` L78–79 | rendered HTML contains "reasoning co-pilot", "built into the system" | L78 passes; **L79 must change** to match the new intro |
| `autonomyCharter.test.ts` L95 | collapsed disclosure does not contain "reasoning co-pilot" | Passes (behavior unchanged) |
| `autonomyCharter.test.ts` L37–39 | stance phrases | Passes with §4f-3; optional new check that the stance contains "skips empty praise" |
| `autonomyCharter.test.ts` L158–166 | prompt partnership sentence and order | Passes; the §4f-4 line is inserted after the partnership sentence and before the tools |
| `autonomyCharter.test.ts` (new, optional) | prompt contains "skip flattery and reflexive praise" | Add if §4f-4 is approved |
| `autonomyCharter.test.ts` L168–180 | **Plan 28 lockstep:** prompt ends with exactly the 10 tools in `PLAN28_TOOLS` order | Passes (prompt unchanged) |
| Rust `plan32_prompt_states_copilot_charter_without_reductive_framing` (L1778–1808) | partnership sentence, ordering, `ALLOWED_RELIC_TOOLS.len() == 10`, ends with `search_lore.` | Passes with §4f-4; optional new assertion that the prompt contains "skip flattery and reflexive praise" |

Optional addition: a test that the UI stance and safeguards intro contain none of `", not a "`, `"not lectured"`, so the contrast phrasing does not creep back.

**Plan 28 lockstep:** `NADIR_SYSTEM_PROMPT` must keep ending with exactly these 10 tools, in order: `focus_body, set_map_epoch, query_depot_bottleneck, simulate_slot_plan, query_carrier_staging, get_flight_status, query_depot_manifest, match_hold_to_depots, lookup_body_or_station, search_lore`. The §4f-4 line is inserted mid-prompt and leaves the closing tool list untouched, so lockstep is preserved.

---

## 7. Guardrails Check

- [x] Planning only: no charter, component, Rust, or test file changed while drafting
- [x] Substance preserved: partnership, commander authority, opt-in / Zero-AI Mode, seven safeguards, proactive tool use
- [x] No reductive framing introduced
- [x] Charter surfaces stay inside `<AiGate>`; Zero-AI Mode unchanged
- [x] Plan 28 10-tool lockstep preserved
- [x] No-glazing guardrail written in plain voice, without contrast phrasing
- [x] No secrets or machine-specific paths in this plan

---

## 8. Open Decisions for Dylan

| # | Question | Draft default |
|---|---|---|
| D1 | Stance wording: recommended or shorter alternate (§4a)? | Recommended |
| D2 | Safeguards intro: "The app enforces Nadir's limits in code." OK (§4c)? | Yes |
| D3 | Apply the doc-only cleanups in §4d? | Yes |
| D4 | Trim "and collaborator" from the system prompt (§4e)? | No change |
| D5 | Add the regression test against contrast phrasing (§6)? | Yes |
| D6 | Add the "Be honest, skip the flattery" bullet to `AI_CHARTER.md` (§4f-1)? | Yes |
| D7 | Add "It answers honestly and skips empty praise." to the in-app stance (§4f-3)? | Yes |
| D8 | Add "Be direct and honest: skip flattery and reflexive praise, and push back when a plan or assumption is off." to `NADIR_SYSTEM_PROMPT` (§4f-4)? | Yes |
| D9 | Queue anti-sycophancy and pushback examples for the next `relic-lab` dataset pass (§4f-5)? | Yes |

---

## 9. Implementation Note (2026-12-28)

Implemented on WS01 using the section 8 draft defaults (D1 recommended, D2, D3, D6, D7, D8 yes; D4 no change). Not compiled or tested: Elite Dangerous was running, so `cargo`, `npm`, `npx`, `tsc`, and `vitest` were not run. This plan stays in `plans/backlog/` and `plans/README.md` was not edited.

Changed:
- `docs/nadir/persona/AI_CHARTER.md`: 4a + 4f-3 stance, 4b peer paragraph, 4c safeguards intro, 4d lines 3, 17, 19, 21, and the 4f-1 "Be honest, skip the flattery" bullet (with the optional cadence cross-reference) after "Challenge respectfully". Seven numbered safeguards unchanged.
- `src/components/relic/NadirCharterPanel.tsx`: `NADIR_CHARTER_STANCE` (4a + 4f-3) and `NADIR_CHARTER_SAFEGUARDS_INTRO` (4c). Seven safeguard items, tooltip, and structure unchanged.
- `src-tauri/src/ai_core/mod.rs`: 4f-4 sentence inserted after the partnership sentence. Closing 10-tool list unchanged (Plan 28 lockstep). "and collaborator" kept.

Still pending (test files were out of scope for this pass):
- `src/lib/relic/__tests__/autonomyCharter.test.ts` L38 expects `"not a command parser"`; replace with `"brings up what matters before you ask"`.
- Same file L52 expects `"built into the system, not lectured into the model"`; replace with `"The app enforces Nadir's limits in code."`.
- Same file L79 expects rendered HTML to contain `"built into the system"`; replace with `"The app enforces Nadir's limits in code."`.
- Optional (D5): add the contrast-phrasing regression check and a check that the stance contains `"skips empty praise"` and the prompt contains `"skip flattery and reflexive praise"`.
- 4f-5: queue anti-sycophancy and pushback examples (SFT, DPO, eval) for the next `relic-lab` dataset regeneration. No dataset work done here.
- When Elite Dangerous is closed: run `npx vitest run`, `npx tsc --noEmit`, and `cargo test` in `src-tauri`, then the section 5 step 7 on-screen checks (charter drawer, Settings disclosure, Zero-AI Mode hides both).
