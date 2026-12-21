import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
      ],
    },
  },
});
