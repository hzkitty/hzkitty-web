import type { Report, Table, Line, NativeTable } from "./types";
import { cleanFragment } from "./visual";
import { infer } from "./inference";
function pngFile(canvas: HTMLCanvasElement) {
  return new Promise<File>((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob
        ? resolve(new File([blob], "region.png", { type: "image/png" }))
        : reject(Error("无法读取图片")),
    ),
  );
}
function tableText(
  data: Table,
  lines: Omit<Line, "confidence">[],
  source = "ocr",
) {
  const cells = data.cell_bboxes.map((box) => {
    if (box.length === 4) return box;
    const xs = box.filter((_, i) => i % 2 === 0),
      ys = box.filter((_, i) => i % 2);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });
  const values = cells.map(() => "");
  const projected = source !== "ocr";
  const last: { x: number; y: number }[] = [];
  if (
    projected &&
    (lines.length < cells.length * 0.92 || lines.length > cells.length * 5)
  )
    return null;
  for (const { points, text, gap } of lines) {
    const x = points.reduce((s, p) => s + p[0], 0) / points.length,
      y = points.reduce((s, p) => s + p[1], 0) / points.length;
    let idx = projected
      ? -1
      : cells.findIndex(([l, t, r, b]) => x >= l && x <= r && y >= t && y <= b);
    let space = !!values[idx];
    if (projected) {
      // Neighbouring SLANet boxes can overlap or have small gaps.
      let distance = Infinity;
      idx = -1;
      for (let i = 0; i < cells.length; i++) {
        const [l, t, r, b] = cells[i];
        if (!(r > l && b > t)) continue;
        const dx = (x - (l + r) / 2) / (r - l),
          dy = (y - (t + b) / 2) / (b - t);
        if (Math.abs(dx) > 0.56 || Math.abs(dy) > 0.56) continue;
        const score = dx * dx + dy * dy;
        if (score < distance) {
          idx = i;
          distance = score;
        }
      }
      if (idx < 0) return null;
      const prev = last[idx];
      if (
        prev &&
        (x < prev.x ||
          Math.abs(y - prev.y) > (cells[idx][3] - cells[idx][1]) * 0.36)
      )
        return null;
      last[idx] = { x, y };
      space = !!prev && gap !== false;
    }
    if (idx >= 0) values[idx] += (space ? " " : "") + text;
  }
  const grid = cleanFragment(data.tokens.join("")).querySelector("table");
  if (
    projected &&
    (!grid ||
      grid.querySelectorAll("td,th").length !== cells.length ||
      cells.length < 4 ||
      values.filter(Boolean).length < cells.length * 0.92)
  )
    return null;
  if (!grid) return data;
  grid
    .querySelectorAll("td,th")
    .forEach((el, i) => (el.textContent = values[i] || ""));
  return { ...data, values, html: grid.outerHTML, textSource: source };
}
// Straighten long arcs around the common seal centre and batch the crops into one OCR input.
async function sealText(
  file: File,
  areas: { points: number[][]; score: number }[],
  signal: AbortSignal,
  report: Report,
) {
  if (!areas.length) return areas;
  if (areas.length > 100) throw Error("印章区域超过 100 个，请裁剪后重试");
  const img = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 120 * Math.min(areas.length, 100);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const all = areas.flatMap((r) => r.points);
  function box(points: number[][]) {
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const [l, t, r, b] = box(all),
    cx = (l + r) / 2,
    cy = (t + b) / 2;
  areas.slice(0, 100).forEach(({ points }, i) => {
    const [x, y, u, v] = box(points),
      w = u - x,
      h = v - y,
      top = i * 120 + 22;
    const sign = (y + v) / 2 < cy ? 1 : -1;
    if (w > 0.55 * (r - l) && h > 0.22 * (b - t) && areas.length > 1) {
      const angles = points.map(([a, b]) =>
        Math.atan2(a - cx, sign * (cy - b)),
      );
      const radii = points.map(([a, b]) => Math.hypot(a - cx, b - cy));
      const inner = Math.min(...radii),
        outer = Math.max(...radii),
        span = Math.max(...angles) - Math.min(...angles);
      const scale = 76 / (outer - inner),
        width = Math.min(
          1150,
          Math.round(span * (inner + outer) * 0.5 * scale),
        );
      for (let j = 0; j < width; j++) {
        const angle = Math.min(...angles) + (span * j) / width;
        ctx.save();
        ctx.translate(22 + j, top);
        ctx.beginPath();
        ctx.rect(0, 0, 1, 76);
        ctx.clip();
        ctx.scale(scale, scale);
        ctx.translate(0, sign === 1 ? outer : -inner);
        ctx.rotate(-angle * sign);
        ctx.drawImage(img, -cx, -cy);
        ctx.restore();
      }
    } else if (w * h > 0)
      ctx.drawImage(img, x, y, w, h, 22, top, Math.min(1150, (w * 76) / h), 76);
  });
  img.close();
  const lines: Line[] = await infer(
    await pngFile(canvas),
    "ocr",
    signal,
    report,
  );
  return areas.map((area, i) => ({
    ...area,
    text: lines
      .filter(
        (row) =>
          Math.floor(
            row.points.reduce((s, p) => s + p[1], 0) / row.points.length / 120,
          ) === i,
      )
      .map((r) => r.text)
      .join(" "),
  }));
}
async function pdfTable(
  data: Table,
  file: File,
  { words, lines, width, height, bbox: [x, y, r, b] }: NativeTable,
) {
  if (!(r > x && b > y)) return null;
  const view = new DataView(await file.slice(0, 24).arrayBuffer());
  const sx = view.getUint32(16) / (r - x),
    sy = view.getUint32(20) / (b - y);
  function project(cx: number, cy: number) {
    return cx >= x && cx <= r && cy >= y && cy <= b
      ? [[(cx - x) * sx, (cy - y) * sy]]
      : null;
  }
  if (words) {
    const parts = [];
    for (const word of words) {
      const points = project((word.l + word.r) / 2, (word.t + word.b) / 2);
      if (!points) continue;
      if (!word.text) {
        parts.length = 0;
        break;
      }
      parts.push({ text: word.text, points, gap: word.gap });
    }
    const result = tableText(data, parts, "pdf");
    if (result) return result;
  }
  if (!lines) return null;
  const parts = [];
  for (const line of lines) {
    const cx = line.points.reduce((s, p) => s + p[0], 0) / line.points.length;
    const cy = line.points.reduce((s, p) => s + p[1], 0) / line.points.length;
    const points = project((1000 * cx) / width, (1000 * cy) / height);
    if (!points) continue;
    if (!(line.confidence >= 0.85) || !line.text) return null;
    parts.push({ text: line.text, points });
  }
  return tableText(data, parts, "page-ocr");
}
async function recognize(
  file: File,
  key: string,
  signal: AbortSignal,
  report: Report,
  native?: NativeTable,
) {
  const data = await infer(file, key, signal, report);
  if (key === "table" && native) {
    const result = await pdfTable(data, file, native);
    if (result) return result;
  }
  if (key === "table")
    return tableText(data, await infer(file, "ocr", signal, report));
  if (key === "seal") return sealText(file, data, signal, report);
  return data;
}
function gestures(
  host: HTMLElement,
  read: () => number,
  apply: (n: number) => void,
) {
  let distance: number | null;
  const zoomAt = (factor: number, x: number, y: number) => {
    const rect = host.getBoundingClientRect(),
      px = x - rect.left,
      py = y - rect.top;
    const left = host.scrollLeft + px,
      top = host.scrollTop + py,
      before = read();
    apply(before * factor);
    host.scrollLeft = (left * read()) / before - px;
    host.scrollTop = (top * read()) / before - py;
  };
  host.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(Math.exp(-Math.sign(e.deltaY) * 0.125), e.clientX, e.clientY);
    },
    { passive: false },
  );
  host.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 2) distance = gap(e.touches);
    },
    { passive: true },
  );
  const gap = ([a, b]: TouchList) =>
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  host.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length !== 2 || !distance) return;
      e.preventDefault();
      const [a, b] = e.touches,
        d = gap(e.touches);
      zoomAt(
        d / distance,
        (a.clientX + b.clientX) / 2,
        (a.clientY + b.clientY) / 2,
      );
      distance = d;
    },
    { passive: false },
  );
  host.addEventListener("touchend", () => (distance = null));
}

export { gestures, recognize, pdfTable, pngFile };
