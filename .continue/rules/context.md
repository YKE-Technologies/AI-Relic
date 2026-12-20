---
name: Environment
description: Host environment and tooling
alwaysApply: true
---

- Host: Windows. Shell: PowerShell. Paths use backslashes. Never emit bash syntax (export, rm -rf, cat, heredocs, &&). Chain commands with `;`.
- If PowerShell blocks npm/npx .ps1 shims, use `npm.cmd` / `npx.cmd`.
- IDE: VSCodium. Extension: Continue.
- Runtimes: Node v26.13.1, Python 3.15.2. `uv` is not installed.
- Local models (Ollama): primary coding = qwen2.5-coder:7b, reasoning = qwen3:8b, fast edits = qwen3.5:4b, autocomplete = qwen2.5-coder:1.5b-base, embeddings = nomic-embed-text.
- Context is limited. Read specific files and line ranges, not whole directories. Keep answers short.