/**
 * The embedding model for search by meaning. It runs in this browser; the
 * model file (about 118 MB) is downloaded once from Hugging Face and kept in
 * the browser cache. No conversation text is sent anywhere.
 */
export const MODEL = "Xenova/multilingual-e5-small";
export const DIM = 384;

let extractor: any = null;

export async function loadModel(onProgress: (fraction: number) => void): Promise<void> {
  if (extractor) return;
  const { env, pipeline } = await import("@huggingface/transformers");
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  // The runtime ships inside the extension; an extension page may not load code from a CDN or a blob.
  (env as any).useWasmCache = false;
  const wasm = (env.backends.onnx as any).wasm;
  wasm.wasmPaths = {
    mjs: chrome.runtime.getURL("ort/ort-wasm-simd-threaded.mjs"),
    wasm: chrome.runtime.getURL("ort/ort-wasm-simd-threaded.wasm"),
  };
  wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  extractor = await pipeline("feature-extraction", MODEL, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (p: any) => {
      if (p?.status === "progress" && typeof p.file === "string" && p.file.endsWith(".onnx") && p.total) onProgress(p.loaded / p.total);
    },
  } as any);
}

/** Unit-length vectors, one per text. This model expects "query: " or "passage: " in front of its input. */
export async function embed(texts: string[], kind: "query" | "passage"): Promise<Float32Array> {
  const out = await extractor(texts.map((t) => `${kind}: ${t}`), { pooling: "mean", normalize: true });
  return out.data as Float32Array;
}
