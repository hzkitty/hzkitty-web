import type { Progress } from "./types";
interface Snapshot {
  started: number;
  label: string;
  value?: number;
}
let current: Snapshot | null = null;
const listeners = new Set<() => void>();
function publish(next: Snapshot | null) {
  current = next;
  listeners.forEach((notify) => notify());
}
export const progressUI = {
  subscribe(notify: () => void) {
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
    };
  },
  snapshot: () => current,
  start(label: string) {
    publish({ started: performance.now(), label });
  },
  end() {
    publish(null);
  },
  update({ stage, role = "", completed = 0, total = 0 }: Progress) {
    const name =
      (
        {
          det: "文字检测",
          rec: "文字识别",
          layout: "版面分析",
          formula: "公式",
          table: "表格",
          seal: "印章",
          orientation: "方向",
        } as Record<string, string>
      )[role] ||
      role ||
      "";
    const bytes = (n: number) => (n / 1e6).toFixed(1);
    let msg =
      (
        {
          cache: "读取缓存",
          initialize: completed ? "执行推理" : "初始化模型",
          inference: "执行推理",
          download: "下载模型",
        } as Record<string, string>
      )[stage] || "处理中";
    if (!current) return;
    let value: number | undefined;
    if (stage === "download") {
      msg +=
        " " + bytes(completed) + (total ? " / " + bytes(total) : "") + " MB";
      if (total) {
        value = Math.min(1, completed / total);
        msg += " · " + Math.floor(100 * value) + "%";
      }
    } else if (stage === "inference" && total > 1) {
      value = completed / total;
      msg += " " + completed + "/" + total;
    }

    publish({
      started: current.started,
      label: [name, msg].filter(Boolean).join(" · "),
      value,
    });
  },
};
