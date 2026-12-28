import { describe, expect, it } from "vitest";
import {
  LLAMA_SERVER_B13304_SHA256,
  MAX_HISTORY_MESSAGES,
  NADIR_V2_MODEL_SHA256,
  RELIC_CHAT_STORAGE_KEY,
  buildConversationHistory,
  capPersistedEntries,
  clearPersistedChatEntries,
  forumMessagesToHistorySource,
  loadPersistedChatEntries,
  parseChatEntries,
  routeOfflineRelicCommand,
  savePersistedChatEntries,
  serializeChatEntries,
  stripToolJsonFromText,
  type PersistedChatEntry,
} from "../conversationMemory";

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
}

describe("Plan 27 M27.1 conversation history window", () => {
  const chat = [
    { id: "boot", role: "relic", text: "Nadir online.", modeTag: "CONTAINMENT" },
    { role: "user", text: "which depot needs steel most?" },
    { role: "relic", text: "Shore Refinery, 1,200 t short.", modeTag: "LOCAL LLM · 127.0.0.1" },
    { role: "user", text: "how many runs is that?" },
  ];

  it("keeps prior turns and drops the trailing current prompt", () => {
    const h = buildConversationHistory(chat, { excludeTrailingPrompt: "how many runs is that?" });
    expect(h).toEqual([
      { role: "user", content: "which depot needs steel most?" },
      { role: "assistant", content: "Shore Refinery, 1,200 t short." },
    ]);
  });

  it("caps the window at the newest messages and never starts with an assistant reply", () => {
    const many = [{ id: "boot", role: "relic", text: "boot", modeTag: "CONTAINMENT" }];
    for (let i = 0; i < 10; i++) {
      many.push({ id: "u" + i, role: "user", text: "q" + i, modeTag: "" });
      many.push({ id: "r" + i, role: "relic", text: "a" + i, modeTag: "" });
    }
    const h = buildConversationHistory(many);
    expect(h.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
    expect(h[0].role).toBe("user");
    expect(h[h.length - 1]).toEqual({ role: "assistant", content: "a9" });
  });

  it("drops oldest messages first when over the character budget", () => {
    const entries = [
      { role: "user", text: "old ".repeat(50) },
      { role: "relic", text: "old answer ".repeat(40) },
      { role: "user", text: "newest question" },
      { role: "relic", text: "newest answer" },
    ];
    const h = buildConversationHistory(entries, { maxChars: 60 });
    expect(h.map((m) => m.content)).toEqual(["newest question", "newest answer"]);
  });

  it("strips tool JSON blocks and skips error, cancel, and standby bubbles", () => {
    const fenced = 'Checking.\n\n```json\n{"tool":"query_depot_bottleneck","args":{}}\n```';
    expect(stripToolJsonFromText(fenced)).toBe("Checking.");
    expect(stripToolJsonFromText('{"tool":"simulate_slot_plan","args":{}}')).toBe("");
    expect(stripToolJsonFromText('Plain reply with ```json\n{"a":1}\n```')).toContain('"a":1');
    const h = buildConversationHistory([
      { role: "user", text: "depots?" },
      { role: "relic", text: fenced },
      { role: "relic", text: "Sidecar query failed: boom", modeTag: "LLM ERROR" },
      { role: "relic", text: "Query cancelled.", modeTag: "CANCELLED" },
      { role: "relic", text: "standby", modeTag: "STANDBY" },
    ]);
    expect(h).toEqual([
      { role: "user", content: "depots?" },
      { role: "assistant", content: "Checking." },
    ]);
  });

  it("maps Dev Forum messages and ignores SYSTEM notices and peers", () => {
    const src = forumMessagesToHistorySource([
      { role: "user", sender: "CMDR", text: "status?" },
      { role: "relic", sender: "NADIR · NDR-11", text: "Nominal." },
      { role: "peer", sender: "SYSTEM", text: "Forum error: x" },
      { role: "peer", sender: "MCP", text: "peer note" },
    ]);
    const h = buildConversationHistory(src);
    expect(h).toEqual([
      { role: "user", content: "status?" },
      { role: "assistant", content: "Nominal." },
    ]);
  });
});

describe("Plan 27 chat persistence", () => {
  const entries: PersistedChatEntry[] = [
    { id: "boot", role: "relic", text: "boot", modeTag: "CONTAINMENT", ts: "00:00:00" },
    { id: "1", role: "user", text: "hello", ts: "00:00:01" },
    { id: "2", role: "relic", text: "Commander.", turnId: "abc", rating: "good", ts: "00:00:02" },
  ];

  it("round-trips through local storage", () => {
    const s = memStorage();
    expect(loadPersistedChatEntries(s)).toBeNull();
    savePersistedChatEntries(entries, s);
    expect(loadPersistedChatEntries(s)).toEqual(entries);
    clearPersistedChatEntries(s);
    expect(s.map.has(RELIC_CHAT_STORAGE_KEY)).toBe(false);
  });

  it("falls back to null on corrupt or foreign data", () => {
    expect(parseChatEntries("{not json")).toBeNull();
    expect(parseChatEntries(JSON.stringify({ entries: "nope" }))).toBeNull();
    expect(parseChatEntries(JSON.stringify({ entries: [{ id: 1 }, null] }))).toBeNull();
    const s = memStorage();
    s.setItem(RELIC_CHAT_STORAGE_KEY, "garbage");
    expect(loadPersistedChatEntries(s)).toBeNull();
  });

  it("caps persisted entries while keeping the boot greeting", () => {
    const many: PersistedChatEntry[] = [entries[0]];
    for (let i = 0; i < 300; i++) many.push({ id: "e" + i, role: "user", text: "m" + i, ts: "00:00:00" });
    const capped = capPersistedEntries(many);
    expect(capped.length).toBe(120);
    expect(capped[0].id).toBe("boot");
    expect(capped[capped.length - 1].id).toBe("e299");
    expect(JSON.parse(serializeChatEntries(many)).entries.length).toBe(120);
  });
});

describe("Plan 27 M27.2 offline router precision", () => {
  it("does not route lore questions that merely mention command words", () => {
    expect(routeOfflineRelicCommand("what is the plan for the Thargoid war?")).toBeNull();
    expect(routeOfflineRelicCommand("Which faction needs help in the war?")).toBeNull();
    expect(routeOfflineRelicCommand("Tell me about the slot machines on stations")).toBeNull();
    expect(routeOfflineRelicCommand("Who is the carrier of the relic?")).toBeNull();
    expect(routeOfflineRelicCommand("Is there a point to the T2 debate")).toBeNull();
  });

  it("routes explicit commands", () => {
    expect(routeOfflineRelicCommand("plan")).toEqual({ tool: "simulate_slot_plan", args: {} });
    expect(routeOfflineRelicCommand("/plan t2")).toEqual({ tool: "simulate_slot_plan", args: {} });
    expect(routeOfflineRelicCommand("carriers")).toEqual({ tool: "query_carrier_staging", args: {} });
    expect(routeOfflineRelicCommand("bottleneck")).toEqual({ tool: "query_depot_bottleneck", args: {} });
    expect(routeOfflineRelicCommand("focus BC 1")).toEqual({ tool: "focus_body", args: { body: "BC 1" } });
    expect(routeOfflineRelicCommand("go to HIP 88323 A 2")).toEqual({
      tool: "focus_body",
      args: { body: "HIP 88323 A 2" },
    });
    expect(routeOfflineRelicCommand("epoch +30d")).toEqual({ tool: "set_map_epoch", args: { offset: "+30d" } });
    expect(routeOfflineRelicCommand("now")).toEqual({ tool: "set_map_epoch", args: { offset: "now" } });
    expect(routeOfflineRelicCommand("focus")).toBeNull();
    expect(routeOfflineRelicCommand("time to think about lore")).toBeNull();
  });

  it("uses the pinned Nadir v2.1 digest as the start fallback", () => {
    expect(NADIR_V2_MODEL_SHA256).toBe(
      "5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695"
    );
    expect(NADIR_V2_MODEL_SHA256).not.toMatch(/^ce3fd0c0/);
    expect(LLAMA_SERVER_B13304_SHA256).toHaveLength(64);
  });
});
