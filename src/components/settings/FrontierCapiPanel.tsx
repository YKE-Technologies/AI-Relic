import { useState } from "react";
import { KeyRound, RefreshCw, Unlink } from "lucide-react";
import {
  linkFrontierCapi,
  refreshFrontierCarrier,
  setFrontierClientId,
  unlinkFrontierCapi,
} from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";

/**
 * Plan 98 M98.4: Frontier cAPI OAuth2 PKCE (/fleetcarrier) integration controls,
 * relocated out of the operational Carriers page into Settings -> YTEC Cloud & Integrations.
 */
export function FrontierCapiPanel() {
  const authStatus = useAppStore((s) => s.authStatus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const frontier = authStatus?.frontier;

  const [clientIdInput, setClientIdInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleSaveClientId = async () => {
    if (!clientIdInput.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await setFrontierClientId(clientIdInput.trim());
      setClientIdInput("");
      setStatusMsg("Frontier Developer Client ID saved locally.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkFrontier = async () => {
    setBusy(true);
    setErrMsg(null);
    setStatusMsg("Opening browser for Frontier OAuth2 PKCE login...");
    try {
      await linkFrontierCapi();
      setStatusMsg("Frontier cAPI linked securely in Windows Credential Manager.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshCapi = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await refreshFrontierCarrier(true);
      setStatusMsg("Authoritative /fleetcarrier manifest refreshed from Frontier cAPI.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await unlinkFrontierCapi();
      setStatusMsg("Frontier cAPI credentials removed from Windows Credential Manager.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <KeyRound className="w-4 h-4 text-accent" />
          <span>Frontier cAPI OAuth2 PKCE (/fleetcarrier)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2 py-0.5 text-micro uppercase border ${
              frontier?.linked
                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                : "border-ink-secondary/40 bg-surface-elevated text-ink-secondary"
            }`}
          >
            {frontier?.linked ? "LINKED (KEYRING)" : "FALLBACK: JOURNAL / MARKET.JSON"}
          </span>
          {frontier?.linked && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRefreshCapi()}
                className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} />
                <span>
                  {frontier.nextAllowedManualSecs > 0
                    ? `Cooldown ${frontier.nextAllowedManualSecs}s`
                    : "Pull /fleetcarrier"}
                </span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUnlink()}
                className="px-2 py-1 border border-status-critical/40 text-status-warning hover:bg-status-critical/15 text-micro uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Unlink className="w-3 h-3" />
                <span>Unlink</span>
              </button>
            </>
          )}
        </div>
      </div>

      {!frontier?.linked && (
        <div className="flex flex-wrap items-center gap-2 text-caption">
          <input
            type="text"
            value={clientIdInput}
            onChange={(e) => setClientIdInput(e.target.value)}
            placeholder={
              frontier?.clientIdConfigured
                ? "Frontier Client ID saved (enter new to replace)..."
                : "Enter Frontier Developer Portal Client ID (PKCE, no secret)..."
            }
            className="flex-1 min-w-[260px] bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
          />
          <button
            type="button"
            disabled={busy || !clientIdInput.trim()}
            onClick={() => void handleSaveClientId()}
            className="px-3 py-1.5 border border-line-strong bg-surface-elevated text-micro uppercase text-ink hover:border-accent cursor-pointer disabled:opacity-40"
          >
            Save ID
          </button>
          <button
            type="button"
            disabled={busy || !frontier?.clientIdConfigured}
            onClick={() => void handleLinkFrontier()}
            className="px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase tracking-wider cursor-pointer disabled:opacity-40"
          >
            Link Frontier Auth
          </button>
        </div>
      )}

      <div className="text-micro text-ink-secondary">
        Rate-limit guard: minimum 15-minute background cooldown and 60-second manual debounce.
        Unlinked carriers automatically fall back to local{" "}
        <code className="text-ink">CarrierLocation</code>,{" "}
        <code className="text-ink">CarrierStats</code>, and{" "}
        <code className="text-ink">Market.json</code>.
      </div>

      {statusMsg && (
        <div className="p-2 border border-status-complete/40 bg-status-complete/10 text-caption text-status-complete">
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
          {errMsg}
        </div>
      )}
    </section>
  );
}
