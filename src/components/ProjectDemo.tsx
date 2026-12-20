import { useState, useRef, useLayoutEffect } from "react";
import { examples, copyText } from "../client/documents";

export default function ProjectDemo({
  math,
}: {
  math: Record<string, string>;
}) {
  const [choice, select] = useState(0);
  const [raw, view] = useState(false);
  const [selected, mark] = useState(-1);
  const [hover, highlight] = useState(-1);
  const source = useRef<HTMLDivElement>(null),
    output = useRef<HTMLDivElement>(null);
  const doc = examples[choice];
  const chunks = doc.markdown.split("\n\n");
  function locate(pane: HTMLDivElement | null, i: number) {
    const block = pane?.querySelector<HTMLElement>('[data-part="' + i + '"]');
    if (!pane || !block) return;
    const box = block.getBoundingClientRect(),
      rect = pane.getBoundingClientRect();
    if (box.top < rect.top || box.bottom > rect.bottom)
      pane.scrollTop +=
        box.top - rect.top - Math.max(8, (rect.height - box.height) / 2);
  }
  useLayoutEffect(() => {
    if (source.current) source.current.scrollTop = 0;
    if (output.current) output.current.scrollTop = 0;
  }, [choice]);
  useLayoutEffect(() => {
    locate(output.current, selected);
  }, [raw, selected]);
  function link(i: number, left: boolean) {
    return {
      "data-part": i,
      className: (hover < 0 ? selected : hover) === i ? "marked" : "",
      onMouseEnter: () => highlight(i),
      onMouseLeave: () => highlight(-1),
      onClick: () => {
        mark(i);
        highlight(-1);
        locate(left ? output.current : source.current, i);
      },
    };
  }
  return (
    <section className="examples" id="examples">
      <div className="heading">
        <h2>解析效果</h2>
        <div className="switch" aria-label="文档样例" role="group">
          {examples.map((item, i) => (
            <button
              key={item.id}
              data-sample={i}
              aria-pressed={choice === i}
              onClick={() => {
                select(i);
                view(false);
                mark(-1);
                highlight(-1);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="compare">
        <div>
          <div className="tools">
            <strong className="file">{doc.file}</strong>
            <a
              href={"/examples/" + doc.id + ".pdf"}
              target="_blank"
              rel="noopener"
            >
              查看原文 ↗
            </a>
          </div>
          <div className="page-image" ref={source}>
            <div className="original">
              <img src={"/examples/" + doc.id + "-page.png"} alt={doc.label} />
              {doc.records.map(({ bbox: [x, y, r, b] }, i) => (
                <button
                  key={i}
                  {...link(i, true)}
                  aria-label={"定位解析结果第 " + (i + 1) + " 块"}
                  style={{
                    left: x / 10 + "%",
                    top: y / 10 + "%",
                    width: (r - x) / 10 + "%",
                    height: (b - y) / 10 + "%",
                  }}
                />
              ))}
            </div>
          </div>
        </div>
        <div>
          <div className="tools">
            <div className="switch">
              <button
                data-view="preview"
                aria-pressed={!raw}
                onClick={() => view(false)}
              >
                预览
              </button>
              <button
                data-view="markdown"
                aria-pressed={raw}
                onClick={() => view(true)}
              >
                Markdown
              </button>
            </div>
            <button onClick={(e) => copyText(doc.markdown, e.currentTarget)}>
              复制
            </button>
          </div>
          <div ref={output} className="reading">
            {chunks.map((chunk, i) => (
              <div
                {...link(i, false)}
                key={i}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.currentTarget.click();
                  }
                }}
              >
                {raw ? (
                  <pre>{chunk}</pre>
                ) : chunk.startsWith("# ") ? (
                  <h3>{chunk.slice(2)}</h3>
                ) : chunk.startsWith("![]") ? (
                  <img src={chunk.slice(4, -1)} alt="文档插图" />
                ) : chunk.startsWith("<table>") ? (
                  <div
                    className="embedded"
                    dangerouslySetInnerHTML={{ __html: chunk }}
                  />
                ) : chunk.startsWith("$$") ? (
                  <div
                    className="embedded"
                    dangerouslySetInnerHTML={{ __html: math[chunk] }}
                  />
                ) : (
                  <p>{chunk}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="caption">
        <span>点击原文或结果可相互定位 · 整页示例，无需下载模型</span>
        <a id="try" href={"/playground/#" + doc.id}>
          在工作台打开 →
        </a>
      </div>
    </section>
  );
}
