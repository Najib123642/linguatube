import { pipeline, env } from "@huggingface/transformers";
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = { wasm: "/ort/ort-wasm-simd-threaded.asyncify.wasm", mjs: "/ort/ort-wasm-simd-threaded.asyncify.mjs" };
self.onmessage = async ({ data }) => {
  try {
    const t0 = performance.now();
    const asr = await pipeline("automatic-speech-recognition", data.model, { dtype: data.dtype, device: "wasm", ...(data.options ? { session_options: data.options } : {}) });
    const t1 = performance.now();
    const texts = [];
    for (let i = 0; i < 2; i++) texts.push((await asr(data.audio.slice(), { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true })).text);
    self.postMessage({ load: Math.round((t1 - t0) / 1000), run: Math.round((performance.now() - t1) / 2000), text: texts[1] });
  } catch (e) {
    self.postMessage({ error: String(e && e.message || e).slice(0, 300) });
  }
};
