---
name: Continue Local-Model Wrapper
description: Local Ollama model list and short-context rules for Continue in VSCodium; defers all repo rules to AGENTS.md.
alwaysApply: true
---

- Follow `AGENTS.md` at the repo root for all AI-Relic guardrails, directory layout, PowerShell commands, and Plan → Implement → Review workflow.
- IDE: VSCodium with Continue. Runtimes: Node v26.13.1, Python 3.15.2 (`uv` is not installed).
- Local Ollama models: primary coding = `qwen2.5-coder:7b`, reasoning = `qwen3:8b`, fast edits = `qwen3.5:4b`, autocomplete = `qwen2.5-coder:1.5b-base`, embeddings = `nomic-embed-text`.
- Context window is limited: read specific files and line ranges rather than whole directories, and keep replies concise.
