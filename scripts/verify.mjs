import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";

const repo = resolve(process.env.RAPIDDOC_ROOT || "../RapidDoc");
const { chromium } = createRequire(resolve(process.env.RAPIDDOC_WASM_DIR || ".local-sdk", "package.json"))(
  "playwright-core",
);
const base = process.env.SITE_URL || "http://127.0.0.1:4322/";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [],
    weights = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (!r.redirectedFrom() && new URL(r.url()).pathname.endsWith(".onnx"))
      weights.push(r.url());
  });
  const go = async (name) => {
    const response = await page.goto(new URL(name, base).href);
    assert(response.ok());
    assert(!new URL(page.url()).pathname.endsWith(".html"));
    assert.equal(await page.locator('a[href*=".html"]').count(), 0);
    if (/playground|models/.test(name)) {
      await page.waitForFunction(() => !!document.body.dataset.ready);
      assert(await page.evaluate(() => crossOriginIsolated));
    }
  };
  await go("");
  await page.click(".mascot");
  assert.match(await page.innerText(".bubble"), /喵/);
  await page.click('[data-sample="1"]');
  assert.match(await page.innerText(".file"), /比亚迪2025Q1财报摘要/);
  await go("/rapiddoc");
  await page.click('[data-sample="2"]');
  await page.click(".original button:nth-of-type(3)");
  assert.equal(await page.locator(".reading .marked").count(), 1);
  await page.click("[data-view=markdown]");
  await page.getByRole("button",{name:"Rust",exact:true}).click();
  assert.match(await page.innerText(".snippet:not([hidden]) pre"), /cargo add/);
  await page.click("#try");
  await page.waitForFunction(() => document.body.dataset.ready === "workbench");
  assert.equal(new URL(page.url()).hash, "#formula");
  await page.click('[data-id="finance"]');
  assert.equal(await page.innerText("#kind"), "PDF");
  await go("/models");
  assert.equal(await page.locator(".models button").count(), 6);
  await page.click("[data-key=formula]");
  await page.waitForFunction(
    () =>
      location.hash === "#formula" &&
      document.querySelector("[data-key=formula]").ariaPressed === "true",
  );
  await page.waitForFunction(
    () =>
      document.querySelector("#image").naturalWidth > 0 &&
      document.querySelector("#result math"),
  );
  await page.click("[data-tab=json]");
  assert.equal(
    await page.getAttribute("[data-tab=json]", "aria-pressed"),
    "true",
  );
  await go("/playground");
  await page.click("[data-mode=md]");
  assert.equal(
    await page.getAttribute("[data-mode=md]", "aria-pressed"),
    "true",
  );
  const width = () => page.locator(".viewer").evaluate((el) => el.clientWidth);
  const before = await width();
  const box = await page.locator("#split").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x - 80, box.y + 90, { steps: 4 });
  await page.mouse.up();
  assert((await width()) < before);
  await page.dblclick("#split");
  await page.press("#split", "ArrowLeft");
  assert((await width()) < before);
  await page.dblclick("#split");
  assert.equal(await width(), before);
  await page.click("#configure");
  await page.locator("#seals").uncheck();
  await page.fill("#range", "9-2");
  await page.click("#apply");
  assert(await page.locator("#config").isVisible());
  await page.click("#dismiss");
  await page.click("#configure");
  assert(await page.isChecked("#seals"));
  await page.fill("#range", "6");
  await page.click("#apply");
  assert.deepEqual(weights, []);
  const approve = async () => {
    const dialog = page.locator(".model-consent[open]");
    await dialog.locator('[value="yes"]').click({timeout:120000});
    await dialog.waitFor({state:"hidden"});
  };
  await page.setInputFiles(
    "#file",
    resolve(repo, "demo/pdfs/示例1-论文模板.pdf"),
  );
  await approve(); // Layout
  await approve(); // RapidFormula-PDF, only after extracting eligible glyphs
  await page.waitForFunction(
    () => document.querySelectorAll("#result math").length === 5,
    null,
    { timeout: 180000 },
  );
  await page.waitForSelector(".task-progress", { state: "hidden" });
  assert.equal(await page.locator("#result section").count(), 1);
  assert.equal(await page.locator("#result math:not([display])").count(), 1);
  assert.deepEqual(
    (await page.locator("#result mtext").allTextContents()).filter((s) =>
      /^\(2\.\d\)$/.test(s.trim()),
    ),
    ["(2.1)", "(2.2)", "(2.3)"],
  );
  const expected = await page.evaluate(async () => {
    const { default: manifest } = await import("/sdk/models.js");
    return [manifest.layout, manifest.formula_pdf].map((m) => m.url);
  });
  for (const url of expected)
    assert(weights.includes(url), "未请求模型 " + url);
  assert(!weights.some(url => url.endsWith("/rapid_formula_m.onnx")), "第 6 页不需要视觉回退");
  assert(
    weights.every((url) => new URL(url).origin === "https://www.modelscope.cn"),
  );
  const requests = weights.length;
  console.log("首次解析后",weights,await page.evaluate(async()=>[
    await navigator.storage.estimate(),(await (await caches.open("rapiddoc-ocr-v1")).keys()).map(k=>k.url.slice(-8))
  ]));
  // Re-open the document in a fresh page so only persistent model storage
  // can bypass the network, not a live inference session.
  await page.reload();
  await page.waitForFunction(() => !!document.body.dataset.ready);
  await page.click("#configure");
  await page.fill("#range", "6");
  await page.click("#apply");
  await page.setInputFiles(
    "#file",
    resolve(repo, "demo/pdfs/示例1-论文模板.pdf"),
  );

  await page.waitForFunction(
    () => document.querySelectorAll("#result math").length === 5,
    null,
    { timeout: 180000 },
  );
  await page.waitForSelector(".task-progress", { state: "hidden" });
  assert.deepEqual(weights.slice(requests), []);
  console.log("魔搭下载与缓存复用通过", weights);
  await page.click("#save");
  const wait = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Markdown", exact: true })
    .last()
    .click();
  const md = await readFile(await (await wait).path(), "utf8");
  assert(md.includes("\\tag{2.3}") && md.includes("行内公式如 $E"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click("#source-toggle");
  assert.equal(await page.getAttribute("body", "data-pane"), "source");
  await page.click("#result-toggle");
  assert.equal(await page.getAttribute("body", "data-pane"), "result");
  assert.deepEqual(errors, []);
  console.log(
    "OK · 导航、示例、分栏、设置、移动端、PDF 第 6 页、公式和 Markdown 下载",
  );
} finally {
  await browser.close();
}
