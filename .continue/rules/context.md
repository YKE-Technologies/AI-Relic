---
name: Environment
description: Host environment and tooling
alwaysApply: true
---

- Host: Windows. Shell: PowerShell. Paths use backslashes. Never emit bash syntax (export, rm -rf, cat, heredocs, &&). Chain commands with `;`.
- If PowerShell blocks npm/npx .ps1 shims, use `npm.cmd` / `npx.cmd`.
- IDE: VSCodium. Extension: Continue.
- Runtimes: Node v26.13.1, Python 3.15.2. `uv` is not installed.
- Local models (Ollama): chat/edit = llama3.1:8b, autocomplete = qwen2.5-coder:1.5b-base, embeddings = nomic-embed-text. Optional larger model: qwen2.5-coder:14b.
- Context window is 8192 tokens. Keep answers short and requests scoped to a few files.