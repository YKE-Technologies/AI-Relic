---
name: Workflow
description: How to work in this repo
alwaysApply: true
---

- Read a file before editing it. Never invent file paths, function names, or APIs. If unsure, search or ask for the file contents.
- If you lack data, say "I don't know" and say what you need. Do not guess.
- Make small, targeted edits. Show only changed code, not whole files.
- After TypeScript edits, verify with `npm.cmd run build`. For logic, `npm.cmd run test`. For Rust, `$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"; cargo check --manifest-path src-tauri\Cargo.toml`.
- Report real command output. Never claim a build or test passed without running it.
- Follow the guardrails in AGENTS.md. They are non-negotiable.