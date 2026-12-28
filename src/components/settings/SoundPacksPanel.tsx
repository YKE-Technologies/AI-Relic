import { useCallback, useEffect, useState } from "react";
import { FolderOpen, Play, RefreshCw, Volume2, VolumeX } from "lucide-react";
import {
  listSoundPacks,
  openSoundPacksFolder,
  type SoundPackInfo,
} from "../../lib/ipc";
import {
  clearSoundCueCache,
  loadSoundEnginePrefs,
  playSoundCue,
  saveSoundEnginePrefs,
  subscribeSoundEnginePrefs,
  SOUND_CUE_SLOTS,
  type SoundEnginePrefs,
} from "../../lib/notifications/soundEngine";

export function SoundPacksPanel() {
  const [packs, setPacks] = useState<SoundPackInfo[]>([]);
  const [prefs, setPrefs] = useState<SoundEnginePrefs>(() =>
    loadSoundEnginePrefs()
  );
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refreshPacks = useCallback(async () => {
    setLoading(true);
    try {
      clearSoundCueCache();
      const found = await listSoundPacks();
      setPacks(found);
      setPrefs((prev) => {
        if (
          prev.activePackId &&
          !found.some((p) => p.id === prev.activePackId)
        ) {
          const next = { ...prev, activePackId: found[0]?.id ?? null };
          saveSoundEnginePrefs(next);
          return next;
        }
        if (!prev.activePackId && found.length > 0) {
          const next = { ...prev, activePackId: found[0].id };
          saveSoundEnginePrefs(next);
          return next;
        }
        return prev;
      });
    } catch {
      setPacks([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshPacks();
    return subscribeSoundEnginePrefs(() => setPrefs(loadSoundEnginePrefs()));
  }, [refreshPacks]);

  const updatePrefs = (patch: Partial<SoundEnginePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveSoundEnginePrefs(next);
      return next;
    });
  };

  const activePack = packs.find((p) => p.id === prefs.activePackId) ?? null;

  const handleOpenFolder = async () => {
    try {
      const p = await openSoundPacksFolder();
      if (p) setStatusMsg(`Opened ${p}`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {prefs.enabled ? (
            <Volume2 className="w-4 h-4 text-accent-hi" />
          ) : (
            <VolumeX className="w-4 h-4 text-ink-tertiary" />
          )}
          <div>
            <h2 className="text-xs font-display font-semibold text-ink">
              Audio Cues &amp; Custom Sound Packs
            </h2>
            <p className="text-caption text-ink-secondary">
              Drop folders of <code>.ogg</code>, <code>.wav</code>, or{" "}
              <code>.mp3</code> cues into your soundpacks directory (Minecraft
              resource-pack style).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono-tabular text-micro">
          <button
            type="button"
            onClick={() => updatePrefs({ enabled: !prefs.enabled })}
            className={`px-2.5 py-1 border cursor-pointer ${
              prefs.enabled
                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                : "border-hairline bg-surface-canvas text-ink-secondary"
            }`}
          >
            {prefs.enabled ? "Audio ON" : "Muted"}
          </button>
          <button
            type="button"
            disabled={!prefs.enabled}
            onClick={() =>
              updatePrefs({ uiSoundsEnabled: !prefs.uiSoundsEnabled })
            }
            title="Toggle tactile UI click, tab, and toggle sounds"
            className={`px-2.5 py-1 border cursor-pointer disabled:opacity-40 ${
              prefs.uiSoundsEnabled
                ? "border-accent/45 bg-accent/10 text-accent-hi"
                : "border-hairline bg-surface-canvas text-ink-secondary"
            }`}
          >
            {prefs.uiSoundsEnabled ? "UI Clicks ON" : "UI Clicks OFF"}
          </button>
          <button
            type="button"
            onClick={() => updatePrefs({ musicEnabled: !prefs.musicEnabled })}
            title="Loop ambient.(ogg|wav|mp3) from the active sound pack"
            className={`px-2.5 py-1 border cursor-pointer ${
              prefs.musicEnabled
                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                : "border-hairline bg-surface-canvas text-ink-secondary"
            }`}
          >
            {prefs.musicEnabled ? "Ambient ON" : "Ambient OFF"}
          </button>
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-accent/45 bg-accent/10 text-accent-hi hover:bg-accent/20 cursor-pointer"
          >
            <FolderOpen className="w-3 h-3" />
            <span>Open Soundpacks Folder</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshPacks()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Active Pack Selector + Aligned SFX / Ambient Volume Sliders */}
      <div className="relic-inset p-3 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-x-5 gap-y-2.5 items-center font-mono-tabular text-caption">
        <label className="flex items-center gap-2 text-ink-secondary min-w-0">
          <span className="uppercase text-micro text-ink-tertiary w-14 shrink-0">
            Pack:
          </span>
          <select
            value={prefs.activePackId ?? ""}
            onChange={(e) =>
              updatePrefs({ activePackId: e.target.value || null })
            }
            className="flex-1 min-w-0 bg-surface-canvas border border-hairline px-2.5 py-1 text-xs text-ink cursor-pointer"
          >
            {packs.length === 0 ? (
              <option value="">No packs installed yet</option>
            ) : (
              <>
                <option value="">None (Silent)</option>
                {packs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.cues.length} cues)
                  </option>
                ))}
              </>
            )}
          </select>
        </label>

        <label className="flex items-center gap-2 text-ink-secondary">
          <span className="uppercase text-micro text-ink-tertiary w-14 shrink-0">
            SFX Vol:
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={prefs.volume}
            onChange={(e) => updatePrefs({ volume: Number(e.target.value) })}
            className="w-28 accent-accent cursor-pointer"
          />
          <span className="w-9 text-right text-ink">
            {Math.round(prefs.volume * 100)}%
          </span>
        </label>

        {(() => {
          const ambientCues = (activePack?.cues ?? []).filter(
            (c) => c === "ambient" || c.startsWith("ambient_")
          );
          if (ambientCues.length === 0) return null;
          const formatAmb = (c: string) =>
            c === "ambient"
              ? "Default Ambient"
              : c
                  .replace(/^ambient_/, "")
                  .replace(/_/g, " ")
                  .replace(/\b\w/g, (ch) => ch.toUpperCase());
          const selectedCue = ambientCues.includes(prefs.musicCue)
            ? prefs.musicCue
            : ambientCues[0];
          return (
            <>
              <label className="flex items-center gap-2 text-ink-secondary min-w-0">
                <span className="uppercase text-micro text-ink-tertiary w-14 shrink-0">
                  Ambient:
                </span>
                <select
                  value={selectedCue}
                  onChange={(e) => updatePrefs({ musicCue: e.target.value })}
                  className="flex-1 min-w-0 bg-surface-canvas border border-hairline px-2.5 py-1 text-xs text-ink cursor-pointer"
                >
                  {ambientCues.map((c) => (
                    <option key={c} value={c}>
                      {formatAmb(c)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-ink-secondary">
                <span className="uppercase text-micro text-ink-tertiary w-14 shrink-0">
                  Amb Vol:
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={prefs.musicVolume}
                  onChange={(e) =>
                    updatePrefs({ musicVolume: Number(e.target.value) })
                  }
                  className="w-28 accent-accent cursor-pointer"
                />
                <span className="w-9 text-right text-ink">
                  {Math.round(prefs.musicVolume * 100)}%
                </span>
              </label>
            </>
          );
        })()}
      </div>

      {activePack && (activePack.author || activePack.description) && (
        <div className="text-caption text-ink-secondary px-1">
          {activePack.description}
          {activePack.author && (
            <span className="text-ink-tertiary ml-2 font-mono-tabular">
              by {activePack.author}
            </span>
          )}
        </div>
      )}

      {/* Recognized Event Cue Slots */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono-tabular">
        {SOUND_CUE_SLOTS.map((slot) => {
          const hasCue = activePack?.cues.includes(slot.cue) ?? false;
          return (
            <div
              key={slot.cue}
              className={`px-2.5 py-2 border flex items-center justify-between gap-2 ${
                hasCue
                  ? "border-line-strong bg-surface-inset"
                  : "border-hairline bg-surface-canvas opacity-70"
              }`}
            >
              <div className="min-w-0">
                <div className="text-micro font-display font-medium text-ink truncate">
                  {slot.label}
                </div>
                <div className="text-micro text-ink-tertiary truncate">
                  {slot.cue}.(ogg|wav|mp3)
                </div>
              </div>
              <button
                type="button"
                data-sound-preview="true"
                disabled={!hasCue || !prefs.enabled}
                onClick={() => void playSoundCue(slot.cue)}
                title={
                  hasCue
                    ? `Preview ${slot.cue}`
                    : `Drop ${slot.cue}.ogg/.wav/.mp3 into the pack folder`
                }
                className="p-1.5 border border-line-strong bg-surface-elevated text-accent-hi hover:border-accent disabled:opacity-30 cursor-pointer shrink-0"
              >
                <Play className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {statusMsg && (
        <div className="text-micro font-mono-tabular text-ink-secondary">
          {statusMsg}
        </div>
      )}
    </section>
  );
}
