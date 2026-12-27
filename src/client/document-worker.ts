import type { Progress, Recognition, RegionResults, RegionRequest } from "./types";
// Use the same PDFium and page exporter as the pinned SDK's page iterator.
import { openLayout } from "/sdk/layout-engine.mjs";
import { loadGpuRuntime } from "/sdk/sessions.js";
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

  // Where.0 selects encoder features or zero. The export expands both the
  // boolean mask and zero to [1,13125,256] and adds zero to the features.
  // Broadcast the original [1,13125,1] mask and scalar directly instead.
  // Apply this last so the two Cast offsets above still refer to the source.
  const start = 132918231, end = 132919915;
  const where = new TextEncoder().encode(
    "\x0a\x73\x0a\x18eager_tmp_2_deepcopy_679\x0a\x15p2o.pd_op.concat.11.0" +
    "\x0a\x1bp2o.pd_op.assign_value_.0.0\x12\x13p2o.pd_op.where.0.0" +
    "\x1a\x07Where.0\x22\x05Where",
  );
  if (where.length !== 117 || bytes[3] !== 228 || bytes[4] !== 173 ||
      bytes[start + 1] !== 76 || bytes[end + 1] !== 89)
    throw Error("版面掩码节点不匹配");
  // GraphProto shrinks by 1567 bytes. Only the first two varint bytes
  // change. Move the tail in place to avoid copying the 134 MB model.
  bytes.set([197, 161], 3);
  bytes.set(where, start);
  bytes.copyWithin(start + where.length, end);
  return bytes.subarray(0, bytes.length - (end - start - where.length));
}
let gpuRunMs = 0;
// Injected by scripts/stage.mjs. Only WebGPU loads this runtime.
declare const GPU_WASM_URL: string;
declare const LAYOUT_FP16_URL: string;
async function gpuLayout(useF16 = false) {
  const ort = await loadGpuRuntime(GPU_WASM_URL);
  ort.env.webgpu.powerPreference = "high-performance";
  let precision: "fp16" | "fp32" = "fp32";
  try {
    const engine = await openLayout(base, report, {
      ort,
      async create(bytes: Uint8Array, sha: string) {
        let modelBytes: Uint8Array | null = null;
        if (useF16) {
          try {
            const mod = await import(/* @vite-ignore */ LAYOUT_FP16_URL);
            modelBytes = mod.buildLayoutFp16(bytes, sha, mod.plan);
            if (modelBytes) precision = "fp16";
          } catch (e) {
            console.warn("FP16 版面转换失败，回退 FP32", e);
          }
        }
        const session = await ort.InferenceSession.create(modelBytes ?? adaptLayout(bytes, sha), {
          executionProviders: ["webgpu"],
          // im_shape, image and scale_factor always describe one page.
          // Let ORT fold shape operations before partitioning the GPU graph.
          freeDimensionOverrides: {
            "DynamicDimension.0": 1,
            "DynamicDimension.1": 1,
            "DynamicDimension.2": 1,
          },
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
    return { engine, precision };
  } finally {
    // Do not retain a second copy throughout the warm session.
    delete ort.env.wasm.wasmBinary;
  }
}
const report = (progress: Progress) => postMessage({ progress });
const base = location.origin;
type Layout = Awaited<ReturnType<typeof openLayout>>;
type Info = Awaited<ReturnType<Layout["analyze"]>>;
let warmLayout: Layout | undefined;
let warmGpu = false;
let warmPrecision: "fp16" | "fp32" = "fp32";
let ocrReady = false;
let read: Awaited<ReturnType<typeof openOcr>> | undefined;
const openPdf = async () => (await import("/sdk/pdf/pdf.mjs")).openPdf();
let pdfRuntime: Awaited<ReturnType<typeof openPdf>>;
// Do not create two ORT WebGPU sessions if the file arrives during prewarm.
let queue = Promise.resolve();
self.onmessage = (event) => {
  queue = queue.then(() => handle(event)).catch(error => {
    postMessage({ error: error.message || String(error) });
  });
};
async function handle({
  data: { file, pdf, first, last, parallel, accelerate, settings, lane = 0, workerCount, finish, prewarm },
}: MessageEvent) {
  let layout: Layout | undefined;
  let engine: ReturnType<typeof pdfRuntime.open> | undefined;
  try {
    if (prewarm) {
      if (!warmLayout && accelerate && navigator.gpu) {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
        const ok = !!adapter && !adapter.info?.isFallbackAdapter;
        if (ok) {
          const loaded = await gpuLayout(!!adapter?.features?.has("shader-f16")).catch(() => null);
          if (loaded) {
            warmLayout = loaded.engine;
            warmGpu = true;
            warmPrecision = loaded.precision;
          }
        }
      }
      postMessage({ prewarmed: !!warmLayout });
      return;
    }
    if (finish) {
      postMessage({ document: pdfRuntime.finish(finish, first, last) });
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (pdf) {
      pdfRuntime ??= await openPdf();
      engine = pdfRuntime.open(bytes, first, last);
    }
    const count = engine?.count ?? 1;
    const end = Math.min(count, last ?? count);
    if (first >= end) throw Error("超出页数，共 " + count + " 页");
    let ocrConfirmed = ocrReady;
    let size = 0;
    let gpu = false;
    let useF16 = false;
    if (accelerate && warmLayout) {
      gpu = warmGpu;
    } else if (accelerate && !lane && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
      gpu = !!adapter && !adapter.info?.isFallbackAdapter;
      useF16 = gpu && !!adapter?.features?.has("shader-f16");
    }
    // Both GPU workers would each allocate a full layout model and GPU arena.
    const lanes = workerCount ?? (parallel && end - first >= 4 && !gpu ? 2 : 1);
    if (!lane) postMessage({ lanes, count, first, end });
    // Start loading before rasterization. Handle rejection even if rendering fails.
    if (warmLayout && warmGpu !== gpu) {
      await warmLayout.release();
      warmLayout = undefined;
    }
    const warm = !!warmLayout;
    if (warm) {
      layout = warmLayout;
      warmLayout = undefined;
    }
    const loading =
      gpu && !warm
        ? gpuLayout(useF16).then(
            (value) => ({ value }),
            (error) => ({ error }),
          )
        : null;
    // Keep only compressed frames during region inference, bounded per lane.
    function render(index: number) {
      const start = performance.now();
      const { png, scale } = engine ? engine.render(index) : { png: bytes, scale: 1 };
      size += png.length;
      if (size > 120000000) throw Error("渲染结果过大，请缩小页码范围");
      const source = new Blob([png], { type: "image/png" });
      postMessage({ preview: { index, count, source } });
      return { png, scale, raster: performance.now() - start };
    }
    type Frame = ReturnType<typeof render>;
    type Prediction = { info: Info; duration: number; gpuMs: number } | { error: unknown };
    const lookahead = new Map<number, { frame: Frame; result: Prediction }>();
    const indices: Uint32Array = engine ? engine.indices(lane, lanes) : Uint32Array.of(0);
    // PDFium has a separate heap. Rasterize one page while ORT waits for
    // GPU readback, without overlapping two sessions on a command encoder.
    let staged: Frame | { error: unknown } | undefined;
    function takeFrame(index: number) {
      const frame = staged ?? render(index);
      staged = undefined;
      if ("error" in frame) throw frame.error;
      return frame;
    }
    async function predict(png: Uint8Array, position: number) {
      const prediction = layout!.analyze(png);
      if (gpu && !staged && position + 1 < indices.length) {
        try {
          staged = render(indices[position + 1]);
        } catch (error) {
          staged = { error };
        }
      }
      return prediction;
    }
    for (const [position, index] of indices.entries()) {
      const queued = lookahead.get(index);
      lookahead.delete(index);
      const { png, scale, raster } = queued?.frame ?? takeFrame(index);
      const ahead = queued?.result;
      postMessage({ pageNumber: index + 1, count });
      const start = performance.now();
      if (!layout && gpu) {
        try {
          const result = await loading!;
          if ("error" in result) throw result.error;
          layout = result.value.engine;
          warmPrecision = result.value.precision;
        } catch (e) {
          console.warn("WebGPU 初始化失败，使用 CPU", e);
          gpu = false;
        }
      }
      layout ??= await openLayout(base, report, undefined, lanes === 1);
      const prefetched = !!ahead;
      report({ stage: "inference", role: "layout" });
      const loaded = performance.now();
      let info: Info, aheadMs;
      try {
        if (ahead) {
          const result = ahead;
          if ("error" in result) throw result.error;
          info = result.info;
          aheadMs = result.duration;
        } else {
          info = await predict(png, position);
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
      const runMs = ahead && "gpuMs" in ahead ? ahead.gpuMs : gpuRunMs;
      const request = { ...info, index, scale };
      const diagnostics: string[] = [];
      let ocrMs = 0, ocrBackend = "", regionBackend = "";
      async function whileRecognizing(result: Promise<RegionResults>) {
        // Serialize access to the layout heap. Region inference runs in another
        // worker. Stop filling the queue as soon as it returns the current page.
        let done = false;
        const response = result.then(value => {
          done = true;
          return value;
        });
        let buffered = 0;
        for (const { frame, result } of lookahead.values()) {
          if ("error" in result) return response;
          buffered += frame.png.byteLength;
        }
        const limit = gpu ? 8 : 4;
        for (let i = position + 1 + lookahead.size;
          !done && i < indices.length && lookahead.size < limit && buffered < 8_000_000; i++) {
          const next = indices[i];
          const frame = takeFrame(next);
          buffered += frame.png.byteLength;
          const began = performance.now();
          try {
            const info = await predict(frame.png, i);
            lookahead.set(next, { frame, result: {
              info, duration: performance.now() - began, gpuMs: gpuRunMs,
            } });
          } catch (error) {
            lookahead.set(next, { frame, result: { error } });
            break;
          }
        }
        return response;
      }
      let recognized: Recognition[] = [],
        regionMs = 0,
        completed: object | undefined;
      async function exportPage(
        input: { native?: unknown; lines?: unknown },
        { tables, table_error, table_tokens, prepare, html }: {
          tables: Record<number, { html: string }>;
          table_error?: string;
          table_tokens?: Record<number, { text: string; bbox: number[] }[]>;
          prepare: { table?: boolean; seal?: boolean; formula?: boolean };
          html: Record<number, string>;
        },
      ) {
        // A text-source retry reuses the page's completed region results.
        if (completed)
          return layout!.exportPage(png, { ...request, ...input, ...completed });
        if (table_error) diagnostics.push("PDF 表格规则解析失败，使用模型");
        const nativeTables = Object.entries(tables).map(([key, value]) => ({
          order: Number(key), kind: "table", value,
        }));
        const began = performance.now();
        async function execute(tasks: RegionRequest["tasks"], assets: RegionRequest["assets"]) {
          const candidates = tasks.filter(t => t.kind === "formula" && !t.previous);
          if (engine && candidates.length && engine.method(index) === "txt") {
            const regions = new Map(info.regions.map(r => [r.order, r.coordinate]));
            const boxes = candidates.map(t => regions.get(t.order) ?? t.bbox);
            if (boxes.every(b => b && b.length >= 4)) {
              try {
                const { meta, bmps } = engine.formulaRegions(index, boxes.map(b => b!.slice(0, 4)), info.width, info.height, true);
                if (meta.born_digital) candidates.forEach((task, i) => {
                  const region = meta.regions[i];
                  if (!region || region.skip_reason || !region.nodes?.length) return;
                  task.pdfFormula = {
                    nodes: region.nodes,
                    bmps: bmps.slice(region.bmp_offset, region.bmp_offset + region.bmp_len),
                  };
                });
              } catch (error) {
                diagnostics.push("PDF 字形提取失败，使用视觉识别");
                console.warn("RapidFormula-PDF", index + 1, error);
              }
            }
          }
          const { port1, port2 } = new MessageChannel();
          const result = new Promise<RegionResults>((resolve) => {
            port1.onmessage = ({ data }) => {
              port1.close();
              resolve(data);
            };
          });
          // Keep only the crops Rust may request again for a table retry.
          const transfer = tasks.filter(t => t.region !== "table")
            .map(t => assets.get(t.id)!.buffer);
          const gpuRegion = gpu && tasks.some(t => t.kind === "formula" || t.kind === "table");
          postMessage(
            { tasks, assets, index, port: port2,
              // Only force CPU formula when multiple GPU lanes exist; on a single GPU
              // lane we pause layout prefetch below so formula runs fast on WebGPU FP16
              // without contending on the GPU queue or triggering CPU+GPU PL1 throttling.
              layoutBusy: gpu && lanes > 1,
            },
            { transfer: [port2, ...transfer] },
          );
          // Avoid overlapping layout WebGPU prefetch with formula/table WebGPU execution.
          return gpuRegion ? result : whileRecognizing(result);
        }
        const details = new Map(nativeTables.map((item): [number, Recognition] => [item.order, item]));
        const providers = new Set<string>();
        const output = await layout!.recognizeRegions(
          png, request, input, { prepare, html, table_tokens },
          async (tasks, assets) => {
            const inferred = await execute(tasks, assets);
            if (inferred.error) throw Object.assign(Error(inferred.error.message), inferred.error);
            diagnostics.push(...inferred.diagnostics);
            inferred.providers?.forEach(p => providers.add(p));
            for (const item of inferred.recognized) {
              if (item.kind === "ocr" || item.value == null) continue;
              if (Array.isArray(item.value) && !item.value.length) continue;
              details.set(item.order, item);
            }
            return inferred.recognized.map(item => item.value);
          },
        );
        // Expose the accepted HTML, not a rejected grid or stale OCR cells.
        recognized = [...details.values()].filter(item => {
          if (item.kind === "formula") return true;
          const value = output.region_results[item.order];
          if (!value) return false;
          if (item.kind === "table") {
            if (value.startsWith("<p>")) return false;
            if ((item.value as { html?: string }).html !== value) item.value = { html: value };
          }
          return true;
        });
        regionBackend = [...providers].join(", ");
        regionMs = performance.now() - began;
        completed = output;
        return layout!.exportPage(png, { ...request, ...input, ...completed });
      }
      const readPage = async () => {
        // ORT WebGPU uses a shared command encoder. Starting layout while
        // OCR creates or runs a session can corrupt both sessions.
        if (pdf && !ocrConfirmed) {
          const { port1, port2 } = new MessageChannel();
          const granted = new Promise<void>((resolve) => {
            port1.onmessage = () => {
              port1.close();
              resolve();
            };
          });
          postMessage({ ocrRequest: port2 }, { transfer: [port2] });
          await granted;
          ocrConfirmed = true;
        }
        const began = performance.now();
        read ??= await openOcr(lanes === 1, gpu ? GPU_WASM_URL : undefined);
        const result = await read(png, base, report);
        ocrMs = performance.now() - began;
        const providers = result.metadata.timings.providers;
        ocrBackend = [providers?.det, providers?.rec].join("/");
        ocrReady = !!providers?.det && !!providers?.rec;
        return result.content_list_json;
      };
      const { document: doc, method: pageMethod } = engine
        ? await engine.parsePage(request, settings, readPage, exportPage)
        : { document: await exportPage({ lines: await readPage() }, { tables: {}, html: {}, prepare: settings }), method: "ocr" };
      postMessage({
        page: {
          doc,
          method: pageMethod,
          ocrBackend,
          regionBackend,
          backend: gpu
            ? (warmPrecision === "fp16" ? "版面 WebGPU FP16" : "版面 WebGPU")
            : "WASM × " + env.wasm.numThreads,
          index,
          count,
          timings: {
            raster,
            init: loaded - start,
            layout: aheadMs ?? analyzed - loaded,
            ...(gpu ? { webgpuRun: runMs } : {}),
            regions: regionMs,
            ocr: ocrMs,
            assembly: performance.now() - analyzed - regionMs - ocrMs,
          },
          width: info.width,
          height: info.height,
          regions: info.regions,
          diagnostics,
          recognized,
          warm: warm && warmGpu === gpu,
          prefetched,
        },
      });
    }
    warmLayout = layout;
    warmGpu = gpu;
    layout = undefined;
    postMessage({ done: true });
  } catch (e) {
    postMessage({ error: (e as Error).message || String(e) });
  } finally {
    engine?.close();
    await layout?.release();
  }
}
