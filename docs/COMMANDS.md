# AI-Relic PowerShell Command Cheat Sheet

All commands assume **Windows PowerShell** from the repository root (`<repo-root>`).  
*(Uses `npm.cmd` so PowerShell script execution policy never blocks `npm.ps1`, and prepends Cargo to `PATH` automatically.)*

---

## 1. Running & Building the Desktop App

- **Run desktop app in Dev Mode** *(live Vite HMR on `src/`, auto-recompile on `src-tauri/`, shows dev-only test/snapshot buttons, `Ctrl+C` exits cleanly)*:
  ```powershell
  $env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"; npm.cmd run tauri dev
  ```
- **Build standalone Windows `.exe` installer** *(production release build; strips dev-only buttons automatically)*:
  ```powershell
  $env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"; npm.cmd run tauri build
  ```
- **Frontend browser preview only** *(no Rust/SQLite backend)*:
  ```powershell
  npm.cmd run dev
  ```

---

## 2. Verification & Tests

- **Frontend unit tests (Vitest):**
  ```powershell
  npm.cmd run test
  ```
- **TypeScript typecheck + Vite production bundle:**
  ```powershell
  npm.cmd run build
  ```
- **Rust fast compile check:**
  ```powershell
  $env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"; cargo check --manifest-path src-tauri\Cargo.toml
  ```
- **Rust full unit tests:**
  ```powershell
  $env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"; cargo test --manifest-path src-tauri\Cargo.toml
  ```

---

## 3. Nadir AI Core (`relic-lab/`)

*(Close Elite Dangerous, AI-Relic, and idle Ollama models before GPU training so the RTX 3070 has 7+ GB VRAM free.)*

- **Run full Nadir v2 (Qwen3.5-4B Thinking) training pipeline (SFT -> Ref Logprobs -> DPO -> SVD Audit):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\relic-lab\run_nadir_v2_4b.ps1
  ```
- **Refresh GalNet archive (all live articles) + local ED journals (Codex, Beacons, Organics) into SQLite Lore Vault (CPU-only, safe while gaming):**
  ```powershell
  python relic-lab\rag\ingest_galnet.py --db relic-lab\work\relic_lore_v1.sqlite --limit 1500
  python relic-lab\rag\ingest_user_journals.py --db relic-lab\work\relic_lore_v1.sqlite --skip-seed
  ```
- **Re-embed Lore Vault on CPU (`BAAI/bge-small-en-v1.5`, safe while gaming):**
  ```powershell
  $env:HF_HOME = "D:\AI-Relic-Cache\hf-home"
  & "D:\AI-Relic-Cache\venv\Scripts\python.exe" relic-lab\rag\reembed_vault.py --db relic-lab\work\relic_lore_v1.sqlite --device cpu
  ```
- **Run `relic-lab` unit tests:**
  ```powershell
  python -m unittest discover -s relic-lab/tests -v
  ```

---

## 4. GPU, Ollama & Local Dev Diagnostics

- **Check RTX 3070 VRAM, temp, and utilization:**
  ```powershell
  nvidia-smi --query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw --format=csv
  ```
- **Check loaded Ollama models / unload all to free VRAM:**
  ```powershell
  ollama ps
  ollama stop <model-name>
  ```
- **Check VRAM-aware Ollama proxy (`127.0.0.1:11435`):**
  ```powershell
  Invoke-RestMethod -Uri "http://127.0.0.1:11435/_vram_status"
  ```
- **Git quick status & release tags:**
  ```powershell
  git status --short; git tag -l
  ```
