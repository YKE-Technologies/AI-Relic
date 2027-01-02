import { useState } from "react";
import { Languages } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import {
  translateDecryptedCommsMessage,
  type CommsTranslationResult,
} from "../../lib/i18n/commsTranslator";
import { useAppStore } from "../../store/appStore";

export interface CommsMessageTranslatorProps {
  messageId: string;
  body: string;
  hintSourceLang?: string | null;
}

/**
 * Plan 113 M113.5 — Inline post-decryption E2EE Comms translation toggle.
 * Displays translated text with `XX -> YY · Show original` footer and never
 * touches Supabase ciphertext.
 */
export function CommsMessageTranslator({
  messageId,
  body,
  hintSourceLang,
}: CommsMessageTranslatorProps) {
  const { locale, t } = useI18n();
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);

  const [result, setResult] = useState<CommsTranslationResult | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [busy, setBusy] = useState(false);

  const targetLang = locale.slice(0, 2);

  const runTranslate = async () => {
    setBusy(true);
    try {
      const res = await translateDecryptedCommsMessage({
        messageId,
        body,
        targetLang,
        hintSourceLang,
        localOnlyMode,
      });
      setResult(res);
      setShowOriginal(false);
    } finally {
      setBusy(false);
    }
  };

  if (!result) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void runTranslate()}
        className="text-micro font-mono-tabular text-ink-tertiary hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
        title="Translate decrypted message locally"
      >
        <Languages className="w-3 h-3" />
        <span>{busy ? "..." : t("comms.translate")}</span>
      </button>
    );
  }

  return (
    <div className="mt-1 space-y-1 border-l-2 border-accent/60 pl-2">
      <div className="text-xs text-ink">
        {showOriginal ? body : result.translatedText}
      </div>
      <div className="flex items-center gap-2 text-micro font-mono-tabular text-ink-tertiary">
        <span>
          {t("comms.translated_from", {
            source: result.sourceLang.toUpperCase(),
            target: result.targetLang.toUpperCase(),
          })}
          {result.fromCache ? " · cached" : ""}
        </span>
        <button
          type="button"
          onClick={() => setShowOriginal((v) => !v)}
          className="text-accent-hi hover:underline cursor-pointer"
        >
          {showOriginal ? t("comms.hide_original") : t("comms.show_original")}
        </button>
      </div>
    </div>
  );
}
