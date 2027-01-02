import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Search, Star, Trash2, Type, X } from "lucide-react";

interface DevFontEntry {
  id: string;
  pack: string;
  family: string;
  fileName: string;
  variant: string;
  url: string;
}

type DocumentArchetypeId =
  | "briefing"
  | "directive"
  | "transcript"
  | "charter"
  | "personal_log";

interface DocumentArchetype {
  id: DocumentArchetypeId;
  label: string;
  mood: string;
  stamp: string;
  title: string;
  meta: string;
  paragraphs: string[];
  telemetryLine: string;
}

const SHORTLIST_STORAGE_KEY = "airelic.dev.fontShortlist.v1";

const DOCUMENT_ARCHETYPES: DocumentArchetype[] = [
  {
    id: "briefing",
    label: "Briefing",
    mood: "YTEC Neo-Corporate",
    stamp: "YKE TECHNOLOGIES // COLONY BRIEFING // ERA II",
    title: "HIP 88323 Orbital Logistics & Refinery Alignment",
    meta: "System 560182888811 | Distribution: YTEC Architects & Haulers | 3312-04-17",
    paragraphs: [
      "Primary construction depots around HIP 88323 A 2 remain on schedule under the Two-Light Accord. All orbital refineries are operating within nominal thermal bands, and zero economy cannibalization has been recorded across the inner belt.",
      "Commanders assigned to heavy freight rotations should prioritize Steel, Titanium, and CMM Composites from verified regional exchanges. Verify carrier jump windows prior to docking at YTEC Forward Base.",
    ],
    telemetryLine: "REF 560182888811  |  CARGO 14,820 t  |  0123456789  |  DELTA +4.82%",
  },
  {
    id: "directive",
    label: "Directive",
    mood: "Cyberpunk / Salvage Terminal",
    stamp: "DIRECTIVE 09-SIGMA // CONTAINMENT CORE // RESTRICTED",
    title: "AI Relic Thermal Isolation & Loopback Charter",
    meta: "Node: CALIFORNIA-SALVAGE-04 | Clearance: YTEC Admin | Status: CONTAINED",
    paragraphs: [
      "Core suspension coils must hold blackbody containment below 1,840 K during deep archive indexing. Outbound relays to external networks remain physically severed; all telemetry stays inside the squadron enclave.",
      "Any anomalous signal burst originating from the salvaged processor matrix must be logged verbatim to the local vault and flagged for Architect review before the next maintenance cycle.",
    ],
    telemetryLine: "CORE 1,612 K  |  RELAY: ISOLATED  |  HASH 9F4A-C20E  |  0123456789",
  },
  {
    id: "transcript",
    label: "Transcript",
    mood: "Recovered Black-Box / Typewriter",
    stamp: "BLACK-BOX TRANSCRIPT // LISTENING POST 0417-B",
    title: "Recovered Carrier Comms — California Sector Fringe",
    meta: "Source: Encrypted Burst Audio | Signal Integrity: 84.2% | Verified by Cartographics",
    paragraphs: [
      "[03:14:09] HELM: Dropping out of supercruise two hundred kilometres off the beacon. Passive sensors show a dead hull drifting in the shadow of the ring, no transponder, faint thermal bleed from the aft bay.",
      "[03:14:42] OPS: Copy that. Keep weapons stowed and run a full composition scan before we launch limpets. Whatever they sealed inside that canister was meant to stay buried out here.",
    ],
    telemetryLine: "UTC 03:14:42  |  FREQ 142.84 MHz  |  SNR +18.4 dB  |  0123456789",
  },
  {
    id: "charter",
    label: "Charter",
    mood: "Imperial / Formal Decree",
    stamp: "FOUNDING CHARTER // YKE TECHNOLOGIES MINOR FACTION",
    title: "Articles of Stewardship for the HIP 88323 Colony",
    meta: "Ratified by Squadron Leadership | Pilots' Federation Registry: YTEC",
    paragraphs: [
      "Be it recorded across all orbital starports and surface settlements within HIP 88323 that YKE Technologies assumes permanent stewardship of regional trade lanes, scientific archives, and industrial infrastructure.",
      "Every commander bearing the squadron insignia pledges mutual aid in times of expansion, disciplined stewardship of shared fleet carriers, and faithful preservation of historical records for future generations.",
    ],
    telemetryLine: "ARTICLE IV, SEC. 2  |  REGISTRY YTEC-88323  |  YEAR 3312  |  0123456789",
  },
  {
    id: "personal_log",
    label: "Personal Log",
    mood: "Handwritten Captain's Script",
    stamp: "PERSONAL LOG // CMDR DYLAN DUVAL // CABIN ARCHIVE",
    title: "Quiet Watch Above the Second Ring",
    meta: "Aboard Fleet Carrier | Orbiting HIP 88323 A 2 | Late Shift",
    paragraphs: [
      "Finished the last aluminum run an hour past midnight. The viewport is nothing but amber dust and the pale blue reflection of the main star cutting across the ice belt. Hard to believe this whole system was empty rock a few months ago.",
      "Left a note for the morning crew on the construction manifest. If the next refinery comes online on time, we can finally push surveys out toward the outer gas giants before the weekend.",
    ],
    telemetryLine: "LOG ENTRY #047  |  HIP 88323 A 2  |  3312-04-17  |  0123456789",
  },
];

type ShortlistMap = Record<DocumentArchetypeId, string[]>;

function emptyShortlist(): ShortlistMap {
  return {
    briefing: [],
    directive: [],
    transcript: [],
    charter: [],
    personal_log: [],
  };
}

function loadShortlist(): ShortlistMap {
  try {
    const raw = localStorage.getItem(SHORTLIST_STORAGE_KEY);
    if (!raw) return emptyShortlist();
    const parsed = JSON.parse(raw) as Partial<ShortlistMap>;
    const base = emptyShortlist();
    for (const key of Object.keys(base) as DocumentArchetypeId[]) {
      if (Array.isArray(parsed[key])) {
        base[key] = parsed[key]!.filter((v): v is string => typeof v === "string");
      }
    }
    return base;
  } catch {
    return emptyShortlist();
  }
}

function cssFamilyForFont(font: DevFontEntry): string {
  const safe = font.id.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `DevAudition_${safe}`;
}

export interface FontAuditionLabModalProps {
  open: boolean;
  onClose: () => void;
}

export function FontAuditionLabModal({ open, onClose }: FontAuditionLabModalProps) {
  const [fonts, setFonts] = useState<DevFontEntry[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [packFilter, setPackFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [shortlistedOnly, setShortlistedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [archetypeId, setArchetypeId] = useState<DocumentArchetypeId>("briefing");
  const [fontSizePx, setFontSizePx] = useState(18);
  const [lineHeight, setLineHeight] = useState<"compact" | "standard" | "editorial">("standard");
  const [customLine, setCustomLine] = useState("");
  const [shortlist, setShortlist] = useState<ShortlistMap>(() => loadShortlist());
  const [copiedJson, setCopiedJson] = useState(false);
  const [loadedMap, setLoadedMap] = useState<Record<string, "loading" | "ready" | "error">>({});
  const inFlightRef = useRef<Set<string>>(new Set());

  const ensureFontLoaded = useCallback(async (font: DevFontEntry) => {
    if (inFlightRef.current.has(font.id)) return;
    inFlightRef.current.add(font.id);
    setLoadedMap((prev) =>
      prev[font.id] === "ready" ? prev : { ...prev, [font.id]: "loading" }
    );
    try {
      const cssName = cssFamilyForFont(font);
      const face = new FontFace(cssName, `url("${font.url}")`);
      const loaded = await face.load();
      document.fonts.add(loaded);
      setLoadedMap((prev) => ({ ...prev, [font.id]: "ready" }));
    } catch {
      setLoadedMap((prev) => ({ ...prev, [font.id]: "error" }));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingList(true);
    setListError(null);
    fetch("/__dev_fonts/index.json", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ count: number; fonts: DevFontEntry[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.fonts) ? data.fonts : [];
        setFonts(list);
        if (list.length > 0) {
          setSelectedId((prev) =>
            prev && list.some((f) => f.id === prev) ? prev : list[0].id
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setListError(
          `Could not load /__dev_fonts/index.json (${String(err)}). Ensure Vite dev server is running and .temp/FontPack01..03 exist.`
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    try {
      localStorage.setItem(SHORTLIST_STORAGE_KEY, JSON.stringify(shortlist));
    } catch {
      // ignore storage quota errors
    }
  }, [shortlist]);

  const packs = useMemo(() => {
    const set = new Set<string>();
    for (const f of fonts) set.add(f.pack);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [fonts]);

  const allShortlistedIds = useMemo(() => {
    const set = new Set<string>();
    for (const ids of Object.values(shortlist)) {
      for (const id of ids) set.add(id);
    }
    return set;
  }, [shortlist]);

  const filteredFonts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fonts.filter((f) => {
      if (packFilter !== "all" && f.pack !== packFilter) return false;
      if (shortlistedOnly && !allShortlistedIds.has(f.id)) return false;
      if (q) {
        const hay = `${f.family} ${f.fileName} ${f.variant} ${f.pack}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fonts, packFilter, shortlistedOnly, allShortlistedIds, search]);

  const selectedFont = useMemo(
    () => fonts.find((f) => f.id === selectedId) ?? filteredFonts[0] ?? null,
    [fonts, selectedId, filteredFonts]
  );

  // Load selected font + shortlisted fonts for the current archetype immediately.
  useEffect(() => {
    if (!open) return;
    if (selectedFont) {
      void ensureFontLoaded(selectedFont);
    }
    const activePicks = shortlist[archetypeId] ?? [];
    for (const id of activePicks) {
      const f = fonts.find((item) => item.id === id);
      if (f) void ensureFontLoaded(f);
    }
  }, [open, selectedFont, shortlist, archetypeId, fonts, ensureFontLoaded]);

  // Preload first 24 visible fonts in the filtered list so the sidebar renders live previews smoothly.
  useEffect(() => {
    if (!open || filteredFonts.length === 0) return;
    let cancelled = false;
    const slice = filteredFonts.slice(0, 24);
    const loadBatch = async () => {
      for (const f of slice) {
        if (cancelled) return;
        await ensureFontLoaded(f);
      }
    };
    void loadBatch();
    return () => {
      cancelled = true;
    };
  }, [open, filteredFonts, ensureFontLoaded]);

  // Keyboard shortcuts: Escape to close, ArrowUp / ArrowDown to step through filtered fonts.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (isInput || filteredFonts.length === 0) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = filteredFonts.findIndex((f) => f.id === selectedFont?.id);
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          idx < 0
            ? 0
            : (idx + delta + filteredFonts.length) % filteredFonts.length;
        setSelectedId(filteredFonts[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, filteredFonts, selectedFont]);

  const toggleStar = (fontId: string, arch: DocumentArchetypeId) => {
    setShortlist((prev) => {
      const current = prev[arch] ?? [];
      const exists = current.includes(fontId);
      return {
        ...prev,
        [arch]: exists
          ? current.filter((id) => id !== fontId)
          : [...current, fontId],
      };
    });
  };

  const clearShortlist = () => {
    setShortlist(emptyShortlist());
  };

  const handleCopyShortlist = async () => {
    const byId = new Map(fonts.map((f) => [f.id, f]));
    const payload = {
      exportedAt: new Date().toISOString(),
      archetypes: Object.fromEntries(
        DOCUMENT_ARCHETYPES.map((arch) => [
          arch.id,
          (shortlist[arch.id] ?? []).map((id) => {
            const f = byId.get(id);
            return f
              ? { id: f.id, pack: f.pack, family: f.family, fileName: f.fileName, variant: f.variant }
              : { id };
          }),
        ])
      ),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // fallback ignored
    }
  };

  if (!open) return null;

  const activeArchetype =
    DOCUMENT_ARCHETYPES.find((a) => a.id === archetypeId) ?? DOCUMENT_ARCHETYPES[0];
  const activeCssFamily = selectedFont
    ? `"${cssFamilyForFont(selectedFont)}", sans-serif`
    : undefined;
  const activeLineHeight =
    lineHeight === "compact" ? 1.4 : lineHeight === "editorial" ? 1.85 : 1.65;
  const isStarredForActive = selectedFont
    ? (shortlist[archetypeId] ?? []).includes(selectedFont.id)
    : false;
  const activeShortlistFonts = (shortlist[archetypeId] ?? [])
    .map((id) => fonts.find((f) => f.id === id))
    .filter((f): f is DevFontEntry => Boolean(f));

  return (
    <div className="fixed inset-0 z-[80] bg-surface-void/90 backdrop-blur-sm flex flex-col p-4">
      <div className="flex-1 min-h-0 flex flex-col bg-surface-panel border border-hairline shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="px-4 py-2.5 border-b border-hairline bg-surface-card flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Type className="w-4 h-4 text-status-active" />
            <div>
              <h2 className="text-sm font-semibold text-ink leading-tight">
                Font Audition Lab (Dev-Only)
              </h2>
              <p className="text-micro text-ink-tertiary">
                {fonts.length} font files across {packs.length} packs from .temp/ — Up/Down arrows step live
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-micro text-ink-secondary bg-surface-inset border border-hairline px-2 py-1">
              <span>Size</span>
              <input
                type="range"
                min={14}
                max={34}
                value={fontSizePx}
                onChange={(e) => setFontSizePx(Number(e.target.value))}
                className="w-20 accent-accent cursor-pointer"
              />
              <span className="font-mono text-ink w-8 text-right">{fontSizePx}px</span>
            </label>

            <div className="inline-flex border border-hairline bg-surface-inset text-micro">
              {(["compact", "standard", "editorial"] as const).map((lh) => (
                <button
                  key={lh}
                  type="button"
                  onClick={() => setLineHeight(lh)}
                  className={`px-2 py-1 capitalize cursor-pointer ${
                    lineHeight === lh
                      ? "bg-accent/20 text-accent-hi font-medium"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {lh}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleCopyShortlist()}
              disabled={allShortlistedIds.size === 0}
              className="px-2.5 py-1 text-micro border border-hairline bg-surface-inset hover:bg-surface-hover text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Copy your starred picks per document archetype as JSON"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3.5 h-3.5 text-status-complete" />
                  <span className="text-status-complete">Copied Shortlist ({allShortlistedIds.size})</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Copy Shortlist JSON ({allShortlistedIds.size})</span>
                </>
              )}
            </button>

            {allShortlistedIds.size > 0 && (
              <button
                type="button"
                onClick={clearShortlist}
                className="p-1.5 border border-hairline bg-surface-inset hover:bg-surface-hover text-ink-secondary hover:text-status-critical cursor-pointer"
                title="Clear all shortlisted stars"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 border border-hairline bg-surface-inset hover:bg-surface-hover text-ink-secondary hover:text-ink cursor-pointer"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Left Rail: Font Browser */}
          <div className="w-80 shrink-0 border-r border-hairline flex flex-col bg-surface-base">
            <div className="p-2.5 border-b border-hairline space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter family or variant..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-surface-inset border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setPackFilter("all")}
                  className={`px-2 py-0.5 text-micro border cursor-pointer ${
                    packFilter === "all"
                      ? "border-accent bg-accent/15 text-accent-hi"
                      : "border-hairline text-ink-secondary hover:text-ink"
                  }`}
                >
                  All ({fonts.length})
                </button>
                {packs.map((pack) => (
                  <button
                    key={pack}
                    type="button"
                    onClick={() => setPackFilter(pack)}
                    className={`px-2 py-0.5 text-micro border cursor-pointer ${
                      packFilter === pack
                        ? "border-accent bg-accent/15 text-accent-hi"
                        : "border-hairline text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {pack.replace("FontPack", "P")}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShortlistedOnly((v) => !v)}
                  className={`px-2 py-0.5 text-micro border inline-flex items-center gap-1 cursor-pointer ${
                    shortlistedOnly
                      ? "border-status-active bg-status-active/15 text-status-active"
                      : "border-hairline text-ink-secondary hover:text-ink"
                  }`}
                >
                  <Star className="w-3 h-3" />
                  <span>{allShortlistedIds.size}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-hairline/50">
              {loadingList && (
                <div className="p-4 text-xs text-ink-secondary">Scanning .temp/FontPack01..03...</div>
              )}
              {listError && (
                <div className="p-3 text-xs text-status-critical">{listError}</div>
              )}
              {!loadingList && !listError && filteredFonts.length === 0 && (
                <div className="p-4 text-xs text-ink-tertiary">
                  No matching fonts in current filter.
                </div>
              )}
              {filteredFonts.map((font) => {
                const isSelected = selectedFont?.id === font.id;
                const status = loadedMap[font.id];
                const starredArchs = DOCUMENT_ARCHETYPES.filter((a) =>
                  (shortlist[a.id] ?? []).includes(font.id)
                );
                return (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => setSelectedId(font.id)}
                    onMouseEnter={() => {
                      if (!status) void ensureFontLoaded(font);
                    }}
                    className={`w-full text-left px-3 py-2 cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-accent/15 border-l-2 border-l-accent"
                        : "hover:bg-surface-hover border-l-2 border-l-transparent"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-sm text-ink truncate"
                        style={
                          status === "ready"
                            ? { fontFamily: `"${cssFamilyForFont(font)}", sans-serif` }
                            : undefined
                        }
                      >
                        {font.family}
                      </span>
                      <span className="text-micro font-mono text-ink-tertiary shrink-0">
                        {font.pack.replace("FontPack", "P")}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="text-micro text-ink-secondary truncate">
                        {font.variant}
                      </span>
                      {starredArchs.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-micro text-status-active shrink-0">
                          <Star className="w-3 h-3 fill-current" />
                          <span>{starredArchs.map((a) => a.label).join(", ")}</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Stage: Live Document Preview */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-surface-void">
            {/* Archetype Selector Tabs */}
            <div className="px-4 py-2 border-b border-hairline bg-surface-card flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {DOCUMENT_ARCHETYPES.map((arch) => {
                  const active = arch.id === archetypeId;
                  const count = (shortlist[arch.id] ?? []).length;
                  return (
                    <button
                      key={arch.id}
                      type="button"
                      onClick={() => setArchetypeId(arch.id)}
                      className={`px-2.5 py-1 text-xs border cursor-pointer inline-flex items-center gap-1.5 ${
                        active
                          ? "border-accent bg-accent/15 text-accent-hi font-medium"
                          : "border-hairline bg-surface-inset text-ink-secondary hover:text-ink"
                      }`}
                    >
                      <span>{arch.label}</span>
                      {count > 0 && (
                        <span className="text-micro font-mono text-status-active">
                          ({count})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedFont && (
                <button
                  type="button"
                  onClick={() => toggleStar(selectedFont.id, archetypeId)}
                  className={`px-3 py-1 text-xs border inline-flex items-center gap-1.5 cursor-pointer ${
                    isStarredForActive
                      ? "border-status-active bg-status-active/20 text-status-active font-medium"
                      : "border-hairline bg-surface-inset text-ink hover:border-status-active hover:text-status-active"
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${isStarredForActive ? "fill-current" : ""}`} />
                  <span>
                    {isStarredForActive
                      ? `Shortlisted for ${activeArchetype.label}`
                      : `Star for ${activeArchetype.label}`}
                  </span>
                </button>
              )}
            </div>

            {/* Live Document Canvas */}
            <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
              {selectedFont ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-secondary">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-ink">{selectedFont.pack}</span>
                      <span>/</span>
                      <span className="text-ink font-medium">{selectedFont.family}</span>
                      <span className="text-ink-tertiary">({selectedFont.fileName})</span>
                    </div>
                    <span className="text-ink-tertiary">
                      Archetype: {activeArchetype.label} ({activeArchetype.mood})
                    </span>
                  </div>

                  {/* Simulated Document Sheet */}
                  <article className="max-w-3xl mx-auto p-6 bg-surface-panel border border-hairline shadow-lg space-y-4">
                    <div className="pb-3 border-b border-hairline/80 space-y-1">
                      <div className="text-micro font-mono uppercase tracking-wider text-accent-hi">
                        {activeArchetype.stamp}
                      </div>
                      <h3
                        className="text-ink font-semibold"
                        style={{
                          fontFamily: activeCssFamily,
                          fontSize: `${Math.round(fontSizePx * 1.5)}px`,
                          lineHeight: 1.25,
                        }}
                      >
                        {activeArchetype.title}
                      </h3>
                      <div className="text-micro text-ink-tertiary font-mono">
                        {activeArchetype.meta}
                      </div>
                    </div>

                    <div
                      className="space-y-4 text-ink"
                      style={{
                        fontFamily: activeCssFamily,
                        fontSize: `${fontSizePx}px`,
                        lineHeight: activeLineHeight,
                      }}
                    >
                      {activeArchetype.paragraphs.map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                      {customLine.trim() && (
                        <p className="pt-2 border-t border-hairline/60 text-accent-hi">
                          {customLine}
                        </p>
                      )}
                    </div>

                    <div
                      className="pt-3 border-t border-hairline/80 text-ink-secondary"
                      style={{
                        fontFamily: activeCssFamily,
                        fontSize: `${Math.max(13, fontSizePx - 2)}px`,
                      }}
                    >
                      {activeArchetype.telemetryLine}
                    </div>
                  </article>

                  {/* Custom Scratchpad Input */}
                  <div className="max-w-3xl mx-auto">
                    <input
                      type="text"
                      value={customLine}
                      onChange={(e) => setCustomLine(e.target.value)}
                      placeholder="Type custom roleplay text or numbers here to preview in this font..."
                      className="w-full px-3 py-2 text-xs bg-surface-inset border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                    />
                  </div>

                  {/* Active Archetype Shortlist Comparison Strip */}
                  {activeShortlistFonts.length > 0 && (
                    <div className="max-w-3xl mx-auto pt-2 space-y-2">
                      <div className="text-micro font-mono uppercase tracking-wider text-ink-secondary">
                        Shortlisted for {activeArchetype.label} ({activeShortlistFonts.length})
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {activeShortlistFonts.map((f) => (
                          <div
                            key={f.id}
                            onClick={() => setSelectedId(f.id)}
                            className={`p-3 border cursor-pointer bg-surface-panel ${
                              selectedFont.id === f.id
                                ? "border-accent"
                                : "border-hairline hover:border-ink-tertiary"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-micro font-mono text-ink-secondary truncate">
                                {f.pack} / {f.family} ({f.variant})
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleStar(f.id, archetypeId);
                                }}
                                className="text-status-active hover:text-status-critical cursor-pointer"
                                title="Remove from shortlist"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div
                              className="text-ink truncate"
                              style={{
                                fontFamily: `"${cssFamilyForFont(f)}", sans-serif`,
                                fontSize: `${Math.min(22, fontSizePx)}px`,
                                lineHeight: 1.35,
                              }}
                            >
                              {activeArchetype.title}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-6 text-xs text-ink-tertiary">
                  Select a font on the left to begin auditioning.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
