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

/** Dev-only Vite middleware serving `.temp/FontPack*` for Plan 109 M109.1 auditioning. Never runs in `vite build`. */
function devFontPackPlugin(): Plugin {
  const tempRoot = path.resolve(__dirname, ".temp");
  const tempPrefix = tempRoot.endsWith(path.sep) ? tempRoot : `${tempRoot}${path.sep}`;

  return {
    name: "ai-relic-dev-font-packs",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";
        const urlPath = rawUrl.split("?")[0];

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
      ],
    },
  },
  };
});
