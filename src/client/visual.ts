import type { Line } from "./types";
function vector<T extends keyof SVGElementTagNameMap>(
  tag: T,
  attrs: Record<string, string | number> = {},
) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
function facsimile(
  lines: Line[],
  w: number,
  h: number,
  src: string,
  connect: (el: SVGGElement, i: number) => void,
) {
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
function typeset(el: HTMLElement, tex: string, displayMode = true) {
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
function cleanFragment(html: string) {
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
  }) as DocumentFragment;
}

export { vector, facsimile, typeset, cleanFragment };
