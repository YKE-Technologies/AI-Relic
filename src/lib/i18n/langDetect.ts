/**
 * Plan 113 M113.3 — Lightweight zero-dependency client-side language detector
 * for legacy v1 E2EE Comms messages that lack an encrypted `lang` hint.
 */

export type DetectedLang = "en" | "de" | "fr" | "es" | "pt" | "ru";

const WORD_HINTS: Record<Exclude<DetectedLang, "ru">, readonly string[]> = {
  de: ["ich", "brauche", "noch", "bei", "und", "nicht", "für", "mit", "haben", "wir", "fracht", "sprung", "bitte", "danke"],
  fr: ["je", "nous", "besoin", "pour", "avec", "dans", "merci", "bonjour", "vaisseau", "saut", "cargaison", "est", "les"],
  es: ["necesito", "para", "con", "hola", "gracias", "nave", "carga", "sistema", "estación", "salto", "por", "los", "que"],
  pt: ["preciso", "para", "com", "obrigado", "olá", "nave", "carga", "sistema", "salto", "estação", "você", "não", "mais"],
  en: ["need", "more", "with", "the", "and", "for", "please", "thanks", "hauling", "carrier", "jump", "depot", "system"],
};

export function detectMessageLanguage(text: string): DetectedLang {
  const trimmed = text.trim();
  if (!trimmed) return "en";

  // Cyrillic detection -> Russian
  if (/[А-Яа-яЁё]{3,}/.test(trimmed)) {
    return "ru";
  }

  // Strong diacritic hints
  const lower = trimmed.toLowerCase();
  const scores: Record<Exclude<DetectedLang, "ru">, number> = {
    en: 0,
    de: 0,
    fr: 0,
    es: 0,
    pt: 0,
  };

  if (/[äöüß]/.test(lower)) scores.de += 3;
  if (/[çœæàèùêîô]/.test(lower)) scores.fr += 2;
  if (/[ñ¿¡]/.test(lower)) scores.es += 3;
  if (/[ãõç]/.test(lower)) scores.pt += 3;

  const words = lower.split(/[^a-zà-ÿ]+/).filter(Boolean);
  for (const w of words) {
    (Object.keys(WORD_HINTS) as Array<Exclude<DetectedLang, "ru">>).forEach((lang) => {
      if (WORD_HINTS[lang].includes(w)) {
        scores[lang] += 2;
      }
    });
  }

  let best: Exclude<DetectedLang, "ru"> = "en";
  let bestScore = scores.en;
  for (const lang of ["de", "fr", "es", "pt"] as const) {
    if (scores[lang] > bestScore) {
      best = lang;
      bestScore = scores[lang];
    }
  }
  return best;
}
