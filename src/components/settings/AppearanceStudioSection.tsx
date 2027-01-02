import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FolderOpen,
  Palette,
  RefreshCw,
  RotateCcw,
  Upload,
} from "lucide-react";
import {
  BUILTIN_APPEARANCE_PRESETS,
  DEFAULT_APPEARANCE_CONFIG,
  loadCachedAppearanceConfig,
  sanitizeAppearanceConfig,
  saveCachedAppearanceConfig,
  type AppearanceConfig,
  type ChassisBaseId,
  type GradientStyleId,
} from "../../lib/appearance/appearanceConfig";
import {
  applyAppearanceTokens,
  solveAppearanceTokens,
} from "../../lib/appearance/colorEngine";
import {
  listCustomThemes,
  loadAppearanceConfig,
  openAppearanceFolder,
  saveAppearanceConfig,
  type CustomThemeEntry,
} from "../../lib/ipc";
import { Badge, Button, Panel } from "../ui";

const CHASSIS_CARDS: readonly {
  id: ChassisBaseId;
  label: string;
  desc: string;
}[] = [
  {
    id: "comfort-charcoal",
    label: "Comfort Charcoal",
    desc: "Balanced Discord / VS Code luminance (recommended default)",
  },
  {
    id: "deep-cockpit",
    label: "Deep Cockpit",
    desc: "Darker low-glare flight deck for dim rooms",
  },
  {
    id: "midnight-obsidian",
    label: "Midnight Obsidian",
    desc: "Legacy near-black OLED containment void",
  },
  {
    id: "high-clarity-slate",
    label: "High-Clarity Slate",
    desc: "Brighter neutral studio base for daylight rooms",
  },
];

const GRADIENT_OPTIONS: readonly { id: GradientStyleId; label: string }[] = [
  { id: "none", label: "None (Flat)" },
  { id: "top-bloom", label: "Top Bloom" },
  { id: "horizon-sweep", label: "Horizon Sweep" },
  { id: "panel-sheen", label: "Panel Sheen" },
  { id: "thermal-edge", label: "Thermal Edge" },
];

const QUICK_ACCENTS = [
  { hex: "#3B9EFF", label: "Fusion Blue" },
  { hex: "#E8A038", label: "Elite Amber" },
  { hex: "#4FB39A", label: "Emerald" },
  { hex: "#D93848", label: "Crimson" },
  { hex: "#9D7BFF", label: "Void Violet" },
];

/**
 * Plan 91 M91.4 — Monochrome Base + Additive Chromatic Studio (`appearance.json`).
 */
export function AppearanceStudioSection() {
  const [cfg, setCfg] = useState<AppearanceConfig>(
    () => loadCachedAppearanceConfig() ?? DEFAULT_APPEARANCE_CONFIG
  );
  const [customThemes, setCustomThemes] = useState<CustomThemeEntry[]>([]);
  const [configPath, setConfigPath] = useState<string>("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const solved = useMemo(() => solveAppearanceTokens(cfg), [cfg]);

  const reloadFromDisk = useCallback(async () => {
    try {
      const [loaded, themes] = await Promise.all([
        loadAppearanceConfig(),
        listCustomThemes(),
      ]);
      setCustomThemes(themes);
      if (loaded) {
        setConfigPath(loaded.path);
        setParseError(loaded.parseError);
        if (loaded.rawJson) {
          const parsed = sanitizeAppearanceConfig(JSON.parse(loaded.rawJson));
          setCfg(parsed);
          saveCachedAppearanceConfig(parsed);
          applyAppearanceTokens(parsed);
        }
      }
    } catch {
      // keep cached config
    }
  }, []);

  useEffect(() => {
    void reloadFromDisk();
  }, [reloadFromDisk]);

  const commit = useCallback((next: AppearanceConfig, flash?: string) => {
    const clean = sanitizeAppearanceConfig(next);
    setCfg(clean);
    saveCachedAppearanceConfig(clean);
    applyAppearanceTokens(clean);
    setParseError(null);
    if (flash) setNotice(flash);
    void saveAppearanceConfig(JSON.stringify(clean, null, 2)).catch(() => {});
  }, []);

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(cfg, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = cfg.profileName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    a.href = url;
    a.download = `${slug || "ytec-theme"}.relic-theme.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Exported shareable .relic-theme.json file.");
  };

  const handleImport = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = sanitizeAppearanceConfig(JSON.parse(text));
      commit(parsed, `Imported theme "${parsed.profileName}" (APCA-verified).`);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `Import failed: ${err.message}`
          : "Invalid theme JSON file."
      );
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  };

  return (
    <Panel
      title="Ergonomic Monochrome & Additive Color Engine"
      eyebrow="Universal appearance.json · APCA-W3 Verified"
      icon={<Palette className="w-4 h-4" />}
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void reloadFromDisk()}
            title="Reload appearance.json from disk"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void openAppearanceFolder()}
            title="Open %APPDATA% appearance & themes folder"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Config Folder</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              commit(DEFAULT_APPEARANCE_CONFIG, "Reset to YTEC Comfort Monochrome default.")
            }
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {parseError && (
          <div className="px-3 py-2 border border-status-critical/55 bg-status-critical/12 text-caption text-status-warning">
            External <code>appearance.json</code> could not be parsed ({parseError}). Your file was left untouched; fix it and click Reload.
          </div>
        )}
        {notice && (
          <div className="px-3 py-2 border border-status-complete/50 bg-status-complete/10 text-caption text-status-complete">
            {notice}
          </div>
        )}

        {/* Live Chair-Distance Readability Preview + APCA Telemetry */}
        <div
          className="border border-hairline p-4 space-y-3"
          style={{
            backgroundColor: solved.surfaces.canvas,
            backgroundImage: solved.cssVars["--relic-canvas-grad"],
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-micro font-mono-tabular text-ink-tertiary">
              LIVE APCA-W3 READABILITY PREVIEW · {cfg.profileName}
            </span>
            <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro">
              <Badge tone="complete">
                Primary Lc {solved.apcaReport.primaryOnPanel.toFixed(0)}
              </Badge>
              <Badge tone="nominal">
                Secondary Lc {solved.apcaReport.secondaryOnElevated.toFixed(0)}
              </Badge>
              <Badge tone="active">
                Accent Lc {solved.apcaReport.accentHiOnElevated.toFixed(0)}
              </Badge>
            </div>
          </div>

          <div
            className="p-3.5 border space-y-2"
            style={{
              backgroundColor: solved.surfaces.panel,
              borderColor: solved.surfaces.borderHairline,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-subhead font-semibold" style={{ color: solved.ink.primary }}>
                HIP 88323 Colony Logistics Briefing
              </div>
              <span
                className="px-2.5 py-1 text-caption font-semibold"
                style={{
                  backgroundColor: solved.accent.actionBg,
                  color: solved.accent.actionText,
                }}
              >
                Primary Action
              </span>
            </div>
            <p className="text-body leading-relaxed" style={{ color: solved.ink.primary }}>
              Body copy renders at 14px in proportional sans with APCA contrast tuned to prevent dark-mode halation.
            </p>
            <div className="text-caption" style={{ color: solved.ink.secondary }}>
              Secondary metadata stays above Lc 60 on elevated cards, with accent links like{" "}
              <span style={{ color: solved.accent.hi }}>Two-Light Accord</span> solved automatically.
            </div>
          </div>
        </div>

        {/* Layer 0: Monochrome Chassis Base */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-body font-semibold text-ink">
              Layer 0 · Monochrome Luminance Base
            </span>
            <label className="inline-flex items-center gap-2 text-caption text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.base.contrastBoost === "high"}
                onChange={(e) =>
                  commit({
                    ...cfg,
                    base: {
                      ...cfg.base,
                      contrastBoost: e.target.checked ? "high" : "standard",
                    },
                  })
                }
                className="accent-accent"
              />
              <span>High-Contrast Boost (Lc 84+)</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {CHASSIS_CARDS.map((card) => {
              const active = cfg.base.chassis === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() =>
                    commit({ ...cfg, base: { ...cfg.base, chassis: card.id } })
                  }
                  className={`p-3 border text-left transition-colors cursor-pointer space-y-1 ${
                    active
                      ? "border-accent bg-accent/14 text-ink"
                      : "border-hairline bg-surface-inset text-ink-secondary hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <div className="text-caption font-semibold text-ink">
                    {card.label}
                  </div>
                  <div className="text-micro text-ink-secondary leading-snug">
                    {card.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Layer 1: Additive Color, Surface Tint, Gradient & Reading Scale */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-hairline">
          <div className="space-y-3">
            <div className="text-body font-semibold text-ink">
              Layer 1 · Additive Accent &amp; Surface Tint
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_ACCENTS.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() =>
                    commit({
                      ...cfg,
                      chromaticLayer: { ...cfg.chromaticLayer, accentHex: sw.hex },
                    })
                  }
                  className={`px-2.5 py-1 border text-micro inline-flex items-center gap-1.5 cursor-pointer ${
                    cfg.chromaticLayer.accentHex.toUpperCase() === sw.hex
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-hairline bg-surface-inset text-ink-secondary hover:text-ink"
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: sw.hex }}
                  />
                  <span>{sw.label}</span>
                </button>
              ))}
              <input
                type="color"
                aria-label="Custom accent hex"
                value={cfg.chromaticLayer.accentHex}
                onChange={(e) =>
                  commit({
                    ...cfg,
                    chromaticLayer: {
                      ...cfg.chromaticLayer,
                      accentHex: e.target.value.toUpperCase(),
                    },
                  })
                }
                className="w-8 h-7 border border-hairline bg-surface-inset cursor-pointer"
              />
            </div>

            <label className="block space-y-1 text-caption text-ink-secondary">
              <div className="flex justify-between">
                <span>Additive Surface Tint (0% = Pure Grayscale)</span>
                <span className="font-mono-tabular text-ink">
                  {Math.round(cfg.chromaticLayer.tintStrength * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={18}
                step={1}
                value={Math.round(cfg.chromaticLayer.tintStrength * 100)}
                onChange={(e) =>
                  commit({
                    ...cfg,
                    chromaticLayer: {
                      ...cfg.chromaticLayer,
                      tintHueMode: Number(e.target.value) === 0 ? "neutral" : "match-accent",
                      tintStrength: Number(e.target.value) / 100,
                    },
                  })
                }
                className="w-full accent-accent"
              />
            </label>
          </div>

          <div className="space-y-3">
            <div className="text-body font-semibold text-ink">
              Reading Text Scale &amp; Gradient Overlay
            </div>

            <label className="block space-y-1 text-caption text-ink-secondary">
              <div className="flex justify-between">
                <span>Optical Text Scale (Independent of Monitor Zoom)</span>
                <span className="font-mono-tabular text-ink">
                  {Math.round(cfg.typography.textScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={88}
                max={125}
                step={2}
                value={Math.round(cfg.typography.textScale * 100)}
                onChange={(e) =>
                  commit({
                    ...cfg,
                    typography: {
                      ...cfg.typography,
                      textScale: Number(e.target.value) / 100,
                    },
                  })
                }
                className="w-full accent-accent"
              />
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {GRADIENT_OPTIONS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() =>
                    commit({
                      ...cfg,
                      chromaticLayer: { ...cfg.chromaticLayer, gradientStyle: g.id },
                    })
                  }
                  className={`px-2 py-1 border text-micro cursor-pointer ${
                    cfg.chromaticLayer.gradientStyle === g.id
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-hairline bg-surface-inset text-ink-secondary hover:text-ink"
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Shareable Presets & Theme Packs */}
        <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {BUILTIN_APPEARANCE_PRESETS.map((preset) => (
              <button
                key={preset.profileName}
                type="button"
                onClick={() =>
                  commit(preset, `Applied "${preset.profileName}" preset.`)
                }
                className={`px-2.5 py-1 border text-micro cursor-pointer ${
                  cfg.profileName === preset.profileName
                    ? "border-accent bg-accent/15 text-ink"
                    : "border-hairline bg-surface-inset text-ink-secondary hover:text-ink"
                }`}
              >
                {preset.profileName}
              </button>
            ))}
            {customThemes.map((ct) => (
              <button
                key={ct.fileName}
                type="button"
                onClick={() => {
                  try {
                    const parsed = sanitizeAppearanceConfig(JSON.parse(ct.rawJson));
                    commit(parsed, `Loaded custom pack "${ct.fileName}".`);
                  } catch {
                    setNotice(`Could not parse ${ct.fileName}`);
                  }
                }}
                className="px-2.5 py-1 border border-status-complete/45 bg-status-complete/10 text-micro text-status-complete cursor-pointer"
              >
                {ct.fileName.replace(/\.relic-theme\.json$|\.json$/i, "")}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={importRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => void handleImport(e.target.files?.[0])}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => importRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Theme</span>
            </Button>
            <Button size="sm" variant="secondary" onClick={handleExport}>
              <Download className="w-3.5 h-3.5" />
              <span>Export Theme</span>
            </Button>
          </div>
        </div>

        {configPath && (
          <div className="text-micro font-mono-tabular text-ink-tertiary truncate">
            Config file: {configPath}
          </div>
        )}
      </div>
    </Panel>
  );
}
