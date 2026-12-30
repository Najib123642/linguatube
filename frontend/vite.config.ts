import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The website has a second page, /download; the Android app (VITE_ANDROID=1) does not need it.
const pages: Record<string, string> = { main: "index.html" };
if (process.env.VITE_ANDROID !== "1") pages.download = "download/index.html";

export default defineConfig({
  plugins: [react()],
  build: { rollupOptions: { input: pages } },
  // ffmpeg.wasm starts its own worker from inside the package, so Vite must not pre-bundle it
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
  worker: { format: "es" },
  server: {
    port: 3000,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/yt-proxy": {
        target: "https://www.youtube.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/yt-proxy/, ""),
      },
    },
  },
});
