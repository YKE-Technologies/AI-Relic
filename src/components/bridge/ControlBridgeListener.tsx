import { useEffect, useState } from "react";
import {
  getControlBridgeStatus,
  isTauriRuntime,
  replyControlBridgeRequest,
  subscribeControlBridgeFinishCapture,
  subscribeControlBridgeRequest,
  subscribeControlBridgeStatus,
  type ControlBridgeRequestPayload,
} from "../../lib/ipc";
import {
  applyPageSubTab,
  getRegisteredSubTab,
  largestVisibleCanvasRect,
  notifyCaptureHide,
  requestWebglRedraw,
  WEBGL_CAPTURE_VIEWS,
  validateNavigateRequest,
  type NavigateViewRequest,
} from "../../lib/bridge/controlBridge";
import {
  applyViewFilter,
  collectViewTelemetry,
} from "../../lib/bridge/viewTelemetry";
import { dispatchUiAction } from "../../lib/bridge/uiActions";
import {
  setAgentCursorsHiddenForCapture,
  updateAgentCursor,
} from "../../lib/bridge/agentCursorStore";
import { isZeroAiMode, resolveAiEnabled } from "../../lib/ai/zeroAiMode";
import { mapScaleForView } from "../../lib/galaxy/mapNav";
import { getAppContextSnapshot } from "../../lib/telemetry/appContext";
import {
  loadAccountUiPrefs,
  resolveExperimentalThemeId,
  saveAccountUiPrefs,
  UI_ACCENT_PALETTES,
  type HudFrameMode,
  type UiAccentPaletteId,
} from "../../lib/uiPrefs";
import {
  loadTypefacePref,
  normalizeTypefaceId,
  saveTypefacePref,
} from "../../lib/config/typeface";
import { useAppStore } from "../../store/appStore";

function waitTwoFrames(): Promise<void> {
  if (typeof requestAnimationFrame !== "function") {
    return new Promise((resolve) => {
      setTimeout(() => setTimeout(resolve, 0), 0);
    });
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

/**
 * Plan 56 M56.4 — Detects whether the lazy-view <Suspense fallback={<ViewFallback />}>
 * is currently mounted in the DOM using its stable data attribute marker.
 */
export function isViewFallbackMounted(): boolean {
  return (
    typeof document !== "undefined" &&
    document.querySelector('[data-view-fallback="true"]') !== null
  );
}

export async function waitForSettle(
  targetSubTab: string | null,
  targetView: string,
  maxWaitMs = 3500
): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  await waitTwoFrames();

  while (Date.now() < deadline) {
    const st = useAppStore.getState();
    const transBusy =
      st.systemTransition.phase === "switching" ||
      st.systemTransition.phase === "building-scene";
    const fallbackMounted = isViewFallbackMounted();
    const subTabReady =
      !targetSubTab ||
      targetView === "settings" ||
      getRegisteredSubTab(st.activeView) === targetSubTab;
    if (!transBusy && !fallbackMounted && subTabReady) {
      await waitTwoFrames();
      if (!isViewFallbackMounted()) {
        return true;
      }
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  await waitTwoFrames();
  return false;
}

function findPrimaryScrollContainer(): HTMLElement | null {
  if (
    typeof document === "undefined" ||
    typeof window === "undefined" ||
    typeof document.getElementById !== "function" ||
    typeof window.getComputedStyle !== "function"
  ) {
    return null;
  }
  const root = document.getElementById("root") ?? document.body;
  if (!root || typeof root.querySelectorAll !== "function") return null;
  const candidates = root.querySelectorAll<HTMLElement>(
    "[data-scroll-root], main, section, div"
  );
  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const el of candidates) {
    if (el.closest("nav")) continue;
    const ch = el.clientHeight;
    const cw = el.clientWidth;
    const sh = el.scrollHeight;
    if (ch < 140 || cw < 240 || sh <= ch + 8) continue;
    const style = window.getComputedStyle(el);
    const oy = style.overflowY;
    if (oy !== "auto" && oy !== "scroll") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 240 || rect.height < 140) continue;
    const score = cw * (sh - ch);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export function readScrollMetrics() {
  const el = findPrimaryScrollContainer();
  if (!el) {
    return {
      canScroll: false,
      scrollTop: 0,
      maxScrollTop: 0,
      scrollHeight: 0,
      clientHeight: 0,
      scrollRatio: 0,
    };
  }
  const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
  const scrollTop = Math.round(el.scrollTop);
  const scrollRatio =
    maxScrollTop > 0 ? Number((scrollTop / maxScrollTop).toFixed(3)) : 0;
  return {
    canScroll: maxScrollTop > 8,
    scrollTop,
    maxScrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollRatio,
  };
}

export async function handleScrollRequest(args: Record<string, unknown>) {
  const el = findPrimaryScrollContainer();
  if (!el) {
    return {
      scrolled: false,
      ...readScrollMetrics(),
    };
  }
  const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
  let targetTop = 0;
  if (typeof args.scrollTop === "number" && Number.isFinite(args.scrollTop)) {
    targetTop = Math.max(0, Math.min(maxScrollTop, Math.round(args.scrollTop)));
  } else if (typeof args.ratio === "number" && Number.isFinite(args.ratio)) {
    const r = Math.max(0, Math.min(1, args.ratio));
    targetTop = Math.round(maxScrollTop * r);
  } else {
    const pos = typeof args.position === "string" ? args.position.toLowerCase() : "top";
    if (pos === "bottom") targetTop = maxScrollTop;
    else if (pos === "mid" || pos === "middle") targetTop = Math.round(maxScrollTop * 0.55);
    else targetTop = 0;
  }

  el.scrollTop = targetTop;
  await waitTwoFrames();
  await new Promise((r) => setTimeout(r, 120));

  return {
    scrolled: maxScrollTop > 8,
    ...readScrollMetrics(),
  };
}

function readAppearanceSnapshot() {
  const userId = useAppStore.getState().snapshot?.activeProfile?.userId ?? "local";
  const prefs = loadAccountUiPrefs(userId);
  const typeface = loadTypefacePref();
  return {
    palette: prefs.palette,
    experimentalTheme: prefs.experimentalTheme ?? null,
    hudFrame: prefs.hudFrame ?? "minimal",
    glowIntensity: prefs.glowIntensity ?? 45,
    typeface,
  };
}

function applyOptionalAppearancePatch(args: Record<string, unknown>) {
  const hasPalette = typeof args.palette === "string" && args.palette.trim().length > 0;
  const hasTheme = args.experimentalTheme !== undefined;
  const hasHudFrame = typeof args.hudFrame === "string" && args.hudFrame.trim().length > 0;
  const hasTypeface = typeof args.typeface === "string" && args.typeface.trim().length > 0;
  if (!hasPalette && !hasTheme && !hasHudFrame && !hasTypeface) return;

  if (hasPalette || hasTheme || hasHudFrame) {
    const userId = useAppStore.getState().snapshot?.activeProfile?.userId ?? "local";
    const cur = loadAccountUiPrefs(userId);
    const next = { ...cur };
    if (hasPalette) {
      const pRaw = String(args.palette).trim().toLowerCase();
      if (UI_ACCENT_PALETTES.some((p) => p.id === pRaw)) {
        next.palette = pRaw as UiAccentPaletteId;
      }
    }
    if (hasTheme) {
      if (args.experimentalTheme === null || args.experimentalTheme === "" || args.experimentalTheme === "none") {
        next.experimentalTheme = null;
      } else {
        next.experimentalTheme = resolveExperimentalThemeId(args.experimentalTheme);
      }
    }
    if (hasHudFrame) {
      const hRaw = String(args.hudFrame).trim().toLowerCase();
      if (hRaw === "off" || hRaw === "minimal" || hRaw === "tactical") {
        next.hudFrame = hRaw as HudFrameMode;
      }
    }
    saveAccountUiPrefs(userId, next);
  }

  if (hasTypeface) {
    saveTypefacePref(normalizeTypefaceId(args.typeface));
  }
}

export function buildUiStatePayload() {
  const st = useAppStore.getState();
  const ctx = getAppContextSnapshot();
  const snap = st.snapshot;
  const subTab = st.settingsOpen
    ? st.settingsTab
    : (getRegisteredSubTab(st.activeView) ?? ctx.navigation.activeSubTab);

  return {
    capturedAtUtc: ctx.capturedAtUtc,
    buildMode: ctx.buildMode,
    activeView: st.activeView,
    activeSubTab: subTab,
    settingsOpen: st.settingsOpen,
    settingsTab: st.settingsTab,
    systemName: snap?.systemName ?? null,
    systemAddress: snap?.systemAddress ?? null,
    selectedBodyId: st.selectedBodyId,
    selectedBodyName: ctx.navigation.selectedBodyName,
    mapScale: mapScaleForView(st.activeView),
    mapNav: {
      preferredSystemMap: st.mapNav.preferredSystemMap,
      enteredFromGalaxy: st.mapNav.enteredFromGalaxy,
      drillBodyId: st.mapNav.drillBodyId,
      zoomOutStepUpEnabled: st.mapNav.zoomOutStepUpEnabled,
    },
    activeLayer: st.activeLayer,
    uiScale: st.uiScale,
    zeroAiMode: isZeroAiMode({ aiCoreStatus: st.aiCoreStatus, snapshot: snap }),
    localOnlyMode: snap?.localOnlyMode ?? false,
    appearance: readAppearanceSnapshot(),
    viewport: ctx.viewport,
    scroll: readScrollMetrics(),
    runtime: ctx.runtime,
  };
}

export async function handleNavigateRequest(args: Record<string, unknown>) {
  applyOptionalAppearancePatch(args);
  const st = useAppStore.getState();
  const aiEnabled = resolveAiEnabled({
    aiCoreStatus: st.aiCoreStatus,
    snapshot: st.snapshot,
  });

  const req: NavigateViewRequest = {
    view: typeof args.view === "string" ? args.view : "",
    subTab: typeof args.subTab === "string" ? args.subTab : null,
    settingsTab: typeof args.settingsTab === "string" ? args.settingsTab : null,
    systemName: typeof args.systemName === "string" ? args.systemName : null,
    systemAddress:
      typeof args.systemAddress === "number" ? args.systemAddress : null,
    bodyId: typeof args.bodyId === "number" ? args.bodyId : null,
    mapScale: typeof args.mapScale === "string" ? args.mapScale : null,
  };

  const validated = validateNavigateRequest(req, aiEnabled);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  const { target } = validated;

  // Optional star-system target (routes through guarded switchManagedSystem path)
  if (target.systemAddress !== null || target.systemName !== null) {
    const snap = useAppStore.getState().snapshot;
    const managed = snap?.managedSystems ?? [];
    let resolvedAddr = target.systemAddress;
    if (resolvedAddr === null && target.systemName !== null) {
      const needle = target.systemName.toLowerCase();
      const match =
        snap && snap.systemName.toLowerCase() === needle
          ? { systemAddress: snap.systemAddress, hydrated: true, bodyCount: snap.bodies.length }
          : managed.find((m) => m.name.toLowerCase() === needle);
      if (!match) {
        throw new Error(
          `Managed system '${target.systemName}' not found in squadron systems.`
        );
      }
      resolvedAddr = match.systemAddress;
    }

    if (resolvedAddr !== null && snap?.systemAddress !== resolvedAddr) {
      const targetMeta = managed.find((m) => m.systemAddress === resolvedAddr);
      const isHydrated =
        Boolean(targetMeta?.hydrated) || (targetMeta?.bodyCount ?? 0) > 0;
      if (snap?.localOnlyMode && !isHydrated) {
        throw new Error(
          `System '${targetMeta?.name ?? resolvedAddr}' is not cached locally while Local-Only Mode is active.`
        );
      }
      const ok = await useAppStore.getState().switchManagedSystem(resolvedAddr);
      if (!ok) {
        const err =
          useAppStore.getState().systemTransition.error ??
          useAppStore.getState().error ??
          `Failed to switch to system ${resolvedAddr}.`;
        throw new Error(err);
      }
    }
  }

  // Apply view / settings modal / map scale
  const store = useAppStore.getState();
  if (target.requestedView === "settings") {
    if (target.settingsTab) {
      store.openSettingsTab(target.settingsTab);
    } else {
      store.setSettingsOpen(true);
    }
  } else {
    store.setSettingsOpen(false);
    if (target.mapScale === "galaxy") {
      store.setActiveView("galaxy");
    } else if (target.mapScale === "system") {
      store.setActiveView(
        target.resolvedView === "orrery2d" || target.resolvedView === "map3d"
          ? target.resolvedView
          : store.mapNav.preferredSystemMap
      );
    } else if (target.mapScale === "planetary") {
      if (target.bodyId !== null) {
        store.enterBodyFromSystem(target.bodyId);
      } else {
        store.setActiveView("planetary");
      }
    } else {
      store.setActiveView(target.resolvedView);
    }

    if (target.settingsTab) {
      store.openSettingsTab(target.settingsTab);
    }
  }

  if (target.bodyId !== null) {
    useAppStore.getState().setSelectedBodyId(target.bodyId);
  }

  if (target.subTab && target.requestedView !== "settings") {
    const subRes = applyPageSubTab(target.resolvedView, target.subTab);
    if (!subRes.ok) {
      throw new Error(subRes.error);
    }
  }

  const settled = await waitForSettle(
    target.subTab,
    target.requestedView,
    3500
  );

  const after = useAppStore.getState();
  const afterSubTab = after.settingsOpen
    ? after.settingsTab
    : (getRegisteredSubTab(after.activeView) ??
      getAppContextSnapshot().navigation.activeSubTab);

  return {
    requested: target.requestedView,
    activeView: after.activeView,
    redirected: target.redirected,
    reason: target.redirectReason,
    subTab: afterSubTab,
    settingsOpen: after.settingsOpen,
    settingsTab: after.settingsTab,
    systemName: after.snapshot?.systemName ?? null,
    systemAddress: after.snapshot?.systemAddress ?? null,
    selectedBodyId: after.selectedBodyId,
    mapScale: mapScaleForView(after.activeView),
    settled,
  };
}

export async function handlePrepareCapture(args: Record<string, unknown>) {
  notifyCaptureHide(true);
  if (args.showAgentCursors !== true) {
    setAgentCursorsHiddenForCapture(true);
  }
  // Plan 53 F3: force a fresh WebGL frame before the capture is taken.
  requestWebglRedraw();
  await waitTwoFrames();
  await new Promise((r) => setTimeout(r, 80));

  const st = useAppStore.getState();
  const ctx = getAppContextSnapshot();
  const subTab = st.settingsOpen
    ? st.settingsTab
    : (getRegisteredSubTab(st.activeView) ?? ctx.navigation.activeSubTab);
  const viewName = st.settingsOpen ? `settings_${st.settingsTab}` : st.activeView;

  let telemetry: Record<string, unknown> = { ...ctx };
  if (args.includeXray === true && import.meta.env.DEV) {
    try {
      const mod = await import("../../lib/dev/layoutXray");
      telemetry = { ...telemetry, layoutXray: mod.measureVisibleLayoutBoxes() };
    } catch {
      // ignore optional dev xray helper errors
    }
  }

  const webgl =
    !st.settingsOpen && WEBGL_CAPTURE_VIEWS.includes(st.activeView)
      ? largestVisibleCanvasRect()
      : null;

  return {
    view: viewName,
    subTab,
    telemetry,
    webgl,
  };
}

export async function dispatchControlBridgeRequest(
  req: ControlBridgeRequestPayload
): Promise<void> {
  try {
    let payload: unknown;
    if (req.kind === "get_ui_state") {
      payload = buildUiStatePayload();
    } else if (req.kind === "navigate_view") {
      payload = await handleNavigateRequest(req.args ?? {});
    } else if (req.kind === "scroll_view") {
      payload = await handleScrollRequest(req.args ?? {});
    } else if (req.kind === "get_view_telemetry") {
      const st = useAppStore.getState();
      const view = st.settingsOpen ? `settings:${st.settingsTab}` : st.activeView;
      const includeTargets = req.args?.includeTargets !== false;
      payload = collectViewTelemetry(view, includeTargets);
    } else if (req.kind === "set_view_filter") {
      const st = useAppStore.getState();
      const patch =
        req.args?.patch && typeof req.args.patch === "object"
          ? (req.args.patch as Record<string, unknown>)
          : {};
      if (typeof window !== "undefined") {
        updateAgentCursor({
          agentId: typeof req.args?.agentId === "string" ? req.args.agentId : undefined,
          label: typeof req.args?.agentLabel === "string" ? req.args.agentLabel : undefined,
          x: window.innerWidth * 0.5,
          y: 64,
          action: "FILTER",
          pulse: true,
        });
      }
      payload = await applyViewFilter(st.activeView, patch);
    } else if (req.kind === "dispatch_ui_action") {
      payload = await dispatchUiAction((req.args ?? {}) as Record<string, unknown>);
    } else if (req.kind === "prepare_capture") {
      payload = await handlePrepareCapture(req.args ?? {});
    } else {
      throw new Error(`Unsupported control-bridge request kind: ${req.kind}`);
    }
    await replyControlBridgeRequest(req.requestId, true, payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (req.kind === "prepare_capture") {
      notifyCaptureHide(false);
      setAgentCursorsHiddenForCapture(false);
    }
    await replyControlBridgeRequest(req.requestId, false, undefined, msg);
  }
}

export function startControlBridgeSubscriptions(): () => void {
  let cancelled = false;
  let unsubReq: (() => void) | null = null;
  let unsubFinish: (() => void) | null = null;

  void subscribeControlBridgeRequest((req) => {
    if (!cancelled && req?.requestId) {
      void dispatchControlBridgeRequest(req);
    }
  }).then((fn) => {
    if (cancelled) fn();
    else unsubReq = fn;
  });

  void subscribeControlBridgeFinishCapture((payload) => {
    if (cancelled) return;
    // Plan 53 F3: backend saw a blank WebGL canvas and asks for a redraw + retry.
    if (payload && (payload as { redraw?: boolean }).redraw) {
      requestWebglRedraw();
      return;
    }
    notifyCaptureHide(false);
    setAgentCursorsHiddenForCapture(false);
  }).then((fn) => {
    if (cancelled) fn();
    else unsubFinish = fn;
  });

  return () => {
    cancelled = true;
    notifyCaptureHide(false);
    setAgentCursorsHiddenForCapture(false);
    if (unsubReq) unsubReq();
    if (unsubFinish) unsubFinish();
  };
}

/**
 * Plan 53 M53.2 — Headless listener mounted in both dev and release builds.
 * Subscribes to `control-bridge://request` ONLY while the bridge is enabled.
 */
export function ControlBridgeListener() {
  const [bridgeEnabled, setBridgeEnabled] = useState(false);

  // Track live bridge enabled/running state (cancelled-guard per Plan 52 F-15)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    let unsubStatus: (() => void) | null = null;

    void getControlBridgeStatus()
      .then((st) => {
        if (!cancelled) setBridgeEnabled(Boolean(st.enabled && st.running));
      })
      .catch(() => {});

    void subscribeControlBridgeStatus((st) => {
      if (!cancelled) setBridgeEnabled(Boolean(st.enabled && st.running));
    }).then((fn) => {
      if (cancelled) fn();
      else unsubStatus = fn;
    });

    return () => {
      cancelled = true;
      if (unsubStatus) unsubStatus();
    };
  }, []);

  // Subscribe to bridge requests strictly while the bridge is enabled
  useEffect(() => {
    if (!bridgeEnabled || !isTauriRuntime()) return;
    return startControlBridgeSubscriptions();
  }, [bridgeEnabled]);

  return null;
}
