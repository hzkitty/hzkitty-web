const $ = (q) => document.querySelector(q),
  repo = "https://github.com/RapidAI/RapidDoc";
const svg = (d, size = 20, fill = false) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="' +
  (fill ? "currentColor" : "none") +
  '" stroke="' +
  (fill ? "none" : "currentColor") +
  '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  d +
  '"/></svg>';
const cat =
  '<svg viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M3 5Q3 2 6 4L14 10Q20 8 26 10L34 4Q37 2 37 6L38 22C39 41 1 41 2 22Z"/><g fill="var(--bg)"><ellipse cx="13" cy="21" rx="2" ry="3.7"/><ellipse cx="27" cy="21" rx="2" ry="3.7"/></g></svg>';
const icons = {
  github: svg(
    "M12 .7a11.6 11.6 0 0 0-3.67 22.61c.58.11.79-.25.79-.56v-2.16c-3.23.7-3.91-1.37-3.91-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.06-.72.08-.71.08-.71 1.17.08 1.79 1.2 1.79 1.2 1.04 1.78 2.72 1.27 3.38.97.11-.75.41-1.27.74-1.56-2.58-.29-5.29-1.29-5.29-5.74 0-1.27.45-2.31 1.2-3.13-.12-.29-.52-1.48.11-3.09 0 0 .98-.31 3.19 1.19a11 11 0 0 1 5.8 0c2.21-1.5 3.19-1.19 3.19-1.19.63 1.61.23 2.8.11 3.09.75.82 1.2 1.86 1.2 3.13 0 4.46-2.72 5.44-5.31 5.73.42.36.79 1.07.79 2.16v3.19c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z",
    20,
    true,
  ),
  arrow: svg("M4 12H20M13 5L20 12L13 19"),
  up: svg("M6 18L18 6M7 6H18V17", 17),
  down: svg("M12 4V20M5 13L12 20L19 13", 17),
  menu: svg("M3 6H21M3 12H21M3 18H21", 24),
  doc: svg("M14 2H5V22H19V7L14 2V7H19M9 12H15M9 16H14", 29),
  copy: svg("M8 8H20V21H8ZM4 16V3H15", 17),
};
const b = document.body.classList.contains("terminal"),
  c = document.body.classList.contains("studio");
if (!$("header .brand")) {
  $("header").innerHTML =
    '<div class="wrap"><a class="brand" href="#top">' +
    cat +
    (b ? "hzkitty<span>_</span>" : "HZKitty") +
    '</a><nav><a class="here" href="#top">首页</a><a href="#projects">开源项目</a><a href="#notes">技术笔记</a><button data-open="about">关于我</button></nav><div class="links"><a class="github" href="' +
    repo +
    '" target="_blank" rel="noopener">' +
    icons.github +
    " GitHub " +
    icons.up +
    '</a><button class="menu" aria-expanded="false" aria-label="导航菜单">' +
    icons.menu +
    "</button></div></div>";
  if (document.body.dataset.page) {
    $(".brand").href = "pixel.html";
    $("nav").innerHTML =
      '<a href="pixel.html">首页</a><a href="rapiddoc.html" class="here">RapidDoc</a><a href="pixel.html#notes">技术笔记</a><button data-open="about">关于我</button>';
  }
}
$(".menu").onclick = () =>
  $(".menu").setAttribute("aria-expanded", $("nav").classList.toggle("open"));
$("nav").onclick = () => {
  $("nav").classList.remove("open");
  $(".menu").setAttribute("aria-expanded", "false");
};
const posts = [
  [
    "WebAssembly",
    "让文档解析在浏览器里运行",
    "在网页里打开一份 Word 文件，主线程只负责界面。文件交给 Worker，按需加载 WASM 模块，返回 Markdown、结构化数据和附件。纯 Office 解析无需下载 OCR 模型。",
    "把 Worker 和它所依赖的文件放在同一个版本目录中，就能在回滚时一起切换，避免新旧模块混用。",
  ],
  [
    "OCR",
    "从一张图片到可复制的文字",
    "检测模型先找出图中的文字行，识别模型再把这些区域转成文本。保留每行的坐标和置信度，才能在原图上定位需要校对的部分。",
    "显示图片时可以用原图尺寸作为 SVG 的 viewBox。这样即使预览缩放，标注也会跟着原图对齐。",
  ],
  [
    "Rust",
    "如何让多语言绑定共用一份解析逻辑",
    "文档解析、阅读顺序和结果生成由核心库负责，各语言绑定处理输入、类型转换和资源释放。",
    "验证时把同一份文档分别交给不同入口，比较 Markdown、结构化数据和附件摘要。这样更容易定位问题来自算法还是绑定层。",
  ],
];
if ($(".notes"))
  $(".notes").innerHTML =
    '<div class="sectionhead"><h2>' +
    (b ? "~/notes" : "技术笔记") +
    "</h2><small>FIELD NOTES  /  03</small></div>" +
    posts
      .map(
        ([tag, title], i) =>
          '<button data-open="' +
          i +
          '"><small class="mono">0' +
          (i + 1) +
          "</small><span>" +
          title +
          "</span><small>" +
          tag +
          "</small>" +
          icons.up +
          "</button>",
      )
      .join("");
if ($("footer"))
  $("footer").innerHTML = '<span>© HZKitty</span><a href="#top">返回顶部 ↑</a>';
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => (el.innerHTML = icons[el.dataset.icon]));
const dialog = $("dialog");
function showInfo(id) {
  const item = posts[id];
  const [title, content] = item
    ? [item[1], "<p>" + item[2] + "</p><p>" + item[3] + "</p>"]
    : id === "about"
      ? [
          "你好，我是 HZKitty。",
          "<p>这里记录我在文档智能、Rust 和浏览器端计算上的探索。我喜欢把复杂的技术做成简单、可用的开源工具。</p><p>目前的重点项目是 RapidDoc，让 Word、Excel、PPT、PDF 和图片里的内容更容易被提取和使用。</p>",
        ]
      : [
          "RapidDoc",
          "<p>从 Office 文档、PDF 和图片中提取 Markdown、结构化数据和附件。浏览器版本通过 WebAssembly 在本地处理文件。</p><p>Python 安装</p><pre>pip install rapid-doc</pre><p>浏览器版演示使用预设样本，暂未接入本地文件。</p>",
        ];
  dialog.innerHTML =
    '<button aria-label="关闭">×</button><h2>' +
    title +
    "</h2>" +
    content +
    '<a href="' +
    repo +
    '" target="_blank" rel="noopener">RapidDoc · GitHub ↗</a>';
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.showModal();
}
dialog.onclick = (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      dialog.close();
  }
};
document
  .querySelectorAll("[data-open]")
  .forEach((el) => (el.onclick = () => showInfo(el.dataset.open)));
