/**
 * Ensure `cad-data/` exists (fonts, templates, sample DWG).
 *
 * Prefer git submodule (pins https://github.com/mlightcad/cad-data).
 * If GitHub git is unreachable, fall back to jsDelivr (same files, same layout).
 * The jsDelivr fallback is incremental: files whose git blob hash already matches
 * the GitHub tree listing are skipped.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const destRoot = resolve(root, 'cad-data')
const marker = join(destRoot, 'fonts', 'fonts.json')
const CDN = 'https://cdn.jsdelivr.net/gh/mlightcad/cad-data@main'
const GITHUB_TREE_URL = 'https://api.github.com/repos/mlightcad/cad-data/git/trees/main?recursive=1'
const force = process.argv.includes('--force')

const EXTRA_PATHS = [
  'templates/acad.dxf',
  'templates/acadiso.dxf',
  'data/canteen.dwg',
]

function alreadyPresent() {
  return existsSync(marker)
}

function log(msg) {
  console.log(`[sync-cad-data] ${msg}`)
}

function destFor(relPath) {
  const normalized = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalized || normalized.includes('..')) {
    throw new Error(`Unsafe cad-data path: ${relPath}`)
  }
  const dest = resolve(destRoot, normalized)
  if (dest !== destRoot && !dest.startsWith(destRoot + sep)) {
    throw new Error(`Path escape: ${relPath}`)
  }
  return dest
}

function cdnUrl(relPath) {
  const encoded = relPath
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/')
  return `${CDN}/${encoded}`
}

function tryGitSubmodule() {
  // Fresh clone (no cad-data yet) still goes through git. Only skip when a plain
  // non-git folder already exists: cloning into it fails twice before timing out,
  // and the CDN fallback below handles those files incrementally.
  if (existsSync(destRoot) && !existsSync(join(destRoot, '.git'))) {
    return false
  }
  // --remote: 拉 submodule 跟踪分支的最新 commit，而非父仓库固定的那个
  const result = spawnSync(
    'git',
    ['submodule', 'update', '--init', '--recursive', '--remote', '--', 'cad-data'],
    { cwd: root, encoding: 'utf8', timeout: 120_000 }
  )
  if (result.status === 0 && alreadyPresent()) {
    log('initialized/updated git submodule cad-data')
    return true
  }
  if (result.stderr) {
    log(`git submodule skipped: ${result.stderr.trim().split('\n').pop()}`)
  }
  return false
}

async function download(relPath) {
  const url = cdnUrl(relPath)
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  const dest = destFor(relPath)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, buf)
  log(`fetched ${relPath} (${buf.length} bytes)`)
  return buf
}

// Git blob hash ("blob <size>\0" + content), same value the GitHub tree API reports.
function gitBlobSha1(buf) {
  const header = Buffer.from(`blob ${buf.length}\0`)
  return createHash('sha1').update(Buffer.concat([header, buf])).digest('hex')
}

function localSha1(relPath) {
  const dest = destFor(relPath)
  if (!existsSync(dest)) return null
  return gitBlobSha1(readFileSync(dest))
}

// Path → git blob sha1 for the current GitHub main. This is the only trusted
// baseline: jsDelivr's listing endpoint serves a stale cached @main snapshot
// (observed 93 files / old names vs 469 on GitHub), so trusting it would
// silently skip real upstream changes. Returns null → caller downloads everything.
async function fetchGitHubListing() {
  const headers = { Accept: 'application/vnd.github+json' }
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  }
  try {
    const res = await fetch(GITHUB_TREE_URL, {
      headers,
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      log(`GitHub tree API returned HTTP ${res.status}; cannot diff, will download all files`)
      return null
    }
    const data = await res.json()
    const map = new Map()
    for (const entry of data.tree ?? []) {
      if (entry.type === 'blob' && entry.sha) {
        map.set(entry.path, entry.sha)
      }
    }
    return map.size > 0 ? map : null
  } catch (err) {
    log(`GitHub tree API unavailable (${err.message}); will download all files`)
    return null
  }
}

async function mapPool(items, concurrency, worker) {
  const pending = [...items]
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (pending.length > 0) {
      const item = pending.shift()
      if (item === undefined) return
      await worker(item)
    }
  })
  await Promise.all(runners)
}

async function syncOne(relPath, listing, counters) {
  const expected = listing?.get(relPath)
  if (expected && localSha1(relPath) === expected) {
    counters.skipped++
    return
  }
  const buf = await download(relPath)
  counters.downloaded++
  if (expected && gitBlobSha1(buf) !== expected) {
    counters.mismatched++
    log(`warning: ${relPath} does not match GitHub main (CDN may serve a stale copy)`)
  }
}

async function downloadFromCdn(listing) {
  mkdirSync(join(destRoot, 'fonts'), { recursive: true })
  const counters = { skipped: 0, downloaded: 0, failed: 0, mismatched: 0 }
  await syncOne('fonts/fonts.json', listing, counters)
  const catalog = JSON.parse(readFileSync(marker, 'utf8'))
  const files = Array.isArray(catalog)
    ? catalog.map((entry) => entry.file).filter(Boolean)
    : []
  const fontPaths = files.map((file) => `fonts/${file}`)
  await mapPool(fontPaths, 6, (p) => syncOne(p, listing, counters))
  // Templates / sample drawing are nice-to-have: warn instead of failing the whole sync
  await mapPool(EXTRA_PATHS, 3, async (p) => {
    try {
      await syncOne(p, listing, counters)
    } catch (err) {
      counters.failed++
      log(`warning: ${p} not synced: ${err.message}`)
    }
  })
  log(
    `done: ${counters.downloaded} downloaded, ${counters.skipped} unchanged` +
      (counters.mismatched ? `, ${counters.mismatched} hash-mismatched` : '') +
      (counters.failed ? `, ${counters.failed} failed (see warnings above)` : '')
  )
}

if (alreadyPresent() && !force) {
  log('cad-data already present, skipping (use --force to re-sync)')
  process.exit(0)
}

if (force) {
  log('--force: will re-sync cad-data from upstream')
}

if (tryGitSubmodule()) {
  process.exit(0)
}

try {
  const listing = await fetchGitHubListing()
  if (listing) {
    log(`GitHub main listing fetched (${listing.size} files); downloading only missing/changed files`)
  }
  await downloadFromCdn(listing)
} catch (err) {
  console.error('[sync-cad-data] failed:', err)
  process.exitCode = 1
}
