import { useState } from "react";
import { Cloud, ShieldCheck, WifiOff, X } from "lucide-react";
import { setYtecSupabaseConfig, signInDiscordYtec } from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";
import { YtecEmailAuthForm } from "./YtecEmailAuthForm";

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
  const [sbUrl, setSbUrl] = useState(authStatus?.ytec.supabaseUrl ?? envUrl);
  const [sbAnon, setSbAnon] = useState(envAnon);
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
    if (!sbUrl.trim() || !sbAnon.trim()) {
      setErr("Enter the YTEC Supabase URL and Publishable Anon Key first.");
      return false;
    }
    await setYtecSupabaseConfig(sbUrl.trim(), sbAnon.trim());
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
    <div className="fixed inset-0 z-[92] bg-[#040508]/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#101218] border border-[#32394B] shadow-[0_24px_64px_rgba(0,0,0,0.85)] font-mono-tabular">
        <div className="px-5 py-3.5 border-b border-[#242936] bg-[#141822] flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#EDF2FA]">
            <ShieldCheck className="w-4 h-4 text-[#4FB39A]" />
            <span>YKE Technologies // Squadron Access</span>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-display font-semibold text-[#EEF1F7]">
              Connect to YTEC Global Operations
            </h2>
            <p className="text-xs font-sans text-[#9AA3B5] leading-relaxed">
              Sign in with Discord or Email + Password to sync shared HIP 88323 plans, active depots, live carrier staging, and encrypted squadron Comms. Access is restricted to approved YTEC members.
            </p>
          </div>

          {!alreadyConfigured && (
            <div className="space-y-2 text-[11px]">
              <input
                type="text"
                value={sbUrl}
                onChange={(e) => setSbUrl(e.target.value)}
                placeholder="YTEC Supabase URL (https://...supabase.co)"
                className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-2 text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
              <input
                type="password"
                value={sbAnon}
                onChange={(e) => setSbAnon(e.target.value)}
                placeholder="YTEC Publishable Anon Key"
                className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-2 text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
            </div>
          )}

          {msg && (
            <div className="p-2.5 border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[11px] text-[#4FB39A]">
              {msg}
            </div>
          )}

          {err && (
            <div className="p-2.5 border border-[#D93848]/50 bg-[#D93848]/10 text-[11px] text-[#FFD4D8]">
              {err}
            </div>
          )}

          <div className="space-y-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDiscordSignIn()}
              className="w-full py-2.5 px-4 border border-[#3B9EFF]/70 bg-[#3B9EFF]/20 hover:bg-[#3B9EFF]/30 text-[#EDF2FA] text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Cloud className="w-4 h-4 text-[#6CC6FF]" />
              <span>
                {busy ? "Opening Discord OAuth..." : "Sign In with Discord"}
              </span>
            </button>

            <div className="flex items-center gap-2.5 text-[10px] uppercase tracking-[0.16em] text-[#5A6275]">
              <div className="flex-1 h-px bg-[#242936]" />
              <span>or email &amp; password</span>
              <div className="flex-1 h-px bg-[#242936]" />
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
              className="w-full py-2 px-4 border border-[#242936] bg-[#090A0D] hover:border-[#32394B] text-[#8B93A7] hover:text-[#EDF2FA] text-[11px] uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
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
