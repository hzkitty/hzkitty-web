import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const root = fileURLToPath(new URL("../", import.meta.url));
export const sdkRoot = resolve(process.env.RAPIDDOC_WASM_DIR || resolve(root, ".local-sdk"));
const target = resolve(sdkRoot, "target");
const pack = JSON.parse(
  readFileSync(resolve(target, "release-pack.json")),
);
pack.dir = resolve(target, pack.dir);
pack.archive = resolve(target, pack.archive);
if (
  pack.name !== "rapiddoc-wasm" ||
  "sha512-" +
    createHash("sha512").update(readFileSync(pack.archive)).digest("base64") !==
    pack.integrity
)
  throw Error("本地 WASM 候选包校验失败");
const routes = new Map();
for (const dir of ["assets/"])
  for (const name of readdirSync(resolve(root, dir))) {
    if (/\.(css|js|txt)$/.test(name))
      routes.set("/" + dir + name, resolve(root, dir, name));
  }
for (const file of JSON.parse(readFileSync(resolve(pack.dir, "package.json")))
  .files) {
  if (/^dist\/[\w./-]+\.(m?js|wasm)$/.test(file))
    routes.set("/sdk/" + file.slice(5), resolve(pack.dir, file));
}
const pdf = new WebAssembly.Module(readFileSync(routes.get("/sdk/pdf/rapiddoc_web_pdf_bg.wasm")));
if (!WebAssembly.Module.exports(pdf).some(({ name }) => name === "pdfdocument_parse_page"))
  throw Error("请重新构建含 PdfDocument 的 RapidDoc WASM SDK");
// Optional WebGPU build from the same pinned ORT Web package as the SDK.
for (const file of [
  "ort.webgpu.min.mjs",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
]) {
  routes.set(
    "/gpu/" + file,
    resolve(sdkRoot, "node_modules/onnxruntime-web/dist", file),
  );
}
for (const file of readdirSync(resolve(root, "samples")))
  if (file.endsWith(".webp") && !file.endsWith("-page.webp") && !/-fig-\d+\.webp$/.test(file))
    routes.set("/samples/" + file, resolve(root, "samples", file));
export { routes };
