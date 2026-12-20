// Match the pinned WASM SDK's cache keys. A corrupt entry will be downloaded again.
const sizes = {
  det: 9880512,
  rec: 21234343,
  layout: 134076426,
  table: 7758305,
  formula: 143920097,
  seal: 4826518,
  orientation: 6783084,
};
type Role = keyof typeof sizes;
const tasks: Record<string, Role[]> = {
  document: ["layout", "det", "rec", "table", "formula", "seal"],
  ocr: ["det", "rec"],
  table: ["table", "det", "rec"],
  seal: ["seal", "det", "rec"],
  layout: ["layout"],
  formula: ["formula"],
  orientation: ["orientation"],
};
let checking = false;
async function missing(roles: Role[]) {
  try {
    const { default: manifest } = await import(
      /* @vite-ignore */ String("/sdk/models.js")
    );
    const cache = await caches.open("rapiddoc-ocr-v1");
    const needed: Role[] = [];
    for (const role of roles) {
      const hash = manifest[role].sha256;
      const hit = await cache.match("/.rapiddoc/" + hash);
      if (hit) {
        const bytes = await hit.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        if (
          Array.from(new Uint8Array(digest), (b) =>
            b.toString(16).padStart(2, "0"),
          ).join("") === hash
        )
          continue;
      }
      needed.push(role);
    }
    return needed;
  } catch {
    return roles;
  }
}
export async function confirmModels(task: string) {
  if (checking) return false;
  checking = true;
  try {
    const roles = await missing(tasks[task]);
    if (!roles.length) return true;
    const mb = (roles.reduce((sum, key) => sum + sizes[key], 0) / 1e6).toFixed(
      1,
    );
    const box = document.createElement("dialog");
    box.className = "model-consent";
    box.setAttribute("aria-labelledby", "consent-title");
    box.innerHTML = `<form method="dialog">
      <h2 id="consent-title">下载识别模型？</h2>
      <p>本次将按需从 ModelScope 下载模型，最多约 <strong>${mb} MB</strong>。建议使用 Wi-Fi。</p>
      <p>文件在本机解析。模型会尽量缓存在浏览器中，清理缓存后需要重新下载。</p>
      <div><button value="no" autofocus>取消</button><button value="yes">确认下载</button></div>
    </form>`;
    document.body.append(box);
    return await new Promise<boolean>((resolve) => {
      box.onclose = () => {
        box.remove();
        resolve(box.returnValue === "yes");
      };
      box.showModal();
    });
  } finally {
    checking = false;
  }
}
