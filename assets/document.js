let viewer;
async function officeSource(item) {
  const paper = $(".paper");
  const fallback = () => {
    if (active !== item || !paper.classList.contains("office")) return;
    viewer?.destroy();
    viewer = null;
    paper.classList.remove("office");
    item.fallback = true;
    if (!item.doc) {
      paper.textContent = "正在提取内容…";
      return;
    }
    paper.replaceChildren(plain());
    status("原件渲染失败 · 已切换到提取内容");
    output();
  };
  paper.classList.add("office");
  try {
    const { mount } = await import("./office.js");
    if (active !== item) return;
    const host = document.createElement("div");
    host.style.height = "100%";
    paper.replaceChildren(host);
    viewer = mount(host, item.input, (e) => {
      if (
        e.type === "render-status" &&
        e.payload.scope === "document" &&
        e.payload.state === "error"
      )
        queueMicrotask(fallback);
    });
  } catch {
    fallback();
  }
}
function pageRange(pdf) {
  const input = $("#range").value.trim();
  if (!pdf || !input || input === "全部") return { first: 0 };
  const match = /^([1-9]\d*)(?:\s*-\s*([1-9]\d*))?$/.exec(input);
  if (!match || Number(match[2] || match[1]) < Number(match[1]))
    throw Error("请输入页码或连续范围，例如 1-3");
  return { first: Number(match[1]) - 1, last: Number(match[2] || match[1]) };
}
// Bound the GPU session lifetime to one idle worker in this tab.
let idleGpu, idleTimer;
function dropGpu() {
  clearTimeout(idleTimer);
  idleGpu?.terminate();
  idleGpu = undefined;
}
window.addEventListener("pagehide", dropGpu);
async function documentPages(file, signal, report, prepare, preview, ready) {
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
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    bitmap.close();
    file = await pngFile(canvas);
  }
  signal.throwIfAborted();
  const pages = [];
  const parallel =
    pdf && navigator.deviceMemory >= 8 && navigator.hardwareConcurrency >= 8;
  const accelerate = $("#accelerate").checked;
  let reusable;
  const workers = [],
    sources = new Map(),
    pending = new Map();
  let backend = "";
  let totalBytes = 0,
    next = range.first,
    remaining = 1,
    enrich = Promise.resolve();
  try {
    await new Promise((resolve, reject) => {
      signal.onabort = () => reject(signal.reason);
      function launch(lane) {
        const previous = !lane && accelerate ? idleGpu : undefined;
        if (previous) idleGpu = undefined;
        dropGpu();
        const worker =
          previous ??
          new Worker("assets/document-worker.js", {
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
  }) {
    const formulas = [],
      regions = {},
      diagnostics = [],
      recognized = [];
    for (const { id, kind, bbox, order } of tasks) {
      signal.throwIfAborted();
      status("第 " + (index + 1) + " 页 · " + modelSpecs[kind][0]);
      try {
        const file = new File([assets.get(id)], "region.png", {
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
                  .map((r) => r.text)
                  .filter(Boolean)
                  .join(" ")
              : value.join(" ");
        if (!text) throw Error("未返回可用内容");
        if (kind === "formula") formulas.push(text);
        else regions[order] = text;
        recognized.push({ order, kind, value });
      } catch (error) {
        signal.throwIfAborted();
        diagnostics.push(kind + " · " + error.message);
        if (kind === "formula") formulas.push(null);
      }
    }
    port.postMessage({ formulas, regions, recognized, diagnostics });
    port.close();
  }
  function complete(page) {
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
        recognition: page.recognized.find((item) => item.order === r.order)
          ?.value,
      }));
    if (!doc.math_regions.length) delete doc.math_regions;
    delete page.recognized;
  }
}

const v4LabelsZh = {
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

function attachLayoutLabels(doc, recognized = []) {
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
      {
        text: block.text_level ? "标题" : "正文",
        table: "表格",
        image: "图片",
        equation: "公式",
        formula: "公式",
        seal: "印章",
        discarded: "已忽略",
      }[block.processed_label] ||
      block.type ||
      block.original_label_zh;
  }
}

function drawDocument(page, area) {
  const svg = vector("svg", {
    viewBox: "0 0 " + page.width + " " + page.height,
    "data-layer": "doc",
  });
  const body = plain(page.doc);
  area.append(body);
  let start = 0;
  const elements = [...body.children];
  page.doc.content_list_json.forEach((block, i) => {
    if (!block.bbox) return;
    const [x, y, r, b] = block.bbox.map(
      (n, i) => (n * (i % 2 ? page.height : page.width)) / 1000,
    );
    const polygon = vector("polygon", {
      points: [
        [x, y],
        [r, y],
        [r, b],
        [x, b],
      ].join(" "),
    });
    const label = block.processed_label_zh;
    polygon.dataset.label = block.original_label_zh || label;
    const key = page.index + "-" + i;
    polygon.dataset.kind =
      block.recognitionType || block.type || block.original_label;
    lineLink(polygon, key, "box");
    svg.append(polygon);
    if (block.original_label === "formula_number" && !block.type) return;
    const needle = block.text?.replace(/\s/g, "").slice(0, 10);
    let pos = elements.findIndex(
      (el, j) =>
        j >= start &&
        (block.type === "table" && block.recognition
          ? el.matches("table")
          : block.img_path && !block.recognition
            ? el.querySelector("img")
            : needle && el.textContent.replace(/\s/g, "").includes(needle)),
    );
    if (pos < 0) pos = start;
    if (elements[pos]) {
      elements[pos].dataset.label =
        block.type === "discarded" ? block.type : label;
      lineLink(elements[pos], key, "text");
      start = pos + 1;
    }
  });
  for (const region of page.doc.math_regions ?? []) {
    const [x, y, r, b] = region.coordinate;
    if (
      page.doc.content_list_json.some(
        (block) =>
          block.original_label === region.original_label &&
          block.bbox &&
          Math.abs((block.bbox[0] * page.width) / 1000 - x) < 2 &&
          Math.abs((block.bbox[1] * page.height) / 1000 - y) < 2,
      )
    )
      continue;
    const polygon = vector("polygon", {
      points: [
        [x, y],
        [r, y],
        [r, b],
        [x, b],
      ].join(" "),
    });
    polygon.dataset.label = region.original_label_zh;
    polygon.dataset.kind = region.original_label;
    lineLink(polygon, page.index + "-math-" + region.order, "box");
    svg.append(polygon);
  }
  page.host.querySelector("svg")?.remove();
  page.host.append(svg);
}
