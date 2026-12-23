import { confirmModels } from "./consent";
import { progressUI } from "./progress";
import type { Progress, ParsedDoc, Page, RangeInfo } from "./types";
import type { Example } from "./documents";
interface Item {
  id?: string;
  historyId?: string;
  file: string;
  input?: File;
  pages?: Page[] | null;
  pageBlobs?: Map<number, Blob>;
  documentResult?: Pick<ParsedDoc, "middle_json" | "content_list_json" | "markdown">;
  position?: number;
  first?: number;
  doc?: ParsedDoc;
  hosts?: HTMLElement[];
  lanes?: number;
  fallback?: boolean;
  savedStatus?: string;
  savedTimingHeader?: string;
  savedTimingBody?: string;
}
interface RecentEntry {
  historyId: string;
  file: string;
  ext: string;
  meta: string;
  item: Item;
}
interface Viewer {
  destroy(): void;
  fitToView(mode: string): void;
  zoomIn(): void;
  zoomOut(): void;
}
interface Engine {
  dispose(): void;
  parse(file: File, options: object): Promise<ParsedDoc>;
}
import { pageRange, documentPages, hasLayoutSession, prewarmLayout } from "./pipeline";
import { $, dialog } from "./dom";
import { svg } from "./icons";
import { vector, typeset, cleanFragment } from "./visual";
import { examples, paper, toMarkdown, copyText } from "./documents";
import { gestures } from "./recognition";

let viewer: Viewer | null;
async function officeSource(item: Item) {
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
    const { mount } = await import(
      /* @vite-ignore */ new URL("/assets/office.js", location.origin).href
    );
    if (active !== item) return;
    const host = document.createElement("div");
    host.style.height = "100%";
    paper.replaceChildren(host);
    viewer = mount(
      host,
      item.input,
      (e: { type: string; payload: { scope: string; state: string } }) => {
        if (
          e.type === "render-status" &&
          e.payload.scope === "document" &&
          e.payload.state === "error"
        )
          queueMicrotask(fallback);
      },
    );
  } catch {
    fallback();
  }
}
const CAT_LABELS: Record<string, string> = {
  title: "标题",
  text: "正文",
  table: "表格",
  equation: "公式",
  image: "图片",
  seal: "印章",
  discarded: "页眉页脚",
};
function blockCategory(block: {
  type?: string | null;
  text_level?: number | null;
  original_label?: string | null;
  recognitionType?: string | null;
}): string {
  const lbl = String(block.original_label || "").toLowerCase();
  const rec = String(block.recognitionType || "").toLowerCase();
  const typ = String(block.type || "").toLowerCase();
  if (typ === "discarded" || lbl === "header" || lbl === "footer" || lbl === "page_number" || lbl === "number")
    return "discarded";
  if (typ === "table" || rec === "table" || lbl === "table") return "table";
  if (typ === "equation" || rec === "formula" || lbl.includes("formula")) return "equation";
  if (typ === "seal" || rec === "seal" || lbl.includes("seal")) return "seal";
  if (typ === "image" || lbl === "image" || lbl === "chart" || lbl === "figure") return "image";
  if (block.text_level || lbl.includes("title")) return "title";
  return "text";
}
function drawDocument(page: Page, area: HTMLElement) {
  const svg = vector("svg", {
    viewBox: "0 0 " + page.width + " " + page.height,
    "data-layer": "doc",
  });
  const body = plain(page.doc);
  area.append(body);
  let start = 0;
  const elements = [...body.querySelectorAll<HTMLElement>(":scope > *")];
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
    const cat = blockCategory(block);
    const label = block.processed_label_zh;
    polygon.dataset.label = String(block.original_label_zh || label);
    const key = page.index + "-" + i;
    polygon.dataset.kind =
      block.recognitionType || block.type || block.original_label || "";
    polygon.dataset.cat = cat;
    lineLink(polygon, key, "box");
    svg.append(polygon);
    if (block.original_label === "formula_number" && !block.type) return;
    const needle = block.text?.replace(/\s/g, "").slice(0, 10);
    let pos = elements.findIndex(
      (el, j) =>
        j >= start &&
        (block.type === "table" && block.recognition
          ? el.matches("table, .table-wrap")
          : block.img_path && !block.recognition
            ? el.querySelector("img")
            : needle && el.textContent.replace(/\s/g, "").includes(needle)),
    );
    if (pos < 0) pos = start;
    if (elements[pos]) {
      elements[pos].dataset.label =
        block.type === "discarded" ? block.type : label;
      elements[pos].dataset.cat = cat;
      if (elements[pos].querySelector("math"))
        elements[pos].dataset.hasMath = "true";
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
    polygon.dataset.label = String(region.original_label_zh);
    polygon.dataset.kind = String(region.original_label);
    polygon.dataset.cat = "equation";
    lineLink(polygon, page.index + "-math-" + region.order, "box");
    svg.append(polygon);
  }
  page.host!.querySelector("svg")?.remove();
  page.host!.append(svg);
}

const glyphs: Record<string, string> = {
  settings:
    "M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10M11 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  refresh: "M20 10a8 8 0 1 0 0 5M20 4v6h-6",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  download: "M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4",
  back: "M20 12H4m7-7-7 7 7 7",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  fit: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  folder: "M3 6h7l2 3h9v11H3z",
  shield: "M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2M12 17h.01",
};
document
  .querySelectorAll<HTMLElement>("[data-glyph]")
  .forEach((el) => (el.innerHTML = svg(glyphs[el.dataset.glyph!], 18)));
let timingDetails = "";
function setTimingDetails(header: string, body: string) {
  timingDetails = body ? header + "\n" + body : "";
  $("#state").title = body;
  $("#state").dataset.details = timingDetails ? "true" : "false";
  $("#timing-btn").hidden = !timingDetails;
}
function showTimingDetails() {
  if (!timingDetails) return;
  dialog.className = "timing-dialog";
  dialog.replaceChildren();
  const close = document.createElement("button");
  close.textContent = "×";
  close.ariaLabel = "关闭";
  close.onclick = () => dialog.close();
  const h2 = document.createElement("h2");
  h2.textContent = "解析耗时明细";
  const pre = document.createElement("pre");
  pre.textContent = timingDetails;
  const actions = document.createElement("div");
  actions.className = "timing-actions";
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.textContent = "复制明细";
  copyBtn.onclick = () => copyText(timingDetails, copyBtn);
  const okBtn = document.createElement("button");
  okBtn.type = "button";
  okBtn.textContent = "关闭";
  okBtn.onclick = () => dialog.close();
  actions.append(copyBtn, okBtn);
  dialog.append(close, h2, pre, actions);
  dialog.onclose = () => { dialog.className = ""; };
  dialog.showModal();
}
$("#timing-btn").onclick = showTimingDetails;
$("#state").onclick = () => {
  if (timingDetails) showTimingDetails();
};
function message(title: string, info: string, code?: string) {
  dialog.className = "";
  dialog.replaceChildren();
  const close = document.createElement("button");
  close.textContent = "×";
  close.ariaLabel = "关闭";
  close.onclick = () => dialog.close();
  dialog.append(close);
  for (const [tag, text] of [
    ["h2", title],
    ["p", info],
    ["pre", code],
  ] as const) {
    if (!text) continue;
    const el = document.createElement(tag);
    el.textContent = text;
    dialog.append(el);
  }
  if (!dialog.open) dialog.showModal();
}
function guide() {
  message(
    "使用帮助",
    "示例展示 RapidDoc 的整页解析结果。可切换预览、Markdown 和 JSON，按表格/公式/图片筛选，或下载当前结果。" +
      "打开 PDF、Word（DOC/DOCX）、Excel（XLS/XLSX）、PowerPoint（PPT/PPTX）或常见图片（PNG/JPG/WEBP/BMP/GIF/AVIF），全程在浏览器本地解析，不上传服务器、无文件大小限制。Ctrl + 滚轮或双指缩放。下载 ZIP 可保留图片附件。",
  );
}
$("#help").onclick = guide;
function pane(name: string) {
  document.body.dataset.pane = String(name);
  ["side", "source", "result"].forEach((key, i) =>
    $("#" + key + "-toggle").setAttribute(
      "aria-pressed",
      String(["files", "source", "result"][i] === name),
    ),
  );
  $("#side-toggle").innerHTML =
    svg(glyphs.folder, 17) + (name === "files" ? "返回" : "文档");
}

let active: Item,
  mode = "preview",
  zoom = 100,
  showBoxes = true,
  activeFilter = "all",
  engine: Engine | null,
  job: AbortController | null,
  md = "",
  asJson = "";
const recentItems: RecentEntry[] = [];
const FILTER_META: [string, string][] = [
  ["all", "全部"],
  ["table", "表格"],
  ["equation", "公式"],
  ["image", "图片"],
  ["title", "标题"],
  ["seal", "印章"],
];
$("#toggle-boxes").onclick = () => {
  showBoxes = !showBoxes;
  $(".paper").classList.toggle("boxes-off", !showBoxes);
  $("#toggle-boxes").setAttribute("aria-pressed", String(showBoxes));
};
function matchesFilter(el: HTMLElement | SVGElement, filter: string): boolean {
  if (filter === "all") return true;
  const cat = el.dataset.cat || "text";
  if (cat === filter) return true;
  if (filter === "equation" && el.dataset.hasMath === "true") return true;
  return false;
}
function applyFilter() {
  const bar = $("#filter-bar");
  if (bar) {
    bar.querySelectorAll<HTMLButtonElement>(".filter-pill").forEach((btn) =>
      btn.setAttribute("aria-pressed", String(btn.dataset.cat === activeFilter)),
    );
  }
  const showAll = mode !== "preview" || activeFilter === "all";
  $("#result")
    .querySelectorAll<HTMLElement>(".plain > *")
    .forEach((el) => {
      el.dataset.filterHidden = showAll || matchesFilter(el, activeFilter) ? "false" : "true";
    });
  $(".paper")
    .querySelectorAll<HTMLElement | SVGElement>("polygon, span[data-layer='sample']")
    .forEach((el) => {
      el.dataset.filterDim = showAll || matchesFilter(el, activeFilter) ? "false" : "true";
    });
}
function refreshFilterBar() {
  const bar = $("#filter-bar");
  if (!bar) return;
  if (mode !== "preview") {
    bar.hidden = true;
    applyFilter();
    return;
  }
  const blocks = [...$("#result").querySelectorAll<HTMLElement>(".plain > *")];
  const counts: Record<string, number> = {
    all: blocks.length,
    table: 0,
    equation: 0,
    image: 0,
    title: 0,
    seal: 0,
  };
  for (const el of blocks) {
    const cat = el.dataset.cat || "";
    if (cat in counts) counts[cat]++;
    else if (el.dataset.hasMath === "true") counts.equation++;
  }
  const nonEmpty = FILTER_META.filter(([k]) => k !== "all" && counts[k] > 0);
  if (nonEmpty.length === 0) {
    bar.hidden = true;
    activeFilter = "all";
    applyFilter();
    return;
  }
  if (activeFilter !== "all" && !counts[activeFilter]) activeFilter = "all";
  bar.replaceChildren();
  for (const [key, label] of [["all", "全部"], ...nonEmpty]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "filter-pill";
    btn.dataset.cat = key;
    btn.setAttribute("aria-pressed", String(activeFilter === key));
    btn.innerHTML =
      key === "all"
        ? label
        : `${label} <small>${counts[key]}</small>`;
    btn.onclick = () => {
      activeFilter = key;
      applyFilter();
    };
    bar.append(btn);
  }
  bar.hidden = false;
  applyFilter();
}
function renderRecentList() {
  const block = $("#recent-block");
  const list = $("#recent-list");
  if (!block || !list) return;
  block.hidden = recentItems.length === 0;
  list.replaceChildren();
  for (const entry of recentItems) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-item";
    btn.dataset.history = entry.historyId;
    btn.setAttribute("aria-pressed", String(active?.historyId === entry.historyId));
    const b = document.createElement("b");
    b.textContent = entry.file;
    b.title = entry.file;
    const sm = document.createElement("small");
    sm.textContent = entry.meta;
    btn.append(b, sm);
    btn.onclick = () => restoreRecent(entry);
    list.append(btn);
  }
}
function restoreRecent(entry: RecentEntry) {
  endJob();
  const saved = entry.item;
  display(saved);
  if (saved.pages?.length && saved.pageBlobs) {
    const count = saved.pages.length;
    const first = saved.first ?? 0;
    prepare({ first, end: first + count, count, lanes: saved.lanes ?? 1 });
    for (const p of saved.pages) {
      const blob = saved.pageBlobs.get(p.index);
      if (blob) preview(p.index, blob);
      p.host = active.hosts![p.index - active.first!];
    }
    output();
    if (saved.savedTimingHeader)
      setTimingDetails(saved.savedTimingHeader, saved.savedTimingBody || "");
    status(saved.savedStatus || "已解析 " + count + " 页", true);
    $("#again").disabled = false;
  } else if (saved.doc) {
    md = saved.doc.markdown;
    asJson = JSON.stringify(jsonDoc(saved.doc), null, 2);
    if (saved.fallback) $(".paper").replaceChildren(plain());
    $("#count").textContent = saved.doc.source_page_count + " 页";
    output();
    status(saved.savedStatus || "Office 解析", true);
  }
  renderRecentList();
}
function setZoom(value: number) {
  const previous = zoom;
  zoom = Math.min(250, Math.max(30, Math.round(value)));
  if (viewer) {
    if (zoom === 100) viewer.fitToView("width");
    else if (zoom !== previous)
      viewer[zoom > previous ? "zoomIn" : "zoomOut"]();
  } else $(".paper").style.width = zoom + "%";
  const page = $("#result .facsimile");
  if (page) page.style.width = zoom + "%";
  $("#scale").textContent = zoom + "%";
}
$("#scale").onclick = () => setZoom(100);
$("#minus").onclick = () => setZoom(zoom - 10);
$("#plus").onclick = () => setZoom(zoom + 10);
$("#fit").onclick = () => {
  if (viewer) {
    setZoom(100);
    return;
  }
  const factor =
    ($(".stage").clientHeight - 58) /
    (active.hosts?.[active.position!] || $(".paper")).offsetHeight;
  setZoom(Math.min(100, factor * zoom));
};

const attachments = new Map();
const parser = markdownit({ html: true, breaks: true });
parser.renderer.rules.image = (tokens, i) =>
  '<span data-asset="' +
  parser.utils.escapeHtml(tokens[i].attrGet("src")) +
  '"></span>';
function plain(doc: Pick<ParsedDoc, "markdown" | "assets"> = active.doc!) {
  const div = document.createElement("div");
  div.className = "plain";
  const equations: [string, boolean][] = [];
  const source = doc.markdown.replace(
    /\$\$([\s\S]+?)\$\$|(?<!\\)\$([^\n$]+?)\$/g,
    (_, block, inline) => {
      const id = equations.push([block ?? inline, !!block]) - 1;
      return '<span data-tex="' + id + '"></span>';
    },
  );
  div.append(cleanFragment(parser.render(source)));
  for (const el of div.querySelectorAll<HTMLElement>("[data-tex]")) {
    const eq = equations[Number(el.dataset.tex)];
    if (eq) typeset(el, ...eq);
  }
  for (const el of div.querySelectorAll<HTMLElement>("[data-asset]")) {
    const path = el.dataset.asset!.replace(/^\.\//, "");
    const bytes =
      doc.assets.get(path) ?? doc.assets.get(path.split("/").pop()!);
    if (!bytes && active.id && path.startsWith("/examples/")) {
      const image = new Image();
      image.src = path;
      image.alt = "文档插图";
      el.replaceWith(image);
      continue;
    }
    if (!bytes) {
      el.textContent = "（附件未提供）";
      continue;
    }
    if (!attachments.has(path))
      attachments.set(path, URL.createObjectURL(new Blob([bytes])));
    const image = new Image();
    image.alt = "文档插图";
    image.src = attachments.get(path);
    el.replaceWith(image);
  }
  for (const paragraph of div.querySelectorAll<HTMLElement>(":scope > p")) {
    if (paragraph.querySelector(":not(br)")) continue;
    const lines = [""];
    for (const node of paragraph.childNodes) {
      if (node.nodeName === "BR") lines.push("");
      else lines[lines.length - 1] += node.textContent!.trim();
    }
    const entries = lines.map((line) =>
      line.match(/^(.+?)\s*[.·…．]{3,}\s*(\d+|[ivxlcdm]+)\s*$/i),
    );
    if (!entries.length || entries.some((item) => !item)) continue;
    paragraph.className = "toc";
    paragraph.replaceChildren();
    for (const entry of entries) {
      const [, title, number] = entry!;
      const row = document.createElement("span");
      const text = document.createElement("span");
      const pageNo = document.createElement("small");
      text.textContent = title
        .trim()
        .replace(/^第\s*([一二三四五六七八九十百零\d]+)\s*([章节])/, "第$1$2");
      pageNo.textContent = number;
      row.className =
        "toc-row " +
        (/^第\S+章/.test(text.textContent)
          ? "chapter"
          : /^第\S+节|^\d+\.\d/.test(text.textContent)
            ? "sub"
            : "");
      row.append(text, pageNo);
      paragraph.append(row);
    }
  }
  for (const tbl of div.querySelectorAll<HTMLTableElement>(":scope > table")) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    tbl.replaceWith(wrap);
    wrap.append(tbl);
  }
  return div;
}
function pairBlocks() {
  const selector = ".plain > *";
  function blocks(parent: HTMLElement) {
    return [...parent.querySelectorAll<HTMLElement>(selector)].flatMap((el) => {
      const items = el.querySelectorAll<HTMLElement>("tr,li");
      return items.length
        ? [...items].filter((item) => !item.querySelector("tr,li"))
        : [el];
    });
  }
  const source = blocks($(".paper"));
  const target = blocks($("#result"));
  target.forEach((el, i) => {
    if (!source[i]) return;
    lineLink(source[i], i, "box");
    lineLink(el, i, "text");
  });
}
function markLine(index: string | number, side: string, hover = false) {
  const other = side === "text" ? "box" : "text";
  document
    .querySelectorAll<HTMLElement>("[data-ocr].selected")
    .forEach((el) => el.classList.remove("selected"));
  $(".block-badge")?.remove();
  for (const el of document.querySelectorAll<HTMLElement>(
    '[data-ocr="' + index + '"]',
  )) {
    el.classList.add("selected");
    if (el instanceof SVGPolygonElement) {
      const badge = document.createElement("span"),
        box = el.getBBox(),
        view = el.ownerSVGElement!.viewBox.baseVal;
      badge.className = "block-badge";
      badge.dataset.cat = el.dataset.cat || "text";
      badge.textContent = el.dataset.label!;
      badge.style.left = Math.min(85, (100 * box.x) / view.width) + "%";
      badge.style.top = "max(22px," + (100 * box.y) / view.height + "%)";
      el.closest(".source-page")!.append(badge);
    } else if (el.dataset.layer === "sample" && el.dataset.label) {
      const badge = document.createElement("span");
      badge.className = "block-badge";
      badge.dataset.cat = el.dataset.cat || "text";
      badge.textContent = el.dataset.label;
      const leftPct = parseFloat(el.style.left) || 0;
      const topPct = parseFloat(el.style.top) || 0;
      badge.style.left = Math.min(85, leftPct) + "%";
      badge.style.top = "max(22px," + topPct + "%)";
      $(".paper").append(badge);
    }
  }
  if (hover) return;
  const target = document.querySelector(
    '[data-ocr="' + index + '"][data-side="' + other + '"]',
  );
  if (!target) return;
  if (matchMedia("(max-width:740px)").matches)
    pane(other === "text" ? "result" : "source");
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function lineLink(
  el: HTMLElement | SVGElement,
  index: string | number,
  side: string,
) {
  el.dataset.ocr = String(index);
  el.dataset.side = String(side);
  el.onpointerenter = (e) => {
    if (e.pointerType === "mouse" && (active.pages || mode === "preview"))
      markLine(index, side, true);
  };
  el.onpointerdown = () => markLine(index, side, true);
  el.onmousedown = (e) => {
    if (e.detail > 1 && (side === "box" || el.querySelector("img")))
      e.preventDefault();
  };
  el.onclick = () => markLine(index, side);
  el.setAttribute("tabindex", "0");
  el.setAttribute("role", "button");
  el.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      markLine(index, side);
    }
  };
}
function code(area: HTMLElement, text: string) {
  if (text.length > 120000) {
    const el = document.createElement("pre");
    el.className = "plain";
    el.style.whiteSpace = "pre-wrap";
    el.textContent = text;
    area.append(el);
  } else {
    const fragment = document.createDocumentFragment();
    text.split("\n").forEach((line, i) => {
      const el = document.createElement("div");
      el.className =
        "code-line" +
        (line.startsWith("#") || line.startsWith("**")
          ? " heading"
          : line.startsWith("- ")
            ? " list"
            : "");
      el.dataset.line = String(i + 1);
      el.textContent = line || " ";

      fragment.append(el);
    });
    area.append(fragment);
  }
}
function jsonDoc(doc: ParsedDoc) {
  return { ...doc, assets: [...doc.assets.keys()] };
}
function resultPage(page: Page) {
  const area = document.createElement("section");
  area.dataset.page = String(page.index);
  if (active.hosts!.length > 1) {
    const marker = document.createElement("div");
    marker.className = "page-marker";
    marker.textContent = "第 " + (page.index + 1) + " 页";
    area.append(marker);
  }
  if (mode === "preview") drawDocument(page, area);
  else
    code(
      area,
      mode === "json"
        ? JSON.stringify(jsonDoc(page.doc), null, 2)
        : page.doc.markdown,
    );
  $("#result").append(area);
}
function summary() {
  const available = !!(active.id || active.doc || active.pages?.length);
  document
    .querySelectorAll<HTMLButtonElement>("[data-mode]")
    .forEach((btn) => (btn.disabled = !available));
  $("#copy").disabled = $("#save").disabled = !available || !!job;
  $("#chars").textContent = available
    ? exportDocument().length.toLocaleString() + " 字符"
    : "";
  $("#result-label").textContent = active.pages
    ? "已解析 " + active.pages.length + " 页"
    : "";
  document
    .querySelectorAll<HTMLButtonElement>("[data-mode]")
    .forEach((btn) =>
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode)),
    );
}
function output() {
  const area = $("#result");
  area.replaceChildren();
  $(".block-badge")?.remove();
  $(".paper")
    .querySelectorAll<HTMLElement>(
      "[data-layer],.sheet [data-ocr],.plain [data-ocr]",
    )
    .forEach((el) => {
      if (el.hasAttribute("data-layer")) return el.remove();
      el.onclick = el.onpointerenter = el.onpointerdown = el.onkeydown = null;
      el.classList.remove("selected");
      for (const attr of ["data-ocr", "data-side", "tabindex", "role"])
        el.removeAttribute(attr);
    });
  if (active.pages?.length) active.pages.forEach(resultPage);
  else if (!active.id && !active.doc) {
    area.innerHTML = '<div class="waiting" role="status">正在解析文档…</div>';
  } else if (mode === "preview") {
    if (active.id) {
      const result = document.createElement("div");
      result.className = "plain";
      const example = active as Example;
      example.records.forEach((rec, i) => {
        const [x, y, right, bottom] = rec.bbox;
        const cat = blockCategory(rec);
        const origLabel = ("original_label_zh" in rec && rec.original_label_zh) || CAT_LABELS[cat] || "正文";
        const region = document.createElement("span");
        region.dataset.layer = "sample";
        region.dataset.cat = cat;
        region.dataset.label = String(origLabel);
        region.style.cssText = `position:absolute;left:${x / 10}%;top:${y / 10}%;width:${(right - x) / 10}%;height:${(bottom - y) / 10}%;pointer-events:auto;cursor:pointer`;
        region.setAttribute("aria-label", "查看第 " + (i + 1) + " 段解析");
        $(".paper").append(region);
        lineLink(region, i, "box");
      });
      result.append(...plain({ markdown: md, assets: new Map() }).childNodes);
      Array.from(result.children).forEach((el, i) => {
        const hEl = el as HTMLElement;
        const rec = example.records[i];
        if (rec) {
          const cat = blockCategory(rec);
          const procLabel = ("processed_label_zh" in rec && rec.processed_label_zh) || CAT_LABELS[cat] || "正文";
          hEl.dataset.cat = cat;
          hEl.dataset.label = String(procLabel);
        }
        if (hEl.querySelector("math")) hEl.dataset.hasMath = "true";
        lineLink(hEl, i, "text");
      });
      area.append(result);
    } else {
      area.append(plain());
      pairBlocks();
    }
  } else code(area, exportDocument());
  area.scrollTop = area.scrollLeft = 0;
  if (active.hosts) scrollPage(area, active.position!);
  summary();
  refreshFilterBar();
}
function releaseImage() {
  for (const url of attachments.values()) URL.revokeObjectURL(url);
  attachments.clear();
}
function status(text: string, real = false) {
  $("#state").textContent = text;
  $("#state").dataset.real = String(real);
}
function display(item: Item) {
  releaseImage();
  mode = "preview";
  activeFilter = "all";
  viewer?.destroy();
  viewer = null;
  $(".paper").classList.remove("office");
  $(".paper").classList.toggle("boxes-off", !showBoxes);
  active = item;
  $("#again").disabled = true;
  $("#pager").hidden = true;
  setTimingDetails("", "");
  $("#count").textContent = $("#state").title = md = asJson = "";
  const size = item.input?.size;
  $("#filesize").textContent =
    size == null
      ? ""
      : size >= 1048576
        ? (size / 1048576).toFixed(2) + " MB"
        : (size / 1024).toFixed(2) + " KB";
  const ext = item.file.split(".").pop()!.toUpperCase();
  $("#filename").textContent = item.file;
  $("#filename").title = item.file;
  $("#kind").textContent = ext;
  $("#kind").dataset.type = String(ext);
  $(".paper").replaceChildren();
  setZoom(100);
  if (item.id) {
    md = toMarkdown(item as Example);
    asJson = JSON.stringify((item as Example).records, null, 2);
    $(".paper").innerHTML = paper(item as Example);
    status("整页解析 · 原文第 " + (item as Example).page + " 页");
    $("#count").textContent = "1 / 1";
  } else {
    status("正在读取文件");
    if (!item.pages) officeSource(item);
  }
  $(".stage").scrollTop = 0;
  $(".stage").scrollLeft = 0;
  document
    .querySelectorAll<HTMLElement>(".preset")
    .forEach((el) =>
      el.setAttribute("aria-pressed", String(el.dataset.id === item.id)),
    );
  output();
  renderRecentList();
  pane("source");
}
function prepare({ first, end, count, lanes }: RangeInfo) {
  active.first = first;
  active.lanes = lanes;
  active.hosts = Array.from({ length: end - first }, (_, i) => {
    const host = document.createElement("section");
    host.className = "source-page";
    host.dataset.page = String(i + first);
    $(".paper").append(host);
    return host;
  });
  $("#pager").hidden = count === 1;
  $("#total").textContent = String(count);
  $("#jump").title = "可跳转 " + (first + 1) + "–" + end + " 页";
  position(0);
}
function preview(index: number, blob: Blob) {
  if (!active.pageBlobs) active.pageBlobs = new Map();
  active.pageBlobs.set(index, blob);
  const host = active.hosts![index - active.first!];
  const img = new Image();
  img.alt = "原件第 " + (index + 1) + " 页";
  img.draggable = false;
  img.loading = "lazy";
  img.src = URL.createObjectURL(blob);
  attachments.set(index, img.src);
  img.onload = () =>
    (host.style.aspectRatio = img.naturalWidth + "/" + img.naturalHeight);
  host.append(img);
}
function ready(page: Page) {
  page.host = active.hosts![page.index - active.first!];
  active.pages!.push(page);
  $(".waiting")?.remove();
  resultPage(page);
  summary();
  refreshFilterBar();
}
function position(i: number) {
  active.position = i;
  if (document.activeElement !== $("#jump"))
    $("#jump").value = String(i + active.first! + 1);
  $("#prev").disabled = i === 0;
  $("#next").disabled = i === active.hosts!.length - 1;
}
function scrollPage(root: HTMLElement, i: number) {
  const el = root.querySelector('[data-page="' + (active.first! + i) + '"]');
  if (el)
    root.scrollTop +=
      el.getBoundingClientRect().top - root.getBoundingClientRect().top - 12;
}
function jump(i: number) {
  position(Math.max(0, Math.min(active.hosts!.length - 1, i)));
  scrollPage($(".stage"), active.position!);
  scrollPage($("#result"), active.position!);
}
$("#jump").onkeydown = (e) => {
  if (e.key === "Enter") $("#jump").blur();
};
$("#jump").onblur = () => {
  if (!active.hosts) return;
  const n = Number($("#jump").value);
  if (Number.isInteger(n) && n > 0) jump(n - active.first! - 1);
  $("#jump").value = String(active.position! + active.first! + 1);
};
$(".stage").addEventListener("scroll", () => {
  if (!active.hosts) return;
  const root = $(".stage"),
    top = root.getBoundingClientRect().top + root.clientHeight * 0.3;
  let i = active.hosts.findIndex(
    (el) => el.getBoundingClientRect().bottom > top,
  );
  if (i < 0 || root.scrollTop + root.clientHeight >= root.scrollHeight - 1)
    i = active.hosts!.length - 1;
  position(i);
});
$("#prev").onclick = () => jump(active.position! - 1);
$("#next").onclick = () => jump(active.position! + 1);
$("#again").onclick = () => parse(active.input!);
gestures($(".stage"), () => zoom, setZoom);
function endJob() {
  job?.abort();
  job = null;
  progressUI.end();
  $("#cancel").hidden = true;
}
function preset(doc: Example) {
  endJob();
  display(doc);
}
display(
  examples.find((doc) => doc.id === location.hash.slice(1)) ?? examples[0],
);
function exportDocument(json = mode === "json") {
  if (!active.pages) return json ? asJson : md;
  const docs = active.pages.map((page) => page.doc);
  if (active.documentResult) {
    if (!json) return active.documentResult.markdown;
    return JSON.stringify({
      ...active.documentResult,
      source_page_count: docs[0].source_page_count,
      assets: [...new Set(docs.flatMap(doc => [...doc.assets.keys()]))],
      diagnostics: docs.flatMap(doc => doc.diagnostics),
      metadata: docs.map(doc => doc.metadata),
    }, null, 2);
  }
  return json
    ? JSON.stringify(
        docs.length === 1 ? jsonDoc(docs[0]) : docs.map(jsonDoc),
        null,
        2,
      )
    : docs.map((doc) => doc.markdown).join("\n\n---\n\n");
}
$("#copy").onclick = () => copyText(exportDocument(), $("#copy"));
let fflateLoading: Promise<void> | null = null;
function ensureFflate() {
  if (typeof fflate !== "undefined") return Promise.resolve();
  return (fflateLoading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "/assets/fflate.js";
    s.onload = () => resolve();
    s.onerror = () => {
      fflateLoading = null;
      reject(Error("ZIP 打包模块加载失败"));
    };
    document.head.append(s);
  }));
}
async function fetchAsPng(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw Error("图片读取失败: " + url);
  const blob = await res.blob();
  if (blob.type === "image/png" && url.toLowerCase().endsWith(".png"))
    return new Uint8Array(await blob.arrayBuffer());
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!png) throw Error("图片转换为 PNG 失败");
  return new Uint8Array(await png.arrayBuffer());
}
async function download(ext: string) {
  const a = document.createElement("a");
  const rawName = active.file.replace(/\.[^.]+$/, "").trim() || "document";
  const name = rawName.replace(/[\\/:*?"<>|]/g, "_") || "document";
  if (ext === "zip") {
    await ensureFflate();
    const files = Object.create(null);
    const isOffice = !active.pages && !!active.doc;
    const method = isOffice ? "office" : "auto";
    const prefix = method + "/";
    let markdown = exportDocument(false);
    let contentList: unknown = null;
    let middleJson: unknown = null;

    if (active.pages) {
      const docs = active.pages.map((p) => p.doc);
      contentList = active.documentResult
        ? active.documentResult.content_list_json
        : docs.length === 1
          ? docs[0].content_list_json
          : docs.flatMap((d) => d.content_list_json);
      const pdfInfo = active.documentResult
        ? active.documentResult.middle_json
        : docs.flatMap((d) => d.middle_json);
      middleJson = Array.isArray(pdfInfo)
        ? { _backend: "pipeline", _version_name: "0.9.11", pdf_info: pdfInfo }
        : pdfInfo;
      for (const doc of docs) {
        for (const [path, bytes] of doc.assets) {
          const leaf = path.split(/[\\/]/).pop();
          if (!leaf || leaf === "." || leaf === "..") continue;
          const target = "images/" + leaf;
          files[prefix + target] = bytes;
          for (const ref of [path, "images//" + leaf, "./images/" + leaf]) {
            markdown = markdown.replaceAll("](" + ref + ")", () => "](" + target + ")");
            markdown = markdown.replaceAll('src="' + ref + '"', () => 'src="' + target + '"');
          }
        }
      }
    } else if (active.doc) {
      contentList = active.doc.content_list_json ?? jsonDoc(active.doc);
      if (active.doc.middle_json != null) {
        middleJson = Array.isArray(active.doc.middle_json)
          ? { _backend: "pipeline", _version_name: "0.9.11", pdf_info: active.doc.middle_json }
          : active.doc.middle_json;
      }
      for (const [path, bytes] of active.doc.assets) {
        const leaf = path.split(/[\\/]/).pop();
        if (!leaf || leaf === "." || leaf === "..") continue;
        const target = "images/" + leaf;
        files[prefix + target] = bytes;
        for (const ref of [path, "images//" + leaf, "./images/" + leaf]) {
          markdown = markdown.replaceAll("](" + ref + ")", () => "](" + target + ")");
          markdown = markdown.replaceAll('src="' + ref + '"', () => 'src="' + target + '"');
        }
      }
    } else if (active.id) {
      const sample = examples.find((item) => item.id === active.id);
      const records = sample
        ? (JSON.parse(JSON.stringify(sample.records)) as Record<string, unknown>[])
        : [];
      const imgUrls = new Set<string>();
      for (const rec of records) {
        if (typeof rec.img_path === "string" && rec.img_path.startsWith("/examples/"))
          imgUrls.add(rec.img_path);
      }
      for (const m of markdown.matchAll(/!\[[^\]]*\]\((\/examples\/[^)\s]+)\)/g))
        imgUrls.add(m[1]);
      const rewrite = new Map<string, string>();
      await Promise.all(
        [...imgUrls].map(async (url) => {
          const leaf = url.split("/").pop();
          if (!leaf) return;
          const pngLeaf = leaf.replace(/\.[^.]+$/, ".png");
          const target = "images/" + pngLeaf;
          try {
            files[prefix + target] = await fetchAsPng(url);
            rewrite.set(url, target);
          } catch {}
        }),
      );
      for (const [from, to] of rewrite) {
        markdown = markdown.replaceAll("](" + from + ")", () => "](" + to + ")");
        for (const rec of records) {
          if (rec.img_path === from) rec.img_path = to;
        }
      }
      contentList = records;
    }

    files[prefix + name + ".md"] = fflate.strToU8(markdown);
    if (contentList != null) {
      files[prefix + name + "_content_list.json"] = fflate.strToU8(
        JSON.stringify(contentList, null, 2),
      );
    }
    if (middleJson != null) {
      files[prefix + name + "_middle.json"] = fflate.strToU8(
        JSON.stringify(middleJson, null, 2),
      );
    }
    a.href = URL.createObjectURL(
      new Blob([fflate.zipSync(files, { level: 0 })], {
        type: "application/zip",
      }),
    );
  } else
    a.href = URL.createObjectURL(
      new Blob([exportDocument(ext === "json")], {
        type:
          ext === "json" ? "application/json" : "text/markdown;charset=utf-8",
      }),
    );
  a.download = name + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function closeSaveMenu() {
  const menu = $("#save-menu");
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  $("#save").setAttribute("aria-expanded", "false");
}
$("#save").onclick = (e) => {
  e.stopPropagation();
  const menu = $("#save-menu");
  const open = menu.hidden;
  menu.hidden = !open;
  $("#save").setAttribute("aria-expanded", String(open));
};
$("#save-menu")
  .querySelectorAll<HTMLButtonElement>(".save-item")
  .forEach((btn) => {
    btn.onclick = () => {
      download(btn.dataset.ext!);
      closeSaveMenu();
    };
  });
document.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement)?.closest(".save-wrap")) closeSaveMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSaveMenu();
});
function stopped(text: string) {
  status(text);
  if ($(".waiting")) {
    $(".waiting").textContent = text;
    $(".waiting").className = "finished";
  }
  $("#again").disabled = !active.pages;
  summary();
}
$("#cancel").onclick = () => {
  endJob();
  stopped("已取消");
};
const SUPPORTED_RE = /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|bmp|gif|avif)$/i;
const VISUAL_RE = /\.(pdf|png|jpe?g|webp|bmp|gif|avif)$/i;
async function parse(file: File) {
  if (!file) return;

  if (!SUPPORTED_RE.test(file.name))
    return message(
      "此格式暂未接入",
      "支持 PDF、Word（DOC/DOCX）、Excel（XLS/XLSX）、PPT（PPT/PPTX）及图片（PNG/JPG/WEBP/BMP/GIF/AVIF）。",
    );
  const task = new AbortController();
  if (
    VISUAL_RE.test(file.name) &&
    !(/\.pdf$/i.test(file.name) && hasLayoutSession()) &&
    !(await confirmModels(
      /\.pdf$/i.test(file.name) ? "layout" : "image",
      task.signal,
    ))
  )
    return;
  endJob();
  job = task;
  const pages: Page[] | null = VISUAL_RE.test(file.name)
    ? []
    : null;
  const historyId = String(Date.now()) + "-" + Math.random().toString(36).slice(2, 6);
  display({ file: file.name, input: file, pages, pageBlobs: new Map(), position: 0, historyId });
  progressUI.start("准备解析");
  $("#cancel").hidden = false;

  const start = performance.now();
  setTimingDetails("", "");
  try {
    const report = (p: Progress) => {
      if (job === task) progressUI.update(p);
    };
    let label;
    if (pages) {
      const documentResult = await documentPages(
        file,
        task.signal,
        report,
        prepare,
        preview,
        ready,
        status,
      );
      if (job !== task) return;
      active.documentResult = documentResult;
      label =
        pages.length +
        " 页 · " +
        [...new Set(pages.map((p) => p.backend))].join(" / ") +
        (active.lanes! > 1 ? " · 双路" : "");
      if (pages.every(p => p.warm)) label += " · 版面热启动";
      if (pages.some((p) => p.doc.diagnostics.length))
        label += " · 部分识别失败";
      const peak = (key: string) => {
        const slowest = pages.reduce((a, b) => a.timings[key] >= b.timings[key] ? a : b);
        return "p" + (slowest.index + 1) + " " + Math.round(slowest.timings[key]) + "ms";
      };
      const summary = ["layout", "ocr", "regions"].map(k => k + " max " + peak(k)).join(" · ");
      const details = summary + "\n" + pages
        .map(
          (p) =>
            "第 " +
            (p.index + 1) +
            " 页 " +
            p.method +
            (p.regionBackend ? " (" + p.regionBackend + ")" : "") +
            (p.ocrBackend ? " (" + p.ocrBackend + ")" : "") +
            (p.prefetched ? "（版面预取）" : "") +
            " · " +
            [
              ...p.doc.diagnostics,
              Object.entries(p.timings)
                .map(([k, t]) => k + " " + Math.round(t) + "ms")
                .join(" "),
            ].join(" · "),
        )
        .join("\n");
      const elapsed = ((performance.now() - start) / 1000).toFixed(2);
      const finalStatus = label + " · " + elapsed + " 秒";
      active.savedStatus = finalStatus;
      active.savedTimingHeader = finalStatus;
      active.savedTimingBody = details;
      setTimingDetails(finalStatus, details);
      status(finalStatus, true);
      const ext = file.name.split(".").pop()!.toUpperCase();
      const idx = recentItems.findIndex((r) => r.file === file.name && r.item.input?.size === file.size);
      if (idx >= 0) recentItems.splice(idx, 1);
      recentItems.unshift({
        historyId: active.historyId!,
        file: file.name,
        ext,
        meta: `${pages.length} 页 · ${elapsed}s`,
        item: active,
      });
      if (recentItems.length > 8) recentItems.pop();
      renderRecentList();
    } else {
      const sdk = await import(
        /* @vite-ignore */ new URL("/sdk/index.js", location.origin).href
      );
      if (job !== task) return;
      engine ??= sdk.createEngine();
      const doc = await engine!.parse(file, {
        signal: task.signal,
        onProgress: report,
      });
      if (job !== task) return;
      active.doc = doc;
      md = doc.markdown;
      asJson = JSON.stringify(jsonDoc(doc), null, 2);
      if (active.fallback) $(".paper").replaceChildren(plain());
      label = active.fallback ? "Office 内容预览" : "Office 解析";
      $("#count").textContent = doc.source_page_count + " 页";
      output();
      const elapsed = ((performance.now() - start) / 1000).toFixed(2);
      const finalStatus = label + " · " + elapsed + " 秒";
      active.savedStatus = finalStatus;
      status(finalStatus, true);
      const ext = file.name.split(".").pop()!.toUpperCase();
      const idx = recentItems.findIndex((r) => r.file === file.name && r.item.input?.size === file.size);
      if (idx >= 0) recentItems.splice(idx, 1);
      recentItems.unshift({
        historyId: active.historyId!,
        file: file.name,
        ext,
        meta: `${doc.source_page_count} 页 · ${elapsed}s`,
        item: active,
      });
      if (recentItems.length > 8) recentItems.pop();
      renderRecentList();
    }
  } catch (e) {
    if (job === task) {
      task.abort();
      if ((e as Error).name === "AbortError") return stopped("已取消");
      stopped("解析失败");
      message(
        "无法解析此文件",
        "请检查文件格式、加密状态和本地运行环境。",
        (e as Error).message?.slice(0, 240),
      );
    }
  } finally {
    if (job === task) {
      job = null;
      $("#again").disabled = !pages;
      summary();
      progressUI.end();
      $("#cancel").hidden = true;
    }
  }
}
$("#open").onclick = () => $("#file").click();
$("#file").onchange = () => {
  parse($("#file").files![0]);
  $("#file").value = "";
};
document.addEventListener("paste", (e) => {
  if (!dialog.open && !$("#config").open) parse(e.clipboardData!.files[0]);
});
window.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dragging");
};
window.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  if (!dialog.open && !$("#config").open) parse(e.dataTransfer!.files[0]);
};
window.addEventListener("pagehide", (e) => {
  endJob();
  engine?.dispose();
  engine = null;
  if (!e.persisted) releaseImage();
});

setTimeout(() => { void prewarmLayout(); }, 300);

export const controller = {
  preset,
  select(value: "preview" | "md" | "json") {
    mode = value;
    output();
  },
  pane(value: "toggle" | "files" | "source" | "result") {
    pane(
      value === "toggle"
        ? document.body.dataset.pane === "files"
          ? "source"
          : "files"
        : value,
    );
  },
  hasPages: () => !!active.pages,
  validateRange: () => pageRange(true),
  reparse() {
    if (active.pages) parse(active.input!);
  },
};
