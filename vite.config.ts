import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

interface DevFontEntry {
  id: string;
  pack: string;
  family: string;
  fileName: string;
  variant: string;
  url: string;
}

const FONT_MIME: Record<string, string> = {
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
};

function inferVariant(fileName: string, family: string): string {
  const stem = path.basename(fileName, path.extname(fileName));
  const cleaned = stem
    .replace(new RegExp(`^${family.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[-_\\s]*`, "i"), "")
    .replace(/[-_]+/g, " ")
    .trim();
  return cleaned || "Regular";
}

function scanDevFontPacks(tempRoot: string): DevFontEntry[] {
  if (!fs.existsSync(tempRoot)) return [];
  const entries: DevFontEntry[] = [];
  const topDirs = fs
    .readdirSync(tempRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^FontPack/i.test(d.name))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const walk = (pack: string, dirAbs: string, relParts: string[]) => {
    for (const item of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      const nextAbs = path.join(dirAbs, item.name);
      const nextRel = [...relParts, item.name];
      if (item.isDirectory()) {
        walk(pack, nextAbs, nextRel);
      } else if (item.isFile()) {
        const ext = path.extname(item.name).toLowerCase();
        if (!FONT_MIME[ext]) continue;
        const family = relParts[0] || path.basename(item.name, ext);
        const relPosix = nextRel.map((seg) => encodeURIComponent(seg)).join("/");
        entries.push({
          id: `${pack}/${nextRel.join("/")}`,
          pack,
          family,
          fileName: item.name,
          variant: inferVariant(item.name, family),
          url: `/__dev_fonts/file/${encodeURIComponent(pack)}/${relPosix}`,
        });
      }
    }
  };

  for (const pack of topDirs) {
    walk(pack, path.join(tempRoot, pack), []);
  }
  entries.sort((a, b) =>
    a.pack.localeCompare(b.pack) ||
    a.family.localeCompare(b.family) ||
    a.fileName.localeCompare(b.fileName)
  );
  return entries;
}

function inferPlanJumpTargets(planNum: number, body: string): Array<{ label: string; view?: string; settingsTab?: string }> {
  const byPlan: Record<number, Array<{ label: string; view?: string; settingsTab?: string }>> = {
    115: [{ label: "Xenobiology & Barnacles", view: "xenobiology" }],
    113: [{ label: "Language & Translation", settingsTab: "general" }, { label: "Comms", view: "comms" }],
    112: [{ label: "System Economy", view: "economy" }],
    111: [{ label: "Mission Board", view: "missions" }],
    110: [{ label: "Unified Timeline", view: "timeline" }],
    108: [{ label: "Codex & Handbook", view: "codex" }, { label: "Corporations", view: "corporations" }, { label: "Settings Walkthrough", settingsTab: "general" }],
    107: [{ label: "Corporate Balance Sheet", view: "economy" }],
    106: [{ label: "Carriers (Fleet)", view: "carriers" }, { label: "Trade (Economy)", view: "trade" }, { label: "Engineering (Ops)", view: "engineering" }],
    105: [{ label: "Updates & Channels", settingsTab: "general" }],
    104: [{ label: "Dashboard", view: "dashboard" }, { label: "Diagnostics", settingsTab: "diagnostics" }],
    103: [{ label: "Codex", view: "codex" }, { label: "Galactic Wiki", view: "wiki" }],
    102: [{ label: "Timeline", view: "timeline" }, { label: "Codex", view: "codex" }, { label: "GalNet", view: "galnet" }, { label: "Beacons", view: "beacons" }],
    100: [{ label: "Galactic Map Atlas Ingest", view: "galaxy" }],
    98: [{ label: "Missions", view: "missions" }, { label: "Dashboard", view: "dashboard" }, { label: "Profile", view: "profile" }],
    97: [{ label: "Faction Donations Ledger", view: "missions" }, { label: "Factions", view: "factions" }],
    96: [{ label: "Astrometric Bookmarks", view: "galaxy" }],
    95: [{ label: "Comms", view: "comms" }],
    94: [{ label: "Engineering", view: "engineering" }, { label: "Profile / Hangar", view: "profile" }, { label: "Factions", view: "factions" }, { label: "Commodities", view: "commodities" }],
    93: [{ label: "Galactic Wiki", view: "wiki" }, { label: "Corporations", view: "corporations" }, { label: "GalNet", view: "galnet" }],
    92: [{ label: "Keybinds & Nav", settingsTab: "keybinds" }, { label: "Appearance", settingsTab: "appearance" }, { label: "Local Directories", settingsTab: "general" }],
    91: [{ label: "Appearance Studio", settingsTab: "appearance" }],
    90: [{ label: "Squadron Events Hub", view: "squadron" }, { label: "Hauling Banner", view: "hauling" }],
    89: [{ label: "Discord Relay Console", settingsTab: "cloud" }],
  };
  if (byPlan[planNum]) return byPlan[planNum];

  const lower = body.toLowerCase();
  const jumps: Array<{ label: string; view?: string; settingsTab?: string }> = [];
  if (lower.includes("settings")) jumps.push({ label: "Settings", settingsTab: "general" });
  if (lower.includes("comms")) jumps.push({ label: "Comms", view: "comms" });
  if (lower.includes("hauling")) jumps.push({ label: "Hauling", view: "hauling" });
  if (lower.includes("missions")) jumps.push({ label: "Missions", view: "missions" });
  if (lower.includes("codex") || lower.includes("lore")) jumps.push({ label: "Timeline", view: "timeline" });
  if (jumps.length === 0) jumps.push({ label: "Dashboard", view: "dashboard" });
  return jumps;
}

function scanDevReviewChangelog(reviewsRoot: string) {
  if (!fs.existsSync(reviewsRoot)) return [];
  const entries: Array<{
    planId: string;
    planNum: number;
    title: string;
    reviewed: string;
    status: string;
    highlights: string[];
    jumps: Array<{ label: string; view?: string; settingsTab?: string }>;
  }> = [];

  for (const item of fs.readdirSync(reviewsRoot, { withFileTypes: true })) {
    if (!item.isFile() || !item.name.endsWith("-review.md")) continue;
    const match = item.name.match(/^(\d+)-review\.md$/);
    if (!match) continue;
    const planId = match[1];
    const planNum = Number(planId);
    const raw = fs.readFileSync(path.join(reviewsRoot, item.name), "utf8");
    const reviewedMatch = raw.match(/reviewed:\s*"?([^"\r\n]+)"?/i);
    const statusMatch = raw.match(/status:\s*"?([^"\r\n]+)"?/i);
    const titleMatch = raw.match(/^#\s+(.+)$/m);
    const highlights = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "))
      .map((l) => l.slice(2).replace(/\*\*/g, "").replace(/`/g, "").trim())
      .filter((l) => l.length > 8 && !l.startsWith("npx.cmd") && !l.startsWith("cargo "))
      .slice(0, 4);

    entries.push({
      planId,
      planNum,
      title: titleMatch ? titleMatch[1].replace(/^Review\s+\d+:\s*/i, "").trim() : `Plan ${planId}`,
      reviewed: reviewedMatch ? reviewedMatch[1].trim() : "",
      status: statusMatch ? statusMatch[1].trim() : "verified",
      highlights,
      jumps: inferPlanJumpTargets(planNum, raw),
    });
  }

  entries.sort((a, b) => b.planNum - a.planNum);
  return entries.slice(0, 30);
}

function scanDevPlanningBacklog(backlogRoot: string, scratchPath: string) {
  const plans: Array<{
    id: string;
    planNum: number;
    title: string;
    priority: string;
    status: string;
    targetVersion: string;
    fileName: string;
  }> = [];
  if (fs.existsSync(backlogRoot)) {
    for (const item of fs.readdirSync(backlogRoot, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.endsWith(".md")) continue;
      const m = item.name.match(/^(\d+)-/);
      if (!m) continue;
      const raw = fs.readFileSync(path.join(backlogRoot, item.name), "utf8");
      const titleM = raw.match(/title:\s*"?([^"\r\n]+)"?/i);
      const prioM = raw.match(/priority:\s*"?([^"\r\n]+)"?/i);
      const statusM = raw.match(/status:\s*"?([^"\r\n]+)"?/i);
      const targetM = raw.match(/target_version:\s*"?([^"\r\n]+)"?/i);
      plans.push({
        id: m[1],
        planNum: Number(m[1]),
        title: titleM ? titleM[1].trim() : item.name,
        priority: prioM ? prioM[1].trim() : "P2",
        status: statusM ? statusM[1].trim() : "planned",
        targetVersion: targetM ? targetM[1].trim() : "",
        fileName: item.name,
      });
    }
    plans.sort((a, b) => a.planNum - b.planNum);
  }
  const scratch = fs.existsSync(scratchPath)
    ? fs.readFileSync(scratchPath, "utf8").slice(0, 6000)
    : "";
  return { plans, scratch };
}

/** Dev-only Vite middleware serving `.temp/FontPack*`, `plans/review/*-review.md`, and `plans/backlog/`. Never runs in `vite build`. */
function devFontPackPlugin(): Plugin {
  const tempRoot = path.resolve(__dirname, ".temp");
  const reviewsRoot = path.resolve(__dirname, "plans", "review");
  const backlogRoot = path.resolve(__dirname, "plans", "backlog");
  const scratchPath = path.resolve(__dirname, "plans", "_scratch", "scratch.md");
  const tempPrefix = tempRoot.endsWith(path.sep) ? tempRoot : `${tempRoot}${path.sep}`;

  return {
    name: "ai-relic-dev-font-packs",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";
        const urlPath = rawUrl.split("?")[0];

        if (urlPath === "/__dev_planning/index.json") {
          try {
            const payload = scanDevPlanningBacklog(backlogRoot, scratchPath);
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end(JSON.stringify(payload));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: String(err), plans: [], scratch: "" }));
          }
          return;
        }

        if (urlPath === "/__dev_changelog/index.json") {
          try {
            const entries = scanDevReviewChangelog(reviewsRoot);
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end(JSON.stringify({ count: entries.length, entries }));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: String(err), count: 0, entries: [] }));
          }
          return;
        }

        if (urlPath === "/__dev_fonts/index.json") {
          try {
            const fonts = scanDevFontPacks(tempRoot);
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.end(JSON.stringify({ count: fonts.length, fonts }));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: String(err), count: 0, fonts: [] }));
          }
          return;
        }

        if (urlPath === "/favicon.png") {
          const devIcon = path.resolve(__dirname, "src-tauri", "icons", "dev-icon.png");
          if (fs.existsSync(devIcon)) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "image/png");
            res.setHeader("Cache-Control", "no-store");
            fs.createReadStream(devIcon).pipe(res);
            return;
          }
        }

        if (urlPath.startsWith("/__dev_fonts/file/")) {
          const encodedRel = urlPath.slice("/__dev_fonts/file/".length);
          let decodedParts: string[];
          try {
            decodedParts = encodedRel
              .split("/")
              .filter(Boolean)
              .map((seg) => decodeURIComponent(seg));
          } catch {
            res.statusCode = 400;
            res.end("Invalid font path");
            return;
          }

          const resolved = path.resolve(tempRoot, ...decodedParts);
          if (!resolved.startsWith(tempPrefix)) {
            res.statusCode = 403;
            res.end("Forbidden");
            return;
          }

          const ext = path.extname(resolved).toLowerCase();
          const mime = FONT_MIME[ext];
          if (!mime || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
            res.statusCode = 404;
            res.end("Font not found");
            return;
          }

          res.statusCode = 200;
          res.setHeader("Content-Type", mime);
          res.setHeader("Cache-Control", "no-store");
          fs.createReadStream(resolved).pipe(res);
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isTruthy = (v: string | undefined) =>
    ["1", "true", "yes", "on"].includes((v ?? "").trim().toLowerCase());
  const enableAiCore = isTruthy(process.env.VITE_ENABLE_AI_CORE);
  const enableDevBridge =
    mode === "development" || isTruthy(process.env.VITE_ENABLE_DEV_BRIDGE);

  return {
    plugins: [react(), tailwindcss(), devFontPackPlugin()],
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "zustand",
        "lucide-react",
        "three",
        "@tauri-apps/api/core",
        "@tauri-apps/api/event",
        "@tauri-apps/api/window",
      ],
    },
    define: {
      __AI_CORE_ENABLED__: JSON.stringify(enableAiCore),
      __DEV_BRIDGE_ENABLED__: JSON.stringify(enableDevBridge),
    },
    clearScreen: false,
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three/") || id.includes("node_modules\\three\\")) {
            return "three";
          }
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/scheduler/") ||
            id.includes("node_modules/zustand/") ||
            id.includes("node_modules\\react\\") ||
            id.includes("node_modules\\react-dom\\") ||
            id.includes("node_modules\\scheduler\\") ||
            id.includes("node_modules\\zustand\\")
          ) {
            return "react_vendor";
          }
          if (id.includes("node_modules/lucide-react") || id.includes("node_modules\\lucide-react")) {
            return "ui_icons";
          }
          if (id.includes("node_modules/@tauri-apps") || id.includes("node_modules\\@tauri-apps")) {
            return "tauri_vendor";
          }
          if (id.includes("data/ed_commodities.json") || id.includes("data\\ed_commodities.json")) {
            return "commodities_data";
          }
          if (id.includes("src/components/map3d/") || id.includes("src\\components\\map3d\\")) {
            return "map3d";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: [
        "**/src-tauri/**",
        "**/docs/**",
        "**/relic-lab/**",
        "**/ui-captures/**",
        "**/.continue/**",
        "**/.temp/**",
        "**/plans/**",
        "**/supabase/**",
        "**/dist/**",
      ],
    },
  },
  };
});
