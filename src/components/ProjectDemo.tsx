import { useState, useRef, useLayoutEffect, useMemo } from "react";
import { examples, copyText } from "../client/documents";

type ViewMode = "preview" | "markdown" | "json";
type BlockKind = "title" | "text" | "table" | "equation" | "image";

const KIND_LABELS: Record<BlockKind, string> = {
  title: "标题",
  text: "正文",
  table: "表格",
  equation: "公式",
  image: "图片",
};

function recordKind(rec: { type?: string; text_level?: number }): BlockKind {
  if (rec.type === "table") return "table";
  if (rec.type === "equation") return "equation";
  if (rec.type === "image") return "image";
  if (rec.text_level) return "title";
  return "text";
}

function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderInlineMath(text: string, math: Record<string, string>, isHtml = false) {
  const src = isHtml ? text : escapeHtml(text);
  return src.replace(/(?<!\\)\$([^\n$]+?)\$/g, (token) => math[token] ?? token);
}

export default function ProjectDemo({
  math,
}: {
  math: Record<string, string>;
}) {
  useLayoutEffect(() => {
    document.body.dataset.uiReady = "true";
    document.dispatchEvent(new Event("ui-ready"));
  }, []);
  const [choice, select] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>("preview");
  const [showBoxes, setShowBoxes] = useState(true);
  const [selected, mark] = useState(-1);
  const [hover, highlight] = useState(-1);
  const source = useRef<HTMLDivElement>(null),
    output = useRef<HTMLDivElement>(null);
  const doc = examples[choice];
  const chunks = useMemo(() => doc.markdown.split("\n\n"), [doc]);
  const jsonText = useMemo(() => JSON.stringify(doc.records, null, 2), [doc]);

  const stats = useMemo(() => {
    const counts = { table: 0, equation: 0, image: 0 };
    for (const r of doc.records) {
      const k = recordKind(r);
      if (k === "table" || k === "equation" || k === "image") counts[k]++;
    }
    const parts = [doc.records.length + " 个版面块"];
    if (counts.table) parts.push(counts.table + " 表格");
    if (counts.equation) parts.push(counts.equation + " 独立公式");
    if (counts.image) parts.push(counts.image + " 图片");
    return parts.join(" · ");
  }, [doc]);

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
    if (selected >= 0 && viewMode !== "json") locate(output.current, selected);
  }, [viewMode, selected]);

  const activeIndex = hover < 0 ? selected : hover;

  function link(i: number, left: boolean, kind: BlockKind) {
    return {
      "data-part": i,
      "data-kind": kind,
      className: activeIndex === i ? "marked" : "",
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
        <div>
          <h2>解析效果</h2>
          <p className="examples-sub">真实公开文档整页解析结果，按版面阅读顺序还原文字、表格与公式</p>
        </div>
        <div className="switch" aria-label="文档样例" role="group">
          {examples.map((item, i) => (
            <button
              key={item.id}
              data-sample={i}
              aria-pressed={choice === i}
              onClick={() => {
                select(i);
                setViewMode("preview");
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
            <div className="file-meta">
              <strong className="file">{doc.file}</strong>
              {"tag" in doc && doc.tag ? <span className="sample-tag">{doc.tag}</span> : null}
            </div>
            <div className="tools-right">
              <button
                type="button"
                className="box-toggle"
                aria-pressed={showBoxes}
                onClick={() => setShowBoxes((v) => !v)}
              >
                标注框
              </button>
              <a
                href={"/examples/" + doc.id + ".pdf"}
                target="_blank"
                rel="noopener"
              >
                查看原文 ↗
              </a>
            </div>
          </div>
          <div className="page-image" ref={source}>
            <div className={"original" + (showBoxes ? " show-boxes" : "")}>
              <img src={"/examples/" + doc.id + "-page.webp"} alt={doc.label} decoding="async" />
              {doc.records.map((rec, i) => {
                const [x, y, r, b] = rec.bbox;
                const kind = recordKind(rec);
                return (
                  <button
                    key={i}
                    {...link(i, true, kind)}
                    aria-label={"定位解析结果第 " + (i + 1) + " 块"}
                    style={{
                      left: x / 10 + "%",
                      top: y / 10 + "%",
                      width: (r - x) / 10 + "%",
                      height: (b - y) / 10 + "%",
                    }}
                  >
                    {activeIndex === i ? (
                      <span className="demo-badge">
                        {("original_label_zh" in rec && rec.original_label_zh) || KIND_LABELS[kind]}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div>
          <div className="tools">
            <div className="switch">
              <button
                data-view="preview"
                aria-pressed={viewMode === "preview"}
                onClick={() => setViewMode("preview")}
              >
                预览
              </button>
              <button
                data-view="markdown"
                aria-pressed={viewMode === "markdown"}
                onClick={() => setViewMode("markdown")}
              >
                Markdown
              </button>
              <button
                data-view="json"
                aria-pressed={viewMode === "json"}
                onClick={() => setViewMode("json")}
              >
                JSON
              </button>
            </div>
            <button
              onClick={(e) =>
                copyText(viewMode === "json" ? jsonText : doc.markdown, e.currentTarget)
              }
            >
              复制
            </button>
          </div>
          <div ref={output} className="reading">
            {viewMode === "json" ? (
              <pre className="json-view">{jsonText}</pre>
            ) : (
              chunks.map((chunk, i) => {
                const kind = doc.records[i] ? recordKind(doc.records[i]) : "text";
                return (
                  <div
                    {...link(i, false, kind)}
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
                    {viewMode === "markdown" ? (
                      <pre>{chunk}</pre>
                    ) : chunk.startsWith("# ") ? (
                      <h3
                        dangerouslySetInnerHTML={{
                          __html: renderInlineMath(chunk.slice(2), math),
                        }}
                      />
                    ) : chunk.startsWith("![](") ? (
                      <img src={chunk.slice(4, -1)} alt="文档插图" />
                    ) : chunk.startsWith("<table>") ? (
                      <div
                        className="embedded"
                        dangerouslySetInnerHTML={{
                          __html: renderInlineMath(chunk, math, true),
                        }}
                      />
                    ) : chunk.startsWith("$$") ? (
                      <div
                        className="embedded equation-block"
                        dangerouslySetInnerHTML={{
                          __html: math[chunk] ?? escapeHtml(chunk),
                        }}
                      />
                    ) : (
                      <p
                        dangerouslySetInnerHTML={{
                          __html: renderInlineMath(chunk, math),
                        }}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
      <div className="caption">
        <span className="caption-meta">
          <span className="legend-dots" aria-hidden="true">
            <i data-kind="title"></i>标题
            <i data-kind="table"></i>表格
            <i data-kind="equation"></i>公式
            <i data-kind="image"></i>图片
          </span>
          <span className="sep">·</span>
          <span>{stats}</span>
          <span className="sep">·</span>
          <span>点击原文或结果可相互定位</span>
        </span>
        <a id="try" href={"/playground/#" + doc.id}>
          在工作台打开 →
        </a>
      </div>
    </section>
  );
}
