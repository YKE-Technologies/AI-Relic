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
  queryAiCoreWithToolResult,
  executeRelicToolCheck,
  cancelAiCoreQuery,
  searchLoreVault,
  rateRelicTurn,
  setAiCoreEnabled,
  startAiCoreVerified,
  stopAiCore,
  subscribeDevForumMessages,
} from "../../lib/ipc";
import type { DevForumMessage, RelicQueryReply, RelicTurnRating } from "../../lib/types";
import {
  composeToolFallbackReply,
  executeRelicTool,
  resolveGroundedReply,
  shouldRequestToolFeedback,
  formatLoreSearchOutcome,
  loreSearchQuery,
  type RelicToolOutcome,
} from "../../lib/relic/tools";
import {
  isCancelledQueryError,
  shouldQuerySidecar,
  sidecarDisplayState,
} from "../../lib/ai/resourceBudget";
import { aggregateActiveDepots } from "../../lib/trailblazers/planner";
import { withCalcBlock } from "../../lib/relic/domainIntelligence";
import { formatAppContextForNadir } from "../../lib/telemetry/appContext";
import {
  formatFlightContextForNadir,
  withActiveSystemMarker,
} from "../../lib/telemetry/liveFlightContext";
import {
  NADIR_V2_MODEL_SHA256,
  LLAMA_SERVER_B13304_SHA256,
  buildConversationHistory,
  forumMessagesToHistorySource,
  routeOfflineRelicCommand,
  type RelicHistoryMessage,
} from "../../lib/relic/conversationMemory";
import { useAppStore } from "../../store/appStore";
import { NadirCharterButton } from "./NadirCharterPanel";

export function RelicChatPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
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
  /** Plan 27: last direct prompt that failed with an LLM error, offered for one-click Retry. */
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);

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

  /**
   * Executes strictly one of the whitelisted reversible Relic tools against live local state.
   * Plan 28: search_lore is resolved asynchronously from the local read-only lore vault.
   */
  const runRelicTool = async (
    tool: string,
    args: Record<string, unknown> = {},
    applyActions = true
  ): Promise<RelicToolOutcome> => {
    let outcome: RelicToolOutcome;
    if (tool === "search_lore") {
      const query = loreSearchQuery(args);
      if (!query) {
        outcome = formatLoreSearchOutcome(query, null);
      } else {
        try {
          outcome = formatLoreSearchOutcome(query, await searchLoreVault(query));
        } catch (err) {
          outcome = formatLoreSearchOutcome(query, null, err instanceof Error ? err.message : String(err));
        }
      }
    } else {
      outcome = executeRelicTool(
        {
          systemName: snapshot?.systemName,
          bodies: snapshot?.bodies,
          stations: snapshot?.stations,
          depots: snapshot?.depots,
          carriers: snapshot?.carriers,
          plans: snapshot?.plans,
          catalog,
          shipCargoCapacity: snapshot?.activeProfile?.shipCargoCapacity ?? 720,
          shipCargoBySymbol: shipCargoMap,
          pilot: snapshot?.pilot,
          selfAnchor: liveTelemetry?.selfAnchor,
          privacyMode: liveTelemetry?.privacyMode,
        },
        tool,
        args
      );
    }
    if (applyActions && outcome.action) {
      if (outcome.action.kind === "focus_body") {
        setSelectedBodyId(outcome.action.bodyId);
        setActiveView("map3d");
        requestCameraFocus("selected_body", outcome.action.bodyId);
      } else if (outcome.action.kind === "epoch_now") {
        syncEpochNow();
        setActiveView("map3d");
      } else {
        setEpochUtcS(epochUtcS + outcome.action.seconds);
        setActiveView("map3d");
      }
    }
    return outcome;
  };

  const executeWhitelistedTool = async (
    tool: string,
    args: Record<string, unknown> = {}
  ): Promise<string> => (await runRelicTool(tool, args)).text;

  /** Sandboxed-rail buttons: echo the request, then post the deterministic tool output. */
  const runRailTool = (
    userText: string,
    tool: string,
    args: Record<string, unknown> = {}
  ): void => {
    pushEntry("user", userText);
    void executeWhitelistedTool(tool, args).then((out) =>
      pushEntry("relic", out, tool, "DETERMINISTIC")
    );
  };

  /**
   * Plan 25 — resolves a model-proposed tool call: backend whitelist check, argument-aware
   * execution, then at most ONE tool-result feedback round-trip so Nadir's final prose is
   * grounded in the tool output. UI actions (focus_body, set_map_epoch) skip the second pass.
   * Plan 29 Cancel is honored during either pass and between them (cancelEpoch echo).
   */
  const resolveModelToolTurn = async (
    prompt: string,
    fullContext: string,
    res: RelicQueryReply,
    applyActions: boolean,
    history: RelicHistoryMessage[] = []
  ): Promise<{ text: string; toolTag?: string; grounded: boolean }> => {
    const proposal = res.toolCall;
    if (!proposal) return { text: res.reply, grounded: false };
    let allowed = false;
    let blockedReason = "";
    try {
      allowed = await executeRelicToolCheck(proposal.tool);
    } catch (err) {
      blockedReason = err instanceof Error ? err.message : String(err);
    }
    if (!allowed) {
      return {
        text: composeToolFallbackReply(
          res.reply,
          "[CONTAINMENT SANDBOX: blocked tool " + proposal.tool + (blockedReason ? " — " + blockedReason : "") + "]"
        ),
        grounded: false,
      };
    }
    const outcome = await runRelicTool(
      proposal.tool,
      (proposal.args ?? {}) as Record<string, unknown>,
      applyActions
    );
    if (!shouldRequestToolFeedback(proposal.tool)) {
      return {
        text: composeToolFallbackReply(res.reply, outcome.text),
        toolTag: proposal.tool,
        grounded: false,
      };
    }
    try {
      const toolResult = (outcome.ok ? "" : "[TOOL STATUS: not ok]\n") + outcome.text;
      const grounded = await queryAiCoreWithToolResult(
        prompt,
        fullContext,
        proposal.tool,
        toolResult,
        res.cancelEpoch ?? null,
        history
      );
      return {
        text: resolveGroundedReply(res.reply, outcome.text, grounded.reply),
        toolTag: proposal.tool,
        grounded: true,
      };
    } catch (err) {
      if (isCancelledQueryError(err)) throw err;
      // Feedback pass unavailable: fall back to cleaned prose plus the tool output.
      return {
        text: composeToolFallbackReply(res.reply, outcome.text),
        toolTag: proposal.tool,
        grounded: false,
      };
    }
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
    const activeSysUpper = (snapshot?.systemName ?? "HIP 88323").toUpperCase();
    const hipCarriers = (snapshot?.carriers ?? [])
      .filter((c) => c.currentSystem?.toUpperCase() === activeSysUpper)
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
    if (hipCarriers) bgsParts.push(`Carriers In ${snapshot?.systemName ?? "HIP 88323"}: ${hipCarriers}`);
    bgsParts.push(`Planned Slots: ${snapshot?.plans.length ?? 0}`);
    bgsParts.push(`Layer: ${snapshot?.activeLayer ?? "local"}`);
    return bgsParts.join("; ");
  }, [snapshot, shipCargoMap]);

  /**
   * Plan 27: runs one direct Nadir turn. `history` is the bounded window of prior turns so
   * follow-ups ("how many runs is that?") resolve against the earlier exchange.
   */
  const runDirectQuery = async (text: string, history: RelicHistoryMessage[]) => {
    setBusy(true);
    setFailedPrompt(null);
    try {
        const fullContext = withActiveSystemMarker(
          snapshot?.systemName,
            `${formatAppContextForNadir()}; ${compactContext}\n${formatFlightContextForNadir({
              pilot: snapshot?.pilot,
              selfAnchor: liveTelemetry?.selfAnchor,
              profile: snapshot?.activeProfile,
              depots: snapshot?.depots,
              stations: snapshot?.stations,
              privacyMode: liveTelemetry?.privacyMode,
              systemName: snapshot?.systemName,
            })}`
        );
        // Plan 33 M33.2b: calculator grounding for planning / deficit / slot questions.
        const groundedContext = withCalcBlock(fullContext, text, {
          systemName: snapshot?.systemName,
          depots: snapshot?.depots,
          carriers: snapshot?.carriers,
          plans: snapshot?.plans,
          shipCargoCapacity: snapshot?.activeProfile?.shipCargoCapacity ?? 720,
          shipCargoBySymbol: shipCargoMap,
        });
        const res = await queryAiCore(text, groundedContext, history);
        const turn = await resolveModelToolTurn(text, groundedContext, res, true, history);
        pushEntry(
          "relic",
          turn.text,
          turn.toolTag,
          turn.grounded ? "LOCAL LLM · TOOL GROUNDED" : "LOCAL LLM · 127.0.0.1",
          res.turnId ?? undefined,
          res.thinking ?? undefined
        );
      } catch (e) {

        if (isCancelledQueryError(e)) {
          pushEntry("relic", "Query cancelled. Nadir is standing by.", undefined, "CANCELLED");
        } else {
          setFailedPrompt(text);
          pushEntry(
            "relic",
            `Sidecar query failed: ${e instanceof Error ? e.message : String(e)}`,
            undefined,
            "LLM ERROR"
          );
        }
      } finally {
        setBusy(false);
      }
  };

  const handleSubmit = async (rawPrompt: string) => {
    const text = rawPrompt.trim();
    if (!text || busy) return;
    // Plan 27: history is taken before the new user bubble is appended.
    const history = buildConversationHistory(useAppStore.getState().relicChatEntries);
    setInput("");
    pushEntry("user", text);
    setFailedPrompt(null);

    if (shouldQuerySidecar(aiCoreStatus)) {
      await runDirectQuery(text, history);
      return;
    }

    // Plan 27 M27.2: precise deterministic offline router (explicit commands only).
    const route = routeOfflineRelicCommand(text);
    if (route) {
      const out = await executeWhitelistedTool(route.tool, route.args);
      pushEntry("relic", out, route.tool, "DETERMINISTIC");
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
        aiCoreStatus?.pinnedBinarySha256 ?? LLAMA_SERVER_B13304_SHA256;
      const modSha = aiCoreStatus?.pinnedModelSha256 ?? NADIR_V2_MODEL_SHA256;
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
  const llmIdleUnloaded = sidecarDisplayState(aiCoreStatus) === "unloaded_idle";
  const llmStopped = sidecarDisplayState(aiCoreStatus) === "stopped";
  const llmStarting = Boolean(aiCoreStatus?.enabled && aiCoreStatus?.starting && !aiCoreStatus?.running);
  const activeProfile = snapshot?.activeProfile;
  const activeDepotsCount = (snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed).length;
  const activeSystemUpper = (snapshot?.systemName ?? "HIP 88323").trim().toUpperCase();
  const hipCarriersCount = (snapshot?.carriers ?? []).filter(
    (c) => c.currentSystem?.trim().toUpperCase() === activeSystemUpper
  ).length;
  const displayedError = sidecarErr ?? aiCoreStatus?.lastError ?? null;

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden font-mono-tabular">
      {/* Main Full-Page Chat Column */}
      <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface-canvas/75">
        {/* Top Control Bar */}
        <div className="px-5 py-3 border-b border-hairline bg-surface-panel/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Cpu
              className={`w-4 h-4 shrink-0 ${
                llmLive
                  ? "text-accent-hi"
                  : llmStarting
                    ? "text-status-active"
                    : "text-status-warning"
              }`}
            />
            <span className="text-xs uppercase tracking-[0.16em] text-ink font-semibold">
              Nadir (NDR-11)
            </span>
            <span
              className={`px-2 py-0.5 text-micro uppercase border ${
                llmLive
                  ? "border-accent/50 bg-accent/15 text-accent-hi"
                  : llmStarting
                    ? "border-status-active/50 bg-status-active/15 text-status-active"
                    : "border-status-critical/45 bg-status-critical/12 text-status-warning"
              }`}
            >
              {llmLive
                ? `LOCAL LLM · ${aiCoreStatus?.boundEndpoint ?? "127.0.0.1"}`
                : llmStarting
                  ? "VERIFYING SHA-256 & LOADING..."
                  : llmIdleUnloaded
                    ? "UNLOADED (IDLE)"
                    : llmStopped
                      ? "SIDECAR STOPPED"
                      : "SIDECAR STANDBY"}
            </span>
            <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary">
              {(aiCoreStatus?.computeMode ?? "cpu").toUpperCase()}
            </span>
            {activeProfile && (
              <span className="hidden sm:inline text-micro text-ink-tertiary">
                ACCOUNT:{" "}
                <span className="text-ink-secondary">
                  {activeProfile.handle ? `@${activeProfile.handle}` : activeProfile.cmdrName}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {import.meta.env.DEV && (
              <div className="inline-flex border border-hairline bg-surface-canvas text-micro uppercase">
                <button
                  type="button"
                  onClick={() => setChatMode("direct")}
                  className={`px-2 py-1 cursor-pointer ${
                    chatMode === "direct"
                      ? "bg-accent/20 text-accent-hi"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  Direct
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode("forum")}
                  className={`px-2 py-1 border-l border-hairline cursor-pointer ${
                    chatMode === "forum"
                      ? "bg-status-complete/20 text-status-complete"
                      : "text-ink-secondary hover:text-ink"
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
              className="px-2.5 py-1 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-ink hover:border-line-strong inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear View</span>
            </button>
            {/* Plan 32 — Operating Charter drawer (page is rendered inside <AiGate>) */}
            <NadirCharterButton />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-2.5 py-1 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent/50 inline-flex items-center gap-1.5 cursor-pointer"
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
                <div className="p-4 border border-hairline bg-surface-panel text-caption text-ink-secondary space-y-1">
                  <div className="text-status-complete uppercase tracking-[0.14em] text-micro">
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
                        ? "bg-surface-elevated border-line-strong ml-10 md:ml-20"
                        : msg.role === "peer"
                          ? "bg-surface-inset border-status-complete/50 mr-4 md:mr-14"
                          : "bg-surface-panel border-hairline mr-4 md:mr-14"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-micro uppercase text-ink-tertiary mb-1.5">
                      <span className="inline-flex items-center gap-1.5">
                        {msg.role === "relic" && (
                          <Cpu className="w-3 h-3 text-status-warning" />
                        )}
                        <span
                          className={
                            msg.role === "user"
                              ? "text-accent-hi"
                              : msg.role === "peer"
                                ? "text-status-complete"
                                : "text-ink"
                          }
                        >
                          {msg.sender}
                        </span>
                        {msg.role === "peer" && (
                          <span className="px-1.5 py-0.2 border border-status-complete/40 text-status-complete">
                            MCP PEER
                          </span>
                        )}
                      </span>
                      <span>{msg.ts}</span>
                    </div>
                    {msg.role === "relic" && msg.thinking && (
                      <details className="mb-2 border border-hairline bg-surface-canvas/80 text-caption font-mono-tabular">
                        <summary className="px-2.5 py-1 text-micro uppercase tracking-[0.14em] text-ink-secondary hover:text-accent-hi cursor-pointer select-none">
                          Core Scratchpad ({msg.thinking.split(/\s+/).length} words)
                        </summary>
                        <div className="px-2.5 py-2 border-t border-hairline/70 text-ink-secondary whitespace-pre-wrap leading-relaxed">
                          {msg.thinking}
                        </div>
                      </details>
                    )}
                    <div className="whitespace-pre-wrap text-body-sm text-ink leading-relaxed">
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
                    ? "bg-surface-elevated border-line-strong ml-10 md:ml-20"
                    : "bg-surface-panel border-hairline mr-4 md:mr-14"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-micro uppercase text-ink-tertiary mb-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    {entry.role === "relic" && (
                      <Cpu className="w-3 h-3 text-status-warning" />
                    )}
                    <span
                      className={
                        entry.role === "user" ? "text-accent-hi" : "text-ink"
                      }
                    >
                      {entry.role === "user"
                        ? activeProfile?.cmdrName ?? "CMDR"
                        : "NADIR · NDR-11"}
                    </span>
                    {entry.toolTag && (
                      <span className="px-1.5 py-0.2 border border-accent/40 text-accent-hi">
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
                  <details className="mb-2 border border-hairline bg-surface-canvas/80 text-caption font-mono-tabular">
                    <summary className="px-2.5 py-1 text-micro uppercase tracking-[0.14em] text-ink-secondary hover:text-accent-hi cursor-pointer select-none">
                      Core Scratchpad ({entry.thinking.split(/\s+/).length} words)
                    </summary>
                    <div className="px-2.5 py-2 border-t border-hairline/70 text-ink-secondary whitespace-pre-wrap leading-relaxed">
                      {entry.thinking}
                    </div>
                  </details>
                )}

                <div className="whitespace-pre-wrap text-body-sm text-ink leading-relaxed">
                  {entry.text}
                </div>

                {import.meta.env.DEV && entry.role === "relic" && entry.turnId && (
                  <div className="mt-2.5 pt-2 border-t border-hairline flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 text-micro uppercase">
                      <span className="text-ink-tertiary">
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
                              ? "border-status-complete bg-status-complete/15 text-status-complete"
                              : "border-hairline text-ink-secondary hover:border-status-complete/60 hover:text-status-complete"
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
                              ? "border-status-critical bg-status-critical/15 text-status-warning"
                              : "border-hairline text-ink-secondary hover:border-status-critical/60 hover:text-status-warning"
                          }`}
                        >
                          Flag
                        </button>
                      </div>
                    </div>

                    {flaggingId === entry.id && (
                      <div className="space-y-2 bg-surface-canvas border border-hairline p-2.5 text-caption">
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
                              className={`px-2 py-0.5 border text-micro uppercase cursor-pointer ${
                                flagKind === k
                                  ? "border-status-critical bg-status-critical/15 text-status-warning"
                                  : "border-hairline text-ink-secondary"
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
                          className="w-full bg-surface-panel border border-hairline px-2.5 py-1.5 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                        />
                        <input
                          type="text"
                          value={flagIdeal}
                          onChange={(e) => setFlagIdeal(e.target.value)}
                          placeholder="Optional ideal reply for v2 DPO training..."
                          className="w-full bg-surface-panel border border-hairline px-2.5 py-1.5 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setFlaggingId(null)}
                            className="px-2.5 py-1 border border-hairline text-micro uppercase text-ink-secondary cursor-pointer"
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
                            className="px-2.5 py-1 border border-status-critical/70 bg-status-critical/15 text-micro uppercase text-status-warning cursor-pointer"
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
              <div className="p-3 border border-accent/35 bg-surface-panel mr-14 text-caption text-accent-hi flex items-center justify-between gap-3">
                <span>
                  {llmIdleUnloaded
                    ? "Nadir was unloaded (idle): verifying SHA-256 and reloading weights, then processing..."
                    : "Nadir is processing over 127.0.0.1..."}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void cancelAiCoreQuery().catch(() => undefined);
                  }}
                  className="px-2.5 py-1 border border-hairline text-ink-secondary hover:text-ink text-caption uppercase tracking-wider cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {failedPrompt && !busy && (
              <div className="relic-panel relic-hud-frame p-3 border border-hairline bg-surface-panel mr-14 text-caption text-ink-secondary flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  Last query failed: <span className="text-ink">{failedPrompt}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const retryText = failedPrompt;
                      const history = buildConversationHistory(
                        useAppStore.getState().relicChatEntries,
                        { excludeTrailingPrompt: retryText }
                      );
                      void runDirectQuery(retryText, history);
                    }}
                    className="px-2.5 py-1 border border-accent/50 text-accent-hi hover:text-ink text-caption uppercase tracking-wider cursor-pointer"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setFailedPrompt(null)}
                    className="px-2.5 py-1 border border-hairline text-ink-secondary hover:text-ink text-caption uppercase tracking-wider cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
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
                  // Plan 27: forum history is the conversation before this post.
                  const forumHistory = buildConversationHistory(
                    forumMessagesToHistorySource(forumMessages)
                  );
                  await postDevForumMessage(
                    "user",
                    activeProfile?.cmdrName ?? "CMDR",
                    trimmed
                  );
                  if (forumPingNadir && (llmLive || shouldQuerySidecar(aiCoreStatus))) {
                    const fullContext = withActiveSystemMarker(
          snapshot?.systemName,
            `${formatAppContextForNadir()}; ${compactContext}\n${formatFlightContextForNadir({
              pilot: snapshot?.pilot,
              selfAnchor: liveTelemetry?.selfAnchor,
              profile: snapshot?.activeProfile,
              depots: snapshot?.depots,
              stations: snapshot?.stations,
              privacyMode: liveTelemetry?.privacyMode,
              systemName: snapshot?.systemName,
            })}`
                    );
                    const groundedContext = withCalcBlock(fullContext, trimmed, {
                      systemName: snapshot?.systemName,
                      depots: snapshot?.depots,
                      carriers: snapshot?.carriers,
                      plans: snapshot?.plans,
                      shipCargoCapacity: snapshot?.activeProfile?.shipCargoCapacity ?? 720,
                      shipCargoBySymbol: shipCargoMap,
                    });
                    const res = await queryAiCore(trimmed, groundedContext, forumHistory);
                    // Plan 25: the Dev Forum executes model-proposed tools too (no map side effects).
                    const turn = await resolveModelToolTurn(
                      trimmed,
                      groundedContext,
                      res,
                      false,
                      forumHistory
                    );
                    await postDevForumMessage(
                      "relic",
                      "NADIR · NDR-11",
                      turn.toolTag ? "[tool: " + turn.toolTag + "]\n" + turn.text : turn.text,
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
          className="px-5 py-3.5 border-t border-hairline bg-surface-panel shrink-0"
        >
          {import.meta.env.DEV && chatMode === "forum" && (
            <div className="max-w-4xl mx-auto w-full pb-2 flex items-center justify-between text-micro text-ink-secondary">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forumPingNadir}
                  onChange={(e) => setForumPingNadir(e.target.checked)}
                  className="accent-status-complete"
                />
                <span>Also prompt Nadir (NDR-11) on send</span>
              </label>
              <span className="text-ink-tertiary">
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
              className="flex-1 resize-none bg-surface-canvas border border-hairline px-3 py-2 text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="h-[54px] px-4 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 disabled:opacity-40 inline-flex items-center gap-2 text-caption uppercase tracking-wider cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </section>

      {/* Right Containment Telemetry & Tools Rail */}
      <aside className="w-72 xl:w-80 border-l border-hairline bg-surface-panel/90 hidden lg:flex flex-col overflow-y-auto p-3.5 space-y-3.5 shrink-0">
        {/* Sidecar Runtime Card */}
        <div className="border border-hairline bg-surface-inset p-3 space-y-2.5">
          <div className="flex items-center justify-between text-micro uppercase tracking-wider text-ink">
            <span>Local Sidecar</span>
            <span
              className={
                llmLive
                  ? "text-status-complete"
                  : llmStarting
                    ? "text-status-active"
                    : "text-ink-secondary"
              }
            >
              {llmLive ? "ONLINE" : llmStarting ? "STARTING" : "STANDBY"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-y-1 text-micro text-ink-secondary">
            <span>llama-server.exe</span>
            <span
              className={`text-right ${
                aiCoreStatus?.binaryPresent ? "text-status-complete" : "text-status-warning"
              }`}
            >
              {aiCoreStatus?.binaryPresent ? "PRESENT" : "MISSING"}
            </span>
            <span>Nadir GGUF</span>
            <span
              className={`text-right ${
                aiCoreStatus?.modelPresent ? "text-status-complete" : "text-status-warning"
              }`}
            >
              {aiCoreStatus?.modelPresent ? "PRESENT" : "MISSING"}
            </span>
            <span>Lore Vault</span>
            <span
              className={`text-right ${
                aiCoreStatus?.vaultPresent ? "text-status-complete" : "text-ink-secondary"
              }`}
            >
              {aiCoreStatus?.vaultPresent ? "LINKED" : "OPTIONAL"}
            </span>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-hairline/70">
            <label className="block text-micro uppercase text-ink-tertiary">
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
              className="w-full bg-surface-canvas border border-hairline px-2 py-1 text-micro text-ink"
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
                  className="flex-1 px-2.5 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Play className="w-3 h-3" />
                  <span>{llmStarting ? "Starting..." : "Verify & Start"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sidecarBusy}
                  onClick={() => void handleStopSidecar()}
                  className="flex-1 px-2.5 py-1.5 border border-status-critical/50 bg-status-critical/10 text-status-warning hover:bg-status-critical/20 text-micro uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop Sidecar</span>
                </button>
              )}
            </div>
          </div>

          {displayedError && (
            <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-micro text-status-critical break-words">
              {displayedError}
            </div>
          )}
        </div>

        {/* Sandboxed UI Tools */}
        <div className="border border-hairline bg-surface-inset p-3 space-y-2">
          <div className="flex items-center justify-between text-micro uppercase tracking-wider text-ink">
            <span>Sandboxed Tools</span>
            <span className="inline-flex items-center gap-1 text-micro text-ink-tertiary">
              <Lock className="w-2.5 h-2.5" />
              10 ALLOWED
            </span>
          </div>

          <div className="space-y-1.5 text-micro">
            <button
              type="button"
              onClick={() => runRailTool("Run depot bottleneck diagnostic", "query_depot_bottleneck")}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 text-status-active shrink-0" />
              <span>Depot Bottlenecks</span>
            </button>
            <button
              type="button"
              onClick={() =>
                runRailTool(
                  `Inspect staged ${snapshot?.systemName ?? "HIP 88323"} carriers`,
                  "query_carrier_staging"
                )
              }
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Ship className="w-3.5 h-3.5 text-accent-hi shrink-0" />
              <span>Staged Carriers</span>
            </button>
            <button
              type="button"
              onClick={() => runRailTool("Evaluate Trailblazers T2/T3 ledger", "simulate_slot_plan")}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-status-complete shrink-0" />
              <span>Slot Plan Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => runRailTool("Focus System Map on BC 1", "focus_body", { body: "BC 1" })}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>Focus Map: BC 1</span>
            </button>
            <button
              type="button"
              onClick={() => runRailTool("Project 4D orbits +30d", "set_map_epoch", { offset: "+30d" })}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
              <span>Project Epoch +30d</span>
            </button>
            {/* Plan 28 — read-only in-game tools (page is rendered inside <AiGate>) */}
            <button
              type="button"
              onClick={() => runRailTool("Report my flight status", "get_flight_status")}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Ship className="w-3.5 h-3.5 text-status-complete shrink-0" />
              <span>Flight Status</span>
            </button>
            <button
              type="button"
              onClick={() => runRailTool("Show the destination depot manifest", "query_depot_manifest")}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 text-accent-hi shrink-0" />
              <span>Destination Depot Manifest</span>
            </button>
            <button
              type="button"
              onClick={() => runRailTool("Match my hold to active depots", "match_hold_to_depots")}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 text-status-complete shrink-0" />
              <span>Match Hold to Depots</span>
            </button>
            <button
              type="button"
              onClick={() =>
                runRailTool("Look up Shore Refinery", "lookup_body_or_station", { name: "Shore Refinery" })
              }
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-status-active shrink-0" />
              <span>Lookup: Shore Refinery</span>
            </button>
            <button
              type="button"
              onClick={() => runRailTool("Search lore for Nadir", "search_lore", { query: "Nadir" })}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent flex items-center gap-2 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
              <span>Lore Search: Nadir</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry Fed Into Nadir */}
        <div className="border border-hairline bg-surface-inset p-3 space-y-1.5 text-micro text-ink-secondary">
          <div className="text-micro uppercase tracking-wider text-ink">
            {snapshot?.systemName ?? "HIP 88323"} Live Context
          </div>
          <div className="flex justify-between">
            <span>Active Depots</span>
            <span className="text-ink">{activeDepotsCount}</span>
          </div>
          <div className="flex justify-between">
            <span>Carriers In System</span>
            <span className="text-accent-hi">{hipCarriersCount}</span>
          </div>
          <div className="flex justify-between">
            <span>Planned Slots</span>
            <span className="text-ink">{snapshot?.plans.length ?? 0}</span>
          </div>
          <div className="flex justify-between">
            <span>Layer</span>
            <span className="text-ink uppercase">
              {snapshot?.activeLayer ?? "local"}
            </span>
          </div>
          {import.meta.env.DEV && transcriptsPath && (
            <div className="pt-2 border-t border-hairline/70 text-micro text-ink-tertiary break-all flex items-start gap-1.5">
              <FolderOpen className="w-3 h-3 shrink-0 mt-0.5" />
              <span>{transcriptsPath}</span>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
