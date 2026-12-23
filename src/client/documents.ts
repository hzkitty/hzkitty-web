import examples from "./samples.json";
export type Example = (typeof examples)[number];
function paper(doc: Example) {
  return `<img src="/examples/${doc.id}-page.webp" alt="${doc.label}第 ${doc.page} 页" decoding="async" style="width:100%;height:auto;display:block">`;
}
function toMarkdown(doc: Example) {
  return doc.markdown;
}
async function copyText(value: string, btn: HTMLButtonElement) {
  const saved = btn.innerHTML;
  try {
    await navigator.clipboard.writeText(value);
    btn.textContent = "已复制";
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    if (!ok) prompt("请手动复制", value);
    btn.textContent = ok ? "已复制" : "手动复制";
  }
  btn.disabled = true;
  setTimeout(() => {
    btn.innerHTML = saved;
    btn.disabled = false;
  }, 1400);
}

export { examples, paper, toMarkdown, copyText };
