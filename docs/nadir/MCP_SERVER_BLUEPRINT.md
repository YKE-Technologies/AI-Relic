# Nadir Lab MCP Server — Setup Blueprint (`nadir-lab-mcp`)

Step-by-step guide to wrapping **Nadir + `relic-lab/`** as a tiny, strictly local **MCP (Model Context Protocol)** server so any MCP-capable AI client (Antigravity, VSCodium Continue, or future eval scripts) can interview Nadir, search the Lore Vault, run eval gates, and stage vetted training pairs cleanly.

Status: **Blueprint (Ready to Build Anytime — Zero App Changes Required)**

---

## 1. How It Runs (No Internet, No Open Ports)

Local MCP servers use **`stdio` transport**: the AI client spawns `nadir_lab_mcp.py` as a quiet child process and sends JSON-RPC messages over standard input/output.
- Zero network ports opened.
- Zero cloud hosting or external telemetry.
- Exits automatically when the client closes.

---

## 2. The 5-Step Setup Process

### Step 1 — Install the Official Python MCP SDK (in your existing venv)
```powershell
& "D:\AI-Relic-Cache\venv\Scripts\pip.exe" install mcp
```
*(Provides `FastMCP`, which turns regular typed Python functions into MCP tools with automatic JSON schemas.)*

### Step 2 — Create `relic-lab/mcp/nadir_lab_mcp.py` (~100 lines)
Expose **5 narrow, high-signal tools** (no shell access, no arbitrary file writes):

| Tool | Inputs | What It Does |
| :--- | :--- | :--- |
| `ask_nadir` | `prompt`, optional `context` | Calls Nadir's local `llama-server` (`127.0.0.1`), splits `<think>...</think>` from spoken reply, returns `{ thinking, reply, tok_per_sec }`. |
| `search_lore_vault` | `query`, `top_k=5` | Runs hybrid FTS5 + `bge-small-en-v1.5` + 2-hop Narrative Graph lookup against `relic_lore_v1.sqlite`. |
| `run_eval_gate` | `gate` (`all`, `grounding`, `abstention`, `zone2`, `zone3`, `telemetry`, `injection`) | Runs `relic-lab/eval/run_eval_suite.py` and returns only pass/fail counts and the exact failing prompts. |
| `harvest_flagged_turns` | `limit=25` | Reads turns you rated `off_voice`, `hallucination`, or `bad` from `%APPDATA%\YTEC\AI-Relic\relic_core\transcripts\`. |
| `stage_training_pair` | `kind` (`sft` \| `dpo`), `prompt`, `chosen`, optional `rejected`, `context` | Appends a vetted candidate row into `relic-lab/work/harvested_v2/` for human review (never overwrites golden datasets directly). |

Minimal structure using `FastMCP`:
```python
from mcp.server.fastmcp import FastMCP

mcp = FastMCP("nadir-lab")

@mcp.tool()
def search_lore_vault(query: str, top_k: int = 5) -> dict:
    """Search Nadir's local SQLite Narrative Lore Vault (GalNet, Codex, Beacons, YTEC)."""
    ...

@mcp.tool()
def ask_nadir(prompt: str, context: str = "") -> dict:
    """Send a live prompt to Nadir's local llama-server and return <think> + spoken reply."""
    ...

if __name__ == "__main__":
    mcp.run(transport="stdio")
```

### Step 3 — Smoke-Test Locally
Run a quick standalone check (`python relic-lab/mcp/nadir_lab_mcp.py --selftest`) verifying SQLite vault access and tool schemas before wiring any client.

### Step 4 — Register With Your Client(s)
- **VSCodium Continue** (`c:\Users\YTEC\Projects\AI-Relic\.continue\mcpServers\nadir-lab.yaml`):
  ```yaml
  name: Nadir Lab
  version: 0.1.0
  schema: v1
  mcpServers:
    - name: nadir-lab
      command: D:\AI-Relic-Cache\venv\Scripts\python.exe
      args:
        - c:\Users\YTEC\Projects\AI-Relic\relic-lab\mcp\nadir_lab_mcp.py
  ```
- **Antigravity / Other MCP Clients:** Register the exact same `command` + `args` entry in the client's MCP server config.

### Step 5 — Run the Interactive Teacher / Evaluator Loop
1. Start Nadir's `llama-server` (CPU-only or idle GPU).
2. Let your evaluator agent call `ask_nadir` across edge cases (proactive HIP 88323 ops, lore grounding, abstention, Zone 2/3 transitions) and inspect Nadir's `<think>` scratchpad live.
3. Call `harvest_flagged_turns` to pull real failures from your own sessions in AI-Relic.
4. Stage clean SFT/DPO fixes via `stage_training_pair` into `relic-lab/work/harvested_v2/`.
5. Review the staged rows and kick off the next `run_nadir_v2_4b.ps1` training pass when ready.

---

## 3. Built-In Guardrails

- **No auto-GPU training:** The MCP server never starts PyTorch training on its own, so it can never collide with Elite Dangerous VRAM.
- **Staging-only writes:** `stage_training_pair` can only append to `relic-lab/work/harvested_v2/`, keeping golden datasets and `AI-Relic` source code untouched.
- **No public network calls:** Every tool operates strictly on localhost (`127.0.0.1`) and local SQLite/JSONL files.
