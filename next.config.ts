import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { NextConfig } from 'next'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const oleMetafileNodeImportLoader = path.join(
  rootDir,
  'loaders/ole-metafile-node-import.cjs'
)

const nextConfig: NextConfig = {
  transpilePackages: [
    '@mlightcad/cad-simple-viewer',
    '@mlightcad/data-model',
    '@mlightcad/libredwg-converter',
    '@mlightcad/mtext-renderer',
    '@mlightcad/three-renderer',
    'three',
    'lodash-es',
  ],
  serverExternalPackages: [
    '@mlightcad/cad-html-exporter',
    '@mlightcad/cad-pdf-exporter',
    '@mlightcad/dwg-converter',
    '@libsql/client',
    'libsql',
  ],
  // data-model ≥1.16.26 (mlightcad 1.9.0): OLE Node path uses
  // `import(specifier)` for builtins. Leave it as a runtime import.
  turbopack: {
    rules: {
      '**/AcDbOleMetafileRasterizer.js': {
        loaders: [oleMetafileNodeImportLoader],
        as: '*.js',
      },
    },
  },
  webpack: (config) => {
    config.module.rules.push({
      test: /AcDbOleMetafileRasterizer\.js$/,
      use: [oleMetafileNodeImportLoader],
    })
    return config
  },
}

export default nextConfig
