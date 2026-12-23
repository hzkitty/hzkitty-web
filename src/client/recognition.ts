import type { Report, Table, Line, TableInput } from "./types";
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
function renderTable(data: Table, source: string) {
  if (!data.html || !data.values)
    throw Error("Invalid table result. Check the WASM SDK version.");
  return { ...data, textSource: source };
}

function ocrToken({ points, text }: Line) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return { text, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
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
          row.confidence >= 0.5 && Math.floor(
            row.points.reduce((s, p) => s + p[1], 0) / row.points.length / 120,
          ) === i,
      )
      .map((r) => r.text)
      .join(" "),
  }));
}
async function recognize(
  file: File,
  key: string,
  signal: AbortSignal,
  report: Report,
  table?: TableInput,
  lane = 0,
  cpuOnly = false,
) {
  if (key === "table") {
    if (table) return infer(file, key, signal, report, table.tokens);
    // Standalone table images have no PDF region plan.
    const lines: Line[] = await infer(file, "ocr", signal, report);
    const data = await infer(file, key, signal, report, lines.map(ocrToken));
    return renderTable(data, "ocr");
  }
  const data = await infer(file, key, signal, report, undefined, lane, cpuOnly);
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

export { gestures, recognize, pngFile };
