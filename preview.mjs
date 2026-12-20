// Local preview only. Expose just the frontend, installed SDK and selected model weights.
import { createServer } from "node:http";
import { createReadStream, statSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, extname } from "node:path";
import { routes } from "./scripts/resources.mjs";
const root = fileURLToPath(new URL(".", import.meta.url));
// Only the standalone HTML prototype uses local weights.
const repo = resolve(process.env.RAPIDDOC_ROOT || resolve(root, "../RapidDoc"));
const modelRoot =
  process.env.RAPIDDOC_MODELS || resolve(repo, "experiments/wasm-probe/assets");
for (const task of ["det", "rec"]) {
  const name = "PP-OCRv6_" + task + "_small.onnx";
  routes.set("/models/" + name, resolve(modelRoot, name));
}
for (const filename of [
  "rapid_orientation.onnx",
  "pp-ocrv4_mobile_seal_det.onnx",
  "rapid_formula_m.onnx",
  "slanet-plus.onnx",
]) {
  routes.set(
    "/models/" + filename,
    resolve(
      process.env.RAPIDDOC_EXTRA_MODELS ||
        resolve(repo, "bindings/wasm/target/models"),
      filename,
    ),
  );
}
routes.set(
  "/models/pp_doclayoutv4.onnx",
  process.env.RAPIDDOC_LAYOUT ||
    resolve(repo, "build/v4-modelscope-verify/remote-pp_doclayoutv4.onnx"),
);
routes.set("/", resolve(root, "pixel.html"));
for(const name of readdirSync(root))
  if(name.endsWith(".html")) routes.set("/"+name,resolve(root,name));
const types = {
  ".png": "image/png",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
};
const host = "127.0.0.1",
  port = 4287;
createServer((req, res) => {
  if (
    req.headers.host !== host + ":" + port ||
    !["GET", "HEAD"].includes(req.method)
  )
    return res.writeHead(403).end();
  const file = routes.get(req.url.split("?")[0]);
  if (!file || !statSync(file, { throwIfNoEntry: false })?.isFile())
    return res.writeHead(404).end();
  res.writeHead(200, {
    "Content-Type": types[extname(file)],
    "Content-Length": statSync(file).size,
    "Cache-Control": "no-store",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(file);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}).listen(port, host, () =>
  console.log("HZKitty  http://" + host + ":" + port + "/rapiddoc.html"),
);
