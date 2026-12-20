const progressUI = (() => {
  const box = document.createElement("div");
  box.className = "task-progress";
  box.hidden = true;
  box.innerHTML =
    '<span></span><time></time><progress aria-label="处理进度"></progress>';
  const [label, time, bar] = box.children;
  const host =
    document.querySelector(".state") ||
    document.querySelector(".viewer .status");
  host.before(box);
  let timer;
  return {
    start(text) {
      box.hidden = false;
      label.textContent = text;
      bar.removeAttribute("value");
      const t = performance.now();
      time.textContent = "累计 0.0 s";
      clearInterval(timer);
      timer = setInterval(
        () =>
          (time.textContent =
            "累计 " + ((performance.now() - t) / 1000).toFixed(1) + " s"),
        200,
      );
    },
    update({ stage, role, completed, total }) {
      const name =
        {
          det: "文字检测",
          rec: "文字识别",
          layout: "版面分析",
          formula: "公式",
          table: "表格",
          seal: "印章",
          orientation: "方向",
        }[role] ||
        role ||
        "";
      const bytes = (n) => (n / 1e6).toFixed(1);
      let msg =
        {
          cache: "读取缓存",
          initialize: completed ? "执行推理" : "初始化模型",
          inference: "执行推理",
          download: "下载模型",
        }[stage] || "处理中";
      bar.removeAttribute("value");
      if (stage === "download") {
        msg +=
          " " + bytes(completed) + (total ? " / " + bytes(total) : "") + " MB";
        if (total) {
          bar.value = Math.min(1, completed / total);
          msg += " · " + Math.floor(100 * bar.value) + "%";
        }
      } else if (stage === "inference" && total > 1) {
        bar.value = completed / total;
        msg += " " + completed + "/" + total;
      }
      label.textContent = [name, msg].filter(Boolean).join(" · ");
    },
    end() {
      clearInterval(timer);
      box.hidden = true;
    },
  };
})();
function vector(tag, attrs = {}) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}
function facsimile(lines, w, h, src, connect) {
  const page = vector("svg", {
    viewBox: [0, 0, w, h].join(" "),
    class: "facsimile",
    "aria-label": "按原图位置排版的识别文字",
  });
  page.append(
    vector("image", { href: src, width: w, height: h, opacity: 0.065 }),
  );
  lines.forEach(({ points, text }, i) => {
    const [a, b, , d] = points;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      height = Math.hypot(d[0] - a[0], d[1] - a[1]) || 1;
    const g = vector("g", {
      transform:
        "translate(" +
        a +
        ") rotate(" +
        (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI +
        ")",
    });
    const font = Math.min(
      height * 0.88,
      (width * 1.5) / Math.max(1, text.length),
      w * 0.046,
    );
    const length = Math.min(width, font * 1.35 * text.length);
    const t = vector("text", {
      x: (width - length) / 2,
      y: height * 0.5 + font * 0.36,
      "font-size": font,
      textLength: length,
      lengthAdjust: "spacingAndGlyphs",
    });
    t.textContent = text;
    const tip = vector("title");
    tip.textContent = text;
    g.append(tip, vector("rect", { width, height }), t);
    connect(g, i);
    page.append(g);
  });
  return page;
}
function typeset(el, tex, displayMode = true) {
  try {
    katex.render(tex, el, {
      displayMode,
      output: "mathml",
      trust: false,
      throwOnError: true,
      maxSize: 20,
      maxExpand: 500,
      strict: false,
    });
  } catch {
    el.textContent = tex;
  }
}
function cleanFragment(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  return DOMPurify.sanitize(template.content, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS:
      "p span div strong em b i br hr u del s sub sup a blockquote ul ol li pre code h1 h2 h3 h4 h5 h6 table thead tbody tfoot tr td th caption".split(
        " ",
      ),
    ALLOWED_ATTR: ["rowspan", "colspan", "start", "data-asset", "data-tex"],
    ALLOW_DATA_ATTR: false,
  });
}
