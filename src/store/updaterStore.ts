import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import {
  checkForAppUpdate,
  getUpdateChannelState,
  installAppUpdate,
  isTauriRuntime,
  setUpdateChannel,
  type AppUpdateCheckResult,
  type AppUpdateProgressEvent,
  type UpdateChannel,
  type UpdateChannelState,
} from "../lib/ipc";

interface UpdaterStoreState {
  channelState: UpdateChannelState | null;
  checkResult: AppUpdateCheckResult | null;
  checking: boolean;
  installing: boolean;
  progress: AppUpdateProgressEvent | null;
  installError: string | null;
  dismissedVersion: string | null;
  bootChecked: boolean;

  refreshChannelState: () => Promise<void>;
  switchChannel: (channel: UpdateChannel) => Promise<void>;
  runCheck: (manual?: boolean) => Promise<AppUpdateCheckResult | null>;
  installAvailableUpdate: () => Promise<void>;
  dismissBanner: (version: string) => void;
}

export const useUpdaterStore = create<UpdaterStoreState>((set, get) => ({
  channelState: null,
  checkResult: null,
  checking: false,
  installing: false,
  progress: null,
  installError: null,
  dismissedVersion: null,
  bootChecked: false,

  refreshChannelState: async () => {
    try {
      const state = await getUpdateChannelState();
      if (state) set({ channelState: state });
    } catch {
      // ignore in non-tauri preview
    }
  },

  switchChannel: async (channel: UpdateChannel) => {
    const updated = await setUpdateChannel(channel);
    if (updated) {
      set({ channelState: updated, checkResult: null, installError: null });
    }
  },

  runCheck: async (manual = false) => {
    if (get().checking || get().installing) return get().checkResult;
    if (!manual && get().bootChecked) return get().checkResult;

    set({ checking: true, installError: null, ...(manual ? {} : { bootChecked: true }) });
    try {
      const state = await getUpdateChannelState();
      if (state) {
        set({ channelState: state });
        if (state.localOnlyMode) {
          const blocked: AppUpdateCheckResult = {
            status: "blocked_local_only",
            channel: state.channel,
            currentVersion: state.currentVersion,
            availableVersion: null,
            body: null,
            date: null,
            message: "Local-Only Mode is active. Update checks are disabled while offline.",
          };
          set({ checkResult: blocked, checking: false });
          return blocked;
        }
      }

      const res = await checkForAppUpdate(manual);
      const nextState = await getUpdateChannelState();
      set({
        checkResult: res,
        channelState: nextState ?? get().channelState,
        checking: false,
      });
      return res;
    } catch (err) {
      const fallback: AppUpdateCheckResult = {
        status: "error",
        channel: get().channelState?.channel ?? "stable",
        currentVersion: get().channelState?.currentVersion ?? "1.9.0",
        availableVersion: null,
        body: null,
        date: null,
        message: String(err),
      };
      set({ checkResult: fallback, checking: false });
      return fallback;
    }
  },

  installAvailableUpdate: async () => {
    if (get().installing) return;
    set({ installing: true, installError: null, progress: { downloaded: 0, total: null, percent: 0, stage: "downloading" } });

    let unlisten: (() => void) | null = null;
    try {
      if (isTauriRuntime()) {
        unlisten = await listen<AppUpdateProgressEvent>("app-updater://progress", (event) => {
          set({ progress: event.payload });
        });
      }
      await installAppUpdate();
    } catch (err) {
      set({
        installing: false,
        progress: null,
        installError: String(err),
      });
    } finally {
      if (unlisten) unlisten();
    }
  },

  dismissBanner: (version: string) => {
    set({ dismissedVersion: version });
  },
}));
