import { cp } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const apiPort = process.env.API_PORT || process.env.PORT || "4173";
const vitePort = Number(process.env.VITE_PORT || 5173);
const page = (file) => resolve(rootDir, "public", file);

function copyVendorAssets() {
  return {
    name: "copy-vendor-assets",
    apply: "build",
    async closeBundle() {
      await cp(resolve(rootDir, "public", "vendor"), resolve(rootDir, "dist", "vendor"), {
        recursive: true
      });
    }
  };
}

export default defineConfig({
  root: page("."),
  plugins: [copyVendorAssets()],
  server: {
    host: "127.0.0.1",
    port: vitePort,
    strictPort: false,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: resolve(rootDir, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: page("index.html"),
        calendar: page("calendar.html"),
        ashare: page("ashare.html"),
        ashareCalendar: page("ashare-calendar.html"),
        financials: page("financials.html"),
        watchlist: page("watchlist.html"),
        research: page("research.html"),
        researchHistory: page("research-history.html")
      }
    }
  }
});
