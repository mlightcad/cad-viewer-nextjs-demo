# CAD 网盘示例（Next.js + cad-simple-viewer）

演示如何在 **Next.js** 中集成 [`@mlightcad/cad-simple-viewer`](https://www.npmjs.com/package/@mlightcad/cad-simple-viewer)，并对比两种看图架构。

默认英文说明见根目录 [README.md](./README.md)。设计说明见 [docs/PLAN.md](./docs/PLAN.md)。

| 模式 | 说明 | 适用场景 |
|------|------|----------|
| **实时解析（Live）** | 浏览器下载原始 DWG/DXF，用优先选中的 DWG 解析器（已安装私有 `dwg-converter` 时在主线程解析，否则用 LibreDWG WASM + Web Worker） | 需要实体级交互、与完整 viewer 能力一致 |
| **预渲染（Prerendered）** | 服务端用 [`@mlightcad/cad-html-exporter`](https://www.npmjs.com/package/@mlightcad/cad-html-exporter)（纯 Node，无需浏览器）转成 **ACEX** 多文件包，浏览器只加载显示几何 | 发布/分享/反复查看，首屏更快、内存更少 |

UI 支持 **English / 中文**（右上角切换，**默认英文**；用户选择写入 `localStorage`）。

> 两条路径选择 DWG 解析器的规则一致：是否**已安装**私有 [`@mlightcad/dwg-converter`](https://github.com/mlightcad/dwg-converter)；不满足则回退 LibreDWG。浏览器实时解析时，商用解析器跑在**主线程**；LibreDWG 仍走 Web Worker。服务端转换走无头 Node 导出器 [`@mlightcad/cad-html-exporter`](https://www.npmjs.com/package/@mlightcad/cad-html-exporter)。详见 [ACEX 托管指南](https://github.com/mlightcad/cad-viewer/blob/main/packages/cad-html-plugin/docs/acex-web-hosting-guide.md)。

## 为什么要两种打开方式？

浏览器里看 CAD 并不是一种产品形态。本示例把两条路径放在同一套网盘 UI 里，方便你用同一张图对比取舍：

- **实时解析**保留原始 DWG/DXF，适合需要完整客户端管线的场景。
- **预渲染 ACEX**在服务端转换一次，之后在手机/轻量设备上打开时更省 CPU/内存（代价是下载体积通常比原图大）。

关于「移动端内存 vs 带宽」等产品向讨论，见英文文章 [*Viewing CAD Drawings in the Browser: Live Parse vs Server-Side Prerender*](https://medium.com/@mlightcad/viewing-cad-drawings-in-the-browser-live-parse-vs-server-side-prerender-97e46f0bed4e)（仓库草稿：[docs/browser-and-server-prerender.md](./docs/browser-and-server-prerender.md)）。

若你根本不需要网盘/API，只想把图纸变成**一个可离线分享的 HTML**（测量、批注、可选密码与过期），那是另一条打包路线：[*Turn Any DWG into a Portable CAD Design Review App — in One HTML File*](https://medium.com/@mlightcad/turn-any-dwg-into-a-portable-cad-design-review-app-in-one-html-file-d490dc67f09f)。本仓库站在光谱的另一端——上传、转换，并把多文件 ACEX 挂在 Next.js 路由后托管。

## 功能

- 网盘式首页：预览图卡片、状态徽章（上传中 / 预渲染中 / 就绪 / 失败）
- **分片上传 + 断点续传**（2 MiB/片，进度可暂停，刷新后按 `name+size+lastModified` 续传）
- SQLite（`@libsql/client` 本地文件库，易启动）
- 上传完成后串行转换：ACEX 多文件包 + JPEG 预览（图纸内嵌缩略图存在时）
- 打开图纸时可在「实时解析 / 预渲染」之间切换；点击预览图以预渲染方式打开

## 环境要求

- **Node.js 22+**（`@mlightcad/cad-html-exporter` 要求）
- **pnpm** 10+

## 快速开始

```bash
git clone --recurse-submodules https://github.com/mlightcad/cad-viewer-nextjs-demo.git
cd cad-viewer-nextjs-demo
# 已有仓库缺字体时：git submodule update --init --recursive
pnpm install                # postinstall 会跑 sync-cad-data（git 失败则走 jsDelivr）
pnpm dev
```

打开 [http://localhost:3000](http://localhost:3000)。

字体、SHX、DXF 模板和示例图纸来自 git submodule [`mlightcad/cad-data`](https://github.com/mlightcad/cad-data)（目录 `cad-data/`）。Next.js 按 [自托管字体说明](https://github.com/mlightcad/cad-viewer/wiki/Self-Hosted-Fonts-and-Templates) 的目录结构通过 **`/cad-data/`** 提供：

- 实时查看器：`baseUrl` 为本站 origin + `/cad-data/`
- 无头转换：`exportFileToHtml` 的 `fontsDir` 指向本地 `cad-data/`，从磁盘读字体（不走 CDN）。若实时查看器字体在独立 CDN，设置 `NEXT_PUBLIC_CAD_DATA_BASE_URL`。

不把 `cad-data` 复制进 `public/`，避免再存一份约 46MB 的二进制。字体许可需自行购买（见 cad-data README）。无法访问 GitHub git 时，`pnpm sync:cad-data`（`postinstall` 也会调用）会从 jsDelivr 拉取同一套文件。

`pnpm sync:cad-data` 是**幂等**的：`cad-data/fonts/fonts.json` 已存在时会直接跳过。想从上游刷新（比如 cad-data 仓库发布了新字体、模板或示例图纸），运行 **`pnpm sync:cad-data:force`**（或 `pnpm sync:cad-data --force`）。强制模式在 git 可用时用 `git submodule update --remote`，这样会追 `mlightcad/cad-data` 分支的最新 commit，而不是 `.gitmodules` 里 pin 死的那个；git 不通时回退 jsDelivr，且是**增量**的：用 GitHub tree 清单（`mlightcad/cad-data@main` 各文件的 git blob 哈希）与本地文件对比，只下载缺失或变化的文件。若 GitHub API 不可达，则安全回退为全量下载（否则用过期的清单会漏掉上游更新）。可设置 `GITHUB_TOKEN` 提高 API 限额。

本地检查（与 GitHub Actions CI 一致）：

```bash
pnpm lint
pnpm typecheck
pnpm build
```

## 使用说明

1. 拖拽或选择 `.dwg` / `.dxf`，或点击 **Load sample drawing**（本地 `cad-data/data/canteen.dwg`）。
2. 上传完成后状态变为「预渲染中」；完成后出现预览图。
3. **Open (live parse)**：浏览器解析原始文件（需等原文件就绪，不必等 ACEX）。
4. **Open (prerendered)** / 点击预览：iframe 加载该图纸的 `viewer.html`。

## ACEX 托管注意（重要）

`.acex.gz` / `.osnap.gz` 必须按**不透明字节**返回，**禁止**设置 `Content-Encoding: gzip`。本示例通过 `GET /api/drawings/[id]/acex/[[...path]]` 显式控制响应头。

## DWG 解析器选择

两种打开方式用同一套优先级：

1. 可选依赖 `@mlightcad/dwg-converter`（私有，`optionalDependency`）→ `dwg`
2. 否则 → `libredwg`（始终可用）
3. 服务端可用 `DWG_PARSER=dwg|libredwg` 强制指定；商业包可用 `DWG_LICENSE_KEY`（不设则试用）

服务端由 `scripts/convert-drawing.mjs` 为 `exportFileToHtml` 选择解析器；浏览器端由 [`lib/client-dwg-parser.ts`](./lib/client-dwg-parser.ts) 在 `openDocument` 之前选择（商用解析器主线程；LibreDWG 走已部署的 worker）：

- 依赖包不存在 → 回退 LibreDWG
- 商业包许可过期/无效 → 回退 LibreDWG

**商用 `dwg-converter` 请用主线程：** 使用私有解析器时，应设置 `useWorker: false`（本示例已如此）。大图在 Worker 里解析完成后，把结果 post 回页面会触发 **structured clone**，开销随图纸体积上升；大约 **50 MB 及以上** 时，这次拷贝往往会拖慢打开。主线程解析可避免该拷贝，从而加快大图打开。小图差异通常不明显。LibreDWG 仍走 Worker（WASM），不受此建议影响。

回退时会打 `console.warn`，因此浏览器端不会因为可选解析器不可用而打不开图纸。可用 `NEXT_PUBLIC_DWG_LICENSE_KEY` 提供浏览器端许可（不设则用该包的 30 天试用，状态存在 IndexedDB）。

没有 GitHub Packages 权限时：`pnpm install` 会跳过 optional 的 `dwg-converter`，服务端与浏览器**都**自动走 LibreDWG，demo 仍可完整运行。

有权限时设置 `GITHUB_TOKEN`（`read:packages`），optional 依赖会装上并优先使用商业解析器。

浏览器端相关环境变量：`NEXT_PUBLIC_DWG_LICENSE_KEY`（商业许可，不设则试用）、`NEXT_PUBLIC_CAD_DATA_BASE_URL`（字体走 CDN 时）。

若使用本地未发布的 `data-model` / `cad-html-exporter` 修复（Node 原生 ESM `lib/` + exporter externalize），见：

```bash
cd ../realdwg-web && pnpm --filter @mlightcad/common --filter @mlightcad/geometry-engine --filter @mlightcad/graphic-interface --filter @mlightcad/data-model run build
cd ../cad-viewer && pnpm --filter @mlightcad/cad-html-exporter run build
cd ../cad-viewer-nextjs-demo && pnpm sync:local-mlightcad
```

## 许可说明

- 本示例代码：MIT
- `@mlightcad/libredwg-converter`：**GPL**（浏览器实时解析回退；无商业包时也用于服务端预渲染）
- `@mlightcad/dwg-converter`：私有 / UNLICENSED（可选，实时解析与服务端预渲染均优先）
- 其余核心包多为 MIT（以各包 `package.json` 为准）
- `cad-data/` 中的字体与模板为第三方数据，许可需自行解决
