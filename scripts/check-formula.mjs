// Run after staging with the original rapid_formula_m.onnx as the argument.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const worker = readFileSync(".staged/sdk/extras-worker.mjs", "utf8");
const file = worker.match(/import\("\.\/(formula-[a-f0-9]+\.mjs)"\)/)?.[1];
assert.ok(file, "Missing formula transform in staged worker");
assert.equal(worker.match(/InferenceSession\.create\(inputBytes,/g)?.length, 1);
assert.match(worker, /openFormula\(ort, cpu, bytes, models\.formula\.sha256\)\s*: await cpu\.InferenceSession\.create\(inputBytes,/);
assert.match(worker, /import\("\.\/formula-fp16-[a-f0-9]+\.mjs"\)/);
const { plan, compactFormula } = await import(pathToFileURL(resolve(".staged/sdk", file)));
const bytes = readFileSync(process.argv[2]);
assert.equal(sha(bytes), plan.sha);
assert.equal(compactFormula(bytes, "unknown", plan), bytes);
assert.equal(sha(bytes), plan.sha);
const out = compactFormula(bytes, plan.sha, plan);
assert.equal(out.buffer, bytes.buffer);
assert.equal(sha(out), "074fb3497f37fbb65598772d82853d014f2e59b0c0d53fc19cf05081b465b47a");
console.log("Verified staged formula model and version guard");
