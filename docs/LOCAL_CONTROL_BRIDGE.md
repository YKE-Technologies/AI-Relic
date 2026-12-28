# Local Control Bridge (`relic-ctl`)

AI-Relic ships an optional, OFF-by-default loopback MCP bridge (`127.0.0.1:47321`) that lets local CLI scripts and coding agents navigate views, inspect UI state, read sanitized diagnostics logs, and capture WebView2 screenshots directly from the running app.

## Enabling Per Account

1. Open **Settings → Diagnostics → Local Control Bridge (Agents & CLI)** (available in release builds and in Zero-AI Mode).
2. Toggle the bridge **ON**. The choice is persisted per account (`control_bridge:enabled:<user_id>`) and starts automatically on future launches only for accounts that opted in.
3. While running, AI-Relic writes `%APPDATA%\YTEC\AI-Relic\control-bridge.json` with `{ port, token, pid, startedAt }` and deletes it when toggled OFF, when switching to a disabled account, or on app exit.

## Security & Scope

- Binds strictly to `127.0.0.1` (no LAN or outbound network access).
- Every `POST /mcp` request requires `Authorization: Bearer <token>` (constant-time verified) and rejects browser `Origin` headers or non-loopback `Host` headers.
- Release builds expose only read-only UI, navigation, capture, and diagnostics tools (`get_bridge_status`, `get_ui_state`, `navigate_view`, `capture_view`, `read_diagnostics`, `get_hip88323_context`). Nadir's 10-tool charter stays separate and unchanged.

## CLI Examples (`scripts/relic-ctl.ps1` / `scripts/relic-ctl.cmd`)

```powershell
# Check bridge status
.\scripts\relic-ctl.ps1 status

# Inspect live UI state
.\scripts\relic-ctl.ps1 state
.\scripts\relic-ctl.ps1 state --json

# Switch views, sub-tabs, systems, or map scales
.\scripts\relic-ctl.ps1 nav mining --tab engineering
.\scripts\relic-ctl.ps1 nav settings --settings-tab diagnostics
.\scripts\relic-ctl.ps1 nav map3d --system "HIP 88323" --body 1

# Capture a WebView2 PNG (works even while covered by other windows)
.\scripts\relic-ctl.ps1 shot
.\scripts\relic-ctl.ps1 shot --out .\tmp\mining.png --restore

# Capture a multi-view tour with a tour.json index
.\scripts\relic-ctl.ps1 tour --views dashboard,galaxy,map3d,mining --out .\tmp\tour

# Read sanitized diagnostic log tails
.\scripts\relic-ctl.ps1 logs --file app --lines 60
```

## Exit Codes

- `0`: success
- `2`: bridge OFF or unreachable
- `3`: unauthorized (`401`/`403`)
- `4`: invalid view/sub-tab or MCP tool error
- `5`: timeout
