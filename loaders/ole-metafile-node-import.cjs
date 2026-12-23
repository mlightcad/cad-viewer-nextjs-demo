/**
 * data-model's OLE metafile rasterizer loads Node builtins via
 * `import(specifier)` where `specifier = ['node', name].join(':')`.
 * That fully-dynamic import is intentional (avoids static `node:` in the
 * browser graph) but Turbopack/webpack treat it as "Can't resolve <dynamic>".
 *
 * Inject webpackIgnore so the import stays a runtime call. Browser paths never
 * reach it (`acdbIsNodeRuntime()` is false); Node exporters keep working.
 */
module.exports = function oleMetafileNodeImportLoader(source) {
  if (typeof source !== 'string') return source
  if (source.includes('webpackIgnore: true')) return source
  return source.replace(
    /import\(\s*specifier\s*\)/g,
    'import(/* webpackIgnore: true */ specifier)'
  )
}
