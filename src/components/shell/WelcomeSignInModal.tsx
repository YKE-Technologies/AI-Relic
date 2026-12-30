import { useState } from "react";
import { Cloud, ShieldCheck, WifiOff, X } from "lucide-react";
import { setYtecSupabaseConfig, signInDiscordYtec } from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";
import { ARCHITECT_CONTACT_HINT, YtecEmailAuthForm } from "./YtecEmailAuthForm";

const DISMISSED_KEY = "airelic.welcomeDismissed.v1";

export function isWelcomeDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function WelcomeSignInModal({ onClose }: { onClose: () => void }) {
  const authStatus = useAppStore((s) => s.authStatus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);

  const envUrl =
    (import.meta.env.VITE_YTEC_SUPABASE_URL as string | undefined) ?? "";
  const envAnon =
    (import.meta.env.VITE_YTEC_SUPABASE_ANON_KEY as string | undefined) ?? "";

  const alreadyConfigured = Boolean(authStatus?.ytec.configured);
  const hasBundledConfig = Boolean(envUrl.trim() && envAnon.trim());
  const [sbUrl, setSbUrl] = useState(authStatus?.ytec.supabaseUrl ?? envUrl);
  const [sbAnon, setSbAnon] = useState(envAnon);
  const [showCustomServer, setShowCustomServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // ignore
    }
    onClose();
  };

  const ensureConfigured = async (): Promise<boolean> => {
    if (alreadyConfigured) return true;
    const urlToUse = (sbUrl.trim() || envUrl.trim());
    const anonToUse = (sbAnon.trim() || envAnon.trim());
    if (!urlToUse || !anonToUse) {
      setErr("Enter the squadron server URL and publishable key first.");
      return false;
    }
    await setYtecSupabaseConfig(urlToUse, anonToUse);
    return true;
  };

  const handleDiscordSignIn = async () => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const ok = await ensureConfigured();
      if (!ok) {
        setBusy(false);
        return;
      }
      await signInDiscordYtec();
      await refreshJournalStatus();
      dismiss();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[92] bg-surface-canvas/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface-panel border border-line-strong shadow-[0_24px_64px_rgba(0,0,0,0.85)] font-mono-tabular">
        <div className="px-5 py-3.5 border-b border-hairline bg-surface-elevated flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-ink">
            <ShieldCheck className="w-4 h-4 text-status-complete" />
            <span>Welcome to AI-Relic</span>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-base font-display font-semibold text-ink">
              Fly Solo or Sync with Your Squadron
            </h2>
            <p className="text-xs font-sans text-ink-secondary leading-relaxed">
              AI-Relic works fully offline with your local journals, maps, fleet, mining, and construction planning. Sign in with Discord or Email + Password whenever you want optional squadron sharing, encrypted Comms, and live carrier staging.
            </p>
            <p className="text-caption font-sans text-ink-secondary leading-relaxed">
              {ARCHITECT_CONTACT_HINT}
            </p>
          </div>

          {(alreadyConfigured || hasBundledConfig) && !showCustomServer ? (
            <div className="px-3 py-2 border border-status-complete/40 bg-status-complete/10 flex items-center justify-between gap-2 text-micro">
              <span className="text-status-complete uppercase tracking-wider">
                YKE Technologies Cloud Ready · Zero Setup Required
              </span>
              <button
                type="button"
                onClick={() => setShowCustomServer(true)}
                className="text-ink-secondary hover:text-ink underline cursor-pointer shrink-0"
              >
                Custom server
              </button>
            </div>
          ) : (
            <div className="space-y-2 text-caption">
              <input
                type="text"
                value={sbUrl}
                onChange={(e) => setSbUrl(e.target.value)}
                placeholder="Squadron server URL (https://...)"
                className="w-full bg-surface-canvas border border-hairline px-2.5 py-2 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
              <input
                type="password"
                value={sbAnon}
                onChange={(e) => setSbAnon(e.target.value)}
                placeholder="Squadron publishable key"
                className="w-full bg-surface-canvas border border-hairline px-2.5 py-2 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>
          )}

          {msg && (
            <div className="p-2.5 border border-status-complete/40 bg-status-complete/10 text-caption text-status-complete">
              {msg}
            </div>
          )}

          {err && (
            <div className="p-2.5 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
              {err}
            </div>
          )}

          <div className="space-y-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDiscordSignIn()}
              className="w-full py-2.5 px-4 border border-accent/70 bg-accent/20 hover:bg-accent/30 text-ink text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Cloud className="w-4 h-4 text-accent-hi" />
              <span>
                {busy ? "Opening Discord OAuth..." : "Sign In with Discord"}
              </span>
            </button>

            <div className="flex items-center gap-2.5 text-micro uppercase tracking-[0.16em] text-ink-tertiary">
              <div className="flex-1 h-px bg-hairline" />
              <span>or email &amp; password</span>
              <div className="flex-1 h-px bg-hairline" />
            </div>

            <YtecEmailAuthForm
              disabled={busy}
              beforeSubmit={ensureConfigured}
              onSignedIn={async () => {
                await refreshJournalStatus();
                dismiss();
              }}
              onNotice={(notice) => {
                setErr(null);
                setMsg(notice);
              }}
              onError={(error) => {
                if (error) setMsg(null);
                setErr(error);
              }}
            />

            <button
              type="button"
              onClick={dismiss}
              className="w-full py-2 px-4 border border-hairline bg-surface-canvas hover:border-line-strong text-ink-secondary hover:text-ink text-caption uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>Continue Offline (Local Only)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
