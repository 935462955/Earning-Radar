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
        changeOrigin: true,
        timeout: 60 * 60 * 1000,
        proxyTimeout: 60 * 60 * 1000,
        configure(proxy) {
          proxy.on("error", (error, _req, res) => {
            if (!res || res.headersSent) return;
            res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({
              error: `开发代理连接中断：${error.message}。请确认 API 服务未重启后重试；页面会保留最后一次分析进度。`
            }));
          });
        }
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
        hk: page("hk.html"),
        hkCalendar: page("hk-calendar.html"),
        financials: page("financials.html"),
        watchlist: page("watchlist.html"),
        research: page("research.html"),
        researchHistory: page("research-history.html"),
        indices: page("indices.html")
      }
    }
  }
});
