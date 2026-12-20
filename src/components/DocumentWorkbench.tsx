import TaskProgress from "./TaskProgress";
import Splitter from "./Splitter";
import { examples, paper } from "../client/documents";
import BenchNav from "./BenchNav";
import { useWorkbench } from "./runtime";
import { Settings, openSettings } from "./Settings";

export default function DocumentWorkbench() {
  const bench = useWorkbench("workbench");
  return (
    <>
      <BenchNav models={false} />

      <main>
        <aside>
          <button id="open">
            <span data-glyph="upload"></span>打开文件
          </button>
          <input
            type="file"
            hidden
            id="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg"
          />
          <p className="hint">
            拖入 PDF、Office、图片
            <br />
            或粘贴截图
          </p>

          <div className="rail-label">示例文档</div>
          <div className="presets">
            {examples.map((doc) => (
              <button
                key={doc.id}
                data-id={doc.id}
                className="preset"
                onClick={() => bench.current?.preset(doc)}
              >
                <div
                  aria-hidden="true"
                  className="mini"
                  dangerouslySetInnerHTML={{ __html: paper(doc) }}
                />
                <div>
                  <b>{doc.label}</b>
                  <small>{doc.type}</small>
                </div>
              </button>
            ))}
          </div>
          <div className="side-end">
            <a href="/rapiddoc">
              <span data-glyph="back"></span>项目主页
            </a>
          </div>
        </aside>
        <section className="viewer">
          <div className="toolbar">
            <div className="file-info">
              <span id="kind"></span>
              <strong id="filename"></strong>
              <small id="filesize"></small>
            </div>
            <div className="zoom">
              <button data-glyph="minus" aria-label="缩小" id="minus"></button>
              <button id="scale" title="恢复默认尺寸">
                100%
              </button>
              <button data-glyph="plus" aria-label="放大" id="plus"></button>
              <button data-glyph="fit" aria-label="适应窗口" id="fit"></button>
            </div>
          </div>
          <div className="stage">
            <div className="paper"></div>
          </div>
          <TaskProgress/>
<div className="status">
            <span id="state" role="status"></span>
            <button hidden id="cancel">
              取消
            </button>
            <span id="count"></span>
            <div id="pager" hidden>
              <button id="prev" aria-label="上一页">
                ‹
              </button>
              <input
                id="jump"
                inputMode="numeric"
                aria-label="跳转到原文页码"
              />
              / <span id="total"></span>
              <button id="next" aria-label="下一页">
                ›
              </button>
            </div>
          </div>
        </section>
        <Splitter />
        <section className="output">
          <div className="toolbar">
            <div className="modes" role="group" aria-label="结果格式">
              <button
                data-mode="preview"
                onClick={() => bench.current?.select("preview")}
              >
                预览
              </button>
              <button
                data-mode="md"
                onClick={() => bench.current?.select("md")}
              >
                Markdown
              </button>
              <button
                data-mode="json"
                onClick={() => bench.current?.select("json")}
              >
                JSON
              </button>
            </div>
            <div className="export">
              <button
                id="configure"
                onClick={() => openSettings(bench)}
                data-glyph="settings"
                title="解析设置"
                aria-label="解析设置"
                aria-haspopup="dialog"
              ></button>
              <button
                id="again"
                data-glyph="refresh"
                title="重新解析"
                aria-label="重新解析"
                disabled
              ></button>
              <button
                id="copy"
                data-icon="copy"
                aria-label="复制结果"
                title="复制结果"
              ></button>
              <button id="save">
                <span data-glyph="download"></span>下载
              </button>
            </div>
          </div>
          <div id="result" tabIndex={0} aria-label="解析结果"></div>
          <div className="status">
            <span id="result-label"></span>
            <span id="chars"></span>
          </div>
        </section>
      </main>
      <div className="mobile-bar">
        <button id="side-toggle" onClick={() => bench.current?.pane("toggle")}>
          <span data-glyph="folder"></span>文档
        </button>
        <button
          id="source-toggle"
          onClick={() => bench.current?.pane("source")}
        >
          原文
        </button>
        <button
          id="result-toggle"
          onClick={() => bench.current?.pane("result")}
        >
          结果
        </button>
      </div>
      <div className="drop">松开以打开文档</div>
      <dialog></dialog>
      <Settings bench={bench} />
    </>
  );
}
