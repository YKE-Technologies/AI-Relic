# Plan Reviews (`plans/review/`)

Post-implementation reviews keyed to the originating plan number so Grok (planner/reviewer) and Antigravity IDE (implementer) stay on the same page.

## Workflow
1. **Plan** — Grok writes a concise, implementation-ready spec in `plans/backlog/<NN>-<slug>.md` (`identity: Grok`).
2. **Implement** — Antigravity IDE implements plan `<NN>`.
3. **Review** — Grok inspects the implementation (code + live display when relevant) against plan `<NN>` and writes `plans/review/<NN>-review.md`.

## Naming & Frontmatter
- File: `plans/review/<NN>-review.md` (e.g., `30-review.md` for Plan 30).
- Frontmatter:
```yaml
---
plan_id: "30"
plan_file: "plans/backlog/30-per-display-viewport-and-compact-profiles.md"
reviewer: Grok
implementer: Antigravity
verdict: pass | pass-with-notes | needs-followup
reviewed: YYYY-MM-DD
---
```
- Sections: **Summary**, **Acceptance Checklist** (against the plan's criteria), **Findings / Gaps**, and **Follow-Up Actions** (if any).
- **Antigravity Copy-Paste Prompt** — A fenced, self-contained prompt block Dylan can copy straight into Antigravity IDE to resolve any open findings.
