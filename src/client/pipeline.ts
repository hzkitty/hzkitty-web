import type {
  Report,
  ParsedDoc,
  Page,
  RegionRequest,
  Recognition,
  RangeInfo,
} from "./types";
import { canShareFormula, confirmModels, isCached } from "./consent";
import { $ } from "./dom";
import { modelSpecs } from "./modelSpecs";
import { recognize, pngFile } from "./recognition";
import { inferPdfFormula } from "./inference";
export function pageRange(pdf: boolean) {
  const input = $("#range").value.trim();
  if (!pdf || !input || input === "全部") return { first: 0 };
  const match = /^([1-9]\d*)(?:\s*-\s*([1-9]\d*))?$/.exec(input);
  if (!match || Number(match[2] || match[1]) < Number(match[1]))
    throw Error("请输入页码或连续范围，例如 1-3");
  return { first: Number(match[1]) - 1, last: Number(match[2] || match[1]) };
}
// Each lane owns its PDF runtime and model sessions for this page.
let idleWorkers: Worker[] = [];
let idleAccelerate: boolean | undefined;
// A successful single GPU worker already owns the validated layout model.
// A different backend or any new worker still needs the download check.
let residentGpu = false;
export function hasLayoutSession() {
  return residentGpu && idleWorkers.length === 1 && $("#accelerate").checked;
}
export async function prewarmLayout() {
  if (idleWorkers.length || !$("#accelerate")?.checked || !navigator.gpu) return;
  if (!(await isCached("layout"))) return;
  if (idleWorkers.length || !$("#accelerate")?.checked) return;
  const worker = new Worker("/assets/document-worker.js", { type: "module" });
  idleAccelerate = true;
  idleWorkers.push(worker);
  worker.onmessage = ({ data }) => {
    if (data.prewarmed) residentGpu = true;
  };
  worker.onerror = () => {
    const i = idleWorkers.indexOf(worker);
    if (i >= 0) idleWorkers.splice(i, 1);
    worker.terminate();
  };
  worker.postMessage({ prewarm: true, accelerate: true });
}
function dropWorkers() {
  residentGpu = false;
  for (const worker of idleWorkers) worker.terminate();
  idleWorkers = [];
}
window.addEventListener("pagehide", dropWorkers);
export async function documentPages(
  file: File,
  signal: AbortSignal,
  report: Report,
  prepare: (range: RangeInfo) => void,
  preview: (index: number, blob: Blob) => void,
  ready: (page: Page) => void,
  status: (text: string, real?: boolean) => void,
) {
  const pdf = /\.pdf$/i.test(file.name);
  const range = pageRange(pdf);
  const settings = {
    table: $("#tables").checked,
    formula: $("#formulas").checked,
    seal: $("#seals").checked,
  };
  if (!pdf && file.type !== "image/png") {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    if (canvas.width * canvas.height > 16000000) {
      bitmap.close();
      throw Error("图片超过 1600 万像素");
    }
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    file = await pngFile(canvas);
  }
  signal.throwIfAborted();
  const pages: Page[] = [];
  let documentResult: Pick<ParsedDoc, "middle_json" | "content_list_json" | "markdown"> | undefined;
  let pdfFormulaUnavailable = false;
  const parallel =
    pdf &&
    (navigator.deviceMemory ?? 0) >= 8 &&
    navigator.hardwareConcurrency >= 8;
  const accelerate = $("#accelerate").checked;
  if (accelerate !== idleAccelerate) dropWorkers();
  const workers: Worker[] = [],
    sources = new Map(),
    pending = new Map();
  let backend = "";
  let totalBytes = 0,
    next = range.first,
    expectedEnd = 0,
    remaining = 1,
    enrich = Promise.resolve();
  try {
    await new Promise<void>((resolve, reject) => {
      signal.onabort = () => reject(signal.reason);
      function launch(lane: number) {
        const previous = idleWorkers.shift();
        const worker =
          previous ??
          new Worker("/assets/document-worker.js", {
            type: "module",
          });
        workers.push(worker);
        worker.onerror = (e) => reject(Error(e.message || "文档引擎加载失败"));
        worker.onmessage = ({ data }) => {
          if (signal.aborted || data.prewarmed !== undefined) return;
          if (data.error) return reject(Error(data.error));
          if (data.ocrRequest) {
            confirmModels("ocr", signal)
              .then((ok) => {
                if (ok) data.ocrRequest.postMessage(true);
                else reject(new DOMException("已取消下载", "AbortError"));
                data.ocrRequest.close();
              })
              .catch(reject);
          } else if (data.tasks) {
            enrich = enrich.then(() => recognizeRegions(data));
            enrich.catch(reject);
          } else if (data.document) {
            documentResult = data.document;
            resolve();
          } else if (data.lanes) {
            expectedEnd = data.end;
            prepare(data);
            remaining = data.lanes;
            if (remaining === 2) launch(1);
          } else if (data.preview) {
            const { index, source } = data.preview;
            totalBytes += source.size;
            if (totalBytes > 120000000)
              return reject(Error("渲染结果过大，请缩小页码范围"));
            sources.set(index, source);
            preview(index, source);
          } else if (data.done) {
            if (!--remaining) {
              enrich.then(() => {
                signal.throwIfAborted();
                if (!pdf) return resolve();
                if (pending.size || next !== expectedEnd || !pages.length)
                  throw Error("页面解析不完整");
                const finish = pages.map(({ doc, index }) => {
                  if (doc.middle_json.length !== 1 || doc.middle_json[0].page_idx !== index)
                    throw Error("页面编号不匹配");
                  return doc.middle_json[0];
                });
                workers[0].postMessage({ finish, first: range.first, last: expectedEnd });
              }).catch(reject);
            }
          } else if (data.progress) report(data.progress);
          else if (data.pageNumber)
            status(
              `正在解析第 ${data.pageNumber} / ${data.count} 页${backend}`,
            );
          else if (data.page) {
            backend =
              " · " + data.page.backend + (workers.length > 1 ? " · 双路" : "");
            if (pdf && (data.page.index < next || data.page.index >= expectedEnd || pending.has(data.page.index)))
              return reject(Error("页面重复或超出范围"));
            pending.set(data.page.index, data.page);
            while (pending.has(next)) {
              const page = pending.get(next);
              page.source = sources.get(next);
              pending.delete(next++);
              enrich = enrich.then(async () => {
                signal.throwIfAborted();
                const start = performance.now();
                complete(page);
                signal.throwIfAborted();
                page.timings.regions += performance.now() - start;
                pages.push(page);
                ready(page);
              });
              enrich.catch(reject);
            }
          }
        };
        worker.postMessage({
          file,
          pdf,
          ...range,
          parallel,
          accelerate,
          settings,
          lane,
          workerCount: lane ? remaining : undefined,
        });
      }
      launch(0);
    });
    signal.throwIfAborted();
    if (!pages.length || pending.size) throw Error("页面解析不完整");
    dropWorkers();
    idleAccelerate = accelerate;
    residentGpu = accelerate && workers.length === 1 && pages.every(p => p.timings.webgpuRun != null);
    for (const worker of workers) {
      worker.onmessage = worker.onerror = null;
      idleWorkers.push(worker);
    }
  } finally {
    for (const worker of workers) {
      if (!idleWorkers.includes(worker)) worker.terminate();
    }
    signal.onabort = null;
  }
  return documentResult;
  async function recognizeRegions({
    layoutBusy,
    tasks,
    assets,
    port,
    index,
  }: RegionRequest) {
    const providers = new Set<string>();
    const diagnostics = [],
      recognized = [];
    // Use independent sessions only for long formula runs on large devices.
    // Each worker owns its WASM thread pool. Commit results in source order.
    // Do not start two downloads when this is the first visit.
    const pair = !accelerate && parallel && navigator.hardwareConcurrency >= 16 &&
      (navigator.deviceMemory ?? 0) >= 16 &&
      tasks.filter(task => task.kind === "formula" && !task.pdfFormula).length >= 4 &&
      await confirmModels("formula", signal) && canShareFormula(signal);
    async function run({ id, kind, order, tokens, pdfFormula }: RegionRequest["tasks"][number], lane: number) {
      signal.throwIfAborted();
      status("第 " + (index + 1) + " 页 · " + modelSpecs[kind][0]);
      try {
        if (kind === "formula" && pdfFormula && !pdfFormulaUnavailable) {
          try {
            const pred = await inferPdfFormula(pdfFormula, signal, report);
            if (pred?.ok && pred.latex) {
              providers.add("RapidFormula-PDF wasm");
              return { order, kind, value: [pred.latex] };
            }
          } catch (error) {
            if ((error as Error).name === "AbortError") throw error;
            signal.throwIfAborted();
            pdfFormulaUnavailable = true;
            diagnostics.push("RapidFormula-PDF 不可用，改用视觉公式识别");
            console.warn("RapidFormula-PDF", error);
          }
        }
        const file = new File([assets.get(id)!], "region.png", {
          type: "image/png",
        });
        const value = await recognize(
          file,
          kind,
          signal,
          event => {
            if (event.provider && event.stage === "inference")
              providers.add(kind + " " + event.provider);
            report(event);
          },
          kind === "table" ? { tokens } : undefined,
          lane,
          kind === "formula" && layoutBusy,
        );
        return { order, kind, value };
      } catch (error) {
        signal.throwIfAborted();
        const { message, name, code } = error as Error & { code?: string };
        if (name === "AbortError" || ["invalid_input", "resource_limit", "download_failed", "integrity_failed"].includes(code ?? ""))
          return { kind, fatal: { message, name, code } };
        return { kind, order, error: message };
      }
    }
    for (let i = 0; i < tasks.length;) {
      const width = pair && tasks[i].kind === "formula" && tasks[i + 1]?.kind === "formula"
        && !tasks[i].pdfFormula && !tasks[i+1].pdfFormula ? 2 : 1;
      const batch = tasks.slice(i, i + width);
      i += width;
      for (const result of await Promise.all(batch.map(run))) {
        const { kind } = result;
        if ("fatal" in result) {
          port.postMessage({ error: result.fatal });
          port.close();
          return;
        }
        if ("error" in result) {
          recognized.push({ order: result.order, kind, value: null });
          diagnostics.push(kind + " · " + result.error);
          continue;
        }
        recognized.push(result);
      }
    }
    port.postMessage({ recognized, diagnostics, providers: [...providers] });
    port.close();
  }
  function complete(page: Page) {
    const { doc, index, method, width, height } = page;
    doc.metadata = {
      format: pdf ? "pdf" : "image",
      method,
      width,
      height,
      index,
      settings,
    };
    doc.source_page_count = page.count;

    doc.diagnostics = page.diagnostics;
    attachLayoutLabels(doc, page.recognized);
    // Numbered and inline math is merged into the parent by Rust. Preserve
    // the detector's separate regions for inspection without adding paragraphs.
    doc.math_regions = page.regions
      .filter(
        (r) => r.label === "inline_formula" || r.label === "formula_number",
      )
      .map((r) => ({
        original_label: r.label,
        original_label_zh: v4LabelsZh[r.label],
        coordinate: r.coordinate,
        order: r.order,
        recognition: page.recognized!.find((item) => item.order === r.order)
          ?.value,
      }));
    if (!doc.math_regions.length) delete doc.math_regions;
    delete page.recognized;
  }
}

const v4LabelsZh: Record<string, string> = {
  abstract: "摘要",
  algorithm: "算法",
  aside_text: "旁注文本",
  chart: "图表",
  content: "目录",
  display_formula: "独立公式",
  doc_title: "文档标题",
  figure_title: "图表标题",
  footer: "页脚",
  footer_image: "页脚图片",
  footnote: "脚注",
  formula_number: "公式编号",
  header: "页眉",
  header_image: "页眉图片",
  image: "图片",
  inline_formula: "行内公式",
  number: "页码",
  paragraph_title: "段落标题",
  reference: "参考文献",
  reference_content: "参考文献内容",
  seal: "印章",
  table: "表格",
  text: "正文",
  vertical_text: "竖排文本",
  vision_footnote: "图表脚注",
};

function attachLayoutLabels(doc: ParsedDoc, recognized: Recognition[] = []) {
  const page = doc.middle_json?.[0];
  const labels = new Map();
  // Match Rust page_assembly/output.rs coordinates even when output skips blocks.
  if (page?.page_size) {
    const sources = [
      ...(page.para_blocks ?? []),
      ...(page.discarded_blocks ?? []),
    ];
    for (const source of sources) {
      if (!source.bbox) continue;
      const key = source.bbox
        .map((v, i) => Math.trunc((v * 1000) / page.page_size[i % 2]))
        .join(",");
      const region = source.original_label
        ? source
        : source.blocks?.find((child) => child.type === source.type + "_body");
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key).push(region);
    }
  }
  for (const block of doc.content_list_json) {
    const source = labels.get(block.bbox?.join(","))?.shift();
    const original = source?.original_label ?? null;
    const result = recognized.find((r) => r.order === source?.original_order);
    if (result) {
      block.recognition = result.value;
      block.recognitionType = result.kind;
    }
    block.original_label = original;
    block.original_label_zh = v4LabelsZh[original] ?? original;
    block.processed_label = block.recognitionType || block.type || original;
    block.processed_label_zh =
      (
        {
          text: block.text_level ? "标题" : "正文",
          table: "表格",
          image: "图片",
          equation: "公式",
          formula: "公式",
          seal: "印章",
          discarded: "已忽略",
        } as Record<string, string>
      )[block.processed_label!] ||
      block.type ||
      block.original_label_zh;
  }
}
