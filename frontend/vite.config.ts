import { defineConfig, type Plugin } from "vite";
import { mkdir, rm, writeFile } from "node:fs/promises";
import react from "@vitejs/plugin-react";

// The website has a second page, /download; the Android app (VITE_ANDROID=1) does not need it.
const pages: Record<string, string> = { main: "index.html" };
if (process.env.VITE_ANDROID !== "1") pages.download = "download/index.html";

// The website brings these speech models with it (the same list as HOSTED in src/models.ts), so
// nobody has to fetch one by hand. Done when Vercel builds the site; the Android app has its own way.
function hostModels(): Plugin {
  const files = ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json",
    "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"];
  return {
    name: "host-models",
    apply: "build",
    async closeBundle() {
      if (process.env.VITE_ANDROID === "1" || !(process.env.VERCEL || process.env.HOST_MODELS)) return;
      for (const model of ["Xenova/whisper-tiny.en", "Xenova/whisper-base.en", "Xenova/whisper-base"]) {
        const dir = `dist/models/${model}`;
        try {
          await mkdir(`${dir}/onnx`, { recursive: true });
          for (const file of files) {
            const res = await fetch(`https://huggingface.co/${model}/resolve/main/${file}`);
            if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
            await writeFile(`${dir}/${file}`, new Uint8Array(await res.arrayBuffer()));
          }
        } catch (err) {
          // the site still works: the browser then fetches this model from Hugging Face
          await rm(dir, { recursive: true, force: true });
          console.warn(`model not hosted: ${model}`, err);
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), hostModels()],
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
