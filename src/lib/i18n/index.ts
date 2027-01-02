import { useEffect, useState } from "react";
import enUs from "../../locales/en_us.json";
import deDe from "../../locales/de_de.json";
import frFr from "../../locales/fr_fr.json";
import esEs from "../../locales/es_es.json";
import ptBr from "../../locales/pt_br.json";
import ruRu from "../../locales/ru_ru.json";

export type TranslationDict = Record<string, string>;
export type TranslationKey = keyof typeof enUs;

export interface LocaleMeta {
  code: string;
  name: string;
  bcp47: string;
  galnetLang: string;
  author: string;
  source: "bundled" | "user_override";
}

const BUNDLED_DICTS: Record<string, TranslationDict> = {
  en_us: enUs,
  de_de: deDe,
  fr_fr: frFr,
  es_es: esEs,
  pt_br: ptBr,
  ru_ru: ruRu,
};

const STORAGE_KEY_LOCALE = "yke-network:i18n:locale:v1";

let activeLocaleCode = "en_us";
let userOverrides: Record<string, TranslationDict> = {};
const listeners = new Set<() => void>();

function initLocaleFromStorage() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem(STORAGE_KEY_LOCALE);
      if (saved && saved.trim()) {
        activeLocaleCode = saved.trim().toLowerCase();
      }
    }
  } catch {
    // Ignore storage access errors in headless test environments
  }
}
initLocaleFromStorage();

function emitChange() {
  for (const fn of listeners) {
    fn();
  }
}

export function listBundledLocales(): LocaleMeta[] {
  return Object.entries(BUNDLED_DICTS).map(([code, dict]) => ({
    code,
    name: dict["_meta.name"] ?? code,
    bcp47: dict["_meta.bcp47"] ?? "en-US",
    galnetLang: dict["_meta.galnetLang"] ?? "en",
    author: dict["_meta.author"] ?? "YKE Technologies",
    source: "bundled",
  }));
}

export function getActiveLocale(): string {
  return activeLocaleCode;
}

export function getActiveBcp47(): string {
  const dict = getMergedDict(activeLocaleCode);
  return dict["_meta.bcp47"] ?? "en-US";
}

export function getActiveGalnetLang(): string {
  const dict = getMergedDict(activeLocaleCode);
  return dict["_meta.galnetLang"] ?? "en";
}

export function setActiveLocale(code: string): void {
  const clean = code.trim().toLowerCase() || "en_us";
  if (clean === activeLocaleCode) return;
  activeLocaleCode = clean;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_LOCALE, clean);
    }
  } catch {
    // Ignore
  }
  emitChange();
}

export function registerUserOverridePack(code: string, dict: TranslationDict): void {
  userOverrides = {
    ...userOverrides,
    [code.trim().toLowerCase()]: dict,
  };
  emitChange();
}

export function getMergedDict(code: string): TranslationDict {
  const norm = code.trim().toLowerCase();
  const base = BUNDLED_DICTS[norm] ?? {};
  const custom = userOverrides[norm] ?? {};
  return {
    ...enUs,
    ...base,
    ...custom,
  };
}

function pseudoExpand(text: string): string {
  const padLen = Math.max(2, Math.ceil(text.length * 0.35));
  return `[${text} ${"~".repeat(padLen)}]`;
}

/**
 * Translates a dot-key with `{var}` interpolation and graceful fallback to `en_us.json`.
 */
export function t(
  key: TranslationKey,
  vars?: Record<string, string | number>,
  localeOverride?: string
): string {
  const code = (localeOverride ?? activeLocaleCode).trim().toLowerCase();
  if (code === "pseudo_xl") {
    const rawEn = (enUs as TranslationDict)[key] ?? key;
    const interpolated = interpolate(rawEn, vars);
    return pseudoExpand(interpolated);
  }
  const dict = getMergedDict(code);
  const template = dict[key] ?? (enUs as TranslationDict)[key] ?? key;
  return interpolate(template, vars);
}

function interpolate(
  template: string,
  vars?: Record<string, string | number>
): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
    if (Object.prototype.hasOwnProperty.call(vars, name)) {
      return String(vars[name]);
    }
    return match;
  });
}

export function formatLocalizedNumber(
  value: number,
  options?: Intl.NumberFormatOptions
): string {
  return new Intl.NumberFormat(getActiveBcp47(), options).format(value);
}

export function formatLocalizedCredits(value: number): string {
  return `${formatLocalizedNumber(Math.round(value))} Cr`;
}

export function formatLocalizedDate(
  iso: string,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(
    getActiveBcp47(),
    options ?? { dateStyle: "medium", timeStyle: "short" }
  ).format(d);
}

export function useI18n() {
  const [locale, setLocaleState] = useState(activeLocaleCode);
  useEffect(() => {
    const listener = () => setLocaleState(activeLocaleCode);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return {
    locale,
    bcp47: getActiveBcp47(),
    galnetLang: getActiveGalnetLang(),
    setLocale: setActiveLocale,
    t: (key: TranslationKey, vars?: Record<string, string | number>) => t(key, vars, locale),
    formatNumber: formatLocalizedNumber,
    formatCredits: formatLocalizedCredits,
    formatDate: formatLocalizedDate,
  };
}
