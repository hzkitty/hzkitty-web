# HZKitty 网站

使用 Node.js 24，在本目录运行 `npm ci`。开发和构建默认使用本地目录 `.local-sdk/`，也可通过 `RAPIDDOC_WASM_DIR` 指定 SDK 根目录。该目录独立于 RapidDoc 主分支，需单独准备。

- `npm run dev` 启动 [Astro 开发站](http://127.0.0.1:4321/playground)。
- `npm run check` 检查 Astro 和 TypeScript。
- `npm run build` 生成静态站点 `dist/`，再用 `npm run preview` 启动 [构建预览](http://127.0.0.1:4322/playground)。
- 保持预览服务运行，在另一终端执行 `npm run verify`。需要本机 Chrome、SDK 目录下的 playwright-core 及 RapidDoc 的 demo 样例（可用 `RAPIDDOC_ROOT` 指定仓库）。可用 `SITE_URL` 指定测试地址。

页面位于 `src/pages`，React 工作台组件位于 `src/components`。浏览器端 TypeScript 模块在 `src/client`，其中 pipeline.ts 负责按页调度与 Worker 生命周期。开发和构建会先按 `scripts/resources.mjs` 的清单复制资源至 `.staged/`。修改 assets、Worker、Office 入口或更新 SDK 后，开发期间运行 `npm run stage` 并刷新页面。

部署时发布整个 dist 目录，模型按需加载。若托管服务不读取 `_headers`，请手动配置其中的 COOP、COEP、CORP 响应头以保留多线程支持，并确保 .wasm 使用 `application/wasm`。

构建时会将 WebGPU 的 WASM 无损压缩为带版本标识的 .bin 文件。请按普通二进制文件原样托管，不要额外给它设置 Content-Encoding: gzip。启用 WebGPU 时由 Worker 解压，加载失败时仍会回退到 CPU。构建末尾自动检查 dist 中每个文件都小于 25 MB 且不包含 ONNX 权重。

## 页面与资源

正式入口为 `/`、`/rapiddoc`、`/playground` 和 `/models`。静态服务器需要支持目录索引。根目录旧 HTML 及旧版业务 JS 不参与新版构建。

构建会读取 `.local-sdk/target/release-pack.json` 并校验本地安装包的 SHA-512。构建时仅将 SDK 模型清单中的魔搭下载地址写入站点清单，不复制模型权重。用户实际运行模型时，浏览器按需从 https://www.modelscope.cn 下载，校验 SHA-256 后写入当前站点的 Cache Storage。缓存被清理或模型哈希更新后需要重新下载。首次推理需要能访问魔搭，文档仍在浏览器内解析。

浏览器在本地处理文件。双路解析、WASM 线程策略、WebGPU 预取与失败回退逻辑位于 `src/client/pipeline.ts` 及 `src/client/document-worker.ts`。文档内容和模型输出由浏览器模块直接渲染。React 负责示例、设置、分栏、进度及工作台控件。

如需重新生成 SDK，请在 RapidDoc 的 `codex/wasm` 分支按 `bindings/wasm/README.md` 构建并安装依赖，将 `RAPIDDOC_WASM_DIR` 指向该分支的 `bindings/wasm` 目录。保留 `target/release-pack.json` 及对应安装目录和压缩包。开发和生产使用同一候选包。请使用提供 PdfDocument.parse_page 和 layout.recognizeRegions 的 SDK，旧版宿主表格与公式回退路径已移除。

如需运行根目录的旧原型，先运行 `npx esbuild office-entry.js --bundle --format=esm --minify --outfile=assets/office.js`，再运行 `node preview.mjs`。正式站点不需要这一步。
