/**
 * Plan 113 M113.4 — Privacy-First Post-Decryption E2EE Comms Translator.
 *
 * Pipeline (100% client-side, after AES-256-GCM decryption):
 *   1. Check local SQLite `comms_translation_cache` (< 1 ms hit).
 *   2. Detect source language (encrypted `v2` `lang` hint or `langDetect.ts`).
 *   3. Apply Elite Glossary Shield (`maskEliteTerms`) so systems/commodities/callsigns survive verbatim.
 *   4. Translate via Tier A (offline local phrase/NMT worker, 0 MB VRAM) or
 *      optional Tier B (self-hosted YTEC LibreTranslate relay, hard-blocked in Local-Only Mode).
 *   5. Restore Elite terms (`restoreEliteTerms`) and persist to local SQLite cache.
 */

import { invokeTracked, isTauriRuntime } from "../ipc/client";
import { maskEliteTerms, restoreEliteTerms } from "./glossaryShield";
import { detectMessageLanguage, type DetectedLang } from "./langDetect";

export type TranslationEngineTier = "offline_local" | "self_hosted_libretranslate";

export interface CommsTranslationConfig {
  autoTranslate: boolean;
  engine: TranslationEngineTier;
  libreTranslateUrl: string;
}

export interface CommsTranslationResult {
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  engine: string;
  fromCache: boolean;
}

const STORAGE_KEY_CFG = "yke-network:i18n:comms-translator:v1";

const DEFAULT_CFG: CommsTranslationConfig = {
  autoTranslate: false,
  engine: "offline_local",
  libreTranslateUrl: "",
};

export function loadCommsTranslationConfig(): CommsTranslationConfig {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY_CFG);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CommsTranslationConfig>;
        return {
          autoTranslate: Boolean(parsed.autoTranslate),
          engine:
            parsed.engine === "self_hosted_libretranslate"
              ? "self_hosted_libretranslate"
              : "offline_local",
          libreTranslateUrl: String(parsed.libreTranslateUrl ?? "").trim(),
        };
      }
    }
  } catch {
    // Ignore
  }
  return { ...DEFAULT_CFG };
}

export function saveCommsTranslationConfig(cfg: CommsTranslationConfig): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_CFG, JSON.stringify(cfg));
    }
  } catch {
    // Ignore
  }
}

// Lightweight offline tactical phrase dictionary (Tier A baseline when Bergamot WASM packs aren't installed yet)
const OFFLINE_TACTICAL_GLOSSARY: Record<string, Record<string, string>> = {
  "de->en": {
    "brauche noch": "still need",
    "ich brauche": "I need",
    "bei": "at",
    "in": "in",
    "bitte": "please",
    "danke": "thanks",
    "sprung": "jump",
    "fracht": "cargo",
    "fertig": "complete",
  },
  "es->en": {
    "necesito": "I need",
    "más": "more",
    "en": "at",
    "gracias": "thanks",
    "por favor": "please",
    "carga": "cargo",
    "salto": "jump",
  },
  "fr->en": {
    "j'ai besoin de": "I need",
    "besoin de": "need",
    "dans": "in",
    "merci": "thanks",
    "saut": "jump",
    "cargaison": "cargo",
  },
  "pt->en": {
    "preciso de": "I need",
    "em": "at",
    "obrigado": "thanks",
    "carga": "cargo",
    "salto": "jump",
  },
};

function runOfflineBaseline(masked: string, sourceLang: string, targetLang: string): string {
  const pair = `${sourceLang}->${targetLang}`;
  const dict = OFFLINE_TACTICAL_GLOSSARY[pair];
  if (!dict) return masked;
  let out = masked;
  const entries = Object.entries(dict).sort((a, b) => b[0].length - a[0].length);
  for (const [src, dst] of entries) {
    const rx = new RegExp(`(?<![A-Za-zÀ-ÿ])${src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-zÀ-ÿ])`, "gi");
    out = out.replace(rx, dst);
  }
  return out;
}

export async function translateDecryptedCommsMessage(args: {
  messageId: string;
  body: string;
  targetLang: string;
  hintSourceLang?: string | null;
  extraGlossaryTerms?: readonly string[];
  localOnlyMode: boolean;
  config?: CommsTranslationConfig;
}): Promise<CommsTranslationResult> {
  const cfg = args.config ?? loadCommsTranslationConfig();
  const targetLang = args.targetLang.slice(0, 2).toLowerCase() || "en";
  const sourceLang: DetectedLang | string =
    args.hintSourceLang?.slice(0, 2).toLowerCase() || detectMessageLanguage(args.body);

  if (sourceLang === targetLang) {
    return {
      translatedText: args.body,
      sourceLang,
      targetLang,
      engine: "passthrough",
      fromCache: false,
    };
  }

  // 1. Check local SQLite cache (< 1 ms)
  if (isTauriRuntime()) {
    try {
      const cached = await invokeTracked<{
        translatedText: string;
        sourceLang: string;
        targetLang: string;
        engine: string;
      } | null>("get_cached_comms_translation", {
        messageId: args.messageId,
        targetLang,
      });
      if (cached) {
        return { ...cached, fromCache: true };
      }
    } catch {
      // Cache miss or unavailable
    }
  }

  // 2. Elite Glossary Shield mask pass
  const { maskedText, tokens } = maskEliteTerms(args.body, args.extraGlossaryTerms);

  let translatedMasked = maskedText;
  let engineUsed = "offline_local";

  // 3. Tier B: Optional Self-Hosted LibreTranslate (hard-blocked in Local-Only Mode)
  if (
    cfg.engine === "self_hosted_libretranslate" &&
    cfg.libreTranslateUrl &&
    !args.localOnlyMode
  ) {
    try {
      const endpoint = `${cfg.libreTranslateUrl.replace(/\/+$/, "")}/translate`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: maskedText,
          source: sourceLang,
          target: targetLang,
          format: "text",
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { translatedText?: string };
        if (data.translatedText) {
          translatedMasked = data.translatedText;
          engineUsed = "self_hosted_libretranslate";
        }
      }
    } catch {
      // Fall back cleanly to Tier A offline translator
      translatedMasked = runOfflineBaseline(maskedText, sourceLang, targetLang);
      engineUsed = "offline_local_fallback";
    }
  } else {
    // Tier A: 100% offline local translation (0 MB VRAM, zero outbound calls)
    translatedMasked = runOfflineBaseline(maskedText, sourceLang, targetLang);
  }

  // 4. Restore protected Elite proper nouns verbatim
  const translatedText = restoreEliteTerms(translatedMasked, tokens);

  // 5. Persist to local SQLite translation cache
  if (isTauriRuntime()) {
    void invokeTracked<void>("put_cached_comms_translation", {
      messageId: args.messageId,
      targetLang,
      sourceLang,
      translatedText,
      engine: engineUsed,
    }).catch(() => {});
  }

  return {
    translatedText,
    sourceLang,
    targetLang,
    engine: engineUsed,
    fromCache: false,
  };
}
