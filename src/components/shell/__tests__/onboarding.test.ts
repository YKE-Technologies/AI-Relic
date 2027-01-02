import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthStatusBundle, SystemSnapshot } from "../../../lib/types";

const mockStoreState = vi.hoisted(() => ({
  snapshot: null as SystemSnapshot | null,
  journalStatus: null,
  authStatus: null as AuthStatusBundle | null,
  aiCoreStatus: null,
  activeLayer: "local" as const,
  loading: false,
  settingsTab: "cloud" as "general" | "cloud",
  signInModalOpen: false,
  firstRunGuideDismissed: false,
  autoFollowInGameSystem: false,
  autoFollowStatus: null as string | null,
  refreshJournalStatus: vi.fn(),
  triggerJournalRescan: vi.fn(),
  updateJournalPath: vi.fn(),
  setActiveView: vi.fn(),
  setSettingsOpen: vi.fn(),
  setSettingsTab: vi.fn(),
  setAiCoreStatus: vi.fn(),
  setAutoFollowInGameSystem: vi.fn(),
  dismissFirstRunGuideCard: vi.fn(),
  reopenFirstRunGuideCard: vi.fn(),
}));

vi.mock("../../../store/appStore", () => ({
  useAppStore: <T,>(selector: (s: typeof mockStoreState) => T): T =>
    selector(mockStoreState),
}));

import { WelcomeSignInModal } from "../WelcomeSignInModal";
import { ARCHITECT_CONTACT_HINT, YtecEmailAuthForm } from "../YtecEmailAuthForm";
import {
  FIRST_RUN_GUIDE_DISMISSED_KEY,
  FirstRunGuideCard,
  FirstRunGuideView,
  dismissFirstRunGuide,
  isFirstRunGuideDismissed,
  resetFirstRunGuideDismissed,
  shouldShowFirstRunGuide,
} from "../FirstRunGuideCard";
import { SettingsPage } from "../../settings/SettingsPage";

function installMemoryStorage() {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: { localStorage: typeof storage } }).window = {
    localStorage: storage,
  };
  return store;
}

describe("Plan 64: New-User Onboarding, Account Card & First-Run Guide", () => {
  beforeEach(() => {
    installMemoryStorage();
    mockStoreState.snapshot = null;
    mockStoreState.authStatus = {
      frontier: {
        linked: false,
        clientIdConfigured: false,
        lastRefreshAt: null,
        nextAllowedManualSecs: 0,
        nextAllowedAutoSecs: 0,
      },
      ytec: {
        signedIn: false,
        configured: true,
        approved: false,
        role: "member",
        cmdrName: null,
        discordHandle: null,
        supabaseUrl: "https://squadron.example.co",
      },
      lastGlobalSyncAt: null,
    };
    mockStoreState.settingsTab = "cloud";
    mockStoreState.signInModalOpen = false;
    mockStoreState.firstRunGuideDismissed = false;
  });

  it("WelcomeSignInModal uses welcoming general-pilot copy with no HIP 88323, Squadron Access, or restricted wording", () => {
    const html = renderToStaticMarkup(
      createElement(WelcomeSignInModal, { onClose: () => {} })
    );

    expect(html).toContain("Welcome to YKE Network");
    expect(html).toContain("works fully offline");
    expect(html).toContain("Continue Offline (Local Only)");
    expect(html).toContain("Sign In with Discord");
    expect(html.replace(/&#x27;/g, "'")).toContain(ARCHITECT_CONTACT_HINT);

    expect(html).not.toContain("HIP 88323");
    expect(html).not.toContain("Squadron Access");
    expect(html.toLowerCase()).not.toContain("restricted");
  });

  it("YtecEmailAuthForm reset help and pending approval UI omit Supabase/public.ytec_members, show Architect hint, and preserve Approval ID + Copy ID", () => {
    const resetHtml = renderToStaticMarkup(
      createElement(YtecEmailAuthForm, {
        initialMode: "reset",
        onSignedIn: () => {},
        onNotice: () => {},
        onError: () => {},
      })
    );

    expect(resetHtml.toLowerCase()).not.toContain("supabase");
    expect(resetHtml.toLowerCase()).not.toContain("public.ytec_members");
    expect(resetHtml).toContain("YTEC Architect");
    expect(resetHtml).toContain("Discord");

    const pendingHtml = renderToStaticMarkup(
      createElement(YtecEmailAuthForm, {
        initialMode: "signin",
        initialPendingUserId: "uid-9876-approval",
        onSignedIn: () => {},
        onNotice: () => {},
        onError: () => {},
      })
    );

    expect(pendingHtml).toContain("Approval ID:");
    expect(pendingHtml).toContain("uid-9876-approval");
    expect(pendingHtml).toContain("Copy ID");
    expect(pendingHtml).toContain("YTEC Architect");
    expect(pendingHtml.toLowerCase()).not.toContain("supabase");
    expect(pendingHtml.toLowerCase()).not.toContain("public.ytec_members");
  });

  it("Settings Cloud tab renders Account & Squadron Sync card first and puts server config + migration note inside a collapsed-by-default Advanced disclosure", () => {
    mockStoreState.settingsTab = "cloud";
    mockStoreState.authStatus = {
      frontier: {
        linked: false,
        clientIdConfigured: false,
        lastRefreshAt: null,
        nextAllowedManualSecs: 0,
        nextAllowedAutoSecs: 0,
      },
      ytec: {
        signedIn: true,
        configured: true,
        approved: true,
        role: "architect",
        cmdrName: "CMDR Tester",
        discordHandle: "tester#0001",
        supabaseUrl: "https://squadron.example.co",
      },
      lastGlobalSyncAt: "2026-12-28T15:00:00Z",
    };

    const html = renderToStaticMarkup(createElement(SettingsPage));

    expect(html).toContain("Account &amp; Squadron Sync");
    expect(html).not.toContain("YTEC Cloud Sync &amp; Auth");
    expect(html).toContain("CMDR Tester");
    expect(html).toContain("tester#0001");
    expect(html).toContain("Approved");
    expect(html).toContain("2026-12-28T15:00:00Z");
    expect(html).toContain("Sync Global State");
    expect(html).toContain("Sign Out");

    // Advanced disclosure must be collapsed by default (no open attribute on <details>)
    const detailsMatch = html.match(/<details\b[^>]*>([\s\S]*?)<\/details>/);
    expect(detailsMatch).not.toBeNull();
    expect(detailsMatch![0]).not.toMatch(/<details\b[^>]*\bopen\b/);
    expect(detailsMatch![1]).toContain("Advanced / Self-Hosted Server");
    expect(detailsMatch![1]).toContain("https://your-project.supabase.co");
    expect(detailsMatch![1]).toContain("Save Config");
    expect(detailsMatch![1]).toContain("supabase/migrations/0001_ytec_core.sql");
  });

  it("First-run guide shows on first launch after welcome dismissal or sign-in, persists dismissal, and reopens from Settings", () => {
    const storage = installMemoryStorage();

    // Hidden while welcome modal is open or before welcome is dismissed while signed out
    expect(
      shouldShowFirstRunGuide({
        authLoaded: true,
        signedIn: false,
        welcomeDismissed: false,
        signInModalOpen: true,
        guideDismissed: false,
      })
    ).toBe(false);

    // Visible once welcome is dismissed
    expect(
      shouldShowFirstRunGuide({
        authLoaded: true,
        signedIn: false,
        welcomeDismissed: true,
        signInModalOpen: false,
        guideDismissed: false,
      })
    ).toBe(true);

    // Visible when already signed in
    expect(
      shouldShowFirstRunGuide({
        authLoaded: true,
        signedIn: true,
        welcomeDismissed: false,
        signInModalOpen: false,
        guideDismissed: false,
      })
    ).toBe(true);

    // Persists dismissal and reopens cleanly
    expect(isFirstRunGuideDismissed()).toBe(false);
    dismissFirstRunGuide();
    expect(storage.get(FIRST_RUN_GUIDE_DISMISSED_KEY)).toBe("1");
    expect(isFirstRunGuideDismissed()).toBe(true);

    expect(
      shouldShowFirstRunGuide({
        authLoaded: true,
        signedIn: true,
        welcomeDismissed: true,
        signInModalOpen: false,
        guideDismissed: isFirstRunGuideDismissed(),
      })
    ).toBe(false);

    resetFirstRunGuideDismissed();
    expect(isFirstRunGuideDismissed()).toBe(false);

    // Component renders offline vs online lists
    const cardHtml = renderToStaticMarkup(
      createElement(FirstRunGuideView, { onDismiss: () => {} })
    );
    expect(cardHtml).toContain("Works offline (Local-Only Mode)");
    expect(cardHtml).toContain("Needs a signed-in, approved account");
    expect(cardHtml).toContain("Dismiss");

    // Store-connected card renders when signed in and not dismissed
    mockStoreState.authStatus!.ytec.signedIn = true;
    mockStoreState.firstRunGuideDismissed = false;
    const connectedHtml = renderToStaticMarkup(createElement(FirstRunGuideCard));
    expect(connectedHtml).toContain("Getting Started with YKE Network");

    // Settings Journals & Status tab includes the reopen link
    mockStoreState.settingsTab = "general";
    const generalHtml = renderToStaticMarkup(createElement(SettingsPage));
    expect(generalHtml).toContain("Show getting-started guide");
  });
});
