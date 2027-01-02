import { useEffect, useState } from "react";
import { Crosshair, Monitor, Palette, RotateCcw, Sliders, Sparkles, Type, ZoomIn, ZoomOut } from "lucide-react";
import { Badge, Button, Panel, StatReadout } from "../ui";
import { AppearanceStudioSection } from "./AppearanceStudioSection";
import {
  applyElementScale,
  ELEMENT_SCALE_OPTIONS,
  loadElementScale,
  type ElementScaleValue,
} from "../../lib/display/elementScale";
import {
  COCKPIT_CURSOR_PRESETS,
  resolveEffectiveCursorMode,
} from "../../lib/cursors/cockpitCursors";
import {
  UI_TYPEFACE_PRESETS,
  loadProseMonoPref,
  loadTypefacePref,
  saveProseMonoPref,
  saveTypefacePref,
  subscribeTypefacePref,
  type UiTypefaceId,
} from "../../lib/config/typeface";
import {
  auditThemeChromaticSeparation,
  fallbackMatchedProfileKeys,
  HIDEABLE_WORKSPACES,
  loadAccountUiPrefs,
  resolveDisplayProfile,
  saveAccountUiPrefs,
  UI_ACCENT_PALETTES,
  UI_EXPERIMENTAL_THEMES,
  UI_ZOOM_MAX,
  UI_ZOOM_MIN,
  DEFAULT_GLOW_INTENSITY,
  DEFAULT_HUD_FRAME,
  DEFAULT_MOTION_MODE,
  DEFAULT_SCANLINE_INTENSITY,
  getExperimentalThemeSpec,
  validateAccentContrast,
  type AccountUiPrefs,
  type HudFrameMode,
  type UiAccentPaletteId,
  type UiExperimentalThemeId,
  type UiMotionMode,
} from "../../lib/uiPrefs";
import type {
  NavRailMode,
  NavSection,
  TableLayoutMode,
  UiDensityMode,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";

const QUICK_ZOOM_PRESETS = [1, 1.25, 1.5, 1.75, 2] as const;

export function UiCustomizationPanel() {
  const userId = useAppStore(
    (s) => s.snapshot?.activeProfile?.userId ?? "local:default"
  );
  const cmdrLabel = useAppStore(
    (s) => s.snapshot?.activeProfile?.cmdrName ?? "Local Profile"
  );
  const currentDisplay = useAppStore((s) => s.currentDisplay);
  const knownDisplays = useAppStore((s) => s.knownDisplays);
  const displayProfiles = useAppStore((s) => s.displayProfiles);
  const activeDisplayProfile = useAppStore((s) => s.activeDisplayProfile);
  const activeDisplayProfileSaved = useAppStore(
    (s) => s.activeDisplayProfileSaved
  );
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const stepUiScale = useAppStore((s) => s.stepUiScale);
  const updateCurrentDisplayProfile = useAppStore(
    (s) => s.updateCurrentDisplayProfile
  );
  const resetCurrentDisplayProfile = useAppStore(
    (s) => s.resetCurrentDisplayProfile
  );
  const resetDisplayProfileByKey = useAppStore(
    (s) => s.resetDisplayProfileByKey
  );
  const resetAllDisplays = useAppStore((s) => s.resetAllDisplays);

  const [prefs, setPrefs] = useState<AccountUiPrefs>(() =>
    loadAccountUiPrefs(userId)
  );
  const [typeface, setTypeface] = useState<UiTypefaceId>(() =>
    loadTypefacePref()
  );
  const [elemScale, setElemScale] = useState<ElementScaleValue>(() =>
    loadElementScale()
  );
  const [proseMono, setProseMono] = useState<boolean>(() =>
    loadProseMonoPref()
  );

  useEffect(() => {
    setPrefs(loadAccountUiPrefs(userId));
  }, [userId]);

  useEffect(() => {
    return subscribeTypefacePref(() => {
      setTypeface(loadTypefacePref());
      setProseMono(loadProseMonoPref());
    });
  }, []);

  const selectTypeface = (id: UiTypefaceId) => {
    const next = saveTypefacePref(id);
    setTypeface(next);
  };

  const toggleProseMono = () => {
    const next = saveProseMonoPref(!proseMono);
    setProseMono(next);
  };

  const commit = (next: AccountUiPrefs) => {
    setPrefs(next);
    saveAccountUiPrefs(userId, next);
  };

  const setPalette = (palette: UiAccentPaletteId) => {
    commit({ ...prefs, palette, experimentalTheme: null });
  };

  const selectExperimentalTheme = (themeId: UiExperimentalThemeId) => {
    const nextTheme = prefs.experimentalTheme === themeId ? null : themeId;
    commit({ ...prefs, experimentalTheme: nextTheme });
  };

  const toggleWorkspace = (id: NavSection) => {
    const exists = prefs.hiddenWorkspaces.includes(id);
    const hiddenWorkspaces = exists
      ? prefs.hiddenWorkspaces.filter((x) => x !== id)
      : [...prefs.hiddenWorkspaces, id];
    commit({ ...prefs, hiddenWorkspaces });
  };

  const savedProfileKeys = Object.keys(displayProfiles);
  // Fallback-matched keys belong to connected displays, so they are not disconnected orphans (F3).
  const fallbackKeys = fallbackMatchedProfileKeys(knownDisplays, displayProfiles);

  const activeSurfaceHex = prefs.experimentalTheme
    ? getExperimentalThemeSpec(prefs.experimentalTheme).surfaceHex
    : "#101218";
  const activeAccentHex = prefs.customAccentHex
    ? validateAccentContrast(prefs.customAccentHex, activeSurfaceHex).clampedHex
    : prefs.experimentalTheme
      ? getExperimentalThemeSpec(prefs.experimentalTheme).accentHex
      : (UI_ACCENT_PALETTES.find((p) => p.id === prefs.palette)?.hex ?? "#3B9EFF");
  const customAccentCheck = prefs.customAccentHex
    ? validateAccentContrast(prefs.customAccentHex, activeSurfaceHex)
    : null;
  const chromaticCheck = auditThemeChromaticSeparation(
    activeAccentHex,
    prefs.experimentalTheme === "ember-flight-deck"
      ? { active: "#ffe066" }
      : prefs.experimentalTheme === "verdant-survey"
        ? { complete: "#74d97b" }
        : !prefs.experimentalTheme && prefs.palette === "emerald"
          ? { complete: "#8ce66b" }
          : !prefs.experimentalTheme && prefs.palette === "crimson"
            ? { warning: "#ff944d", active: "#f5c04f" }
            : {}
  );
  const signatureThemes = UI_EXPERIMENTAL_THEMES.filter(
    (t) => t.tier === "signature"
  );
  const stylizedThemes = UI_EXPERIMENTAL_THEMES.filter(
    (t) => t.tier === "experimental"
  );
  const glowPct = prefs.glowIntensity ?? DEFAULT_GLOW_INTENSITY;
  const scanPct = prefs.scanlineIntensity ?? DEFAULT_SCANLINE_INTENSITY;
  const hudFrame = prefs.hudFrame ?? DEFAULT_HUD_FRAME;
  const motionMode = prefs.motion ?? DEFAULT_MOTION_MODE;

  return (
    <div className="space-y-4">
      {/* Live HUD Theme & Chromatic Separation Preview Strip (Plan 74 M74.2 + Plan 85 M85.3) */}
      <Panel
        eyebrow="LIVE HUD PREVIEW"
        title={
          prefs.experimentalTheme
            ? getExperimentalThemeSpec(prefs.experimentalTheme).name
            : UI_ACCENT_PALETTES.find((p) => p.id === prefs.palette)?.name ?? "Containment Monochrome"
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge tone={customAccentCheck?.wasClamped ? "active" : "complete"}>
              {customAccentCheck
                ? `D9 ${customAccentCheck.contrastOnSurface.toFixed(1)}:1`
                : "D9 VERIFIED"}
            </Badge>
            <Badge
              tone={chromaticCheck.ok ? "complete" : "active"}
              title={
                chromaticCheck.ok
                  ? `Accent cleanly separated from status channels (min Δ ${chromaticCheck.minDistance})`
                  : `Accent is visually close to: ${chromaticCheck.collisions.map((c) => c.channel).join(", ")}`
              }
            >
              {chromaticCheck.ok
                ? "CHROMATIC CLEAR"
                : `NEAR ${chromaticCheck.collisions[0]?.channel.toUpperCase()}`}
            </Badge>
          </div>
        }
        actions={
          <Button variant="primary" size="sm" icon={<Sparkles className="w-3 h-3" />}>
            Primary Action
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatReadout
              label="HUD Framing"
              value={hudFrame.toUpperCase()}
              size="md"
              sublabel={`Glow ${glowPct}% · Scanlines ${scanPct}%`}
            />
            <StatReadout
              label="Active Density"
              value={activeDisplayProfile.density.toUpperCase()}
              size="md"
              delta={motionMode === "reduced" ? "REDUCED MOTION" : "SYSTEM MOTION"}
              deltaTone="nominal"
            />
            <StatReadout
              label="Colony Output"
              value="14,280"
              unit="t"
              delta="+6.4%"
              deltaTone="complete"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline/70 font-mono-tabular text-micro">
            <span className="uppercase tracking-[0.12em] text-ink-tertiary">
              4-Channel Signal Separation
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 border border-accent/60 bg-accent/15 text-accent-hi uppercase">
                Action
              </span>
              <span className="px-2 py-0.5 border border-status-complete/55 bg-status-complete/15 text-status-complete uppercase">
                +23.0M Cr Profit
              </span>
              <span className="px-2 py-0.5 border border-status-active/55 bg-status-active/15 text-status-active uppercase">
                Soon 18m
              </span>
              <span className="px-2 py-0.5 border border-status-critical/55 bg-status-critical/15 text-status-warning uppercase">
                Deficit Alert
              </span>
            </div>
          </div>
        </div>
      </Panel>

      {/* Plan 91 M91.4: Monochrome Base + Additive Chromatic Studio (appearance.json) */}
      <AppearanceStudioSection />

      {/* Display & Viewport Per-Monitor Profiles (Plan 30) */}
      <section className="relic-panel relic-hud-frame p-4 space-y-3.5 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Monitor className="w-4 h-4 text-accent" />
            <span>Display &amp; Zoom (saved per monitor)</span>
          </div>
          <div className="flex items-center gap-1.5">
            {currentDisplay && (
              <button
                type="button"
                onClick={() => resetCurrentDisplayProfile()}
                className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 text-caption uppercase inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset This Display</span>
              </button>
            )}
            {savedProfileKeys.length > 0 && (
              <button
                type="button"
                onClick={() => resetAllDisplays()}
                className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-warning hover:border-status-critical/60 text-caption uppercase cursor-pointer"
              >
                Reset All ({savedProfileKeys.length})
              </button>
            )}
          </div>
        </div>

        {/* Active Display Telemetry Banner */}
        <div className="p-2.5 bg-surface-canvas border border-hairline flex flex-wrap items-center justify-between gap-2 text-caption">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink font-semibold">
              {currentDisplay ? currentDisplay.name : "Browser / Default Display"}
            </span>
            {currentDisplay && (
              <span
                className={`px-1.5 py-0.5 text-caption uppercase border ${
                  currentDisplay.isPrimary
                    ? "border-accent/50 bg-accent/12 text-accent-hi"
                    : "border-status-active/50 bg-status-active/12 text-status-active"
                }`}
              >
                {currentDisplay.isPrimary ? "Primary" : "Secondary"}
              </span>
            )}
            <span
              className={`px-1.5 py-0.5 text-caption uppercase border ${
                activeDisplayProfileSaved
                  ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                  : "border-hairline text-ink-secondary"
              }`}
            >
              {activeDisplayProfileSaved ? "Saved Profile" : "Suggested Default"}
            </span>
          </div>
          {currentDisplay && (
            <span className="text-caption text-ink-secondary">
              {currentDisplay.physicalWidth}×{currentDisplay.physicalHeight} px · OS Scale{" "}
              {Math.round(currentDisplay.scaleFactor * 100)}% · Work{" "}
              {currentDisplay.workAreaWidth}×{currentDisplay.workAreaHeight}
            </span>
          )}
        </div>

        {/* True Proportional WebView Zoom (75% - 200%) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
              Proportional WebView Zoom ({Math.round(UI_ZOOM_MIN * 100)}%–
              {Math.round(UI_ZOOM_MAX * 100)}%)
            </div>
            <span className="text-xs font-semibold text-accent-hi">
              {Math.round(uiScale * 100)}%
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => stepUiScale(-1)}
              disabled={uiScale <= UI_ZOOM_MIN}
              className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink disabled:opacity-35 inline-flex items-center gap-1 text-caption cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
              <span>−</span>
            </button>
            <input
              type="range"
              min={75}
              max={200}
              step={5}
              value={Math.round(uiScale * 100)}
              onChange={(e) => setUiScale(Number(e.target.value) / 100)}
              className="flex-1 min-w-[140px] accent-[var(--relic-accent)] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => stepUiScale(1)}
              disabled={uiScale >= UI_ZOOM_MAX}
              className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink disabled:opacity-35 inline-flex items-center gap-1 text-caption cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
              <span>+</span>
            </button>
            <div className="flex items-center gap-1">
              {QUICK_ZOOM_PRESETS.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setUiScale(z)}
                  className={`px-1.5 py-1 text-caption border cursor-pointer ${
                    Math.abs(uiScale - z) < 0.02
                      ? "border-accent/60 bg-accent/15 text-accent-hi"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                  }`}
                >
                  {Math.round(z * 100)}%
                </button>
              ))}
            </div>
          </div>
          <p className="text-caption font-sans text-ink-muted">
            Uses native WebView2 proportional zoom so every text size, table column, and icon scales uniformly per monitor. Dragging YKE Network between displays automatically switches profiles.
          </p>
        </div>

        {/* Plan 92 Pillar 7: Proportional UI Element Scale (independent of 3D WebGL canvases) */}
        <div className="space-y-1.5 pt-2 border-t border-hairline/70">
          <div className="flex items-center justify-between text-caption uppercase tracking-[0.14em] text-ink-secondary">
            <span>Element Proportion Scale</span>
            <span className="text-accent-hi">{Math.round(elemScale * 100)}%</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {ELEMENT_SCALE_OPTIONS.map((scale) => (
              <button
                key={scale}
                type="button"
                onClick={() => {
                  setElemScale(scale);
                  applyElementScale(scale);
                }}
                className={`px-2 py-1 text-caption border cursor-pointer ${
                  elemScale === scale
                    ? "border-accent/60 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {Math.round(scale * 100)}%
              </button>
            ))}
          </div>
        </div>

        {/* Density, Table Ergonomics, and NavRail Mode */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="space-y-1">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
              Layout Density
            </div>
            <div className="flex border border-hairline bg-surface-canvas">
              {(
                [
                  ["standard", "Standard"],
                  ["compact", "Compact"],
                  ["tablet-hud", "Tablet"],
                ] as const satisfies ReadonlyArray<readonly [UiDensityMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateCurrentDisplayProfile({ density: mode })}
                  className={`flex-1 py-1 text-caption uppercase cursor-pointer ${
                    activeDisplayProfile.density === mode
                      ? "bg-accent/20 text-accent-hi"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
              Table Width
            </div>
            <div className="flex border border-hairline bg-surface-canvas">
              {(
                [
                  ["auto", "Auto"],
                  ["proportional", "Tight"],
                  ["full", "Full"],
                ] as const satisfies ReadonlyArray<readonly [TableLayoutMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    updateCurrentDisplayProfile({ tableLayout: mode })
                  }
                  className={`flex-1 py-1 text-caption uppercase cursor-pointer ${
                    activeDisplayProfile.tableLayout === mode
                      ? "bg-accent/20 text-accent-hi"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
              Sidebar Mode
            </div>
            <div className="flex border border-hairline bg-surface-canvas">
              {(
                [
                  ["auto", "Auto"],
                  ["expanded", "Open"],
                  ["collapsed", "Icons"],
                ] as const satisfies ReadonlyArray<readonly [NavRailMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateCurrentDisplayProfile({ navRail: mode })}
                  className={`flex-1 py-1 text-caption uppercase cursor-pointer ${
                    activeDisplayProfile.navRail === mode
                      ? "bg-accent/20 text-accent-hi"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Display Checkboxes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="px-3 py-1.5 border border-hairline bg-surface-canvas flex items-center justify-between gap-2 text-caption text-ink cursor-pointer">
            <span>Hide completed (0 t) Hauling rows</span>
            <input
              type="checkbox"
              checked={activeDisplayProfile.hideCompletedRows}
              onChange={() =>
                updateCurrentDisplayProfile({
                  hideCompletedRows: !activeDisplayProfile.hideCompletedRows,
                })
              }
              className="accent-[var(--relic-accent)]"
            />
          </label>
          <label className="px-3 py-1.5 border border-hairline bg-surface-canvas flex items-center justify-between gap-2 text-caption text-ink cursor-pointer">
            <span>Compact TitleBar on this display</span>
            <input
              type="checkbox"
              checked={activeDisplayProfile.compactTitleBar}
              onChange={() =>
                updateCurrentDisplayProfile({
                  compactTitleBar: !activeDisplayProfile.compactTitleBar,
                })
              }
              className="accent-[var(--relic-accent)]"
            />
          </label>
        </div>

        {/* Known Displays & Saved Profiles List */}
        {(knownDisplays.length > 0 || savedProfileKeys.length > 0) && (
          <div className="space-y-1.5 pt-1 border-t border-hairline/70">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
              Detected Displays &amp; Saved Profiles
            </div>
            <div className="space-y-1">
              {knownDisplays.map((d) => {
                const isCur = currentDisplay?.fingerprint === d.fingerprint;
                const resolvedForDisplay = resolveDisplayProfile(
                  d,
                  displayProfiles,
                  1,
                  knownDisplays
                );
                const saved = resolvedForDisplay.isSaved
                  ? resolvedForDisplay.profile
                  : undefined;
                return (
                  <div
                    key={d.fingerprint}
                    className={`px-2.5 py-1.5 border flex flex-wrap items-center justify-between gap-2 text-caption ${
                      isCur
                        ? "border-accent/50 bg-accent/10 text-ink"
                        : "border-hairline bg-surface-canvas text-ink-secondary"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold truncate">{d.name}</span>
                      <span>
                        {d.physicalWidth}×{d.physicalHeight} @{" "}
                        {Math.round(d.scaleFactor * 100)}%
                      </span>
                      {d.isPrimary && (
                        <span className="text-caption uppercase text-accent-hi">
                          Primary
                        </span>
                      )}
                      {isCur && (
                        <span className="text-caption uppercase text-status-complete">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span>
                        {saved
                          ? `${Math.round(saved.zoom * 100)}% · ${saved.density}`
                          : "Default"}
                      </span>
                      {saved && (
                        <button
                          type="button"
                          onClick={() => resetDisplayProfileByKey(d.fingerprint)}
                          className="text-caption uppercase text-ink-secondary hover:text-status-warning cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {savedProfileKeys
                .filter(
                  (k) =>
                    !knownDisplays.some((d) => d.fingerprint === k) &&
                    !fallbackKeys.has(k)
                )
                .map((orphanKey) => {
                  const prof = displayProfiles[orphanKey];
                  return (
                    <div
                      key={orphanKey}
                      className="px-2.5 py-1.5 border border-hairline/60 bg-surface-canvas/60 flex items-center justify-between gap-2 text-caption text-ink-muted"
                    >
                      <span className="truncate">
                        {orphanKey} (disconnected · {Math.round(prof.zoom * 100)}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => resetDisplayProfileByKey(orphanKey)}
                        className="text-caption uppercase text-ink-secondary hover:text-status-warning cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </section>

      {/* Per-Account Accent Palette & Workspace Visibility */}
      <section className="relic-panel relic-hud-frame p-4 space-y-3.5 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Palette className="w-4 h-4 text-accent" />
            <span>Per-Account UI Customization</span>
            <span className="text-caption text-ink-muted normal-case">
              ({cmdrLabel})
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              commit({
                palette: "fusion",
                hiddenWorkspaces: [],
                experimentalTheme: null,
                glowIntensity: DEFAULT_GLOW_INTENSITY,
                scanlineIntensity: DEFAULT_SCANLINE_INTENSITY,
                hudFrame: DEFAULT_HUD_FRAME,
                motion: DEFAULT_MOTION_MODE,
                customAccentHex: null,
              })
            }
            className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 text-caption uppercase inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Reset Defaults</span>
          </button>
        </div>

        {/* Accent Palette Presets */}
        <div className="space-y-1.5">
          <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
            Cockpit Theme Preset
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            {UI_ACCENT_PALETTES.map((p) => {
              const active = !prefs.experimentalTheme && prefs.palette === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPalette(p.id)}
                  aria-pressed={active}
                  className={`px-3 py-2 text-left border transition-colors cursor-pointer ${
                    active
                      ? "bg-surface-elevated border-accent text-ink"
                      : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <div className="flex items-center gap-2 text-caption font-semibold">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.hex }}
                    />
                    <span>{p.name}</span>
                  </div>
                  <div className="text-caption font-sans text-ink-secondary mt-0.5 leading-snug">
                    {p.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Signature Cockpit Themes (Plan 65 + Plan 85 M85.3) */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
              Signature Cockpit Themes
            </div>
            {prefs.experimentalTheme && (
              <span className="text-caption font-sans text-ink-muted">
                Saved palette ({UI_ACCENT_PALETTES.find((p) => p.id === prefs.palette)?.name ?? prefs.palette}) suspended while active
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {signatureThemes.map((t) => {
              const active = prefs.experimentalTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectExperimentalTheme(t.id)}
                  aria-pressed={active}
                  className={`px-3 py-2 text-left border transition-colors cursor-pointer ${
                    active
                      ? "bg-surface-elevated border-accent text-ink"
                      : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-caption font-semibold">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: t.accentHex }}
                    />
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: t.secondaryHex }}
                    />
                    <span className="truncate">{t.name}</span>
                  </div>
                  <div className="text-caption font-sans text-ink-secondary mt-0.5 leading-snug">
                    {t.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Stylized & Experimental Themes */}
        <div className="space-y-1.5">
          <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
            Stylized Themes
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
            {stylizedThemes.map((t) => {
              const active = prefs.experimentalTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectExperimentalTheme(t.id)}
                  aria-pressed={active}
                  className={`px-3 py-2 text-left border transition-colors cursor-pointer ${
                    active
                      ? "bg-surface-elevated border-accent text-ink"
                      : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-caption font-semibold">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: t.accentHex }}
                    />
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: t.secondaryHex }}
                    />
                    <span className="truncate">{t.name}</span>
                  </div>
                  <div className="text-caption font-sans text-ink-secondary mt-0.5 leading-snug">
                    {t.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* HUD Visual Controls & Custom Accent (Plan 74 M74.2) */}
        <div className="space-y-3 pt-2 border-t border-hairline">
          <div className="flex items-center gap-2 text-caption uppercase tracking-[0.14em] text-ink-secondary">
            <Sliders className="w-3.5 h-3.5 text-accent" />
            <span>HUD Framing, Glow, Scanlines &amp; Custom Accent</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* HUD Framing Mode */}
            <div className="relic-inset rounded-md p-3 space-y-1.5">
              <div className="text-micro uppercase tracking-[0.12em] text-ink-tertiary">
                HUD Framing
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ["off", "Off"],
                    ["minimal", "Minimal"],
                    ["tactical", "Tactical"],
                  ] as const satisfies ReadonlyArray<readonly [HudFrameMode, string]>
                ).map(([mode, label]) => {
                  const active = hudFrame === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => commit({ ...prefs, hudFrame: mode })}
                      className={`px-2 py-1.5 rounded-sm border text-caption transition-colors cursor-pointer ${
                        active
                          ? "bg-surface-elevated border-accent text-ink"
                          : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Motion Preference */}
            <div className="relic-inset rounded-md p-3 space-y-1.5">
              <div className="text-micro uppercase tracking-[0.12em] text-ink-tertiary">
                Motion &amp; Transitions
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["system", "System Default"],
                    ["reduced", "Reduced Motion"],
                  ] as const satisfies ReadonlyArray<readonly [UiMotionMode, string]>
                ).map(([mode, label]) => {
                  const active = motionMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => commit({ ...prefs, motion: mode })}
                      className={`px-2 py-1.5 rounded-sm border text-caption transition-colors cursor-pointer ${
                        active
                          ? "bg-surface-elevated border-accent text-ink"
                          : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Glow Intensity Slider */}
            <div className="relic-inset rounded-md p-3 space-y-1.5">
              <div className="flex items-center justify-between text-micro uppercase tracking-[0.12em] text-ink-tertiary">
                <label htmlFor="hud-glow-slider">Accent Glow Intensity</label>
                <span className="text-ink font-semibold">{glowPct}%</span>
              </div>
              <input
                id="hud-glow-slider"
                type="range"
                min={0}
                max={100}
                step={5}
                value={glowPct}
                onChange={(e) =>
                  commit({ ...prefs, glowIntensity: Number(e.target.value) })
                }
                className="w-full accent-[var(--relic-accent)] cursor-pointer"
              />
            </div>

            {/* Scanline Overlay Slider */}
            <div className="relic-inset rounded-md p-3 space-y-1.5">
              <div className="flex items-center justify-between text-micro uppercase tracking-[0.12em] text-ink-tertiary">
                <label htmlFor="hud-scanline-slider">CRT Scanline Overlay</label>
                <span className="text-ink font-semibold">{scanPct}%</span>
              </div>
              <input
                id="hud-scanline-slider"
                type="range"
                min={0}
                max={100}
                step={5}
                value={scanPct}
                onChange={(e) =>
                  commit({ ...prefs, scanlineIntensity: Number(e.target.value) })
                }
                className="w-full accent-[var(--relic-accent)] cursor-pointer"
              />
              <div className="text-micro font-sans text-ink-tertiary">
                Auto-disabled under Reduced Motion or DISPLAY2 Tablet HUD density.
              </div>
            </div>
          </div>

          {/* Single Custom Accent Picker with D9 Contrast Guard (Q3) */}
          <div className="relic-inset rounded-md p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <input
                type="color"
                aria-label="Custom accent color"
                value={customAccentCheck?.clampedHex ?? "#3b9eff"}
                onChange={(e) =>
                  commit({ ...prefs, customAccentHex: e.target.value })
                }
                className="w-8 h-8 rounded-sm border border-line-strong bg-surface-canvas cursor-pointer shrink-0"
              />
              <div className="min-w-0">
                <div className="text-caption font-semibold text-ink">
                  Custom Accent Override
                </div>
                <div className="text-micro font-sans text-ink-secondary">
                  {customAccentCheck
                    ? customAccentCheck.wasClamped
                      ? `Clamped to ${customAccentCheck.clampedHex} to meet D9 (${customAccentCheck.contrastOnSurface.toFixed(1)}:1 surface, ${customAccentCheck.actionContrast.toFixed(1)}:1 action)`
                      : `Active ${customAccentCheck.clampedHex} (${customAccentCheck.contrastOnSurface.toFixed(1)}:1 surface, ${customAccentCheck.actionContrast.toFixed(1)}:1 action)`
                    : "Using active theme/preset accent. Pick any color; luminance auto-clamps to D9 contrast floors."}
                </div>
              </div>
            </div>
            {prefs.customAccentHex && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => commit({ ...prefs, customAccentHex: null })}
              >
                Clear Accent
              </Button>
            )}
          </div>
        </div>

        {/* Workspace Visibility in NavRail */}
        <div className="space-y-1.5">
          <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
            Visible Workspaces in NavRail
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {HIDEABLE_WORKSPACES.map((ws) => {
              const visible = !prefs.hiddenWorkspaces.includes(ws.id);
              return (
                <label
                  key={ws.id}
                  className={`px-3 py-1.5 border flex items-center justify-between gap-2 text-caption cursor-pointer ${
                    visible
                      ? "bg-surface-canvas border-hairline text-ink"
                      : "bg-surface-canvas/50 border-hairline/50 text-ink-muted"
                  }`}
                >
                  <span className="truncate">{ws.label}</span>
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => toggleWorkspace(ws.id)}
                    className="accent-[var(--relic-accent)]"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main-Build Custom & Animated Cockpit Cursor Selector (Plan 86 M86.3) */}
      <section className="relic-panel relic-hud-frame p-4 space-y-3.5 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Crosshair className="w-4 h-4 text-accent" />
            <span>Cockpit Cursor</span>
            <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-muted">
              Zero-Lag Hardware SVG
            </span>
          </div>
          {(prefs.cursorStyle ?? "os") !== "os" && (
            <button
              type="button"
              onClick={() => commit({ ...prefs, cursorStyle: "os" })}
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 text-caption uppercase inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>System Default</span>
            </button>
          )}
        </div>
        <p className="text-caption font-sans text-ink-secondary leading-snug">
          Pointer tips always stay hardware-rendered for zero input lag. Animated presets add a subtle GPU-composited hover halo that automatically disables itself under Reduced Motion.
        </p>
        {resolveEffectiveCursorMode(prefs.cursorStyle ?? "os", prefs.motion ?? "system", false)
          .degradedForReducedMotion && (
          <div className="px-3 py-1.5 border border-status-active/45 bg-status-active/10 text-caption text-status-active">
            Reduced Motion is active: animated halo paused, crisp hardware cursor tip remains active.
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {COCKPIT_CURSOR_PRESETS.map((preset) => {
            const active = (prefs.cursorStyle ?? "os") === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => commit({ ...prefs, cursorStyle: preset.id })}
                aria-pressed={active}
                className={`px-3 py-2.5 text-left border transition-colors cursor-pointer space-y-1 ${
                  active
                    ? "bg-surface-elevated border-accent text-ink"
                    : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-caption font-semibold text-ink">
                    {preset.name}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 text-micro uppercase border ${
                      preset.animated
                        ? "border-accent/55 bg-accent/12 text-accent-hi"
                        : "border-hairline bg-surface-panel text-ink-muted"
                    }`}
                  >
                    {preset.animated ? "Animated" : preset.id === "os" ? "OS" : "Static"}
                  </span>
                </div>
                <div className="text-micro font-sans text-ink-secondary leading-snug">
                  {preset.hint}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Offline-Safe Typeface Selector (Plan 63 M63.4) */}
      <section className="relic-panel relic-hud-frame p-4 space-y-3.5 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Type className="w-4 h-4 text-accent" />
            <span>Typeface</span>
            <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-muted">
              This device
            </span>
          </div>
          {typeface !== "default" && (
            <button
              type="button"
              onClick={() => selectTypeface("default")}
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 text-caption uppercase inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Reset Default</span>
            </button>
          )}
        </div>
        <p className="text-caption font-sans text-ink-secondary leading-snug">
          Local Windows/system font stacks applied live with zero network requests (safe for Local-Only Mode). Long-form Lore, Codex, GalNet, and Field Manual dossiers stay in clean humanist sans by default.
        </p>
        <label className="px-3 py-2 border border-hairline bg-surface-canvas flex items-center justify-between gap-2 text-caption text-ink cursor-pointer">
          <span>Use monospace font inside Lore, Codex &amp; Field Manual dossiers (when a Mono typeface is active)</span>
          <input
            type="checkbox"
            checked={proseMono}
            onChange={() => toggleProseMono()}
            className="accent-[var(--relic-accent)]"
          />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {UI_TYPEFACE_PRESETS.map((preset) => {
            const active = typeface === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectTypeface(preset.id)}
                aria-pressed={active}
                className={`px-3 py-2.5 text-left border transition-colors cursor-pointer space-y-1.5 ${
                  active
                    ? "bg-surface-elevated border-accent text-ink"
                    : "bg-surface-canvas border-hairline text-ink-secondary hover:border-line-strong hover:text-ink"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-body-sm font-semibold text-ink"
                    style={{ fontFamily: preset.sans }}
                  >
                    {preset.label}
                  </span>
                  {active && (
                    <span className="text-micro uppercase text-accent-hi">
                      Active
                    </span>
                  )}
                </div>
                <div
                  className="text-caption text-ink-secondary leading-snug"
                  style={{ fontFamily: preset.sans }}
                >
                  {preset.description}
                </div>
                <div
                  className="text-caption text-accent-hi/90 pt-1 border-t border-hairline/60 truncate"
                  style={{ fontFamily: preset.mono, fontVariantNumeric: "tabular-nums" }}
                >
                  HIP 88323 · 1,240.5 LS · 00:14:32
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
