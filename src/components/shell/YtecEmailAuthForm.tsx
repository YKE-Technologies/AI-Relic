import { useState, type FormEvent } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Mail, ShieldCheck, UserPlus } from "lucide-react";
import {
  completePasswordResetYtec,
  resetPasswordYtec,
  signInEmailYtec,
  signUpEmailYtec,
  verifyEmailSignupYtec,
} from "../../lib/ipc";

type AuthMode = "signin" | "signup" | "reset";

export const ARCHITECT_CONTACT_HINT =
  "New accounts are queued automatically in-app for a YTEC Architect to approve (or ping one on Discord).";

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
  const [verificationToken, setVerificationToken] = useState("");
  const [resetStep, setResetStep] = useState<"request" | "verify">("request");
  const [awaitingEmailCode, setAwaitingEmailCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(initialPendingUserId);
  const [copiedUid, setCopiedUid] = useState(false);
  const [busy, setBusy] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setAwaitingEmailCode(false);
    if (next !== "reset") {
      setResetStep("request");
    }
    setVerificationToken("");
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

    if (mode === "signup" && !awaitingEmailCode) {
      if (password.length < 6) {
        onError("Password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        onError("Passwords do not match.");
        return;
      }
    }

    if (mode === "signup" && awaitingEmailCode) {
      if (!verificationToken.trim()) {
        onError("Enter the verification code or paste the confirmation link from your email.");
        return;
      }
    }

    if (mode === "reset" && resetStep === "verify") {
      if (!verificationToken.trim()) {
        onError("Enter the verification code or paste the reset link from your email.");
        return;
      }
      if (password.length < 6) {
        onError("New password must be at least 6 characters.");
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
      } else if (mode === "signup" && !awaitingEmailCode) {
        const res = await signUpEmailYtec(cleanEmail, password, cmdrName);
        setPassword("");
        setConfirmPassword("");
        if (res.status === "signed_in") {
          setPendingUserId(null);
          await onSignedIn(res.message);
        } else if (res.status === "confirm_email") {
          setPendingUserId(res.userId);
          setAwaitingEmailCode(true);
          onNotice(res.message);
        } else {
          setPendingUserId(res.userId);
          onNotice(res.message);
          setMode("signin");
        }
      } else if (mode === "signup" && awaitingEmailCode) {
        const res = await verifyEmailSignupYtec(cleanEmail, verificationToken.trim());
        setVerificationToken("");
        setAwaitingEmailCode(false);
        if (res.status === "signed_in") {
          setPendingUserId(null);
          await onSignedIn(res.message);
        } else {
          if (res.userId) setPendingUserId(res.userId);
          onNotice(res.message);
          setMode("signin");
        }
      } else if (mode === "reset" && resetStep === "request") {
        const msg = await resetPasswordYtec(cleanEmail);
        onNotice(msg);
        setResetStep("verify");
      } else {
        const msg = await completePasswordResetYtec(
          cleanEmail,
          verificationToken.trim(),
          password
        );
        setVerificationToken("");
        setPassword("");
        setConfirmPassword("");
        setResetStep("request");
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

  const showPasswordFields =
    mode === "signin" ||
    (mode === "signup" && !awaitingEmailCode) ||
    (mode === "reset" && resetStep === "verify");

  const showConfirmPasswordField =
    (mode === "signup" && !awaitingEmailCode) ||
    (mode === "reset" && resetStep === "verify");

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

        {mode === "signup" && !awaitingEmailCode && (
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

        {((mode === "signup" && awaitingEmailCode) ||
          (mode === "reset" && resetStep === "verify")) && (
          <input
            type="text"
            autoComplete="one-time-code"
            value={verificationToken}
            disabled={disabled || busy}
            onChange={(e) => setVerificationToken(e.target.value)}
            placeholder="6-digit code or copied email link"
            className={`${inputCls} md:col-span-2`}
          />
        )}

        {showPasswordFields && (
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              disabled={disabled || busy}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === "reset"
                  ? "New password (min 6 characters)"
                  : mode === "signup"
                    ? "Password (min 6 characters)"
                    : "Password"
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

        {showConfirmPasswordField && (
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            disabled={disabled || busy}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={mode === "reset" ? "Confirm new password" : "Confirm password"}
            className={inputCls}
          />
        )}

        {mode === "signup" && awaitingEmailCode && (
          <div className="md:col-span-2 text-micro font-sans text-ink-secondary bg-surface-canvas border border-accent/40 px-2.5 py-2 leading-relaxed">
            <strong className="text-ink">In-app verification:</strong> Enter the 6-digit code from your email, or right-click the confirmation button in your email, choose <span className="text-accent-hi">Copy Link</span>, and paste it above. Avoid clicking the link in a browser.
          </div>
        )}

        {mode === "reset" && (
          <div className="md:col-span-2 text-micro font-sans text-ink-secondary bg-surface-canvas border border-hairline px-2.5 py-2 leading-relaxed space-y-1">
            <div>
              {resetStep === "request" ? (
                <>
                  Send a recovery email, then enter the code or paste the copied reset link right here. Discord-linked accounts can also change passwords in{" "}
                  <span className="text-accent-hi">Profile &gt; Account &amp; Security</span> (or ask a YTEC Architect on Discord).
                </>
              ) : (
                <>
                  Enter the 6-digit code from your email, or right-click the reset button, choose <span className="text-accent-hi">Copy Link</span>, and paste it above.
                </>
              )}
            </div>
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setResetStep((s) => (s === "request" ? "verify" : "request"));
                  onError(null);
                }}
                className="text-accent-hi hover:underline font-mono-tabular uppercase tracking-wider cursor-pointer"
              >
                {resetStep === "request"
                  ? "Already have a code or reset link?"
                  : "Back to send recovery email"}
              </button>
            </div>
          </div>
        )}

        {pendingUserId && (mode === "signin" || awaitingEmailCode) && (
          <div className="md:col-span-2 space-y-1.5 bg-surface-canvas border border-status-complete/40 px-2.5 py-2 text-micro">
            <div className="text-status-complete font-semibold uppercase tracking-wider">
              Request Queued for YTEC Architect Approval
            </div>
            <p className="font-sans text-ink-secondary leading-relaxed">
              {ARCHITECT_CONTACT_HINT}
            </p>
            <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-hairline/60">
              <span className="text-ink-tertiary truncate">
                Approval ID:{" "}
                <span className="text-ink-secondary">{pendingUserId}</span>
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
          {mode === "signup" && !awaitingEmailCode && (
            <UserPlus className="w-3.5 h-3.5 text-status-complete" />
          )}
          {mode === "signup" && awaitingEmailCode && (
            <ShieldCheck className="w-3.5 h-3.5 text-status-complete" />
          )}
          {mode === "reset" && <KeyRound className="w-3.5 h-3.5 text-status-active" />}
          <span>
            {busy
              ? mode === "signin"
                ? "Signing In..."
                : mode === "signup"
                  ? awaitingEmailCode
                    ? "Verifying..."
                    : "Creating Account..."
                  : resetStep === "request"
                    ? "Sending Recovery Email..."
                    : "Updating Password..."
              : mode === "signin"
                ? "Sign In with Email"
                : mode === "signup"
                  ? awaitingEmailCode
                    ? "Verify Email Code"
                    : "Create Account"
                  : resetStep === "request"
                    ? "Send Recovery Email"
                    : "Update Password"}
          </span>
        </button>
      </div>
    </form>
  );
}
