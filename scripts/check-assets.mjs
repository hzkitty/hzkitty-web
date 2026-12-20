import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Use decimal MB to cover providers with a stricter limit than 25 MiB.
const limit = 25_000_000;
let total = 0;
for (const name of readdirSync("dist", { recursive: true })) {
  const file = join("dist", name);
  const stat = statSync(file);
  if (!stat.isFile()) continue;
  if (stat.size >= limit) throw Error(file + " 超过静态托管大小限制");
  if (name.endsWith(".onnx")) throw Error(file + " 不应包含模型权重");
  total += stat.size;
}
console.log(
  "静态资源检查通过，每个文件均小于 25 MB，总计 " +
    (total / 1048576).toFixed(2) +
    " MiB",
);
