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
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.bmp,.gif,.avif"
          />
          <p className="hint">
            PDF · Office · 常见图片
            <br />
            拖拽文件或 Ctrl+V 粘贴
          </p>

          <div id="recent-block" hidden>
            <div className="rail-label">最近解析</div>
            <div id="recent-list" className="recent-list"></div>
          </div>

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
                <div className="preset-info">
                  <b>{doc.label}</b>
                  <small>{"tag" in doc && doc.tag ? doc.tag : doc.type}</small>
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
              <button
                id="toggle-boxes"
                type="button"
                aria-pressed="true"
                title="显示或隐藏版面标注框"
              >
                标注框
              </button>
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
          <TaskProgress />
          <div className="status">
            <span id="state" role="status"></span>
            <button hidden id="timing-btn" type="button">
              耗时明细
            </button>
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
              <div className="save-wrap">
                <button
                  id="save"
                  data-icon="download"
                  aria-label="下载"
                  aria-haspopup="menu"
                  aria-expanded="false"
                  title="下载解析结果"
                ></button>
                <div id="save-menu" className="save-menu" hidden>
                  <button
                    type="button"
                    className="save-item"
                    data-ext="zip"
                    aria-label="ZIP"
                  >
                    <span className="fmt-badge" data-fmt="zip">ZIP</span>
                    <span>
                      <b>导出 ZIP</b>
                      <small>Markdown、JSON 与提取图片</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="save-item"
                    data-ext="md"
                    aria-label="Markdown"
                  >
                    <span className="fmt-badge" data-fmt="md">MD</span>
                    <span>
                      <b>Markdown</b>
                      <small>包含文字、表格与公式排版</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="save-item"
                    data-ext="json"
                    aria-label="JSON"
                  >
                    <span className="fmt-badge" data-fmt="json">{`{}`}</span>
                    <span>
                      <b>JSON</b>
                      <small>包含版面坐标与结构信息</small>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div id="filter-bar" className="filter-bar" hidden role="group" aria-label="按元素筛选"></div>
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
