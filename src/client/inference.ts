import type { Report } from "./types";
function runLayout(file: File, signal: AbortSignal, report: Report) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/assets/layout-worker.js", { type: "module" });
    function finish(error: unknown, data?: unknown) {
      worker.terminate();
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(data);
    }
    function abort() {
      finish(signal.reason);
    }
    worker.onerror = worker.onmessageerror = () =>
      finish(Error("版面引擎加载失败"));
    worker.onmessage = ({ data }) => {
      if (data.progress) report(data.progress);
      else finish(data.error ? Error(data.error) : null, data.result);
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.postMessage(file);
  });
}
async function infer(
  file: File,
  key: string,
  signal: AbortSignal,
  onProgress: Report,
) {
  signal.throwIfAborted();
  if (key === "layout") return runLayout(file, signal, onProgress);
  const sdk = await import(/* @vite-ignore */ String("/sdk/index.js"));
  signal.throwIfAborted();
  let state = recognizers.get(signal);
  if (!state) {
    state = {};
    recognizers.set(signal, state);
    signal.addEventListener("abort", () => releaseRecognizers(signal), {
      once: true,
    });
  }
  if (key === "ocr") {
    state.engine ??= sdk.createEngine();
    return (await state.engine.parse(file, { signal, onProgress })).middle_json
      .lines;
  }
  state.extras ??= sdk.createImageAnalyzer();
  return state.extras.analyzeImage(file, key, {
    signal,
    onProgress,
  });
}
const recognizers = new WeakMap();
function releaseRecognizers(signal: AbortSignal) {
  const state = recognizers.get(signal);
  state?.extras?.dispose();
  state?.engine?.dispose();
  recognizers.delete(signal);
}

export { infer, releaseRecognizers };
