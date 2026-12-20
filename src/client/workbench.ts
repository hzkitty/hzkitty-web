import { confirmModels } from "./consent";
import { progressUI } from "./progress";
import type { Progress, ParsedDoc, Page, RangeInfo } from "./types";
import type { Example } from "./documents";
interface Item {
  id?: string;
  file: string;
  input?: File;
  pages?: Page[] | null;
  position?: number;
  first?: number;
  doc?: ParsedDoc;
  hosts?: HTMLElement[];
  lanes?: number;
  fallback?: boolean;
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
import { pageRange, documentPages } from "./pipeline";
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
      /* @vite-ignore */ String("/assets/office.js")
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
    const label = block.processed_label_zh;
    polygon.dataset.label = String(block.original_label_zh || label);
    const key = page.index + "-" + i;
    polygon.dataset.kind =
      block.recognitionType || block.type || block.original_label || "";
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
    polygon.dataset.label = String(region.original_label_zh);
    polygon.dataset.kind = String(region.original_label);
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
function message(title: string, info: string, code?: string) {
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
    "示例展示 RapidDoc 的整页解析结果。可切换 Markdown、阅读预览和 JSON，下载当前结果。" +
      "打开一份 PDF、Word、Excel、PPT、PNG 或 JPEG，在浏览器内解析。PDF 或图片会加载版面模型，按需启用表格、独立公式和印章识别。PDF 可指定页码。Ctrl + 滚轮或双指缩放。Office 左侧按原文件渲染。下载 ZIP 可保留图片附件。",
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
  engine: Engine | null,
  job: AbortController | null,
  md = "",
  asJson = "";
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
    if (!bytes && active.id && path === "/examples/ridge-art.png") {
      const image = new Image();
      image.src = path;
      image.alt = "山谷插图";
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
      badge.textContent = el.dataset.label!;
      badge.style.left = Math.min(85, (100 * box.x) / view.width) + "%";
      badge.style.top = "max(22px," + (100 * box.y) / view.height + "%)";
      el.closest(".source-page")!.append(badge);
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
      example.records.forEach(({ bbox }, i) => {
        const [x, y, right, bottom] = bbox;
        const region = document.createElement("span");
        region.dataset.layer = "sample";
        region.style.cssText = `position:absolute;left:${x / 10}%;top:${y / 10}%;width:${(right - x) / 10}%;height:${(bottom - y) / 10}%;pointer-events:auto;cursor:pointer`;
        region.setAttribute("aria-label", "查看第 " + (i + 1) + " 段解析");
        $(".paper").append(region);
        lineLink(region, i, "box");
      });
      result.append(...plain({ markdown: md, assets: new Map() }).childNodes);
      Array.from(result.children).forEach((el, i) =>
        lineLink(el as HTMLElement, i, "text"),
      );
      area.append(result);
    } else {
      area.append(plain());
      pairBlocks();
    }
  } else code(area, exportDocument());
  area.scrollTop = area.scrollLeft = 0;
  if (active.hosts) scrollPage(area, active.position!);
  summary();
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
  viewer?.destroy();
  viewer = null;
  $(".paper").classList.remove("office");
  active = item;
  $("#again").disabled = true;
  $("#pager").hidden = true;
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
  return json
    ? JSON.stringify(
        docs.length === 1 ? jsonDoc(docs[0]) : docs.map(jsonDoc),
        null,
        2,
      )
    : docs.map((doc) => doc.markdown).join("\n\n---\n\n");
}
$("#copy").onclick = () => copyText(exportDocument(), $("#copy"));
function download(ext: string) {
  const a = document.createElement("a");
  const name = active.file.replace(/\.[^.]+$/, "");
  if (ext === "zip") {
    const files = Object.create(null);
    let markdown = exportDocument(false);
    for (const doc of active.pages?.map((p) => p.doc) ?? [active.doc]) {
      if (!doc) continue;
      for (const [path, bytes] of doc.assets) {
        const leaf = path.split(/[\\/]/).pop();
        if (!leaf || leaf === "." || leaf === "..") continue;
        const target = "images/" + leaf;
        files[target] = bytes;
        for (const ref of [path, "images//" + leaf, "./images/" + leaf])
          markdown = markdown.replaceAll(
            "](" + ref + ")",
            () => "](" + target + ")",
          );
      }
    }
    files["document.md"] = fflate.strToU8(markdown);
    files["document.json"] = fflate.strToU8(exportDocument(true));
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
$("#save").onclick = () => {
  message(
    "下载解析结果",
    active.pages
      ? "包含已解析的 " + active.pages.length + " 页"
      : "包含整份文档",
  );
  for (const [ext, label] of [
    ["zip", "ZIP · Markdown、JSON 和可用图片"],
    ["md", "Markdown"],
    ["json", "JSON"],
  ]) {
    const btn = document.createElement("button");
    btn.className = "download-choice";
    btn.textContent = label;
    btn.onclick = () => {
      download(ext);
      dialog.close();
    };
    dialog.append(btn);
  }
};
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
async function parse(file: File) {
  if (!file) return;

  if (!/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g)$/i.test(file.name))
    return message("此格式暂未接入", "请选择 PDF、Office、PNG 或 JPEG 文件。");
  if (file.size > 32000000)
    return message("文件过大", "体验原型限制单个文件不超过 32 MB。");
  if (
    /\.(pdf|png|jpe?g)$/i.test(file.name) &&
    !(await confirmModels("document"))
  )
    return;
  endJob();
  const task = new AbortController();
  job = task;
  const pages: Page[] | null = /\.(pdf|png|jpe?g)$/i.test(file.name)
    ? []
    : null;
  display({ file: file.name, input: file, pages, position: 0 });
  progressUI.start("准备解析");
  $("#cancel").hidden = false;

  const start = performance.now();
  try {
    const report = (p: Progress) => {
      if (job === task) progressUI.update(p);
    };
    let label;
    if (pages) {
      await documentPages(
        file,
        task.signal,
        report,
        prepare,
        preview,
        ready,
        status,
      );
      if (job !== task) return;
      label =
        pages.length +
        " 页 · " +
        [...new Set(pages.map((p) => p.backend))].join(" / ") +
        (active.lanes! > 1 ? " · 双路" : "");
      if (pages[0]?.warm) label += " · 热启动";
      if (pages.some((p) => p.doc.diagnostics.length))
        label += " · 部分识别失败";
      $("#state").title = pages
        .map(
          (p) =>
            "第 " +
            (p.index + 1) +
            " 页 " +
            p.method +
            (p.prefetched ? "（版面与上页 OCR 并行）" : "") +
            " · " +
            Object.entries(p.timings)
              .map(([k, t]) => k + " " + Math.round(t) + "ms")
              .join(" "),
        )
        .join("\n");
    } else {
      const sdk = await import(/* @vite-ignore */ String("/sdk/index.js"));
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
    }
    status(
      label + " · " + ((performance.now() - start) / 1000).toFixed(2) + " 秒",
      true,
    );
  } catch (e) {
    if (job === task) {
      task.abort();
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
