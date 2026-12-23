import { releaseRecognizers } from "./inference";
import { progressUI } from "./progress";
import { confirmModels } from "./consent";
import type { Line, Region, Table } from "./types";
interface Row {
  points: number[][];
  title: string;
  order?: number;
  score?: number;
  color?: string;
}
interface Orientation {
  rotation_degrees: number;
  score: number;
}
import { $, dialog } from "./dom";

import { vector, facsimile, typeset, cleanFragment } from "./visual";
import { copyText } from "./documents";
import { gestures, recognize } from "./recognition";

import { modelSpecs } from "./modelSpecs";
import { sampleResults } from "./sample-data";
const img = $("#image"),
  marks = $("#marks"),
  result = $("#result"),
  stage = $(".stage"),
  run = $("#run");

const labels: Record<string, string> = {
  header: "页眉",
  paragraph_title: "小标题",
  doc_title: "文档标题",
  text: "正文",
  image: "图片",
  figure_title: "图注",
  table: "表格",
  inline_formula: "行内公式",
  display_formula: "独立公式",
  number: "页码",
  footer: "页脚",
  abstract: "摘要",
  reference: "参考文献",
  seal: "印章",
};
let key: keyof typeof modelSpecs,
  source: File | null,
  job: AbortController | null,
  answer: unknown,
  rows: Row[] = [],
  selected = -1,
  tab = "view",
  scale = 1,
  assetUrl: string | null,
  revision = 0;
function node<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  text?: string | number | null,
  cls?: string,
) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = String(text);
  if (cls) el.className = cls;
  return el;
}
function pane(value: string) {
  document.body.dataset.pane = String(value);
  document
    .querySelectorAll<HTMLElement>(".mobile-bar button")
    .forEach((el) =>
      el.setAttribute("aria-pressed", String(el.dataset.pane === value)),
    );
}
export const controller = {
  select(value: "view" | "lines" | "text" | "json") {
    tab = value;
    paint();
  },
  pane,
};
$("#run-mobile").onclick = () => {
  pane("result");
  run.click();
};
function syncMobile() {
  $("#run-mobile").disabled = run.disabled;
  $("#run-mobile").textContent = run.textContent;
}
new MutationObserver(syncMobile).observe(run, {
  childList: true,
  attributes: true,
});
function note(title: string, body: string) {
  dialog.replaceChildren();
  const close = node("button", "×");
  close.ariaLabel = "关闭";
  close.onclick = () => dialog.close();
  dialog.append(close, node("h2", title), node("p", body));
  if (!dialog.open) dialog.showModal();
}
$("#help").onclick = () =>
  note(
    "模型体验",
    "选择模型后可以查看示例的历史运行结果。打开或粘贴自己的 PNG、JPEG 图片，再点运行。切换模型会保留自选图片，只有运行时才加载相应权重。点击图中的框和结果行可以互相定位。表格和印章会额外调用文字识别。",
  );
function setScale(n: number) {
  scale = Math.min(5, Math.max(0.5, n));
  const page = $("#result .facsimile");
  if (page) page.style.width = scale * 100 + "%";
  const w = img.naturalWidth,
    h = img.naturalHeight;
  if (!w || !h || !stage.clientWidth) return;
  const style = getComputedStyle(stage);
  const available = stage.clientWidth - parseFloat(style.paddingLeft) * 2;
  const fit = Math.min(
    available,
    ((stage.clientHeight - parseFloat(style.paddingTop) * 2) * w) / h,
  );
  $(".paper").style.width = Math.max(1, Math.floor(fit * scale)) + "px";
  $("#scale").textContent =
    scale === 1 ? "适应" : Math.round(scale * 100) + "%";
}
new ResizeObserver(() => setScale(scale)).observe(stage);
$("#scale").onclick = () => setScale(1);
$("#minus").onclick = () => setScale(scale - 0.25);
$("#plus").onclick = () => setScale(scale + 0.25);
function stop(cancel = true) {
  progressUI.end();
  if (cancel) job?.abort();
  job = null;
  run.textContent = "运行模型 · " + modelSpecs[key][2];
  run.classList.remove("running");
}
function status(text: string) {
  $(".state").textContent = text;
}
function chooseModel(id: string) {
  if (!Object.hasOwn(modelSpecs, id)) id = "ocr";
  if (key !== id) releaseRecognizers();
  key = id as keyof typeof modelSpecs;
  stop();
  const [name, model, size, , desc] = modelSpecs[key];
  $("h1").textContent = name;
  $("#engine").textContent = model;
  $("#desc").textContent = desc;
  $("#pick-model").textContent = name + " ▾";
  run.title = "首次运行约需加载 " + size + " 模型权重";
  document
    .querySelectorAll<HTMLElement>(".models button")
    .forEach((btn) =>
      btn.setAttribute("aria-pressed", String(btn.dataset.key === id)),
    );
  if (source) load(source);
  else load(null);
}
window.onhashchange = () => chooseModel(location.hash.slice(1));
async function load(file: File | null) {
  const generation = ++revision;
  stop();
  source = file;
  answer = null;
  selected = -1;
  tab = "view";
  pane("source");
  if (assetUrl) URL.revokeObjectURL(assetUrl);
  assetUrl = file ? URL.createObjectURL(file) : null;
  const filename = file?.name ?? modelSpecs[key][3] + ".webp";
  $("#filename").textContent = filename;
  $("#filename").title = filename;
  $("#dimensions").textContent = "读取图片中";
  run.disabled = true;
  status("正在准备图片");
  img.src = assetUrl || "/samples/" + filename;
  paint();
  try {
    await img.decode();
    if (revision !== generation) return;
    if (img.naturalWidth * img.naturalHeight > 16000000)
      throw Error("图片超过 1600 万像素，请缩小后再试。");
    $("#dimensions").textContent =
      img.naturalWidth + " × " + img.naturalHeight + " px";
    $("#outline").checked = true;
    marks.style.display = "";
    marks.setAttribute(
      "viewBox",
      "0 0 " + img.naturalWidth + " " + img.naturalHeight,
    );
    setScale(1);
    stage.scrollTop = stage.scrollLeft = 0;
    answer = file ? null : sampleResults[key];
    status(
      answer
        ? "示例实测结果 · 点击运行可重新计算"
        : "图片已就绪，点击上方按钮开始",
    );
    run.disabled = false;
    paint();
  } catch (e) {
    if (revision !== generation) return;
    $("#dimensions").textContent = "图片不可用";
    status("图片读取失败");
    note("无法打开图片", (e as Error).message);
  }
}
function openFile(file: File) {
  if (!file) return;

  if (!/^image\/(png|jpeg|webp|bmp|gif|avif)$/i.test(file.type))
    return note(
      "请选择常见图片格式",
      "支持 PNG、JPEG、WEBP、BMP、GIF、AVIF（单张不超过 1600 万像素）。",
    );
  load(file);
}
$("#file").onchange = () => {
  openFile($("#file").files![0]);
  $("#file").value = "";
};
$("#choose").onclick = () => $("#file").click();
$("#sample").onclick = () => load(null);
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
  if (!dialog.open) openFile(e.dataTransfer!.files[0]);
};
window.onpaste = (e) => {
  if (!dialog.open) openFile(e.clipboardData!.files[0]);
};
function imageCanvas(w: number, h: number) {
  const canvas = node("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}
async function inputFile() {
  if (source && source.type === "image/png" && key !== "seal") return source;
  // Composite transparency on white and normalize JPEG/WebP orientation for overlay alignment.
  const canvas = imageCanvas(img.naturalWidth, img.naturalHeight);
  const ctx = canvas.getContext("2d", { alpha: false })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!png) throw Error("无法转换为 PNG 图片");
  return new File([png], "input.png", { type: "image/png" });
}
run.onclick = async () => {
  if (job) {
    stop();
    status("已取消，保留之前的结果");
    return;
  }

  const task = new AbortController();
  job = task;
  run.textContent = "取消运行";
  run.classList.add("running");
  const start = performance.now();
  progressUI.start("准备模型");
  status("正在准备模型…");
  try {
    const file = await inputFile();
    if (job !== task) return;
    if (key === "table" && !(await confirmModels("tableWithText", task.signal)))
      throw new DOMException("已取消下载", "AbortError");
    const value = await recognize(file, key, task.signal, (p) => {
      if (job !== task) return;
      progressUI.update(p);
    });
    if (job !== task) return;
    answer = value;
    selected = -1;
    tab = "view";
    paint();
    status(
      "本机运行完成 · " +
        ((performance.now() - start) / 1000).toFixed(2) +
        " 秒（含加载）",
    );
  } catch (e) {
    if (job === task) {
      if ((e as Error).name === "AbortError")
        return status("已取消，保留之前的结果");
      status("运行失败，可重试");
      note("模型运行失败", String((e as Error).message).slice(0, 300));
    }
  } finally {
    if (job === task) stop(false);
  }
};
function rectangle([x, y, u, v]: number[]) {
  return [
    [x, y],
    [u, y],
    [u, v],
    [x, v],
  ];
}
function entries() {
  if (!answer) return [];
  if (key === "layout")
    return (answer as { regions: Region[] }).regions.map((r) => ({
      order: r.order,
      title: labels[r.label] ?? r.label,
      score: r.score,
      points: r.polygon_points?.length
        ? r.polygon_points
        : rectangle(r.coordinate),
      color:
        (
          {
            text: "#346af1",
            image: "#009f95",
            table: "#05825c",
            paragraph_title: "#7949df",
            inline_formula: "#ce7011",
            display_formula: "#ce7011",
          } as Record<string, string>
        )[r.label] || "#646e94",
    }));
  if (key === "ocr")
    return (answer as Line[]).map((r) => ({
      title: r.text,
      points: r.points,
      score: r.confidence,
    }));
  if (key === "seal")
    return (answer as Line[]).map((r) => ({
      ...r,
      title: r.text || "未识别出文字",
      color: "#d5485f",
    }));
  if (key === "table")
    return (answer as Table).cell_bboxes.map((r, i) => ({
      title: "单元格 " + (i + 1),
      points:
        r.length === 4
          ? rectangle(r)
          : Array.from({ length: r.length / 2 }, (_, n) =>
              r.slice(n * 2, n * 2 + 2),
            ),
      color: "#0b9784",
    }));
  return [];
}
function percent(n: number) {
  return (n * 100).toFixed(1) + "%";
}
function bounds(row: Row) {
  const xx = row.points.map((p) => p[0]),
    yy = row.points.map((p) => p[1]);
  return [
    Math.max(0, Math.floor(Math.min(...xx))),
    Math.max(0, Math.floor(Math.min(...yy))),
    Math.min(img.naturalWidth, Math.ceil(Math.max(...xx))),
    Math.min(img.naturalHeight, Math.ceil(Math.max(...yy))),
  ];
}
const tip = node("div", null, "region-tip");
tip.hidden = true;
document.body.append(tip);
function highlight(i: number) {
  document
    .querySelectorAll<HTMLElement>("[data-idx].selected")
    .forEach((el) => el.classList.remove("selected"));
  document
    .querySelectorAll<HTMLElement>('[data-idx="' + i + '"]')
    .forEach((el) => el.classList.add("selected"));
}
// Keep the label visible when a screenshot tool takes focus.
window.addEventListener(
  "scroll",
  (e) => {
    if (!$("#result").contains(e.target as Node)) tip.hidden = true;
  },
  true,
);
window.addEventListener("resize", () => {
  tip.hidden = true;
});
function connect(el: HTMLElement | SVGElement, i: number, side: string) {
  el.dataset.idx = String(i);
  el.tabIndex = 0;
  el.setAttribute("aria-label", String(rows[i].title));
  el.onclick = () => select(i, side);
  if (el.tagName !== "BUTTON")
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(i, side);
      }
    };
  el.onpointerenter = (e) => {
    highlight(i);
    if (side !== "source") tip.hidden = true;
    if (side === "source" && key !== "table") {
      tip.hidden = false;
      tip.style.background = rows[i].color || "#2957cd";
      tip.textContent =
        i +
        1 +
        " · " +
        rows[i].title +
        (rows[i].score != null ? " · " + percent(rows[i].score) : "");
      tip.style.left =
        Math.max(4, Math.min(innerWidth - tip.offsetWidth - 6, e.clientX + 6)) +
        "px";
      tip.style.top = Math.max(4, e.clientY - tip.offsetHeight - 12) + "px";
    }
    if (e.pointerType === "mouse" && !matchMedia("(max-width:740px)").matches)
      $(
        side === "source" ? "#result .selected" : "polygon.selected",
      )?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  el.onpointerleave = () => {
    if (side !== "source" || tip.hidden) highlight(selected);
  };
}
function select(i: number, from: string) {
  selected = i;
  $("#outline").checked = true;
  marks.style.display = "";
  highlight(i);
  $("#crop").disabled = false;
  if (from) {
    const target = from === "source" ? "result" : "source";
    if (matchMedia("(max-width:740px)").matches) {
      if (key === "layout" && from === "source") return;
      pane(target);
    }
    requestAnimationFrame(() =>
      $(
        target === "result" ? "#result .selected" : "polygon.selected",
      )?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }
}
function drawRows() {
  rows.forEach((row, i) => {
    const color = row.color ?? "#3363f3";
    const polygon = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polygon",
    );
    polygon.setAttribute(
      "points",
      row.points.map((p) => p.join(",")).join(" "),
    );
    polygon.style.setProperty("--tone", color);
    polygon.dataset.idx = String(i);
    polygon.setAttribute("aria-label", String(row.title));
    connect(polygon, i, "source");
    marks.append(polygon);
    if (tab === "view" && ["ocr", "table"].includes(key)) return;
    const entry = node("button", null, "entry");
    entry.dataset.idx = String(i);
    entry.style.setProperty("--tone", color);
    const [x, y, r, b] = bounds(row);
    entry.append(
      node("i", i + 1),
      node("span", row.title),
      node(
        "small",
        row.score == null ? r - x + " × " + (b - y) : percent(row.score),
      ),
    );
    if (key === "seal") entry.querySelector("span")!.append(cut(row, true));
    connect(entry, i, "result");
    result.append(entry);
  });
  if (key === "layout") orderLayer();
  if (rows.length && tab === "view") {
    if (key === "ocr") {
      result.append(
        facsimile(
          answer as Line[],
          img.naturalWidth,
          img.naturalHeight,
          img.src,
          (el, i) => connect(el, i, "result"),
        ),
      );
      setScale(scale);
    }
    if (key === "table") grid();
  }
  if (!rows.length) result.append(node("p", "未检测到目标，试试其他图片。"));
  else if (selected >= 0) highlight(selected);
}
function cut(row: Row, mask: boolean) {
  const [x, y, r, b] = bounds(row);
  const w = Math.max(1, r - x),
    h = Math.max(1, b - y);
  const ratio = Math.min(1, 480 / w, 260 / h);
  const canvas = imageCanvas(Math.ceil(w * ratio), Math.ceil(h * ratio));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(ratio, ratio);
  ctx.translate(-x, -y);
  if (mask) {
    ctx.beginPath();
    row.points.forEach(([a, b]) => ctx.lineTo(a, b));
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(img, 0, 0);
  return canvas;
}
function grid() {
  const table = cleanFragment((answer as Table).tokens.join("")).querySelector(
    "table",
  );
  if (!table) {
    result.append(node("p", "未能还原表格，请查看明细"));
    return;
  }
  table.className = "cell-grid";
  table.querySelectorAll<HTMLElement>("td,th").forEach((cell, i) => {
    if (!rows[i]) return;
    if ((answer as Table).values!)
      cell.textContent = (answer as Table).values![i] || "";
    else cell.replaceChildren(cut(rows[i], false));
    connect(cell, i, "result");
  });
  result.append(table);
}
function orderLayer() {
  marks.querySelector(".reading")?.remove();
  if (!$("#reading-order").checked) return;
  const group = vector("g", { class: "reading", "pointer-events": "none" });
  const size = Math.max(img.naturalWidth, img.naturalHeight) / 78;
  const order = rows
    .filter((r) => Number.isFinite(r.order))
    .sort((a, b) => a.order! - b.order!);
  const points = order.map((row) => {
    const [x, y, r, b] = bounds(row);
    return [Math.min(r, x + size * 0.55), Math.min(b, y + size * 0.55)];
  });
  group.append(
    vector("polyline", {
      points: points.join(" "),
      stroke: "#db3657",
      "stroke-width": size * 0.11,
      "stroke-dasharray": size * 0.35,
      fill: "none",
    }),
  );
  points.forEach(([x, y], i) => {
    const g = vector("g", { transform: "translate(" + [x, y] + ")" });
    const t = vector("text", {
      "font-size": size * 0.72,
      "font-weight": 700,
      fill: "white",
      "text-anchor": "middle",
      y: size * 0.25,
    });
    t.textContent = String(order[i].order! + 1);
    g.append(
      vector("circle", {
        r: size * 0.61,
        fill: order[i].color ?? "#3363f3",
        stroke: "white",
        "stroke-width": size * 0.07,
      }),
      t,
    );
    group.append(g);
  });
  marks.append(group);
}
$("#reading-order").onchange = () => {
  $("#outline").checked = true;
  marks.style.display = "";
  orderLayer();
};
function rotateCanvas() {
  const angle = (answer as Orientation).rotation_degrees;
  const w = img.naturalWidth,
    h = img.naturalHeight;
  const canvas = imageCanvas(angle % 180 ? h : w, angle % 180 ? w : h);
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((-angle * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2);
  return canvas;
}
function exportData() {
  if (tab === "json" || ["layout", "seal"].includes(key))
    return ["json", JSON.stringify(answer, null, 2)];
  if (key === "ocr")
    return ["txt", (answer as Line[]).map((r) => r.text).join("\n")];
  if (key === "formula") return ["tex", (answer as string[]).join("\n")];
  if (key === "orientation")
    return ["txt", (answer as Orientation).rotation_degrees + "°"];
  return [
    "html",
    ((answer as Table).html || (answer as Table).tokens.join("")).replace(
      "<table>",
      '<table border="1">',
    ),
  ];
}
const formulaFit = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const math = target.querySelector("math");
    if (!math || !contentRect.width) continue;
    math.style.fontSize = "21px";
    const width = math.getBoundingClientRect().width;
    if (width > contentRect.width)
      math.style.fontSize =
        Math.max(12, Math.floor((21 * contentRect.width) / width)) + "px";
  }
});
function paint() {
  formulaFit.disconnect();
  tip.hidden = true;
  rows = entries();
  $('[data-tab="view"]').textContent =
    {
      ocr: "整页",
      layout: "区域",
      table: "表格",
      seal: "印章",
      formula: "公式",
      orientation: "结果",
    }[key] || "结果";
  $('[data-tab="lines"]').hidden = !["ocr", "table"].includes(key);
  $('[data-tab="text"]').hidden = key !== "ocr";
  $("#reading-order").parentElement!.hidden =
    key !== "layout" ||
    !rows.some((row) => Number.isFinite(row.order)) ||
    tab === "json";
  result.replaceChildren();
  result.scrollTop = 0;
  marks.replaceChildren();
  $("#outline").disabled = !rows.length || ["json", "text"].includes(tab);
  $("#crop").hidden = ["json", "text"].includes(tab) || !rows.length;
  $("#crop").disabled = selected < 0;
  for (const btn of document.querySelectorAll<HTMLElement>("[data-tab]"))
    btn.setAttribute("aria-pressed", String(btn.dataset.tab === tab));
  $("#save").disabled = $("#copy").disabled = !answer;
  $("#summary").textContent = "";
  if (!answer) {
    result.append(node("p", "运行后在这里查看结果。", "empty"));
    return;
  }
  const [ext, text] = exportData();
  $("#save").title = "下载 ." + ext;
  $("#summary").textContent =
    (rows.length
      ? rows.length +
        { ocr: " 行", layout: " 个区域", table: " 个单元格", seal: " 个轮廓" }[
          key as "ocr" | "layout" | "table" | "seal"
        ] +
        " · "
      : "") +
    "导出 " +
    ext.toUpperCase();
  if (["json", "text"].includes(tab)) result.append(node("pre", text));
  else if (key === "orientation") {
    result.append(
      node(
        "h3",
        "逆时针校正 " + (answer as Orientation).rotation_degrees + "°",
      ),
      node("p", "置信度 " + percent((answer as Orientation).score)),
      rotateCanvas(),
    );
    {
      const save = node("button", "下载校正图", "action");
      save.onclick = () =>
        saveCanvas(result.querySelector("canvas")!, "corrected");
      result.append(save);
    }
  } else if (key === "formula") {
    for (const tex of answer as string[]) {
      const formula = node("div", null, "formula-view");
      typeset(formula, tex);
      result.append(formula);
      formulaFit.observe(formula);
    }
    result.append(node("h3", "LaTeX"), node("pre", text));
  } else {
    drawRows();
  }
}
$("#outline").onchange = () =>
  (marks.style.display = $("#outline").checked ? "" : "none");
$("#copy").onclick = () => copyText(exportData()[1], $("#copy"));
function download(blob: Blob, name: string) {
  const link = node("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
function saveCanvas(canvas: HTMLCanvasElement, name: string) {
  canvas.toBlob((blob) => blob && download(blob, name + ".png"));
}
$("#save").onclick = () => {
  const [ext, text] = exportData();
  download(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
    $("#filename").textContent.replace(/\.[^.]+$/, "") + "-" + key + "." + ext,
  );
};
$("#crop").onclick = () => {
  const [x, y, u, v] = bounds(rows[selected]),
    w = u - x,
    h = v - y;
  if (w <= 0 || h <= 0) return;
  const canvas = imageCanvas(w, h);
  canvas.getContext("2d")!.drawImage(img, x, y, w, h, 0, 0, w, h);
  saveCanvas(canvas, key + "-" + (selected + 1));
};
window.addEventListener("pagehide", (e) => {
  stop();
  if (!e.persisted && assetUrl) URL.revokeObjectURL(assetUrl);
});
chooseModel(location.hash.slice(1));

gestures(stage, () => scale, setScale);
