import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const root = fileURLToPath(new URL("../", import.meta.url));
const repo = resolve(process.env.RAPIDDOC_ROOT || resolve(root, "../RapidDoc"));
const pack = JSON.parse(
  readFileSync(resolve(repo, "bindings/wasm/target/release-pack.json")),
);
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
// Optional WebGPU build from the same pinned ORT Web package as the SDK.
for (const file of [
  "ort.webgpu.min.mjs",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
]) {
  routes.set(
    "/gpu/" + file,
    resolve(repo, "bindings/wasm/node_modules/onnxruntime-web/dist", file),
  );
}
for (const file of readdirSync(resolve(root, "samples")))
  if (file.endsWith(".png") && !file.endsWith("-page.png") && file !== "ridge-art.png")
    routes.set("/samples/" + file, resolve(root, "samples", file));
export { routes };
