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
    <section className="relic-panel p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {prefs.enabled ? (
            <Volume2 className="w-4 h-4 text-[#6CC6FF]" />
          ) : (
            <VolumeX className="w-4 h-4 text-[#656E85]" />
          )}
          <div>
            <h2 className="text-xs font-display font-semibold text-[#EEF1F7]">
              Audio Cues &amp; Custom Sound Packs
            </h2>
            <p className="text-[11px] text-[#9AA3B8]">
              Drop folders of <code>.ogg</code>, <code>.wav</code>, or{" "}
              <code>.mp3</code> cues into your soundpacks directory (Minecraft
              resource-pack style).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono-tabular text-[10px]">
          <button
            type="button"
            onClick={() => updatePrefs({ enabled: !prefs.enabled })}
            className={`px-2.5 py-1 border cursor-pointer ${
              prefs.enabled
                ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                : "border-[#242936] bg-[#090A0D] text-[#8B93A7]"
            }`}
          >
            {prefs.enabled ? "Audio ON" : "Muted"}
          </button>
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#3B9EFF]/45 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 cursor-pointer"
          >
            <FolderOpen className="w-3 h-3" />
            <span>Open Soundpacks Folder</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshPacks()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2 py-1 border border-[#242936] bg-[#090A0D] text-[#9AA3B8] hover:text-[#EEF1F7] cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Active Pack Selector + Master Volume */}
      <div className="relic-inset p-3 flex flex-wrap items-center justify-between gap-3 font-mono-tabular text-[11px]">
        <label className="flex items-center gap-2 text-[#9AA3B8]">
          <span className="uppercase text-[10px] text-[#656E85]">Pack:</span>
          <select
            value={prefs.activePackId ?? ""}
            onChange={(e) =>
              updatePrefs({ activePackId: e.target.value || null })
            }
            className="bg-[#090A0D] border border-[#242936] px-2.5 py-1 text-xs text-[#EEF1F7] min-w-[200px] cursor-pointer"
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

        <label className="flex items-center gap-2 text-[#9AA3B8]">
          <span className="uppercase text-[10px] text-[#656E85]">Volume:</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={prefs.volume}
            onChange={(e) => updatePrefs({ volume: Number(e.target.value) })}
            className="w-28 accent-[#3B9EFF] cursor-pointer"
          />
          <span className="w-9 text-right text-[#EEF1F7]">
            {Math.round(prefs.volume * 100)}%
          </span>
        </label>
      </div>

      {activePack && (activePack.author || activePack.description) && (
        <div className="text-[11px] text-[#9AA3B8] px-1">
          {activePack.description}
          {activePack.author && (
            <span className="text-[#656E85] ml-2 font-mono-tabular">
              by {activePack.author}
            </span>
          )}
        </div>
      )}

      {/* Recognized Event Cue Slots */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2 font-mono-tabular">
        {SOUND_CUE_SLOTS.map((slot) => {
          const hasCue = activePack?.cues.includes(slot.cue) ?? false;
          return (
            <div
              key={slot.cue}
              className={`px-2.5 py-2 border flex items-center justify-between gap-2 ${
                hasCue
                  ? "border-[#2B3345] bg-[#0B0D12]"
                  : "border-[#1B202C] bg-[#07080B] opacity-70"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-display font-medium text-[#EEF1F7] truncate">
                  {slot.label}
                </div>
                <div className="text-[9px] text-[#656E85] truncate">
                  {slot.cue}.(ogg|wav|mp3)
                </div>
              </div>
              <button
                type="button"
                disabled={!hasCue || !prefs.enabled}
                onClick={() => void playSoundCue(slot.cue)}
                title={
                  hasCue
                    ? `Preview ${slot.cue}`
                    : `Drop ${slot.cue}.ogg/.wav/.mp3 into the pack folder`
                }
                className="p-1.5 border border-[#2B3345] bg-[#141821] text-[#6CC6FF] hover:border-[#3B9EFF] disabled:opacity-30 cursor-pointer shrink-0"
              >
                <Play className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {statusMsg && (
        <div className="text-[10px] font-mono-tabular text-[#8B93A7]">
          {statusMsg}
        </div>
      )}
    </section>
  );
}
