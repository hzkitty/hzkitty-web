import type { Controller } from "./runtime";
type Bench = React.RefObject<Controller<"workbench"> | null>;
import { useRef, useState, type SubmitEvent } from "react";

const fields = [
  ["tables", "表格识别"],
  ["formulas", "公式识别"],
  ["seals", "印章识别"],
  ["accelerate", "WebGPU 推理加速"],
] as const;
const defaults = {
  tables: true,
  formulas: true,
  seals: true,
  accelerate: true,
  range: "",
};

export function openSettings(bench: Bench) {
  const dialog = document.querySelector<HTMLDialogElement>("#config")!;
  dialog.querySelector("#apply")!.textContent = bench.current?.hasPages()
    ? "应用并重新解析"
    : "应用";
  dialog.showModal();
}

export function Settings({ bench }: { bench: Bench }) {
  const saved = useRef(defaults);
  const range = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(defaults);
  function apply(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      bench.current?.validateRange();
    } catch (error) {
      range.current?.setCustomValidity((error as Error).message);
      range.current?.reportValidity();
      return;
    }
    saved.current = { ...draft, range: draft.range.trim() };
    event.currentTarget.closest("dialog")?.close();
    bench.current?.reparse();
  }
  return (
    <dialog
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      onClose={() => {
        setDraft(saved.current);
        range.current?.setCustomValidity("");
      }}
      id="config"
      aria-labelledby="config-title"
    >
      <form
        id="options"
        onSubmit={apply}
        onReset={(e) => {
          e.preventDefault();
          setDraft(defaults);
          range.current?.setCustomValidity("");
        }}
      >
        <div className="config-head">
          <h2 id="config-title">解析设置</h2>
          <button
            type="button"
            aria-label="关闭设置"
            id="dismiss"
            onClick={(e) => e.currentTarget.closest("dialog")?.close()}
          >
            ×
          </button>
        </div>
        <div className="config-body">
          <h3>PDF 与图片</h3>
          {fields.map(([id, label]) => (
            <label key={id}>
              {label}
              <input
                id={id}
                type="checkbox"
                role="switch"
                checked={draft[id]}
                onChange={(e) =>
                  setDraft({ ...draft, [id]: e.currentTarget.checked })
                }
              />
            </label>
          ))}
          <p>
            支持 WebGPU 时默认加速版面、OCR 和表格。公式编码在 GPU 空闲时启用加速。失败时回退到
            CPU。部分设备上可能更慢，识别结果也可能略有差异。
          </p>
          <h3>PDF 页码</h3>
          <input
            id="range"
            ref={range}
            value={draft.range}
            onChange={(e) => {
              e.currentTarget.setCustomValidity("");
              setDraft({ ...draft, range: e.currentTarget.value });
            }}
            aria-label="PDF 页码"
            placeholder="全部"
            autoComplete="off"
          />
          <p>留空解析全部页，也可输入单页或连续范围，如 2 或 2-5。</p>
        </div>
        <div className="config-actions">
          <button type="reset">恢复默认</button>
          <button id="apply">应用</button>
        </div>
      </form>
    </dialog>
  );
}
