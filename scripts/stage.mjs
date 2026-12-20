import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { routes } from "./resources.mjs";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const gpuWasm = "/gpu/ort-wasm-simd-threaded.asyncify.wasm";
const binary = readFileSync(routes.get(gpuWasm));
const version = createHash("sha256").update(binary).digest("hex").slice(0, 16);
const compressed = "/gpu/ort-" + version + ".bin";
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
  } else if (url === "/sdk/models.js") {
    // The SDK resolves spec.filename against a base. Use its published absolute
    // URL so every worker shares the same SHA-256 checks and Cache Storage key.
    const { default: manifest } = await import(pathToFileURL(source).href);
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
    writeFileSync(dest, "export default " + JSON.stringify(models) + ";\n");
  } else {
    copyFileSync(source, dest);
  }
}
writeFileSync(
  ".staged/_headers",
  "/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Resource-Policy: same-origin\n",
);

await build({
  entryPoints: ["src/client/document-worker.ts", "src/client/layout-worker.ts"],
  outdir: ".staged/assets",
  define: { GPU_WASM_URL: JSON.stringify(compressed) },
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
