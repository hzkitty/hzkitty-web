import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const args = process.argv.slice(2);
if (args.includes("--check-if-linked") && !process.env.RAPIDDOC_ROOT) process.exit(0);
const check = args.includes("--check") || args.includes("--check-if-linked");
const root = resolve(process.env.RAPIDDOC_ROOT || "../RapidDoc");
const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const load = name => JSON.parse(read("src/components/" + name + ".json"));
const source = name => read(resolve(root, name));
const release = {
  python: source("rapid_doc/version.py").match(/^__version__\s*=\s*"([\d.]+)"/m)[1],
  sdk: JSON.parse(source("bindings/node/package.json")).version,
};
assert.match(source("Cargo.toml"), new RegExp('^version = "' + release.sdk.replaceAll(".", "\\.") + '"$', "m"));
const sdk = load("sdk");
for (const item of sdk) {
  assert.equal(item.install.match(/\d+\.\d+\.\d+/g)?.length, 1, item.name);
  item.install = item.install.replace(/\d+\.\d+\.\d+/, item.path ? release.sdk : release.python);
}
const readme = source("README.md");
const bench = load("bench").filter(([name]) => name !== "RapidDoc" && !name.startsWith("RapidDoc ("));
const scores = ["Rust", "Python"].map(engine => {
  const line = readme.split("\n").find(s => s.startsWith("| " + engine + " | **") && s.endsWith(" s |"));
  assert.ok(line, "Missing OmniDocBench row: " + engine);
  const values = line.split("|").slice(2, 8).map(v => v.replaceAll("*","").trim());
  assert.ok(values.length === 6 && values.every(v => /^\d+\.\d+$/.test(v)));
  return { engine, values };
});
const best = scores.reduce((a, b) => Number(b.values[0]) > Number(a.values[0]) ? b : a);
release.engine = best.engine;
const index = bench.findIndex(row => Number(row[3]) < Number(best.values[0]));
bench.splice(index < 0 ? bench.length : index, 0, ["RapidDoc", "Pipeline Tools", "-", ...best.values]);
for (const [name, data] of Object.entries({release, sdk, bench})) {
  if (check) assert.deepEqual(load(name), data, name + " 过期，请执行 npm run sync:release");
  else writeFileSync("src/components/" + name + ".json", JSON.stringify(data, null, 2) + "\n");
}
console.log(release, best.values[0]);
