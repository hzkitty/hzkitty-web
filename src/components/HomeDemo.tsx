import { useState, useRef } from "react";
import { icons } from "../client/icons";
const samples = [
  [
    "report.pdf",
    "开源项目季度报告",
    "本季度，文档处理量持续增长。",
    '<svg viewBox="0 0 300 117"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#5e93ff" stop-opacity=".42"/><stop offset="1" stop-color="#f7faff"/></linearGradient></defs><path d="M8 25H292M8 60H292M8 95H292" stroke="#dce4f5" stroke-dasharray="4 4"/><path fill="url(#fill)" d="M8 83L102 65L197 42L292 13V95H8Z"/><path fill="none" stroke="#497cff" stroke-width="3" d="M8 83L102 65L197 42L292 13"/><g fill="#fff" stroke="#497cff" stroke-width="3"><circle cx="8" cy="83" r="4"/><circle cx="102" cy="65" r="4"/><circle cx="197" cy="42" r="4"/><circle cx="292" cy="13" r="4"/></g><g fill="#687da1" font-size="10"><text x="4" y="113">Q1</text><text x="94" y="113">Q2</text><text x="189" y="113">Q3</text><text x="284" y="113">Q4</text></g></svg>',
    "![季度趋势](assets/chart.png)",
  ],
  [
    "formats.xlsx",
    "文档类型统计",
    "",
    "<table><tr><th>类型</th><th>数量</th></tr><tr><td>Word</td><td>128</td></tr><tr><td>PDF</td><td>96</td></tr><tr><td>Excel</td><td>72</td></tr></table>",
    "| 类型 | 数量 |\n| --- | ---: |\n| Word | 128 |\n| PDF | 96 |\n| Excel | 72 |",
  ],
  [
    "formula.png",
    "数学公式摘录",
    "等差数列前 n 项的和",
    "<em>Sₙ = n (a₁ + aₙ) / 2</em>",
    "$$\nS_n = \\frac{n(a_1 + a_n)}{2}\n$$",
  ],
];

export default function HomeDemo() {
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState("");
  const pre = useRef<HTMLPreElement>(null);
  const [file, title, body, figure, md] = samples[index];
  async function copy() {
    try {
      await navigator.clipboard.writeText(pre.current!.textContent!);
      setMessage("已复制");
    } catch {
      getSelection()?.selectAllChildren(pre.current!);
      setMessage("请手动复制");
    }
    setTimeout(() => setMessage(""), 1800);
  }
  return (
    <div className="workspace">
      <div className="tools">
        <div className="switch" role="group" aria-label="选择示例">
          {["报告", "表格", "公式"].map((label, i) => (
            <button
              key={i}
              className={i === index ? "chosen" : undefined}
              data-sample={i}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="file" aria-live="polite">
          {file}
        </span>
      </div>
      <div className="cols">
        <span
          className="flow"
          data-icon="arrow"
          dangerouslySetInnerHTML={{ __html: icons.arrow }}
        />
        <div className="desk">
          <article
            dangerouslySetInnerHTML={{
              __html: "<h3>" + title + "</h3><p>" + body + "</p>" + figure,
            }}
          />
        </div>
        <div className="result">
          <div className="row">
            <b>Markdown</b>
            <button
              title="复制结果"
              aria-label="复制结果"
              data-icon="copy"
              onClick={copy}
              dangerouslySetInnerHTML={{ __html: message || icons.copy }}
            />
          </div>
          <pre ref={pre}>
            <span># {title}</span>
            {"\n\n" + (body ? body + "\n\n" : "") + md}
          </pre>
        </div>
      </div>
    </div>
  );
}
