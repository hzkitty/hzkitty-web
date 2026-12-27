import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { routes } from "./resources.mjs";
import { layoutBridge } from "./layout-conv.mjs";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const gpuWasm = "/gpu/ort-wasm-simd-threaded.asyncify.wasm";
const binary = readFileSync(routes.get(gpuWasm));
const version = createHash("sha256").update(binary).digest("hex").slice(0, 16);
const compressed = "/gpu/ort-" + version + ".bin";
const fp16Code = readFileSync("scripts/layout-fp16.mjs", "utf8");
const layoutFp16Plan = readFileSync("scripts/layout-fp16.json", "utf8");
const layoutFp16Id = createHash("sha256").update(layoutFp16Plan).update(fp16Code).digest("hex").slice(0, 16);
const layoutFp16Url = "/sdk/layout-fp16-" + layoutFp16Id + ".mjs";
mkdirSync(join(".staged", "sdk"), { recursive: true });
rmSync(join(".staged", "samples"), { recursive: true, force: true });
writeFileSync(join(".staged", layoutFp16Url), fp16Code + "\nexport const plan = " + layoutFp16Plan + ";\n");
for (const name of readdirSync(join(".staged", "sdk"))) {
  if (/^(layout|formula)-fp16-[a-f0-9]{16}\.mjs$/.test(name) && "/sdk/" + name !== layoutFp16Url)
    rmSync(join(".staged", "sdk", name));
}
for (const [url, source] of routes) {
  if (
    url.startsWith("/assets/") &&
    url.endsWith(".js") &&
    ![
      "/assets/pptx-worker.js",
      "/assets/markdown-it.min.js",
      "/assets/katex.min.js",
      "/assets/purify.min.js",
      "/assets/fflate.js",
    ].includes(url)
  )
    continue;
  const dest = join(".staged", url);
  mkdirSync(dirname(dest), { recursive: true });
  if (url === gpuWasm) {
    // Store the gzip stream as an opaque asset. No host-specific encoding rules.
    writeFileSync(join(".staged", compressed), gzipSync(binary));
    rmSync(dest, { force: true });
    for (const name of readdirSync(".staged/gpu")) {
      if (/^ort-[a-f0-9]{16}\.bin$/.test(name) && "/gpu/" + name !== compressed)
        rmSync(join(".staged/gpu", name));
    }
  } else if (url === "/gpu/ort-wasm-simd-threaded.asyncify.mjs") {
    writeFileSync(dest, layoutBridge(readFileSync(source, "utf8"), version));
  } else if (url === "/sdk/extras-worker.mjs") {
    let patched = readFileSync(source, "utf8").replace(/\r\n/g, "\n");
    const workerHash = createHash("sha256").update(patched).digest("hex");
    if (![
      "72ce00bf62b0e9592f05645a194dcc68f373eefc3586e5b75434ac0f235475a6",
      "aa531b312b47fd978744a181d7c093543fe26d3ac3b2ee132d2609efddab3109",
    ].includes(workerHash)) throw Error("Review formula acceleration for extras-worker " + workerHash);
    // Only the pinned website worker can use this layout of the formula model.
    const plan = readFileSync("scripts/formula-channels.json", "utf8");
    const code = readFileSync("scripts/formula-compact.mjs", "utf8");
    const id = createHash("sha256").update(plan).update(code).digest("hex").slice(0, 16);
    const file = "formula-" + id + ".mjs";
    writeFileSync(join(dirname(dest), file), code + "\nexport const plan = " + plan);
    const f16Plan = readFileSync("scripts/formula-fp16.json", "utf8");
    const f16Id = createHash("sha256").update(f16Plan).update(fp16Code).digest("hex").slice(0, 16);
    const f16File = "formula-fp16-" + f16Id + ".mjs";
    writeFileSync(join(dirname(dest), f16File), fp16Code + "\nexport const plan = " + f16Plan + ";\n");
    // The PDF formula decoder has a separate CPU session and must keep its own bytes.
    const marker = `const session = gpu
        ? await openFormula(ort, cpu, bytes, models.formula.sha256)
        : await cpu.InferenceSession.create(bytes, { executionProviders: ["wasm"] });`;
    if (patched.split(marker).length !== 2) throw Error("Unexpected formula session in extras-worker");
    const openFormulaOld = `async function openFormula(ort, cpu, bytes, hash) {
  const encoder = await ort.InferenceSession.create(gpuGraph("encoder", bytes, hash), {
    executionProviders: ["webgpu"],
  });
  let decoder;
  try {
    decoder = await cpu.InferenceSession.create(gpuGraph("decoder", bytes, hash), {
      executionProviders: ["wasm"],
    });
  } catch (error) {
    await encoder.release();
    throw error;
  }`;
    const openFormulaNew = `async function openFormula(ort, cpu, bytes, hash) {
  const encBytes = await (async () => {
    try {
      const a = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
      if (a?.features?.has("shader-f16")) {
        const m = await import("./${f16File}");
        const built = m.buildLayoutFp16(bytes, hash, m.plan);
        if (built) return built;
      }
    } catch {}
    return gpuGraph("encoder", bytes, hash);
  })();
  const encoder = await ort.InferenceSession.create(encBytes, {
    executionProviders: ["webgpu"],
  });
  let decoder;
  try {
    decoder = await cpu.InferenceSession.create(gpuGraph("decoder", bytes, hash), {
      executionProviders: ["wasm"],
    });
  } catch (error) {
    await encoder.release();
    throw error;
  }`;
    if (!patched.includes(openFormulaOld)) throw Error("Unexpected extras-worker.mjs openFormula");
    patched = patched.replace(openFormulaOld, openFormulaNew);
    patched = patched.replace(marker, `let inputBytes = bytes;
      if (!gpu && task === "formula" && models.formula.sha256 === "${JSON.parse(plan).sha}") {
        const patch = await import("./${file}").catch(() => null);
        if (patch) inputBytes = patch.compactFormula(bytes, models.formula.sha256, patch.plan);
      }
      ${marker.replace("create(bytes,", "create(inputBytes,")}`);
    writeFileSync(dest, patched);
  } else if (url === "/sdk/models.js") {
    // The SDK resolves spec.filename against a base. Use its published absolute
    // URL so every worker shares the same SHA-256 checks and Cache Storage key.
    const { default: manifest } = await import(pathToFileURL(source).href);
    if (!manifest.formula_pdf)
      throw Error("请使用包含 RapidFormula-PDF 的 RapidDoc WASM SDK 构建网站");
    const models = {};
    for (const [role, spec] of Object.entries(manifest)) {
      const remote = new URL(spec.url);
      if (
        remote.origin !== "https://www.modelscope.cn" ||
        !remote.pathname.endsWith("/" + spec.filename) ||
        !/^[a-f0-9]{64}$/.test(spec.sha256)
      )
        throw Error("无效的魔搭模型清单条目 " + role);
      models[role] = { ...spec, filename: remote.href };
    }
    writeFileSync(dest, "export const gpuWasmUrl = " + JSON.stringify(compressed) + ";\nexport default " + JSON.stringify(models) + ";\n");
  } else {
    copyFileSync(source, dest);
  }
}
writeFileSync(
  ".staged/_headers",
  "/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Resource-Policy: same-origin\n",
);
copyFileSync("assets/favicon.svg", ".staged/favicon.svg");
copyFileSync("assets/favicon.ico", ".staged/favicon.ico");

await build({
  entryPoints: ["src/client/document-worker.ts", "src/client/layout-worker.ts"],
  outdir: ".staged/assets",
  define: {
    GPU_WASM_URL: JSON.stringify(compressed),
    LAYOUT_FP16_URL: JSON.stringify(layoutFp16Url),
  },
  format: "esm",
  target: "es2022",
});

await build({
  entryPoints: ["src/client/office.ts"],
  bundle: true,
  format: "esm",
  minify: true,
  outfile: ".staged/assets/office.js",
});
