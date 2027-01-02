import { describe, expect, it } from "vitest";
import enUs from "../../../locales/en_us.json";
import deDe from "../../../locales/de_de.json";
import frFr from "../../../locales/fr_fr.json";
import esEs from "../../../locales/es_es.json";
import ptBr from "../../../locales/pt_br.json";
import ruRu from "../../../locales/ru_ru.json";
import {
  registerUserOverridePack,
  setActiveLocale,
  t,
  type TranslationKey,
} from "../index";
import { maskEliteTerms, restoreEliteTerms } from "../glossaryShield";
import { detectMessageLanguage } from "../langDetect";
import { translateDecryptedCommsMessage } from "../commsTranslator";

const BUNDLED = {
  de_de: deDe,
  fr_fr: frFr,
  es_es: esEs,
  pt_br: ptBr,
  ru_ru: ruRu,
} as Record<string, Record<string, string>>;

function extractPlaceholders(str: string): string[] {
  return Array.from(str.matchAll(/\{([a-zA-Z0-9_]+)\}/g))
    .map((m) => m[1])
    .sort();
}

describe("Plan 113 — Minecraft-Style Localization & E2EE Social Cross-Translation", () => {
  it("enforces placeholder parity across all 6 bundled JSON locale packs", () => {
    const enEntries = Object.entries(enUs).filter(([k]) => !k.startsWith("_meta."));
    for (const [code, dict] of Object.entries(BUNDLED)) {
      for (const [key, enVal] of enEntries) {
        expect(dict[key], `${code} missing key '${key}'`).toBeTruthy();
        expect(extractPlaceholders(dict[key]), `${code} placeholder mismatch on '${key}'`).toEqual(
          extractPlaceholders(enVal)
        );
      }
    }
  });

  it("supports interpolation, user override packs, graceful en_us fallback, and pseudo_xl expansion", () => {
    setActiveLocale("de_de");
    expect(t("hauling.trips_remaining", { count: 4, capacity: 720 })).toBe("~4 Flüge bei 720 t");

    registerUserOverridePack("custom_test", {
      "_meta.name": "Custom",
      "nav.hauling": "Custom Bulk Freight",
    });
    setActiveLocale("custom_test");
    expect(t("nav.hauling")).toBe("Custom Bulk Freight");
    // Missing key falls back cleanly to en_us
    expect(t("nav.dashboard")).toBe("Dashboard");

    // Pseudo-locale expands by ~35% for layout overflow audits
    const pseudo = t("nav.hauling" as TranslationKey, undefined, "pseudo_xl");
    expect(pseudo.length).toBeGreaterThan("Hauling".length + 3);
    setActiveLocale("en_us");
  });

  it("preserves Elite proper nouns verbatim through the Elite Glossary Shield", () => {
    const original =
      "Brauche noch 720t CMM Composite bei Evangelisti Reach in HIP 88323 für [Q2B-88Z] und CMDR Dylan Duval (FSD/SCO).";
    const { maskedText, tokens } = maskEliteTerms(original);
    expect(maskedText).not.toContain("CMM Composite");
    expect(maskedText).not.toContain("Evangelisti Reach");
    expect(maskedText).not.toContain("HIP 88323");
    expect(maskedText).not.toContain("[Q2B-88Z]");
    expect(tokens.length).toBeGreaterThanOrEqual(5);

    const restored = restoreEliteTerms(maskedText, tokens);
    expect(restored).toBe(original);
  });

  it("detects foreign languages and translates offline in Local-Only Mode without mangling Elite terms", async () => {
    expect(detectMessageLanguage("Brauche noch 720t Fracht bei HIP 88323, danke!")).toBe("de");
    expect(detectMessageLanguage("Нужно 720т груза в системе HIP 88323")).toBe("ru");

    const res = await translateDecryptedCommsMessage({
      messageId: "test-msg-1",
      body: "Brauche noch 720t CMM Composite bei Evangelisti Reach in HIP 88323, danke!",
      targetLang: "en",
      localOnlyMode: true,
    });
    expect(res.sourceLang).toBe("de");
    expect(res.engine).toBe("offline_local");
    expect(res.translatedText).toContain("CMM Composite");
    expect(res.translatedText).toContain("Evangelisti Reach");
    expect(res.translatedText).toContain("HIP 88323");
    expect(res.translatedText.toLowerCase()).toContain("still need");
    expect(res.translatedText.toLowerCase()).toContain("thanks");
  });
});
