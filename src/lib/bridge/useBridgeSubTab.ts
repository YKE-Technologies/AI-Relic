import { useEffect, useRef } from "react";
import type { NavSection } from "../types";
import { reportActiveSubTab } from "../telemetry/appContext";
import { registerPageSubTab } from "./controlBridge";

/**
 * Plan 53 M53.2 — connects a tabbed workspace page to both telemetry reporting
 * (`reportActiveSubTab`) and the Local Control Bridge sub-tab registry.
 */
export function useBridgeSubTab<T extends string>(
  view: NavSection,
  validTabs: readonly T[],
  currentTab: T,
  setTab: (next: T) => void
): void {
  const currentRef = useRef<T>(currentTab);
  currentRef.current = currentTab;
  const setTabRef = useRef(setTab);
  setTabRef.current = setTab;

  useEffect(() => {
    reportActiveSubTab(view, currentTab);
  }, [view, currentTab]);

  useEffect(() => {
    return registerPageSubTab(
      view,
      validTabs,
      () => currentRef.current,
      (next) => {
        if ((validTabs as readonly string[]).includes(next)) {
          setTabRef.current(next as T);
        }
      }
    );
  }, [view, validTabs]);
}
