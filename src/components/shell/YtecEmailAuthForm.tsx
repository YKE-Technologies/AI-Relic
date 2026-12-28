import { useState, type FormEvent } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Mail, UserPlus } from "lucide-react";
import {
  resetPasswordYtec,
  signInEmailYtec,
  signUpEmailYtec,
} from "../../lib/ipc";

type AuthMode = "signin" | "signup" | "reset";

export const ARCHITECT_CONTACT_HINT =
  "A YTEC Architect is a squadron admin who approves new members. Send your Approval ID to a YTEC Architect through your squadron's Discord.";

interface YtecEmailAuthFormProps {
  disabled?: boolean;
  /** Optional hook run before auth (e.g. saving server URL + key in WelcomeSignInModal). */
  beforeSubmit?: () => Promise<boolean>;
  onSignedIn: (message: string) => Promise<void> | void;
  onNotice: (message: string) => void;
  onError: (message: string | null) => void;
  compact?: boolean;
  initialMode?: AuthMode;
  initialPendingUserId?: string | null;
}

export function YtecEmailAuthForm({
  disabled = false,
  beforeSubmit,
  onSignedIn,
  onNotice,
  onError,
  compact = false,
  initialMode = "signin",
  initialPendingUserId = null,
}: YtecEmailAuthFormProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [cmdrName, setCmdrName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(initialPendingUserId);
  const [copiedUid, setCopiedUid] = useState(false);
  const [busy, setBusy] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    onError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (disabled || busy) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      onError("Enter a valid email address.");
      return;
    }

    if (mode === "signin" && !password) {
      onError("Enter your password.");
      return;
    }

    if (mode === "signup") {
      if (password.length < 6) {
        onError("Password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        onError("Passwords do not match.");
        return;
      }
    }

    setBusy(true);
    onError(null);
    try {
      if (beforeSubmit) {
        const ok = await beforeSubmit();
        if (!ok) {
          setBusy(false);
          return;
        }
      }

      if (mode === "signin") {
        await signInEmailYtec(cleanEmail, password);
        setPassword("");
        await onSignedIn("Signed in as an approved YTEC member.");
      } else if (mode === "signup") {
        const res = await signUpEmailYtec(cleanEmail, password, cmdrName);
        setPassword("");
        setConfirmPassword("");
        if (res.status === "signed_in") {
          setPendingUserId(null);
          await onSignedIn(res.message);
        } else {
          setPendingUserId(res.userId);
          onNotice(res.message);
          setMode("signin");
        }
      } else {
        const msg = await resetPasswordYtec(cleanEmail);
        onNotice(msg);
        setMode("signin");
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const inputCls = compact
    ? "w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
    : "w-full bg-surface-canvas border border-hairline px-2.5 py-2 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent";

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5 font-mono-tabular">
      <div className="flex items-center gap-1 border-b border-hairline pb-1.5 text-micro uppercase tracking-wider">
        {(
          [
            { id: "signin", label: "Sign In" },
            { id: "signup", label: "Create Account" },
            { id: "reset", label: "Forgot Password" },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              disabled={busy}
              onClick={() => switchMode(tab.id)}
              className={`px-2 py-1 transition-colors cursor-pointer ${
                active
                  ? "bg-surface-elevated text-accent-hi border border-accent/50"
                  : "text-ink-secondary hover:text-ink border border-transparent"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className={compact ? "grid grid-cols-1 md:grid-cols-2 gap-2" : "space-y-2"}>
        <input
          type="email"
          autoComplete="email"
          value={email}
          disabled={disabled || busy}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className={inputCls}
        />

        {mode === "signup" && (
          <input
            type="text"
            autoComplete="username"
            value={cmdrName}
            disabled={disabled || busy}
            onChange={(e) => setCmdrName(e.target.value)}
            placeholder="CMDR Name (optional)"
            className={inputCls}
          />
        )}

        {mode !== "reset" && (
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              disabled={disabled || busy}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === "signup" ? "Password (min 6 characters)" : "Password"
              }
              className={`${inputCls} pr-8`}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              title={showPassword ? "Hide password" : "Show password"}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-tertiary hover:text-ink cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        )}

        {mode === "signup" && (
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            disabled={disabled || busy}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm password"
            className={inputCls}
          />
        )}
        {mode === "reset" && (
          <div className="md:col-span-2 text-micro font-sans text-ink-secondary bg-surface-canvas border border-hairline px-2.5 py-2 leading-relaxed">
            <strong className="text-ink">Desktop recovery:</strong> If Discord is linked, sign in with Discord and set a new password directly in{" "}
            <span className="text-accent-hi">Account Menu &gt; Profile &gt; Account &amp; Security</span>. For email-only accounts, send a reset email below or ask a YTEC Architect to reset your password.{" "}
            {ARCHITECT_CONTACT_HINT}
          </div>
        )}

        {pendingUserId && mode === "signin" && (
          <div className="md:col-span-2 space-y-1.5 bg-surface-canvas border border-status-complete/40 px-2.5 py-1.5 text-micro">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-secondary truncate">
                Approval ID:{" "}
                <span className="text-status-complete font-semibold">{pendingUserId}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(pendingUserId);
                  setCopiedUid(true);
                  window.setTimeout(() => setCopiedUid(false), 1800);
                }}
                className="px-2 py-0.5 border border-line-strong bg-surface-elevated text-ink hover:border-status-complete inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedUid ? (
                  <>
                    <Check className="w-3 h-3 text-status-complete" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy ID</span>
                  </>
                )}
              </button>
            </div>
            <p className="font-sans text-ink-secondary leading-relaxed">
              {ARCHITECT_CONTACT_HINT}
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <button
          type="submit"
          disabled={disabled || busy}
          className="flex-1 py-2 px-3 border border-line-strong bg-surface-elevated hover:border-accent/70 hover:text-ink text-ink text-caption uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
        >
          {mode === "signin" && <Mail className="w-3.5 h-3.5 text-accent-hi" />}
          {mode === "signup" && <UserPlus className="w-3.5 h-3.5 text-status-complete" />}
          {mode === "reset" && <KeyRound className="w-3.5 h-3.5 text-status-active" />}
          <span>
            {busy
              ? mode === "signin"
                ? "Signing In..."
                : mode === "signup"
                  ? "Creating Account..."
                  : "Sending Reset Email..."
              : mode === "signin"
                ? "Sign In with Email"
                : mode === "signup"
                  ? "Create Account"
                  : "Send Password Reset Email"}
          </span>
        </button>
      </div>
    </form>
  );
}
