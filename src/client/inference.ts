import { confirmModels } from "./consent";
import type { Report } from "./types";
let idleLayout: Worker | undefined;
// The staged SDK is loaded dynamically and has no site-side declarations.
let engine: any;
let engineGpu: string | undefined;
const analyzers = new Map<string, any>();
export async function inferPdfFormula(
  pdfFormula: { nodes: unknown[]; bmps: Uint8Array },
  signal: AbortSignal, onProgress: Report,
) {
  if (!await confirmModels("formula_pdf", signal))
    throw new DOMException("已取消下载", "AbortError");
  const sdk = await import(/* @vite-ignore */ new URL("/sdk/index.js", location.origin).href);
  signal.throwIfAborted();
  let entry = analyzers.get("formula_pdf");
  if (!entry) {
    entry = { analyzer: sdk.createImageAnalyzer() };
    analyzers.set("formula_pdf", entry);
  }
  return entry.analyzer.analyzeImage(pdfFormula.bmps, "formula_pdf", {
    signal, onProgress, pdfFormula,
  });
}
function runLayout(file: File, signal: AbortSignal, report: Report) {
  return new Promise((resolve, reject) => {
    const worker = idleLayout ?? new Worker("/assets/layout-worker.js", { type: "module" });
    idleLayout = undefined;
    function finish(error: unknown, data?: unknown) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (error || idleLayout) worker.terminate();
      else idleLayout = worker;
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
  tableTokens?: { text: string; bbox: number[] }[],
  lane = 0,
  cpuOnly = false,
) {
  signal.throwIfAborted();
  // Only a successful formula inference guarantees this single-model
  // worker can serve another crop without loading additional weights.
  const resident = analyzers.get(key + lane);
  const useGpu = !cpuOnly && (document.querySelector<HTMLInputElement>("#accelerate")?.checked ?? true) && !!navigator.gpu;
  const ready = key === "formula" && resident?.ready && !!resident.webgpu === useGpu;
  if (!ready && !(await confirmModels(key, signal)))
    throw new DOMException("已取消下载", "AbortError");
  signal.throwIfAborted();
  if (key === "layout") return runLayout(file, signal, onProgress);
  const sdk = await import(
    /* @vite-ignore */ new URL("/sdk/index.js", location.origin).href
  );
  signal.throwIfAborted();
  const { gpuWasmUrl } = await import(
    /* @vite-ignore */ new URL("/sdk/models.js", location.origin).href
  );
  signal.throwIfAborted();
  const webgpu = useGpu ? gpuWasmUrl : undefined;
  if (key === "ocr") {
    if (engineGpu !== webgpu) {
      engine?.dispose();
      engine = undefined;
      engineGpu = webgpu;
    }
    engine ??= sdk.createEngine({
      webgpu,
      modelBaseUrl: location.origin + "/models/",
    });
    return (await engine.parse(file, { signal, onProgress })).middle_json
      .lines;
  }
  // Each analyzer retains one session. Keep formula and table weights warm
  // when a document alternates between region types.
  const slot = key + lane;
  let entry = analyzers.get(slot);
  if (!entry || entry.webgpu !== webgpu) {
    entry?.analyzer.dispose();
    entry = { webgpu, analyzer: sdk.createImageAnalyzer({ webgpu }) };
    analyzers.set(slot, entry);
  }
  entry.ready = false;
  const result = await entry.analyzer.analyzeImage(file, key, { signal, onProgress, tableTokens });
  entry.ready = true;
  return result;
}
function releaseRecognizers() {
  idleLayout?.terminate();
  idleLayout = undefined;
  for (const { analyzer } of analyzers.values()) analyzer.dispose();
  analyzers.clear();
  engine?.dispose();
  engine = undefined;
}
window.addEventListener("pagehide", releaseRecognizers);

export { infer, releaseRecognizers };
