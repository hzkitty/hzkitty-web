import type {
  Report,
  ParsedDoc,
  Page,
  RegionRequest,
  Recognition,
  RangeInfo,
} from "./types";
import { $ } from "./dom";
import { modelSpecs } from "./modelSpecs";
import { releaseRecognizers } from "./inference";
import { recognize, pngFile } from "./recognition";
export function pageRange(pdf: boolean) {
  const input = $("#range").value.trim();
  if (!pdf || !input || input === "全部") return { first: 0 };
  const match = /^([1-9]\d*)(?:\s*-\s*([1-9]\d*))?$/.exec(input);
  if (!match || Number(match[2] || match[1]) < Number(match[1]))
    throw Error("请输入页码或连续范围，例如 1-3");
  return { first: Number(match[1]) - 1, last: Number(match[2] || match[1]) };
}
// Bound the GPU session lifetime to one idle worker in this tab.
let idleGpu: Worker | undefined, idleTimer: ReturnType<typeof setTimeout>;
function dropGpu() {
  clearTimeout(idleTimer);
  idleGpu?.terminate();
  idleGpu = undefined;
}
window.addEventListener("pagehide", dropGpu);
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
  const parallel =
    pdf &&
    (navigator.deviceMemory ?? 0) >= 8 &&
    navigator.hardwareConcurrency >= 8;
  const accelerate = $("#accelerate").checked;
  let reusable: Worker | undefined;
  const workers: Worker[] = [],
    sources = new Map(),
    pending = new Map();
  let backend = "";
  let totalBytes = 0,
    next = range.first,
    remaining = 1,
    enrich = Promise.resolve();
  try {
    await new Promise<void>((resolve, reject) => {
      signal.onabort = () => reject(signal.reason);
      function launch(lane: number) {
        const previous = !lane && accelerate ? idleGpu : undefined;
        if (previous) idleGpu = undefined;
        dropGpu();
        const worker =
          previous ??
          new Worker("/assets/document-worker.js", {
            type: "module",
          });
        workers.push(worker);
        worker.onerror = (e) => reject(Error(e.message || "文档引擎加载失败"));
        worker.onmessage = ({ data }) => {
          if (signal.aborted) return;
          if (data.error) return reject(Error(data.error));
          if (data.tasks) {
            enrich = enrich.then(() => recognizeRegions(data));
            enrich.catch(reject);
          } else if (data.lanes) {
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
            if (data.keepGpu) reusable = worker;
            if (!--remaining) enrich.then(resolve, reject);
          } else if (data.progress) report(data.progress);
          else if (data.pageNumber)
            status(
              `正在解析第 ${data.pageNumber} / ${data.count} 页${backend}`,
            );
          else if (data.page) {
            backend =
              " · " + data.page.backend + (workers.length > 1 ? " · 双路" : "");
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
        });
      }
      launch(0);
    });
    if (reusable && !signal.aborted && !document.hidden) {
      reusable.onmessage = reusable.onerror = null;
      idleGpu = reusable;
      idleTimer = setTimeout(dropGpu, 45000);
    }
  } finally {
    releaseRecognizers(signal);
    workers.forEach((w) => {
      if (w !== idleGpu) w.terminate();
    });
    signal.onabort = null;
  }
  if (!pages.length || pending.size) throw Error("页面解析不完整");
  return pages;
  async function recognizeRegions({
    tasks,
    assets,
    port,
    index,
    width,
    height,
    words,
    lines,
  }: RegionRequest) {
    const formulas = [],
      regions: Record<number, string> = {},
      diagnostics = [],
      recognized = [];
    for (const { id, kind, bbox, order } of tasks) {
      signal.throwIfAborted();
      status("第 " + (index + 1) + " 页 · " + modelSpecs[kind][0]);
      try {
        const file = new File([assets.get(id)!], "region.png", {
          type: "image/png",
        });
        const value = await recognize(
          file,
          kind,
          signal,
          report,
          kind === "table" && (words || lines)
            ? {
                words,
                lines,
                width,
                height,
                bbox: bbox.map((n, i) => (n * 1000) / (i % 2 ? height : width)),
              }
            : undefined,
        );
        const text =
          kind === "table"
            ? value.html
            : kind === "seal"
              ? value
                  .map((r: { text: string }) => r.text)
                  .filter(Boolean)
                  .join(" ")
              : value.join(" ");
        if (!text) throw Error("未返回可用内容");
        if (kind === "formula") formulas.push(text);
        else regions[order] = text;
        recognized.push({ order, kind, value });
      } catch (error) {
        signal.throwIfAborted();
        diagnostics.push(kind + " · " + (error as Error).message);
        if (kind === "formula") formulas.push(null);
      }
    }
    port.postMessage({ formulas, regions, recognized, diagnostics });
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
