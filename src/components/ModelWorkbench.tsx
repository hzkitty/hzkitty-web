import TaskProgress from "./TaskProgress";
import { modelSpecs } from "../client/modelSpecs";
import BenchNav from "./BenchNav";
import { useWorkbench } from "./runtime";

export default function ModelWorkbench() {
  const bench = useWorkbench("models");
  return (
    <>
      <BenchNav models={true} />

      <main>
        <aside>
          <div className="rail-label">选择模型</div>
          <div className="models">
            {Object.entries(modelSpecs).map(([id, [label, , , , , path]]) => (
              <button
                key={id}
                data-key={id}
                onClick={() => {
                  if (location.hash !== "#" + id) location.hash = id;
                  else bench.current?.pane("source");
                }}
              >
                <svg
                  width="19"
                  height="19"
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={path} />
                </svg>
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="side-end">
            <a href="/rapiddoc">← &nbsp; 项目主页</a>
          </div>
        </aside>
        <section className="viewer">
          <div className="toolbar">
            <button id="choose">打开图片</button>
            <input
              hidden
              type="file"
              id="file"
              accept="image/png,image/jpeg,image/webp,image/bmp,image/gif,image/avif"
            />
            <button id="sample">使用示例</button>
            <strong id="filename"></strong>
            <div className="zoom">
              <button id="minus" aria-label="缩小">
                −
              </button>
              <button id="scale" title="适应窗口">
                适应
              </button>
              <button id="plus" aria-label="放大">
                +
              </button>
            </div>
          </div>
          <div className="compact">
            <button
              id="pick-model"
              onClick={() => bench.current?.pane("files")}
            ></button>
            <button id="run-mobile"></button>
          </div>
          <div className="stage">
            <div className="paper">
              <img id="image" alt="待分析图片" />
              <svg id="marks" data-layer="models" aria-label="检测结果"></svg>
            </div>
          </div>
          <div className="status">
            <span id="dimensions"></span>
            <label hidden>
              <input type="checkbox" id="reading-order" />
              阅读顺序
            </label>
            <label>
              <input type="checkbox" defaultChecked id="outline" />
              显示标注
            </label>
          </div>
        </section>
        <section className="output">
          <div className="info">
            <div className="row">
              <h1></h1>
              <span id="engine"></span>
            </div>
            <p id="desc"></p>
            <button id="run">运行模型</button>
            <TaskProgress/>
<div className="state" role="status"></div>
          </div>
          <div className="toolbar">
            <div className="modes">
              <button
                data-tab="view"
                onClick={() => bench.current?.select("view")}
              >
                结果
              </button>
              <button
                data-tab="lines"
                onClick={() => bench.current?.select("lines")}
              >
                明细
              </button>
              <button
                data-tab="text"
                onClick={() => bench.current?.select("text")}
              >
                全文
              </button>
              <button
                data-tab="json"
                onClick={() => bench.current?.select("json")}
              >
                JSON
              </button>
            </div>
            <div className="export">
              <button
                id="copy"
                aria-label="复制"
                title="复制"
                data-icon="copy"
              ></button>
              <button
                id="save"
                data-icon="download"
                aria-label="下载"
                title="下载结果"
              ></button>
            </div>
          </div>
          <div id="result"></div>
          <div className="status">
            <span id="summary"></span>
            <button id="crop">裁剪选区</button>
          </div>
        </section>
      </main>
      <div className="mobile-bar">
        <button data-pane="files" onClick={() => bench.current?.pane("files")}>
          选模型
        </button>
        <button
          data-pane="source"
          onClick={() => bench.current?.pane("source")}
        >
          图片
        </button>
        <button
          data-pane="result"
          onClick={() => bench.current?.pane("result")}
        >
          结果
        </button>
      </div>
      <div className="drop">松开以打开图片</div>
      <dialog></dialog>
    </>
  );
}
