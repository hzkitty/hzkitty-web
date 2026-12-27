// Match the pinned WASM SDK's cache keys. A corrupt entry will be downloaded again.
const sizes = {
  det: 9880512,
  rec: 21234343,
  layout: 134076426,
  table: 43789130,
  table_head: 4194299,
  formula: 143920097,
  formula_pdf: 25539455,
  seal: 4826518,
  orientation: 6783084,
};
type Role = keyof typeof sizes;
const tasks: Record<string, Role[]> = {
  image: ["layout", "det", "rec"],
  ocr: ["det", "rec"],
  table: ["table", "table_head"],
  tableWithText: ["table", "table_head", "det", "rec"],
  seal: ["seal"],
  layout: ["layout"],
  formula: ["formula"],
  formula_pdf: ["formula_pdf"],
  orientation: ["orientation"],
};
// Two PDF workers can request OCR at the same time. Share a decision only
// within this parse. A subsequent file must check the actual cache again.
const decisions = new WeakMap<AbortSignal, Map<Role, boolean>>();
const cachedFormula = new WeakSet<AbortSignal>();
export function canShareFormula(signal: AbortSignal) {
  return cachedFormula.has(signal);
}
let queue = Promise.resolve();
export function confirmModels(task: string, signal: AbortSignal) {
  const run = queue.then(async () => {
    signal.throwIfAborted();
    const known = decisions.get(signal) ?? new Map<Role, boolean>();
    decisions.set(signal, known);
    const roles = tasks[task];
    if (roles.some((role) => known.get(role) === false)) return false;
    const pending = roles.filter((role) => !known.has(role));
    if (!pending.length) return true;
    const needed = await missing(pending);
    signal.throwIfAborted();
    if (task === "formula" && !needed.length) cachedFormula.add(signal);
    const ok = !needed.length || (await ask(needed, signal));
    for (const role of pending) known.set(role, ok || !needed.includes(role));
    return ok;
  });
  queue = run.then(
    () => {},
    () => {},
  );
  return run;
}
export async function isCached(role: Role) {
  return (await missing([role])).length === 0;
}
// Absolute URLs keep Vite from appending ?import to public SDK modules.
async function missing(roles: Role[]) {
  try {
    const { default: manifest } = await import(
      /* @vite-ignore */ new URL("/sdk/models.js", location.origin).href
    );
    const cache = await caches.open("rapiddoc-ocr-v1");
    const needed: Role[] = [];
    for (const role of roles) {
      const hash = manifest[role].sha256;
      const hit = await cache.match("/.rapiddoc/" + hash);
      if (hit) {
        // Avoid re-reading and SHA-256 hashing 300+ MB on the main thread;
        // the worker's loadModel still verifies full SHA-256 before loading.
        const size = (await hit.blob()).size;
        if (size === sizes[role]) continue;
      }
      needed.push(role);
    }
    return needed;
  } catch {
    return roles;
  }
}
async function ask(roles: Role[], signal: AbortSignal) {
  const mb = (roles.reduce((sum, key) => sum + sizes[key], 0) / 1e6).toFixed(1);
  const box = document.createElement("dialog");
  box.className = "model-consent";
  box.setAttribute("aria-labelledby", "consent-title");
  box.innerHTML = `<form method="dialog">
      <h2 id="consent-title">下载${roles.includes("formula_pdf") ? "电子版公式模型 RapidFormula-PDF" : roles.includes("formula") ? "视觉公式模型 RapidFormula-M" : "识别模型"}？</h2>
      <p>本次将按需从 ModelScope 下载模型，最多约 <strong>${mb} MB</strong>。建议使用 Wi-Fi。</p>
      <p>文件在本机解析。模型会尽量缓存在浏览器中，清理缓存后需要重新下载。</p>
      <div><button value="no" autofocus>取消</button><button value="yes">确认下载</button></div>
    </form>`;
  document.body.append(box);
  return await new Promise<boolean>((resolve) => {
    const cancel = () => box.close("no");
    signal.addEventListener("abort", cancel, { once: true });
    box.onclose = () => {
      signal.removeEventListener("abort", cancel);
      box.remove();
      resolve(box.returnValue === "yes");
    };
    box.showModal();
  });
}
