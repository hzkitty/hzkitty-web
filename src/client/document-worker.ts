import type { Progress, Recognition, RegionResults } from "./types";
// Use the same PDFium and page exporter as the pinned SDK's page iterator.
import { openLayout } from "/sdk/layout-engine.mjs";
import { openOcr } from "/sdk/ocr-engine.js";
import { env } from "/sdk/ort/ort.wasm.min.mjs";

// The native WebGPU EP lacks double Cast. Both paths compute max(0, shape
// difference) and cast back to int64. All image dimensions fit exactly in f32.
// Only edit the verified, per-load copy of this specific export. The extra
// four characters in the TensorProto name keep serialized lengths unchanged.
function adaptLayout(bytes: Uint8Array, sha: string) {
  if (
    sha !== "61fd6769007e78ff2163440730281d04d46c62d1e72b22b69db2a57ccbed659a"
  )
    throw Error("未验证的版面模型");
  for (const [cast, type, raw] of [
    [132923371, 132923421, 132923442],
    [134070722, 134070774, 134070797],
  ]) {
    if (
      bytes[cast] !== 11 ||
      bytes[type] !== 11 ||
      bytes[raw] !== 74 ||
      bytes[raw + 1] !== 8
    )
      throw Error("版面模型类型不匹配");
    bytes[cast] = bytes[type] = 1;
    bytes[type + 2] += 4;
    bytes.set([95, 102, 51, 50, 74, 4], raw);
  }
}
let gpuRunMs = 0;
// Injected by scripts/stage.mjs. Only WebGPU loads this runtime.
declare const GPU_WASM_URL: string;
async function loadGpuWasm() {
  const response = await fetch(GPU_WASM_URL);
  if (!response.ok || !response.body)
    throw Error("WebGPU 运行库下载失败 " + response.status);
  return new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
}
async function gpuLayout() {
  const [ort, binary] = await Promise.all([
    import("/gpu/ort.webgpu.min.mjs"),
    loadGpuWasm(),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = location.origin + "/gpu/";
  ort.env.wasm.wasmBinary = binary;
  try {
    return await openLayout(base, report, {
      ort,
      async create(bytes: Uint8Array, sha: string) {
        adaptLayout(bytes, sha);
        const session = await ort.InferenceSession.create(bytes, {
          executionProviders: ["webgpu"],
        });
        return {
          release: () => session.release(),
          async run(feeds: unknown) {
            const t = performance.now();
            const output = await session.run(feeds);
            gpuRunMs = performance.now() - t;
            return output;
          },
        };
      },
    });
  } finally {
    // Do not retain a second copy throughout the warm session.
    delete ort.env.wasm.wasmBinary;
  }
}
const report = (progress: Progress) => postMessage({ progress });
const base = location.origin;
type Layout = Awaited<ReturnType<typeof openLayout>>;
let warmLayout: Layout | undefined;
self.onmessage = async ({
  data: { file, pdf, first, last, parallel, accelerate, settings, lane = 0 },
}) => {
  let layout: Layout | undefined;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const engine = pdf
      ? await (await import("/sdk/pdf/pdf.mjs")).openPdf()
      : null;
    const { count, classification } = engine
      ? engine.classify(bytes, first, last)
      : { count: 1, classification: { method: "ocr" } };
    const method = classification.method;
    if (!["txt", "ocr"].includes(method)) throw Error("无法确定文档类型");
    const end = Math.min(count, last ?? count);
    if (first >= end) throw Error("超出页数，共 " + count + " 页");
    let read;
    let size = 0;
    let gpu = false;
    if (!lane && accelerate && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter().catch(() => null);
      gpu = !!adapter && !adapter.info?.isFallbackAdapter;
    }
    const lanes = !gpu && parallel && end - first >= 4 ? 2 : 1;
    if (!lane) postMessage({ lanes, count, first, end });
    // Start loading before rasterization. Handle rejection even if rendering fails.
    const warm = gpu && !!warmLayout;
    if (warm) {
      layout = warmLayout;
      warmLayout = undefined;
    }
    const loading =
      gpu && !warm
        ? gpuLayout().then(
            (value) => ({ value }),
            (error) => ({ error }),
          )
        : null;
    const frames = [];
    for (let index = first + lane; index < end; index += lanes) {
      const start = performance.now();
      const png = engine ? engine.raster(bytes, index) : bytes;
      size += png.length;
      if (size > 120000000) throw Error("渲染结果过大，请缩小页码范围");
      const scale = engine ? engine.scale() : 1;
      const source = new Blob([png], { type: "image/png" });
      postMessage({ preview: { index, count, source } });
      frames.push({ png, index, scale, raster: performance.now() - start });
    }
    let ahead;
    for (const [i, { png, index, scale, raster }] of frames.entries()) {
      postMessage({ pageNumber: index + 1, count });
      const start = performance.now();
      if (!layout && gpu) {
        try {
          const result = await loading!;
          if ("error" in result) throw result.error;
          layout = result.value;
        } catch (e) {
          console.warn("WebGPU 初始化失败，使用 CPU", e);
          gpu = false;
        }
      }
      layout ??= await openLayout(base, report, undefined, lanes === 1);
      const prefetched = !!ahead;
      report({ stage: "inference", role: "layout" });
      const loaded = performance.now();
      let info: Awaited<ReturnType<Layout["analyze"]>>, aheadMs;
      try {
        if (ahead) {
          const result = await ahead;
          ahead = undefined;
          if ("error" in result) throw result.error;
          info = result.info;
          aheadMs = result.duration;
        } else {
          info = await layout.analyze(png);
        }
      } catch (e) {
        if (!gpu) throw e;
        console.warn("WebGPU 推理失败，使用 CPU 重试", e);
        gpu = false;
        await layout.release().catch(() => {});
        layout = await openLayout(base, report, undefined, lanes === 1);
        info = await layout.analyze(png);
      }
      if (info.turns) throw Error("请先将页面旋转至正向");
      const analyzed = performance.now();
      const runMs = gpuRunMs;
      const request = { ...info, index, scale };
      let doc, native, lines;
      let pageMethod = method;
      const diagnostics: string[] = [];
      let recognized: Recognition[] = [],
        regionMs = 0,
        completed: object | undefined;
      if (method === "txt") native = engine.native(bytes, index);
      async function exportPage(input: {
        native?: Parameters<typeof pdfWords>[0];
        lines?: unknown;
      }) {
        const hasTables =
          settings.table && info.regions.some((r) => r.label === "table");
        const hasMath =
          settings.formula &&
          info.regions.some(
            (r) =>
              r.label === "display_formula" || r.label === "inline_formula",
          );
        if (
          !hasMath &&
          !hasTables &&
          !(settings.seal && info.regions.some((r) => r.label === "seal"))
        )
          return layout!.exportPage(png, { ...request, ...input });
        // A native-text retry only changes the page text source. Reuse this
        // page's completed crops rather than running the models a second time.
        if (completed)
          return layout!.exportPage(png, {
            ...request,
            ...input,
            ...completed,
          });
        const began = performance.now();
        const { jobs, assets } = layout!.exportPage(png, {
          ...request,
          prepare_regions: { ...settings, formula: hasMath },
        });
        if (!jobs) throw Error("请更新 RapidDoc WASM 解析包");
        const { port1, port2 } = new MessageChannel();
        const result = new Promise<RegionResults>((resolve) => {
          port1.onmessage = ({ data }) => {
            port1.close();
            resolve(data);
          };
        });
        postMessage(
          {
            tasks: jobs,
            assets,
            index,
            width: info.width,
            height: info.height,
            port: port2,
            words:
              hasTables && input.native
                ? pdfWords(
                    input.native,
                    (scale * 1000) / info.width,
                    (scale * 1000) / info.height,
                  )
                : undefined,
            lines: hasTables ? input.lines : undefined,
          },
          {
            transfer: [
              port2,
              ...Array.from(assets.values(), (bytes) => bytes.buffer),
            ],
          },
        );
        const response = await result;
        regionMs = performance.now() - began;
        const mathReady = hasMath && response.formulas.every(Boolean);
        recognized = response.recognized.filter(
          (r) => r.kind !== "formula" || mathReady,
        );
        diagnostics.push(...response.diagnostics);
        completed = {
          formula_results: mathReady ? response.formulas : undefined,
          region_results: response.regions,
        };
        return layout!.exportPage(png, { ...request, ...input, ...completed });
      }
      if (method === "txt") {
        try {
          doc = await exportPage({ native });
        } catch (error) {
          // The SDK cannot fill missing native text crops. Retry only this page.
          if (
            !(error as Error).message?.includes(
              "Native text requires additional OCR crops",
            )
          )
            throw error;
          pageMethod = "ocr";
        }
      }
      if (pageMethod === "ocr") {
        // OCR has a separate runtime. Finish lookahead before reusing the
        // layout WASM heap for page export. A failed lookahead retries on CPU.
        const next = frames[i + 1];
        if (gpu && next) {
          const began = performance.now();
          ahead = layout.analyze(next.png).then(
            (info) => ({ info, duration: performance.now() - began }),
            (error) => ({ error }),
          );
        }
        read ??= await openOcr(lanes === 1);
        lines = (await read(png, base, report)).content_list_json;
        if (ahead) await ahead;
        doc = await exportPage({ lines });
      }
      postMessage({
        page: {
          doc,
          method: pageMethod,
          backend: gpu ? "版面 WebGPU" : "WASM × " + env.wasm.numThreads,
          index,
          count,
          timings: {
            raster,
            init: loaded - start,
            layout: aheadMs ?? analyzed - loaded,
            ...(gpu ? { webgpuRun: runMs } : {}),
            regions: regionMs,
            exportAndOCR: performance.now() - analyzed - regionMs,
          },
          width: info.width,
          height: info.height,
          regions: info.regions,
          diagnostics,
          recognized,
          warm: warm && gpu,
          prefetched: prefetched && gpu,
        },
      });
    }
    if (gpu) {
      warmLayout = layout;
      layout = undefined;
    }
    postMessage({ done: true, keepGpu: gpu });
  } catch (e) {
    postMessage({ error: (e as Error).message || String(e) });
  } finally {
    await layout?.release();
  }
};

// PDFium may join both columns into one line. Use glyph positions, ignoring
// synthetic spaces whose boxes can extend well beyond the end of the word.
function pdfWords(
  page: {
    blocks: {
      lines: {
        rotation: number;
        spans: {
          chars: { char: string; bbox: number[]; rotation: number }[];
        }[];
      }[];
    }[];
  },
  sx: number,
  sy: number,
) {
  const words = [];
  for (const block of page.blocks)
    for (const line of block.lines) {
      if (line.rotation) continue;
      let word, previous;
      for (const span of line.spans)
        for (const glyph of span.chars) {
          const [l, t, r, b] = glyph.bbox;
          if (!glyph.char.trim()) {
            word = undefined;
            continue;
          }
          if (glyph.rotation) {
            word = undefined;
            continue;
          }
          if (/[\u0000-\u001F\uFFFD\uE000-\uF8FF]/u.test(glyph.char)) {
            word = undefined;
            words.push({
              l: l * sx,
              r: r * sx,
              t: t * sy,
              b: b * sy,
              text: null,
            });
            continue;
          }
          if (
            !word ||
            l * sx - word.r > (b - t) * sx * 0.45 ||
            l * sx < word.l
          ) {
            word = {
              l: l * sx,
              t: t * sy,
              r: r * sx,
              b: b * sy,
              text: "",
              gap: !previous || l - previous.r / sx > (b - t) * 0.22,
            };
            previous = word;
            words.push(word);
          }
          word.text += glyph.char;
          word.r = Math.max(word.r, r * sx);
          word.b = Math.max(word.b, b * sy);
          word.t = Math.min(word.t, t * sy);
        }
    }
  return words;
}
