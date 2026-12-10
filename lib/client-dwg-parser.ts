/**
 * Browser DWG parser selection for the live viewer.
 *
 * Mirrors the server-side preference in `scripts/convert-drawing.mjs`:
 *
 * 1. `@mlightcad/dwg-converter` — private, optionalDependency; used when the
 *    package is installed (main-thread parse via `useWorker: false`).
 * 2. `@mlightcad/libredwg-converter` — GPL, always installed; runs in a worker.
 *
 * `cad-simple-viewer` registers no DWG converter of its own, so the host app
 * must pick one before opening a drawing.
 */
import type { AcDbDatabaseConverter } from '@mlightcad/data-model'

/** DWG parser the live viewer is currently using. */
export type ClientDwgParser = 'dwg' | 'libredwg'

export interface RegisterClientDwgConverterOptions {
  /** Deployed `libredwg-parser-worker.js` URL (from `@mlightcad/libredwg-converter`). */
  libredwgWorkerUrl: string
  /**
   * Offline license key for `@mlightcad/dwg-converter`.
   * Omit to use that package's browser evaluation period (IndexedDB).
   */
  licenseKey?: string
}

export interface ClientDwgParserResult {
  /** Parser that was actually registered. */
  parser: ClientDwgParser
  /**
   * Worker script URL for readiness probes when the registered parser uses a
   * Web Worker. Commercial `dwg` runs on the main thread, so this is omitted;
   * LibreDWG always sets it. Pass to
   * `AcApDocManager.createInstance({ webworkerFileUrls: { dwgParser } })` only
   * when defined.
   */
  workerUrl?: string
  /** Why the preferred parser was skipped; only set when falling back. */
  fallbackReason?: string
}

/** Reads the optional build-time license key for the commercial parser. */
export function dwgLicenseKeyFromEnv(): string | undefined {
  const key = process.env.NEXT_PUBLIC_DWG_LICENSE_KEY
  return key?.trim() || undefined
}

/**
 * Imports the optional private package.
 *
 * `turbopackOptional` keeps `next build` working for installs without GitHub
 * Packages access: the dependency is bundled when present and skipped without
 * a build error when absent (the import then throws at runtime).
 */
function importDwgConverter(): Promise<typeof import('@mlightcad/dwg-converter')> {
  return import(/* turbopackOptional: true */ '@mlightcad/dwg-converter')
}

type CommercialDwgAttempt =
  | { ok: true; converter: AcDbDatabaseConverter }
  | { ok: false; reason: string }

async function createCommercialDwgConverter(
  licenseKey: string | undefined
): Promise<CommercialDwgAttempt> {
  let mod: typeof import('@mlightcad/dwg-converter')
  try {
    mod = await importDwgConverter()
  } catch {
    return { ok: false, reason: '@mlightcad/dwg-converter is not installed' }
  }

  if (typeof mod?.AcDbDwgConverter !== 'function') {
    return { ok: false, reason: '@mlightcad/dwg-converter is not installed' }
  }

  // Fail over before opening anything: an expired trial / invalid key would
  // otherwise surface as a parse error mid-open instead of the LibreDWG path.
  try {
    const status =
      typeof mod.getLicenseStatus === 'function'
        ? await mod.getLicenseStatus(licenseKey)
        : 'trial'
    if (status === 'expired' || status === 'invalid') {
      return {
        ok: false,
        reason: `@mlightcad/dwg-converter license is ${status}`
      }
    }
  } catch {
    /* license probe is best-effort; let the converter enforce it */
  }

  try {
    return {
      ok: true,
      // Main thread: avoids worker marshalling and is faster for this parser.
      // Lazy-loads dist/dwg-parser-main.js beside the package entry.
      converter: new mod.AcDbDwgConverter({
        convertByEntityType: false,
        useWorker: false,
        licenseKey
      })
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      reason: `@mlightcad/dwg-converter failed to initialize: ${detail}`
    }
  }
}

/**
 * Registers LibreDWG (GPL) as the DWG converter.
 *
 * Also used to fall back after the commercial parser fails mid-open.
 */
export async function registerLibreDwgConverter(
  libredwgWorkerUrl: string
): Promise<ClientDwgParserResult> {
  const { AcDbDatabaseConverterManager, AcDbFileType } = await import(
    '@mlightcad/data-model'
  )
  const { AcDbLibreDwgConverter } = await import(
    '@mlightcad/libredwg-converter'
  )
  AcDbDatabaseConverterManager.instance.register(
    AcDbFileType.DWG,
    new AcDbLibreDwgConverter({
      convertByEntityType: false,
      useWorker: true,
      parserWorkerUrl: libredwgWorkerUrl
    })
  )
  return { parser: 'libredwg', workerUrl: libredwgWorkerUrl }
}

/**
 * Registers a DWG converter for `AcDbFileType.DWG`, preferring the commercial
 * `@mlightcad/dwg-converter` (main thread) and falling back to LibreDWG (worker).
 *
 * Must run in the browser before opening a DWG document.
 */
export async function registerClientDwgConverter(
  options: RegisterClientDwgConverterOptions
): Promise<ClientDwgParserResult> {
  const { libredwgWorkerUrl, licenseKey } = options

  const commercial = await createCommercialDwgConverter(licenseKey)
  if (commercial.ok) {
    const { AcDbDatabaseConverterManager, AcDbFileType } = await import(
      '@mlightcad/data-model'
    )
    AcDbDatabaseConverterManager.instance.register(
      AcDbFileType.DWG,
      commercial.converter
    )
    return { parser: 'dwg' }
  }

  const result = await registerLibreDwgConverter(libredwgWorkerUrl)
  return { ...result, fallbackReason: commercial.reason }
}
