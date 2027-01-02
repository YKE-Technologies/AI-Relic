import { useCallback, useEffect, useState } from "react";
import { FolderOpen, Globe, Languages, RefreshCw, ShieldCheck } from "lucide-react";
import { invokeTracked, isTauriRuntime } from "../../lib/ipc/client";
import {
  listBundledLocales,
  registerUserOverridePack,
  useI18n,
  type LocaleMeta,
  type TranslationDict,
} from "../../lib/i18n";
import {
  loadCommsTranslationConfig,
  saveCommsTranslationConfig,
  type CommsTranslationConfig,
} from "../../lib/i18n/commsTranslator";
import { maskEliteTerms } from "../../lib/i18n/glossaryShield";
import { useAppStore } from "../../store/appStore";

interface UserLanguagePackInfo {
  code: string;
  name: string;
  bcp47: string;
  galnetLang: string;
  author: string;
  filePath: string;
  keyCount: number;
}

export function LanguageAndTranslationPanel() {
  const { locale, setLocale, t } = useI18n();
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);

  const [userPacks, setUserPacks] = useState<UserLanguagePackInfo[]>([]);
  const [cfg, setCfg] = useState<CommsTranslationConfig>(() => loadCommsTranslationConfig());
  const [notice, setNotice] = useState<string | null>(null);

  const refreshPacks = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const packs = await invokeTracked<UserLanguagePackInfo[]>("list_language_packs");
      setUserPacks(packs);
    } catch {
      // Ignore in non-Tauri runtime
    }
  }, []);

  useEffect(() => {
    void refreshPacks();
  }, [refreshPacks]);

  const allLocales: LocaleMeta[] = [
    ...listBundledLocales(),
    ...userPacks
      .filter((up) => !listBundledLocales().some((b) => b.code === up.code))
      .map((up) => ({
        code: up.code,
        name: `${up.name} (Custom)`,
        bcp47: up.bcp47,
        galnetLang: up.galnetLang,
        author: up.author,
        source: "user_override" as const,
      })),
  ];

  const handleLocaleChange = async (nextCode: string) => {
    const custom = userPacks.find((p) => p.code === nextCode);
    if (custom && isTauriRuntime()) {
      try {
        const dict = await invokeTracked<TranslationDict>("load_language_pack", {
          code: nextCode,
        });
        registerUserOverridePack(nextCode, dict);
      } catch (e) {
        setNotice(e instanceof Error ? e.message : String(e));
      }
    }
    setLocale(nextCode);
    setNotice(`Active UI locale switched to '${nextCode}'.`);
  };

  const updateCfg = (patch: Partial<CommsTranslationConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveCommsTranslationConfig(next);
  };

  const sampleShield = maskEliteTerms(
    "Need 720t CMM Composite at Evangelisti Reach in HIP 88323 [Q2B-88Z]."
  );

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <Globe className="w-4 h-4 text-accent-hi" />
          <span>{t("settings.lang.title")}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={async () => {
              if (!isTauriRuntime()) return;
              const dir = await invokeTracked<string>("open_language_packs_folder");
              setNotice(`Opened ${dir}`);
            }}
            className="px-2 py-1 border border-hairline bg-surface-canvas text-caption text-ink hover:border-accent/60 inline-flex items-center gap-1 cursor-pointer"
          >
            <FolderOpen className="w-3 h-3" />
            <span>{t("settings.lang.open_folder")}</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshPacks()}
            title="Rescan %APPDATA%\\YTEC\\YKE-Network\\lang\\*.json"
            className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-caption">
        <div className="space-y-1">
          <label className="text-micro uppercase text-ink-secondary block">
            Interface Language Pack (en_us.json / Custom Overrides)
          </label>
          <select
            value={locale}
            onChange={(e) => void handleLocaleChange(e.target.value)}
            className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
          >
            {allLocales.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name} ({l.code}.json)
              </option>
            ))}
          </select>
          <p className="text-micro text-ink-tertiary">
            Drop custom Minecraft-style JSON packs into{" "}
            <code className="text-ink">%APPDATA%\YTEC\YKE-Network\lang\</code> to hot-override
            any label without rebuilding.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-micro uppercase text-ink-secondary">
            <Languages className="w-3.5 h-3.5 text-accent-hi" />
            <span>Post-Decryption E2EE Comms Translation</span>
          </div>
          <label className="flex items-center gap-2 text-caption text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.autoTranslate}
              onChange={(e) => updateCfg({ autoTranslate: e.target.checked })}
              className="accent-accent"
            />
            <span>{t("settings.lang.auto_translate")}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={cfg.engine}
              onChange={(e) =>
                updateCfg({
                  engine: e.target.value as CommsTranslationConfig["engine"],
                })
              }
              className="px-2 py-1 bg-surface-canvas border border-hairline text-caption text-ink"
            >
              <option value="offline_local">Tier A · Offline Local (0 MB VRAM)</option>
              <option value="self_hosted_libretranslate" disabled={localOnlyMode}>
                Tier B · Self-Hosted LibreTranslate {localOnlyMode ? "(Blocked in Local-Only)" : ""}
              </option>
            </select>
            {cfg.engine === "self_hosted_libretranslate" && !localOnlyMode && (
              <input
                type="url"
                value={cfg.libreTranslateUrl}
                onChange={(e) => updateCfg({ libreTranslateUrl: e.target.value })}
                placeholder="https://translate.yke.internal"
                className="flex-1 min-w-[180px] px-2 py-1 bg-surface-canvas border border-hairline text-caption text-ink"
              />
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-hairline/70 pt-2 flex flex-wrap items-center justify-between gap-2 text-micro text-ink-tertiary">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-status-complete shrink-0" />
          <span>
            Elite Glossary Shield active ({sampleShield.tokens.length} protected tokens on sample
            dispatch; ciphertext on Supabase stays 100% E2EE).
          </span>
        </span>
        {notice && <span className="text-status-complete">{notice}</span>}
      </div>
    </section>
  );
}
