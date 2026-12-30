/**
 * Plan 86 M86.2 — Bridge v2 interactive UI action dispatcher.
 *
 * Supports `click`, `hover`, `move`, `type`, `wheel`, and `key` actions against
 * the live DOM, automatically updating the dev-only multi-agent cursor store so
 * agents leave clear visual telemetry without manual cursor calls.
 */

import { updateAgentCursor } from "./agentCursorStore";

export type BridgeUiActionType = "click" | "hover" | "move" | "type" | "wheel" | "key";

export interface DispatchUiActionArgs {
  action?: string;
  selector?: string;
  bridgeId?: string;
  text?: string;
  x?: number;
  y?: number;
  value?: string;
  key?: string;
  deltaY?: number;
  agentId?: string;
  agentLabel?: string;
  agentAccent?: string;
}

function resolveTargetElement(args: DispatchUiActionArgs): HTMLElement | null {
  if (typeof document === "undefined") return null;

  if (args.bridgeId && args.bridgeId.trim()) {
    const escaped = args.bridgeId.trim().replace(/"/g, '\\"');
    const el = document.querySelector<HTMLElement>(`[data-bridge-id="${escaped}"]`);
    if (el) return el;
  }

  if (args.selector && args.selector.trim()) {
    const el = document.querySelector<HTMLElement>(args.selector.trim());
    if (el) return el;
  }

  if (args.text && args.text.trim()) {
    const needle = args.text.trim().toLowerCase();
    const candidates = document.querySelectorAll<HTMLElement>(
      'button, [role="tab"], [role="button"], a, label, input[placeholder]'
    );
    let partial: HTMLElement | null = null;
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      const label = (
        el.innerText ||
        el.textContent ||
        el.getAttribute("aria-label") ||
        el.getAttribute("placeholder") ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      if (!label) continue;
      if (label === needle) return el;
      if (!partial && label.includes(needle)) partial = el;
    }
    if (partial) return partial;
  }

  if (
    typeof args.x === "number" &&
    Number.isFinite(args.x) &&
    typeof args.y === "number" &&
    Number.isFinite(args.y) &&
    typeof document.elementFromPoint === "function"
  ) {
    const el = document.elementFromPoint(args.x, args.y);
    if (el instanceof HTMLElement) return el;
  }

  return null;
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc?.set) {
    desc.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export async function dispatchUiAction(
  args: DispatchUiActionArgs
): Promise<Record<string, unknown>> {
  const rawAction = (args.action || "").trim().toLowerCase() as BridgeUiActionType;
  if (!["click", "hover", "move", "type", "wheel", "key"].includes(rawAction)) {
    throw new Error(
      `Unsupported action '${args.action ?? ""}'. Expected one of: click, hover, move, type, wheel, key.`
    );
  }

  const target = resolveTargetElement(args);
  const rect = target ? target.getBoundingClientRect() : null;
  const cx =
    typeof args.x === "number" && Number.isFinite(args.x)
      ? args.x
      : rect
        ? rect.left + rect.width / 2
        : typeof window !== "undefined"
          ? window.innerWidth / 2
          : 0;
  const cy =
    typeof args.y === "number" && Number.isFinite(args.y)
      ? args.y
      : rect
        ? rect.top + rect.height / 2
        : typeof window !== "undefined"
          ? window.innerHeight / 2
          : 0;

  // Drive dev-only multi-agent cursor automatically on every bridge action
  updateAgentCursor({
    agentId: args.agentId,
    label: args.agentLabel,
    accent: args.agentAccent,
    x: cx,
    y: cy,
    action: rawAction.toUpperCase(),
    pulse: rawAction === "click" || rawAction === "type",
  });

  if (rawAction === "move" || rawAction === "hover") {
    if (target) {
      target.dispatchEvent(
        new MouseEvent("mousemove", { bubbles: true, clientX: cx, clientY: cy })
      );
      target.dispatchEvent(
        new MouseEvent("mouseover", { bubbles: true, clientX: cx, clientY: cy })
      );
    }
    return {
      ok: true,
      action: rawAction,
      x: Math.round(cx),
      y: Math.round(cy),
      targetTag: target?.tagName.toLowerCase() ?? null,
    };
  }

  if (rawAction === "click") {
    if (!target) {
      throw new Error(
        `No matching interactive element found for click (selector=${args.selector ?? "none"}, bridgeId=${args.bridgeId ?? "none"}, text=${args.text ?? "none"}).`
      );
    }
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    target.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: cx, clientY: cy })
    );
    target.dispatchEvent(
      new MouseEvent("mouseup", { bubbles: true, cancelable: true, clientX: cx, clientY: cy })
    );
    target.click();
    return {
      ok: true,
      action: "click",
      x: Math.round(cx),
      y: Math.round(cy),
      targetTag: target.tagName.toLowerCase(),
      targetText: (target.innerText || target.textContent || "").trim().slice(0, 64),
    };
  }

  if (rawAction === "type") {
    if (
      !target ||
      !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    ) {
      throw new Error("Target for 'type' action must be an input or textarea element.");
    }
    target.focus();
    setNativeInputValue(target, args.value ?? "");
    return {
      ok: true,
      action: "type",
      x: Math.round(cx),
      y: Math.round(cy),
      valueLength: (args.value ?? "").length,
    };
  }

  if (rawAction === "wheel") {
    const wheelTarget =
      target ??
      (typeof document !== "undefined"
        ? document.querySelector<HTMLElement>("canvas") ?? document.body
        : null);
    if (!wheelTarget) {
      throw new Error("No target element available for wheel action.");
    }
    const deltaY = typeof args.deltaY === "number" && Number.isFinite(args.deltaY) ? args.deltaY : -120;
    wheelTarget.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: cx,
        clientY: cy,
        deltaY,
      })
    );
    return {
      ok: true,
      action: "wheel",
      x: Math.round(cx),
      y: Math.round(cy),
      deltaY,
      targetTag: wheelTarget.tagName.toLowerCase(),
    };
  }

  // rawAction === "key"
  const key = (args.key || "").trim();
  if (!key) {
    throw new Error("'key' action requires a non-empty key string (e.g., 'Escape', 'Enter').");
  }
  const keyTarget = target ?? (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) ?? document.body : null);
  if (keyTarget) {
    keyTarget.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
    keyTarget.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: true, key }));
  }
  return {
    ok: true,
    action: "key",
    key,
  };
}
