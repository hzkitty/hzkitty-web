const modelSpecs = {
  ocr: [
    "文字识别",
    "PP-OCRv6 Small",
    "31.1 MB",
    "columns",
    "按行提取文字，查看坐标与置信度。",
    "M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 9h8m-4 0v7",
  ],
  layout: [
    "版面分析",
    "PP-DocLayoutV4",
    "134.1 MB",
    "columns",
    "定位标题、正文与图表，按区域裁图。",
    "M3 4h18v16H3zM3 10h18M10 10v10",
  ],
  table: [
    "表格结构",
    "SLANet-plus",
    "38.9 MB",
    "table",
    "识别单元格与文字，导出 HTML 表格。",
    "M3 4h18v16H3zM3 9h18M3 14h18M9 9v11M15 9v11",
  ],
  formula: [
    "公式识别",
    "RapidFormula-M",
    "143.9 MB",
    "formula",
    "将单张公式图片转换为 LaTeX。",
    "M18 6V4H5l7 8-7 8h13v-2",
  ],
  seal: [
    "印章识别",
    "PP-OCRv4 Seal Det",
    "35.9 MB",
    "seal_text_det",
    "检测印章区域并识别文字，分数表示检测置信度。",
    "M4 20h16M4 16h16v-3l-6-2V8a3.5 3.5 0 1 0-4 0v3l-6 2z",
  ],
  orientation: [
    "方向识别",
    "RapidOrientation",
    "6.8 MB",
    "table_10_90",
    "判断旋转方向，对照原图与校正结果。",
    "M4 9a9 9 0 1 1 1 9M4 3v6h6M10 9h5v7h-5z",
  ],
};
function runLayout(file, signal, report) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("assets/layout-worker.js", { type: "module" });
    function finish(error, data) {
      worker.terminate();
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(data);
    }
    function abort() {
      finish(signal.reason);
    }
    worker.onerror = worker.onmessageerror = () =>
      finish(Error("版面引擎加载失败"));
    worker.onmessage = ({ data }) => {
      if (data.progress) report(data.progress);
      else finish(data.error ? Error(data.error) : null, data.result);
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.postMessage(file);
  });
}
async function infer(file, key, signal, onProgress) {
  signal.throwIfAborted();
  if (key === "layout") return runLayout(file, signal, onProgress);
  const sdk = await import("/sdk/index.js");
  signal.throwIfAborted();
  const modelBaseUrl = "/models/";
  let state = recognizers.get(signal);
  if (!state) {
    state = {};
    recognizers.set(signal, state);
    signal.addEventListener("abort", () => releaseRecognizers(signal), {
      once: true,
    });
  }
  if (key === "ocr") {
    state.engine ??= sdk.createEngine({ modelBaseUrl });
    return (await state.engine.parse(file, { signal, onProgress })).middle_json
      .lines;
  }
  state.extras ??= sdk.createImageAnalyzer();
  return state.extras.analyzeImage(file, key, {
    signal,
    onProgress,
    modelBaseUrl,
  });
}
const recognizers = new WeakMap();
function releaseRecognizers(signal) {
  const state = recognizers.get(signal);
  state?.extras?.dispose();
  state?.engine?.dispose();
  recognizers.delete(signal);
}
