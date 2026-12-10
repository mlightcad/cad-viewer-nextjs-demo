# CAD Drive Demo (Next.js + cad-simple-viewer)

Demo of integrating [`@mlightcad/cad-simple-viewer`](https://www.npmjs.com/package/@mlightcad/cad-simple-viewer) in **Next.js**, comparing two viewing architectures:

| Mode | Description | Best for |
|------|-------------|----------|
| **Live parse** | Browser downloads the original DWG/DXF and parses/renders it with the preferred DWG parser (private `dwg-converter` on the main thread when installed, otherwise LibreDWG WASM in a Web Worker) | Entity-level interaction; full viewer capabilities |
| **Prerendered** | Server converts once via [`@mlightcad/cad-html-exporter`](https://www.npmjs.com/package/@mlightcad/cad-html-exporter) (Node, no browser) to an **ACEX** multi-file package; the browser loads display geometry only | Publish / share / repeat viewing — faster first paint, lower memory |

UI is **English / 中文** (header toggle, **English by default**; preference stored in `localStorage`). Design notes: [docs/PLAN.md](./docs/PLAN.md). Chinese README: [README.zh-CN.md](./README.zh-CN.md).

> Both paths pick their DWG parser the same way: private [`@mlightcad/dwg-converter`](https://github.com/mlightcad/dwg-converter) when it is installed, otherwise LibreDWG. Browser live parse runs the commercial parser on the **main thread**; LibreDWG still uses a Web Worker. Server conversion uses the headless Node exporter [`@mlightcad/cad-html-exporter`](https://www.npmjs.com/package/@mlightcad/cad-html-exporter). See the [ACEX hosting guide](https://github.com/mlightcad/cad-viewer/blob/main/packages/cad-html-plugin/docs/acex-web-hosting-guide.md).

## Why two open modes?

CAD on the web is not one product shape. This demo keeps both paths so you can feel the tradeoffs on the same drawing:

- **Live parse** keeps the original DWG/DXF in play — best when you want the full client pipeline.
- **Prerendered ACEX** pays conversion once on the server, then opens with lower CPU/RAM on phones and thin clients (at the cost of a larger download).

The two paths also differ in *parser cost* rather than parser choice: the commercial parser lazy-loads a main-thread chunk (`dwg-parser-main.js`), LibreDWG a ~190 KB worker loader plus a ~10 MB WASM binary.

For a narrative walkthrough of that choice — including mobile memory vs bandwidth — see [*Viewing CAD Drawings in the Browser: Live Parse vs Server-Side Prerender*](https://medium.com/@mlightcad/viewing-cad-drawings-in-the-browser-live-parse-vs-server-side-prerender-97e46f0bed4e) (source draft: [docs/browser-and-server-prerender.md](./docs/browser-and-server-prerender.md)).

If you do not need a drive/API at all and only want to **hand someone one file** for design review (measure, markup, optional password/expiry, no server), that is a different packaging story: [*Turn Any DWG into a Portable CAD Design Review App — in One HTML File*](https://medium.com/@mlightcad/turn-any-dwg-into-a-portable-cad-design-review-app-in-one-html-file-d490dc67f09f). This repo is the opposite end of the spectrum — upload, convert, and host multi-file ACEX behind Next.js routes.

## Features

- Drive-style home: preview cards, status badges (uploading / prerendering / ready / failed)
- **Chunked upload + resume** (2 MiB chunks; pause supported; resume key `name+size+lastModified` in localStorage)
- SQLite via `@libsql/client` (local file DB, easy to start)
- After upload: serial convert to ACEX package + JPEG preview (drawing thumbnail when present)
- Open a drawing with either live parse or prerendered ACEX
- Clicking a preview opens the prerendered viewer when status is Ready

## Requirements

- **Node.js 22+** (required by `@mlightcad/cad-html-exporter`)
- **pnpm** 10+

## Quick start

```bash
git clone --recurse-submodules https://github.com/mlightcad/cad-viewer-nextjs-demo.git
cd cad-viewer-nextjs-demo
# existing clone without fonts: git submodule update --init --recursive
pnpm install                # postinstall also runs sync-cad-data (jsDelivr if git fails)
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

Local checks (same as GitHub Actions CI):

```bash
pnpm lint
pnpm typecheck
pnpm build
```

`postinstall` / `predev` copy workers and wasm into `public/workers/`:

- `mtext-renderer-worker.js`
- `libredwg-parser-worker.js`
- `libredwg-web.wasm`

Commercial `@mlightcad/dwg-converter` does not need a deployed worker (live parse uses the main thread). Stale `dwg-parser-worker.js` / `dwg-codepage-*.bin` from older installs are removed.

Fonts, SHX files, DXF templates, and sample drawings come from the [`mlightcad/cad-data`](https://github.com/mlightcad/cad-data) **git submodule** at `cad-data/`. Next.js serves that tree at **`/cad-data/`** (same layout as the [self-hosted fonts wiki](https://github.com/mlightcad/cad-viewer/wiki/Self-Hosted-Fonts-and-Templates)):

- Live viewer: `AcApDocManager` `baseUrl` is this app’s origin + `/cad-data/`
- Headless convert (`exportFileToHtml`): `fontsDir` points at the local `cad-data/` checkout so faces load from disk (no CDN). Override live-viewer CDN with `NEXT_PUBLIC_CAD_DATA_BASE_URL` if fonts are hosted elsewhere.

`cad-data` is not copied into `public/` (avoids duplicating ~46MB of binaries). The catch-all route `GET /cad-data/[[...path]]` reads the submodule and sets CORS for the live viewer. Font licensing is **your** responsibility (see the cad-data README).

If `git submodule update` cannot reach GitHub, `scripts/sync-cad-data.mjs` (run from `postinstall` / `pnpm sync:cad-data`) downloads the same tree from jsDelivr.

`pnpm sync:cad-data` is **idempotent**: it skips when `cad-data/` already contains `fonts/fonts.json`. To refresh from upstream (e.g. after the cad-data repo publishes new fonts, templates, or samples), run **`pnpm sync:cad-data:force`** (or `pnpm sync:cad-data --force`). The forced path uses `git submodule update --remote` when git is available — so it tracks the latest `mlightcad/cad-data` branch instead of the commit pinned in `.gitmodules` — and falls back to jsDelivr otherwise. The jsDelivr path is **incremental**: it compares the GitHub tree listing (git blob hashes of `mlightcad/cad-data@main`) against local files and downloads only missing or changed ones. If the GitHub API is unreachable, it safely falls back to downloading everything (a stale local listing would otherwise hide upstream changes). Set `GITHUB_TOKEN` to raise the API rate limit.

## Usage

1. Drag/drop or choose a `.dwg` / `.dxf`, or click **Load sample drawing** (local `cad-data/data/canteen.dwg`).
2. After upload, status becomes **Prerendering**; a preview appears when ready.
3. **Open (live parse)**: browser parses the original file (original must exist; ACEX not required).
4. **Open (prerendered)** / click preview: iframe loads that drawing’s `viewer.html` (layers / layouts / measure come from the ACEX viewer).

## Architecture

```text
Browser ──chunked upload──► Next.js API ──► SQLite + data/
                               │
                               ▼
                    cad-html-exporter (Node)
                               │
                               ▼
                    ACEX package + preview.jpg
                               │
           ┌───────────────────┴───────────────────┐
           ▼                                       ▼
 live: cad-simple-viewer                  prerender: viewer.html
      + original DWG/DXF                        + drawing.acex.json + chunks/
```

## ACEX hosting note (important)

`.acex.gz` / `.osnap.gz` must be served as **opaque bytes**. Do **not** set `Content-Encoding: gzip`.  
If the browser auto-decompresses once, the viewer’s gunzip will fail. This demo serves ACEX via  
`GET /api/drawings/[id]/acex/[[...path]]` with explicit headers — packages are not dropped into `public/`.

## Layout

```text
app/api/uploads…          Chunked upload
app/api/drawings…         List / original / preview / ACEX
components/               Drive UI, LiveViewer, PrerenderViewer, i18n
lib/db.ts                 SQLite
lib/convert-queue.ts      Serial prerender queue (cad-html-exporter)
lib/client-dwg-parser.ts  Browser DWG parser selection (dwg → libredwg)
scripts/copy-workers.mjs
docs/PLAN.md              Implementation plan (English)
cad-data/                 Submodule: fonts, templates, samples
data/                     Runtime data (gitignored)
.github/workflows/ci.yml  Lint, typecheck, build
```

## DWG parser selection

Both open modes resolve the DWG parser with the same preference order:

1. Optional `@mlightcad/dwg-converter` (private, `optionalDependency`) → `dwg`
2. Otherwise → `libredwg` (always available)
3. Server: force with `DWG_PARSER=dwg|libredwg`; commercial license via `DWG_LICENSE_KEY` (omit for trial)

Server side, `scripts/convert-drawing.mjs` picks the parser for `exportFileToHtml`. Browser side, [`lib/client-dwg-parser.ts`](./lib/client-dwg-parser.ts) picks it before `openDocument` (commercial on the main thread; LibreDWG via its deployed worker):

- package missing → falls back to LibreDWG
- commercial license expired/invalid → falls back to LibreDWG

**Main thread for commercial `dwg-converter`:** when you use the private parser, prefer `useWorker: false` (this demo already does). After a large DWG is parsed, posting the result from a Web Worker back to the page pays a **structured clone** cost that grows with drawing size; on files about **50 MB and up**, that clone can dominate open time. Main-thread parse keeps the database on the same thread and skips that copy, so large drawings open faster. For small drawings the difference is usually minor. LibreDWG remains worker-based (WASM) and is unaffected by this guidance.

Falling back is logged as a `console.warn`, so the browser path never fails to open a drawing just because the optional parser is unavailable. Set `NEXT_PUBLIC_DWG_LICENSE_KEY` to supply a browser license key (omit to use the package's 30-day trial, stored in IndexedDB).

Without GitHub Packages access, `pnpm install` skips the optional `dwg-converter` and **both** paths use LibreDWG — the demo still runs end-to-end.

With access, set `GITHUB_TOKEN` (`read:packages`) so the optional dependency installs and is preferred.

Env vars for the browser path: `NEXT_PUBLIC_DWG_LICENSE_KEY` (commercial license; omit for trial), `NEXT_PUBLIC_CAD_DATA_BASE_URL` (CDN-hosted fonts).

Local sync for unpublished `data-model` / `cad-html-exporter` fixes (Node-native ESM `lib/` + exporter externalize):

```bash
cd ../realdwg-web && pnpm --filter @mlightcad/common --filter @mlightcad/geometry-engine --filter @mlightcad/graphic-interface --filter @mlightcad/data-model run build
cd ../cad-viewer && pnpm --filter @mlightcad/cad-html-exporter run build
cd ../cad-viewer-nextjs-demo && pnpm sync:local-mlightcad
```

## License notes

- This demo code: MIT (adjust if your repo policy differs)
- `@mlightcad/libredwg-converter`: **GPL** (live parse fallback; also server prerender when the commercial package is absent)
- `@mlightcad/dwg-converter`: private / UNLICENSED (optional; preferred for live parse and server prerender)
- Other `@mlightcad/cad-simple-viewer` core packages are mostly MIT (see each package’s `package.json`)
- Fonts/templates in `cad-data/`: third-party; obtain licenses yourself

## Known limitations (demo)

- Convert queue is **serial in the current Node process**; after `next dev` HMR / restart, orphan convert PIDs (`.convert.pid`) are killed before `processing` jobs are re-enqueued
- Max file size ~**200MB**; no multi-user auth
- `AcApDocManager` is a singleton; re-entering the Live page may find plugins already loaded (demo handles this defensively)
