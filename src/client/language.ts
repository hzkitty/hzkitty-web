import en from "./en.json";
const messages: Record<string, string> = en;
const storageKey = "hzkitty.language";
const toggle = document.querySelector<HTMLButtonElement>("#language")!;
const originals = new WeakMap<Node, [string, string]>();
const skip =
  "script,style,pre,code,#language,.paper,#result,.reading,#filename,.file,.sheet,svg,canvas,textarea,[contenteditable]";
let english = false;
try {
  english = localStorage.getItem(storageKey) === "en";
} catch {}
function translate(s: string) {
  const key = s.trim().replace(/\s+/g, " ");
  if (Object.hasOwn(messages, key)) return s.replace(s.trim(), messages[key]);
  if (key.startsWith("示例展示 RapidDoc"))
    return "Samples show full pages. Open a PDF, Office file, PNG or JPEG to parse locally. PDFs support page ranges. Use Ctrl + scroll or pinch to zoom. Download ZIP to keep images. Browser threading and hardware acceleration limits can make parsing slower than native SDKs. Speed improvements are planned.";
  if (key.startsWith("选择模型后可以"))
    return "Choose a model to see saved results. Open or paste a PNG or JPEG, then click Run. Click a region or result to locate its match. Tables and seals also use OCR.";
  return s
    .replace(
      /^(\d+) (行|个区域|个单元格|个轮廓) · 导出 /,
      (_, count, unit: string) =>
        count +
        " " +
        (
          {
            行: "lines",
            个区域: "regions",
            个单元格: "cells",
            个轮廓: "outlines",
          } as Record<string, string>
        )[unit] +
        " · Export ",
    )
    .replace(/^导出 /, "Export ")
    .replace(/^下载 \./, "Download .")
    .replace(/^包含已解析的 (\d+) 页$/, "Includes $1 parsed pages")
    .replace(/环境配置与完整示例/g, "setup & examples")
    .replace(/^整页解析 · 原文第 (\d+) 页$/, "Full page · Page $1")
    .replace(/^([\d,]+) 字符$/, "$1 characters")
    .replace(/^已解析 (\d+) 页$/, "$1 pages parsed")
    .replace(/^运行模型 · /, "Run · ")
    .replace(/^首次运行约需加载 (.+) 模型权重$/, "First run requires about $1")
    .replace(/^定位解析结果第 (\d+) 块$/, "Locate block $1")
    .replace(
      /^(.+) ▾$/,
      (_, label: string) => (messages[label] ?? label) + " ▾",
    );
}
// Keep the original node and event handlers intact. Never translate document data.
function localize(node: Node) {
  const el = node instanceof Attr ? node.ownerElement : node.parentElement;
  if (!el || el.closest(skip)) return;
  const value = node.nodeValue ?? "";
  const prev = originals.get(node);
  const original = prev?.[1] === value ? prev[0] : value;
  const next = english ? translate(original) : original;
  if (next !== value) {
    originals.set(node, [original, next]);
    node.nodeValue = next;
  }
}
const attrs = ["title", "aria-label", "placeholder"];
function visit(node: Node) {
  if (
    node instanceof Element &&
    node.matches("astro-island") &&
    !document.body.dataset.uiReady
  )
    return;
  if (node.nodeType === Node.TEXT_NODE) {
    localize(node);
    return;
  }
  if (!(node instanceof Element) || node.matches(skip)) return;
  for (const attr of attrs) {
    const a = node.getAttributeNode(attr);
    if (a) localize(a);
  }
  node.childNodes.forEach(visit);
}
function apply() {
  document.documentElement.lang = english ? "en" : "zh-CN";
  toggle.querySelector("span")!.textContent = english ? "中文" : "EN";
  toggle.lang = english ? "zh-CN" : "en";
  toggle.ariaLabel = english ? "切换到中文" : "Switch to English";
  visit(document.body);
  visit(document.querySelector("title")!);
}
toggle.onclick = () => {
  english = !english;
  try {
    localStorage.setItem(storageKey, english ? "en" : "zh");
  } catch {}
  apply();
};
apply();
document.addEventListener("ui-ready", apply);
new MutationObserver((records) => {
  if (!english || !document.body.dataset.uiReady) return;
  for (const r of records) {
    if (r.target instanceof Element && r.target.closest(skip)) continue;
    if (r.type === "characterData") localize(r.target);
    else if (r.type === "attributes") {
      const a = (r.target as Element).getAttributeNode(r.attributeName!);
      if (a) localize(a);
    } else r.addedNodes.forEach(visit);
  }
}).observe(document.body, {
  childList: true,
  subtree: true,
  characterData: true,
  attributeFilter: attrs,
});
