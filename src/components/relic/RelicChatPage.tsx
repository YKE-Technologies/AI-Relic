import { useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  Compass,
  Cpu,
  Crosshair,
  FolderOpen,
  Lock,
  Play,
  Send,
  Settings,
  Ship,
  Square,
  Trash2,
  Truck,
} from "lucide-react";
import {
  clearDevForumMessages,
  getRelicTranscriptsPath,
  listDevForumMessages,
  postDevForumMessage,
  queryAiCore,
  rateRelicTurn,
  setAiCoreEnabled,
  startAiCoreVerified,
  stopAiCore,
  subscribeDevForumMessages,
} from "../../lib/ipc";
import type { DevForumMessage, RelicTurnRating } from "../../lib/types";
import {
  aggregateActiveDepots,
  evaluateConstructionPlan,
} from "../../lib/trailblazers/planner";
import { formatAppContextForNadir } from "../../lib/telemetry/appContext";
import { useAppStore } from "../../store/appStore";

export function RelicChatPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const aiCoreStatus = useAppStore((s) => s.aiCoreStatus);
  const entries = useAppStore((s) => s.relicChatEntries);
  const appendRelicChatEntry = useAppStore((s) => s.appendRelicChatEntry);
  const setRelicChatEntryRating = useAppStore((s) => s.setRelicChatEntryRating);
  const clearRelicChatEntries = useAppStore((s) => s.clearRelicChatEntries);
  const setAiCoreStatus = useAppStore((s) => s.setAiCoreStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const setEpochUtcS = useAppStore((s) => s.setEpochUtcS);
  const syncEpochNow = useAppStore((s) => s.syncEpochNow);
  const epochUtcS = useAppStore((s) => s.epochUtcS);

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [sidecarBusy, setSidecarBusy] = useState(false);
  const [sidecarErr, setSidecarErr] = useState<string | null>(null);
  const [transcriptsPath, setTranscriptsPath] = useState<string>("");
  const [flaggingId, setFlaggingId] = useState<string | null>(null);
  const [flagKind, setFlagKind] = useState<RelicTurnRating>("off_voice");
  const [flagNote, setFlagNote] = useState("");
  const [flagIdeal, setFlagIdeal] = useState("");
  const [chatMode, setChatMode] = useState<"direct" | "forum">("direct");
  const [forumMessages, setForumMessages] = useState<DevForumMessage[]>([]);
  const [forumPingNadir, setForumPingNadir] = useState(true);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 60);
    if (import.meta.env.DEV) {
      void getRelicTranscriptsPath()
        .then(setTranscriptsPath)
        .catch(() => {});
      void listDevForumMessages()
        .then(setForumMessages)
        .catch(() => {});
      let cleanup: (() => void) | null = null;
      void subscribeDevForumMessages((msg) => {
        setForumMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
        );
      }).then((fn) => {
        cleanup = fn;
      });
      return () => {
        if (cleanup) cleanup();
      };
    }
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, forumMessages, chatMode, busy]);

  const shipCargoMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const item of snapshot?.pilot.cargo ?? []) {
      m.set(item.symbol, (m.get(item.symbol) ?? 0) + item.count);
    }
    return m;
  }, [snapshot?.pilot.cargo]);

  const pushEntry = (
    role: "user" | "relic",
    text: string,
    toolTag?: string,
    modeTag?: string,
    turnId?: string,
    thinking?: string
  ) => {
    appendRelicChatEntry({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role,
      text,
      thinking,
      toolTag,
      modeTag,
      turnId,
      ts: new Date().toISOString().slice(11, 19),
    });
  };

  const submitRating = async (
    entryId: string,
    turnId: string,
    rating: RelicTurnRating,
    note?: string,
    idealReply?: string
  ) => {
    try {
      await rateRelicTurn(turnId, rating, note, idealReply);
      setRelicChatEntryRating(entryId, rating);
      if (flaggingId === entryId) {
        setFlaggingId(null);
        setFlagNote("");
        setFlagIdeal("");
      }
    } catch {
      // Ignore logging errors in non-Tauri preview
    }
  };

  /** Executes strictly one of the 5 whitelisted reversible Relic tools against live local state. */
  const executeWhitelistedTool = (
    tool: string,
    args: Record<string, unknown> = {}
  ): string => {
    const bodies = snapshot?.bodies ?? [];
    const depots = snapshot?.depots ?? [];
    const carriers = snapshot?.carriers ?? [];
    const plans = snapshot?.plans ?? [];
    const shipCap = snapshot?.activeProfile?.shipCargoCapacity ?? 720;

    if (tool === "query_depot_bottleneck") {
      const agg = aggregateActiveDepots(depots, carriers, shipCargoMap);
      if (agg.length === 0) {
        return "No active HIP 88323 construction depots require materials right now.";
      }
      const totalNet = agg.reduce((s, r) => s + r.netDeficit, 0);
      const top5 = agg
        .slice(0, 5)
        .map(
          (r, i) =>
            `${i + 1}. ${r.name}: ${r.netDeficit.toLocaleString()} t net (${Math.ceil(r.netDeficit / shipCap)} runs @ ${shipCap}t)`
        )
        .join("\n");
      return `Active Depots: ${depots.filter((d) => !d.complete && !d.failed).length} · Total Net Deficit: ${totalNet.toLocaleString()} t\nTop Bottlenecks:\n${top5}`;
    }

    if (tool === "query_carrier_staging") {
      const hip = carriers.filter(
        (c) => c.currentSystem?.toUpperCase() === "HIP 88323"
      );
      if (hip.length === 0) {
        return `No Fleet Carriers currently recorded in HIP 88323 (${carriers.length} tracked overall).`;
      }
      const bodyById = new Map(bodies.map((b) => [b.bodyId, b.name]));
      const lines = hip.map((c) => {
        const parked =
          c.parkedBodyId != null
            ? (bodyById.get(c.parkedBodyId) ?? `Body #${c.parkedBodyId}`)
            : "Unassigned orbit";
        const cap =
          c.cargoUsed != null && c.totalCapacity != null
            ? `${c.cargoUsed.toLocaleString()}/${c.totalCapacity.toLocaleString()} t`
            : "manifest pending";
        return `• ${c.callsign}${c.name ? ` (${c.name})` : ""} @ ${parked} · ${cap}${c.tritium != null ? ` · Tritium ${c.tritium}t` : ""}`;
      });
      return `Staged HIP 88323 Carriers (${hip.length}):\n${lines.join("\n")}`;
    }

    if (tool === "simulate_slot_plan") {
      if (!catalog) return "Trailblazers facility catalog not loaded.";
      const ledger = evaluateConstructionPlan(plans, catalog, bodies);
      const warnText =
        ledger.warnings.length > 0
          ? `\nWarnings:\n${ledger.warnings.map((w) => `• ${w}`).join("\n")}`
          : "\nAll Tier 2 / Tier 3 point balances and prerequisites are valid.";
      return `Planned/Built Slots: ${plans.length} · T2 Net: ${ledger.t2Balance >= 0 ? `+${ledger.t2Balance}` : ledger.t2Balance} · T3 Net: ${ledger.t3Balance >= 0 ? `+${ledger.t3Balance}` : ledger.t3Balance}\nNext Major Port Cost: ${ledger.nextTier2PortCost} T2 / ${ledger.nextTier3PortCost} T3 · Est. Haul: ~${ledger.totalEstimatedTons.toLocaleString()} t${warnText}`;
    }

    if (tool === "focus_body") {
      const query = String(args.bodyName ?? args.body ?? args.name ?? "")
        .trim()
        .toLowerCase();
      const target =
        bodies.find((b) => b.name.toLowerCase() === query) ??
        bodies.find(
          (b) =>
            b.name.replace(/^hip 88323\s*/i, "").toLowerCase() === query
        ) ??
        bodies.find((b) => b.name.toLowerCase().includes(query) && query.length > 0);
      if (!target) {
        return `Could not match HIP 88323 body "${query || "?"}". Try e.g. "focus BC 1", "focus A 8", or "focus B 3".`;
      }
      setSelectedBodyId(target.bodyId);
      setActiveView("map3d");
      requestCameraFocus("selected_body", target.bodyId);
      return `Camera locked onto ${target.name} (ID #${target.bodyId}, ${target.subType ?? target.bodyType}).`;
    }

    if (tool === "set_map_epoch") {
      if (typeof args.offsetHours === "number" && Number.isFinite(args.offsetHours)) {
        if (args.offsetHours === 0) {
          syncEpochNow();
          setActiveView("map3d");
          return "4D orbital epoch snapped back to live Galactic UTC.";
        }
        setEpochUtcS(epochUtcS + args.offsetHours * 3600);
        setActiveView("map3d");
        return `Shifted 4D System Map epoch by ${args.offsetHours > 0 ? "+" : ""}${args.offsetHours}H.`;
      }
      const raw = String(args.offset ?? args.epoch ?? "now").trim().toLowerCase();
      if (raw === "now" || raw === "live") {
        syncEpochNow();
        setActiveView("map3d");
        return "4D orbital epoch snapped back to live Galactic UTC.";
      }
      const m = /^([+-]?\d+(?:\.\d+)?)\s*(h|hr|d|day|days|y|yr|year|years)$/.exec(raw);
      if (m) {
        const val = Number(m[1]);
        const unit = m[2];
        const mult = unit.startsWith("h")
          ? 3600
          : unit.startsWith("d")
            ? 86_400
            : 365.25 * 86_400;
        setEpochUtcS(epochUtcS + val * mult);
        setActiveView("map3d");
        return `Shifted 4D System Map epoch by ${raw.toUpperCase()}.`;
      }
      return `Unrecognized epoch offset "${raw}". Try "+30d", "+1y", "-7d", or "now".`;
    }

    return `Blocked unsupported tool "${tool}".`;
  };

  const compactContext = useMemo(() => {
    const depots = (snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed);
    const agg = aggregateActiveDepots(
      snapshot?.depots ?? [],
      snapshot?.carriers ?? [],
      shipCargoMap
    );
    const top = agg
      .slice(0, 6)
      .map((r) => `${r.name}: ${r.netDeficit.toLocaleString()} t`)
      .join(", ");
    const hipCarriers = (snapshot?.carriers ?? [])
      .filter((c) => c.currentSystem?.toUpperCase() === "HIP 88323")
      .map((c) => `${c.callsign} (${c.cargoUsed ?? "?"}/${c.totalCapacity ?? "?"} t)`)
      .join(", ");
    const bgs = snapshot?.systemBgs;
    const bgsParts: string[] = [];
    if (bgs) {
      const topFactions = [...bgs.factions]
        .sort((a, b) => b.influence - a.influence)
        .slice(0, 3)
        .map((f) => {
          const pct = (f.influence * 100).toFixed(1);
          const st = f.activeStates.length > 0 ? `, Active: ${f.activeStates.join("/")}` : "";
          return `${f.name} (${pct}%${st})`;
        })
        .join("; ");
      if (topFactions) bgsParts.push(`Factions: ${topFactions}`);
      if (bgs.population > 0) bgsParts.push(`Population: ${bgs.population.toLocaleString()}`);
      const econ = bgs.secondEconomy ? `${bgs.economy} / ${bgs.secondEconomy}` : bgs.economy;
      if (econ) bgsParts.push(`Economy: ${econ}`);
      if (bgs.security) bgsParts.push(`Security: ${bgs.security}`);
    }
    bgsParts.push(`Active Depots: ${depots.length}`);
    if (top) bgsParts.push(`Top Net Shortages: ${top}`);
    if (hipCarriers) bgsParts.push(`Carriers In HIP 88323: ${hipCarriers}`);
    bgsParts.push(`Planned Slots: ${snapshot?.plans.length ?? 0}`);
    bgsParts.push(`Layer: ${snapshot?.activeLayer ?? "local"}`);
    return bgsParts.join("; ");
  }, [snapshot, shipCargoMap]);

  const handleSubmit = async (rawPrompt: string) => {
    const text = rawPrompt.trim();
    if (!text || busy) return;
    setInput("");
    pushEntry("user", text);

    const lower = text.toLowerCase();

    if (aiCoreStatus?.enabled && aiCoreStatus.running) {
      setBusy(true);
      try {
        const fullContext = `${formatAppContextForNadir()}; ${compactContext}`;
        const res = await queryAiCore(text, fullContext);
        if (res.toolCall) {
          const toolOut = executeWhitelistedTool(
            res.toolCall.tool,
            (res.toolCall.args ?? {}) as Record<string, unknown>
          );
          pushEntry(
            "relic",
            `${res.reply}\n\n${toolOut}`,
            res.toolCall.tool,
            "LOCAL LLM · 127.0.0.1",
            res.turnId ?? undefined,
            res.thinking ?? undefined
          );
        } else {
          pushEntry(
            "relic",
            res.reply,
            undefined,
            "LOCAL LLM · 127.0.0.1",
            res.turnId ?? undefined,
            res.thinking ?? undefined
          );
        }
      } catch (e) {
        pushEntry(
          "relic",
          `Sidecar query failed: ${e instanceof Error ? e.message : String(e)}`,
          undefined,
          "LLM ERROR"
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    // Deterministic offline command router while sidecar is starting or stopped
    if (lower.startsWith("focus ") || lower.startsWith("jump ") || lower.startsWith("go to ")) {
      const target = text.replace(/^(focus|jump|go to)\s+/i, "");
      const out = executeWhitelistedTool("focus_body", { body: target });
      pushEntry("relic", out, "focus_body", "DETERMINISTIC");
      return;
    }
    if (lower.startsWith("epoch ") || lower.startsWith("time ") || lower === "now") {
      const offset = lower === "now" ? "now" : text.replace(/^(epoch|time)\s+/i, "");
      const out = executeWhitelistedTool("set_map_epoch", { offset });
      pushEntry("relic", out, "set_map_epoch", "DETERMINISTIC");
      return;
    }
    if (lower.includes("carrier") || lower.includes("tritium") || lower.includes("staged")) {
      const out = executeWhitelistedTool("query_carrier_staging");
      pushEntry("relic", out, "query_carrier_staging", "DETERMINISTIC");
      return;
    }
    if (lower.includes("plan") || lower.includes("point") || lower.includes("t2") || lower.includes("t3") || lower.includes("slot")) {
      const out = executeWhitelistedTool("simulate_slot_plan");
      pushEntry("relic", out, "simulate_slot_plan", "DETERMINISTIC");
      return;
    }
    if (lower.includes("depot") || lower.includes("bottleneck") || lower.includes("haul") || lower.includes("need") || lower.includes("shortage")) {
      const out = executeWhitelistedTool("query_depot_bottleneck");
      pushEntry("relic", out, "query_depot_bottleneck", "DETERMINISTIC");
      return;
    }

    pushEntry(
      "relic",
      aiCoreStatus?.starting
        ? "Local llama-server sidecar is verifying SHA-256 checksums and loading Nadir weights. Retry in a few seconds, or use any deterministic diagnostic tool on the right."
        : "Local llama-server sidecar is in standby. Click Start Verified in the right panel (or check artifact paths in Settings), or use a deterministic command: bottleneck, carriers, plan, focus BC 1, epoch +30d.",
      undefined,
      aiCoreStatus?.starting ? "VERIFYING" : "STANDBY"
    );
  };

  const handleStartSidecar = async () => {
    setSidecarBusy(true);
    setSidecarErr(null);
    try {
      const binSha =
        aiCoreStatus?.pinnedBinarySha256 ??
        "623d1f00c4531e2bf5f23a54131297eb614f3c832444cf978b983caaf69c5f40";
      const modSha =
        aiCoreStatus?.pinnedModelSha256 ??
        "ce3fd0c011112768ceca9e118429a39bfed2c68f8694f40512d95a57270fc6cf";
      const st = await startAiCoreVerified(binSha, modSha);
      setAiCoreStatus(st);
    } catch (e) {
      setSidecarErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSidecarBusy(false);
    }
  };

  const handleStopSidecar = async () => {
    setSidecarBusy(true);
    setSidecarErr(null);
    try {
      const st = await stopAiCore();
      setAiCoreStatus(st);
    } catch (e) {
      setSidecarErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSidecarBusy(false);
    }
  };

  const llmLive = Boolean(aiCoreStatus?.enabled && aiCoreStatus?.running);
  const llmStarting = Boolean(aiCoreStatus?.enabled && aiCoreStatus?.starting && !aiCoreStatus?.running);
  const activeProfile = snapshot?.activeProfile;
  const activeDepotsCount = (snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed).length;
  const hipCarriersCount = (snapshot?.carriers ?? []).filter(
    (c) => c.currentSystem?.toUpperCase() === "HIP 88323"
  ).length;
  const displayedError = sidecarErr ?? aiCoreStatus?.lastError ?? null;

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden font-mono-tabular">
      {/* Main Full-Page Chat Column */}
      <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#090A0D]/75">
        {/* Top Control Bar */}
        <div className="px-5 py-3 border-b border-[#242936] bg-[#101218]/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Cpu
              className={`w-4 h-4 shrink-0 ${
                llmLive
                  ? "text-[#6CC6FF]"
                  : llmStarting
                    ? "text-[#D99B38]"
                    : "text-[#F04E5E]"
              }`}
            />
            <span className="text-xs uppercase tracking-[0.16em] text-[#EDF2FA] font-semibold">
              Nadir (NDR-11)
            </span>
            <span
              className={`px-2 py-0.5 text-[10px] uppercase border ${
                llmLive
                  ? "border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                  : llmStarting
                    ? "border-[#D99B38]/50 bg-[#D99B38]/15 text-[#D99B38]"
                    : "border-[#D93848]/45 bg-[#D93848]/12 text-[#F04E5E]"
              }`}
            >
              {llmLive
                ? `LOCAL LLM · ${aiCoreStatus?.boundEndpoint ?? "127.0.0.1"}`
                : llmStarting
                  ? "VERIFYING SHA-256 & LOADING..."
                  : "SIDECAR STANDBY"}
            </span>
            <span className="px-1.5 py-0.5 text-[10px] uppercase border border-[#242936] bg-[#090A0D] text-[#8B93A7]">
              {(aiCoreStatus?.computeMode ?? "cpu").toUpperCase()}
            </span>
            {activeProfile && (
              <span className="hidden sm:inline text-[10px] text-[#5A6275]">
                ACCOUNT:{" "}
                <span className="text-[#8B93A7]">
                  {activeProfile.handle ? `@${activeProfile.handle}` : activeProfile.cmdrName}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {import.meta.env.DEV && (
              <div className="inline-flex border border-[#242936] bg-[#090A0D] text-[10px] uppercase">
                <button
                  type="button"
                  onClick={() => setChatMode("direct")}
                  className={`px-2 py-1 cursor-pointer ${
                    chatMode === "direct"
                      ? "bg-[#3B9EFF]/20 text-[#6CC6FF]"
                      : "text-[#8B93A7] hover:text-[#EDF2FA]"
                  }`}
                >
                  Direct
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode("forum")}
                  className={`px-2 py-1 border-l border-[#242936] cursor-pointer ${
                    chatMode === "forum"
                      ? "bg-[#4FB39A]/20 text-[#4FB39A]"
                      : "text-[#8B93A7] hover:text-[#EDF2FA]"
                  }`}
                >
                  Dev Forum ({forumMessages.length})
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                if (import.meta.env.DEV && chatMode === "forum") {
                  void clearDevForumMessages().then(() => setForumMessages([]));
                } else {
                  clearRelicChatEntries();
                }
              }}
              title="Clear visible chat history (saved local JSONL transcripts are untouched)"
              className="px-2.5 py-1 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear View</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-2.5 py-1 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3 h-3" />
              <span>Core Settings</span>
            </button>
          </div>
        </div>

        {/* Scrollable Transcript Feed */}
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          <div className="max-w-4xl mx-auto w-full space-y-3">
            {import.meta.env.DEV && chatMode === "forum" ? (
              forumMessages.length === 0 ? (
                <div className="p-4 border border-[#242936] bg-[#101218] text-[11px] text-[#8B93A7] space-y-1">
                  <div className="text-[#4FB39A] uppercase tracking-[0.14em] text-[10px]">
                    Dev-Only 3-Way Relic Forum · Stripped In Release
                  </div>
                  <div>
                    Messages posted here are readable and replyable by external MCP peers (e.g. Antigravity) when the Dev MCP Server is enabled in Settings &gt; AI Core.
                  </div>
                </div>
              ) : (
                forumMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3.5 border ${
                      msg.role === "user"
                        ? "bg-[#161922] border-[#32394B] ml-10 md:ml-20"
                        : msg.role === "peer"
                          ? "bg-[#0D1615] border-[#4FB39A]/50 mr-4 md:mr-14"
                          : "bg-[#101218] border-[#242936] mr-4 md:mr-14"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[#5A6275] mb-1.5">
                      <span className="inline-flex items-center gap-1.5">
                        {msg.role === "relic" && (
                          <Cpu className="w-3 h-3 text-[#F04E5E]" />
                        )}
                        <span
                          className={
                            msg.role === "user"
                              ? "text-[#6CC6FF]"
                              : msg.role === "peer"
                                ? "text-[#4FB39A]"
                                : "text-[#EDF2FA]"
                          }
                        >
                          {msg.sender}
                        </span>
                        {msg.role === "peer" && (
                          <span className="px-1.5 py-0.2 border border-[#4FB39A]/40 text-[#4FB39A]">
                            MCP PEER
                          </span>
                        )}
                      </span>
                      <span>{msg.ts}</span>
                    </div>
                    {msg.role === "relic" && msg.thinking && (
                      <details className="mb-2 border border-[#242936] bg-[#090A0D]/80 text-[11px] font-mono-tabular">
                        <summary className="px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[#8B93A7] hover:text-[#6CC6FF] cursor-pointer select-none">
                          Core Scratchpad ({msg.thinking.split(/\s+/).length} words)
                        </summary>
                        <div className="px-2.5 py-2 border-t border-[#242936]/70 text-[#8B93A7] whitespace-pre-wrap leading-relaxed">
                          {msg.thinking}
                        </div>
                      </details>
                    )}
                    <div className="whitespace-pre-wrap text-[12.5px] text-[#D4DAE6] leading-relaxed">
                      {msg.text}
                    </div>
                  </div>
                ))
              )
            ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className={`p-3.5 border ${
                  entry.role === "user"
                    ? "bg-[#161922] border-[#32394B] ml-10 md:ml-20"
                    : "bg-[#101218] border-[#242936] mr-4 md:mr-14"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[#5A6275] mb-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    {entry.role === "relic" && (
                      <Cpu className="w-3 h-3 text-[#F04E5E]" />
                    )}
                    <span
                      className={
                        entry.role === "user" ? "text-[#6CC6FF]" : "text-[#EDF2FA]"
                      }
                    >
                      {entry.role === "user"
                        ? activeProfile?.cmdrName ?? "CMDR"
                        : "NADIR · NDR-11"}
                    </span>
                    {entry.toolTag && (
                      <span className="px-1.5 py-0.2 border border-[#3B9EFF]/40 text-[#6CC6FF]">
                        {entry.toolTag}
                      </span>
                    )}
                  </span>
                  <span>
                    {entry.modeTag ? `${entry.modeTag} · ` : ""}
                    {entry.ts}
                  </span>
                </div>

                {entry.role === "relic" && entry.thinking && (
                  <details className="mb-2 border border-[#242936] bg-[#090A0D]/80 text-[11px] font-mono-tabular">
                    <summary className="px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[#8B93A7] hover:text-[#6CC6FF] cursor-pointer select-none">
                      Core Scratchpad ({entry.thinking.split(/\s+/).length} words)
                    </summary>
                    <div className="px-2.5 py-2 border-t border-[#242936]/70 text-[#8B93A7] whitespace-pre-wrap leading-relaxed">
                      {entry.thinking}
                    </div>
                  </details>
                )}

                <div className="whitespace-pre-wrap text-[12.5px] text-[#D4DAE6] leading-relaxed">
                  {entry.text}
                </div>

                {import.meta.env.DEV && entry.role === "relic" && entry.turnId && (
                  <div className="mt-2.5 pt-2 border-t border-[#1D2230] flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 text-[10px] uppercase">
                      <span className="text-[#5A6275]">
                        {entry.rating
                          ? `LOGGED · ${entry.rating.replace("_", " ")}`
                          : "SAVED TO LOCAL TRANSCRIPT"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void submitRating(entry.id, entry.turnId!, "good")
                          }
                          className={`px-2 py-0.5 border cursor-pointer ${
                            entry.rating === "good"
                              ? "border-[#4FB39A] bg-[#4FB39A]/15 text-[#4FB39A]"
                              : "border-[#242936] text-[#8B93A7] hover:border-[#4FB39A]/60 hover:text-[#4FB39A]"
                          }`}
                        >
                          Good
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFlaggingId(flaggingId === entry.id ? null : entry.id);
                            setFlagKind("off_voice");
                            setFlagNote("");
                            setFlagIdeal("");
                          }}
                          className={`px-2 py-0.5 border cursor-pointer ${
                            entry.rating && entry.rating !== "good"
                              ? "border-[#D93848] bg-[#D93848]/15 text-[#F04E5E]"
                              : "border-[#242936] text-[#8B93A7] hover:border-[#D93848]/60 hover:text-[#F04E5E]"
                          }`}
                        >
                          Flag
                        </button>
                      </div>
                    </div>

                    {flaggingId === entry.id && (
                      <div className="space-y-2 bg-[#090A0D] border border-[#242936] p-2.5 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          {(
                            [
                              ["off_voice", "Off-Voice"],
                              ["hallucination", "Hallucination"],
                              ["bad", "Other"],
                            ] as const
                          ).map(([k, lbl]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setFlagKind(k)}
                              className={`px-2 py-0.5 border text-[10px] uppercase cursor-pointer ${
                                flagKind === k
                                  ? "border-[#D93848] bg-[#D93848]/15 text-[#F04E5E]"
                                  : "border-[#242936] text-[#8B93A7]"
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={flagNote}
                          onChange={(e) => setFlagNote(e.target.value)}
                          placeholder="Short note (e.g. repeated phrase, wrong date)..."
                          className="w-full bg-[#101218] border border-[#242936] px-2.5 py-1.5 text-[11px] text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
                        />
                        <input
                          type="text"
                          value={flagIdeal}
                          onChange={(e) => setFlagIdeal(e.target.value)}
                          placeholder="Optional ideal reply for v2 DPO training..."
                          className="w-full bg-[#101218] border border-[#242936] px-2.5 py-1.5 text-[11px] text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setFlaggingId(null)}
                            className="px-2.5 py-1 border border-[#242936] text-[10px] uppercase text-[#8B93A7] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void submitRating(
                                entry.id,
                                entry.turnId!,
                                flagKind,
                                flagNote,
                                flagIdeal
                              )
                            }
                            className="px-2.5 py-1 border border-[#D93848]/70 bg-[#D93848]/15 text-[10px] uppercase text-[#F04E5E] cursor-pointer"
                          >
                            Save Flag
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
            )}

            {busy && (
              <div className="p-3 border border-[#3B9EFF]/35 bg-[#101218] mr-14 text-[11px] text-[#6CC6FF]">
                Nadir is processing over 127.0.0.1...
              </div>
            )}
          </div>
        </div>

        {/* Prompt Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (import.meta.env.DEV && chatMode === "forum") {
              const trimmed = input.trim();
              if (!trimmed || busy) return;
              setInput("");
              void (async () => {
                setBusy(true);
                try {
                  await postDevForumMessage(
                    "user",
                    activeProfile?.cmdrName ?? "CMDR",
                    trimmed
                  );
                  if (forumPingNadir && llmLive) {
                    const fullContext = `${formatAppContextForNadir()}; ${compactContext}`;
                    const res = await queryAiCore(trimmed, fullContext);
                    await postDevForumMessage(
                      "relic",
                      "NADIR · NDR-11",
                      res.reply,
                      res.thinking ?? null
                    );
                  }
                } catch (err) {
                  await postDevForumMessage(
                    "peer",
                    "SYSTEM",
                    `Forum error: ${err instanceof Error ? err.message : String(err)}`
                  );
                } finally {
                  setBusy(false);
                }
              })();
            } else {
              void handleSubmit(input);
            }
          }}
          className="px-5 py-3.5 border-t border-[#242936] bg-[#101218] shrink-0"
        >
          {import.meta.env.DEV && chatMode === "forum" && (
            <div className="max-w-4xl mx-auto w-full pb-2 flex items-center justify-between text-[10px] text-[#8B93A7]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forumPingNadir}
                  onChange={(e) => setForumPingNadir(e.target.checked)}
                  className="accent-[#4FB39A]"
                />
                <span>Also prompt Nadir (NDR-11) on send</span>
              </label>
              <span className="text-[#5A6275]">
                External MCP peers reply as emerald bubbles via post_relic_forum
              </span>
            </div>
          )}
          <div className="max-w-4xl mx-auto w-full flex items-end gap-2.5">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={
                import.meta.env.DEV && chatMode === "forum"
                  ? "Post to 3-way Dev Forum (CMDR + Nadir + MCP Peer)..."
                  : llmLive
                    ? "Message Nadir (NDR-11)... (Enter to send, Shift+Enter for newline)"
                    : "Sidecar in standby · run bottleneck, carriers, plan, focus BC 1, or epoch +30d..."
              }
              className="flex-1 resize-none bg-[#090A0D] border border-[#242936] px-3 py-2 text-xs text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="h-[54px] px-4 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 disabled:opacity-40 inline-flex items-center gap-2 text-[11px] uppercase tracking-wider cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </section>

      {/* Right Containment Telemetry & Tools Rail */}
      <aside className="w-72 xl:w-80 border-l border-[#242936] bg-[#101218]/90 hidden lg:flex flex-col overflow-y-auto p-3.5 space-y-3.5 shrink-0">
        {/* Sidecar Runtime Card */}
        <div className="border border-[#242936] bg-[#0D0F14] p-3 space-y-2.5">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#EDF2FA]">
            <span>Local Sidecar</span>
            <span
              className={
                llmLive
                  ? "text-[#4FB39A]"
                  : llmStarting
                    ? "text-[#D99B38]"
                    : "text-[#8B93A7]"
              }
            >
              {llmLive ? "ONLINE" : llmStarting ? "STARTING" : "STANDBY"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-y-1 text-[10px] text-[#8B93A7]">
            <span>llama-server.exe</span>
            <span
              className={`text-right ${
                aiCoreStatus?.binaryPresent ? "text-[#4FB39A]" : "text-[#F04E5E]"
              }`}
            >
              {aiCoreStatus?.binaryPresent ? "PRESENT" : "MISSING"}
            </span>
            <span>Nadir GGUF</span>
            <span
              className={`text-right ${
                aiCoreStatus?.modelPresent ? "text-[#4FB39A]" : "text-[#F04E5E]"
              }`}
            >
              {aiCoreStatus?.modelPresent ? "PRESENT" : "MISSING"}
            </span>
            <span>Lore Vault</span>
            <span
              className={`text-right ${
                aiCoreStatus?.vaultPresent ? "text-[#4FB39A]" : "text-[#8B93A7]"
              }`}
            >
              {aiCoreStatus?.vaultPresent ? "LINKED" : "OPTIONAL"}
            </span>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-[#242936]/70">
            <label className="block text-[9px] uppercase text-[#5A6275]">
              Compute Mode (Saved Per Account)
            </label>
            <select
              value={aiCoreStatus?.computeMode ?? "cpu"}
              disabled={sidecarBusy}
              onChange={async (e) => {
                setSidecarBusy(true);
                setSidecarErr(null);
                try {
                  const st = await setAiCoreEnabled(
                    true,
                    e.target.value as "cpu" | "vulkan"
                  );
                  setAiCoreStatus(st);
                } catch (err) {
                  setSidecarErr(err instanceof Error ? err.message : String(err));
                } finally {
                  setSidecarBusy(false);
                }
              }}
              className="w-full bg-[#090A0D] border border-[#242936] px-2 py-1 text-[10px] text-[#E6E8EE]"
            >
              <option value="cpu">CPU Only (Zero ED VRAM impact)</option>
              <option value="vulkan">Vulkan GPU Offload</option>
            </select>

            <div className="flex gap-2 pt-1">
              {!llmLive ? (
                <button
                  type="button"
                  disabled={sidecarBusy || llmStarting}
                  onClick={() => void handleStartSidecar()}
                  className="flex-1 px-2.5 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Play className="w-3 h-3" />
                  <span>{llmStarting ? "Starting..." : "Verify & Start"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sidecarBusy}
                  onClick={() => void handleStopSidecar()}
                  className="flex-1 px-2.5 py-1.5 border border-[#D93848]/50 bg-[#D93848]/10 text-[#F04E5E] hover:bg-[#D93848]/20 text-[10px] uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop Sidecar</span>
                </button>
              )}
            </div>
          </div>

          {displayedError && (
            <div className="p-2 border border-[#D93848]/50 bg-[#D93848]/10 text-[10px] text-[#FFD4D8] break-words">
              {displayedError}
            </div>
          )}
        </div>

        {/* Sandboxed UI Tools */}
        <div className="border border-[#242936] bg-[#0D0F14] p-3 space-y-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#EDF2FA]">
            <span>Sandboxed Tools</span>
            <span className="inline-flex items-center gap-1 text-[9px] text-[#5A6275]">
              <Lock className="w-2.5 h-2.5" />
              5 ALLOWED
            </span>
          </div>

          <div className="space-y-1.5 text-[10px]">
            <button
              type="button"
              onClick={() => {
                pushEntry("user", "Run depot bottleneck diagnostic");
                pushEntry(
                  "relic",
                  executeWhitelistedTool("query_depot_bottleneck"),
                  "query_depot_bottleneck",
                  "DETERMINISTIC"
                );
              }}
              className="w-full px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] flex items-center gap-2 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 text-[#D99B38] shrink-0" />
              <span>Depot Bottlenecks</span>
            </button>
            <button
              type="button"
              onClick={() => {
                pushEntry("user", "Inspect staged HIP 88323 carriers");
                pushEntry(
                  "relic",
                  executeWhitelistedTool("query_carrier_staging"),
                  "query_carrier_staging",
                  "DETERMINISTIC"
                );
              }}
              className="w-full px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] flex items-center gap-2 cursor-pointer"
            >
              <Ship className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
              <span>Staged Carriers</span>
            </button>
            <button
              type="button"
              onClick={() => {
                pushEntry("user", "Evaluate Trailblazers T2/T3 ledger");
                pushEntry(
                  "relic",
                  executeWhitelistedTool("simulate_slot_plan"),
                  "simulate_slot_plan",
                  "DETERMINISTIC"
                );
              }}
              className="w-full px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] flex items-center gap-2 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-[#4FB39A] shrink-0" />
              <span>Slot Plan Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => {
                pushEntry("user", "Focus System Map on BC 1");
                pushEntry(
                  "relic",
                  executeWhitelistedTool("focus_body", { body: "BC 1" }),
                  "focus_body",
                  "DETERMINISTIC"
                );
              }}
              className="w-full px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] flex items-center gap-2 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#3B9EFF] shrink-0" />
              <span>Focus Map: BC 1</span>
            </button>
            <button
              type="button"
              onClick={() => {
                pushEntry("user", "Project 4D orbits +30d");
                pushEntry(
                  "relic",
                  executeWhitelistedTool("set_map_epoch", { offset: "+30d" }),
                  "set_map_epoch",
                  "DETERMINISTIC"
                );
              }}
              className="w-full px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] flex items-center gap-2 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              <span>Project Epoch +30d</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry Fed Into Nadir */}
        <div className="border border-[#242936] bg-[#0D0F14] p-3 space-y-1.5 text-[10px] text-[#8B93A7]">
          <div className="text-[10px] uppercase tracking-wider text-[#EDF2FA]">
            HIP 88323 Live Context
          </div>
          <div className="flex justify-between">
            <span>Active Depots</span>
            <span className="text-[#E6E8EE]">{activeDepotsCount}</span>
          </div>
          <div className="flex justify-between">
            <span>Carriers In System</span>
            <span className="text-[#6CC6FF]">{hipCarriersCount}</span>
          </div>
          <div className="flex justify-between">
            <span>Planned Slots</span>
            <span className="text-[#E6E8EE]">{snapshot?.plans.length ?? 0}</span>
          </div>
          <div className="flex justify-between">
            <span>Layer</span>
            <span className="text-[#E6E8EE] uppercase">
              {snapshot?.activeLayer ?? "local"}
            </span>
          </div>
          {import.meta.env.DEV && transcriptsPath && (
            <div className="pt-2 border-t border-[#242936]/70 text-[9px] text-[#5A6275] break-all flex items-start gap-1.5">
              <FolderOpen className="w-3 h-3 shrink-0 mt-0.5" />
              <span>{transcriptsPath}</span>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
