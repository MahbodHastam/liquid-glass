// Bundle-size budgets, minified + gzipped as a consumer's production build sees them (vue external,
// NODE_ENV=production). Usage: node scripts/size.ts
// An entry counts everything it loads up front, as one file. Chunks behind a dynamic import are
// listed on their own, because pages that don't use them never fetch them.
import type { Plugin } from 'esbuild'
import { basename } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const BUDGET = 15.5 * 1000
const LAZY_BUDGET = 9.5 * 1024 // without snapDOM itself
const VARIANTS_BUDGET = 4 * 1024 // all built-in variants together
const entries = ['dist/index.js', 'dist/core.js']

let failed = false
function check(name: string, bytes: number, budget: number): void {
  const ok = bytes <= budget
  failed ||= !ok
  console.log(
    `${ok ? '✔' : '✘'} ${name}: ${(bytes / 1024).toFixed(2)} KiB min+gzip (budget ${(budget / 1024).toFixed(2)} KiB)`,
  )
}

const shared = {
  bundle: true,
  minify: true,
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
} as const
const external = ['vue', '@zumer/snapdom']
const gz = (code: Uint8Array) => gzipSync(code, { level: 9 }).length

for (const entry of entries) {
  const lazyImports: Plugin = {
    name: 'lazy',
    setup: (b) =>
      b.onResolve({ filter: /^\./ }, (a) =>
        a.kind === 'dynamic-import' ? { path: a.path, external: true } : undefined,
      ),
  }
  const main = (
    await build({
      ...shared,
      entryPoints: [entry],
      external,
      plugins: [lazyImports],
    })
  ).outputFiles[0]!
  check(entry, gz(main.contents), BUDGET)
  if (/snapdom\.toCanvas|from\s*["']@zumer\/snapdom/.test(main.text)) {
    console.log(`✘ ${entry} pulls in the capture library`)
    failed = true
  }

  const { metafile, outputFiles } = await build({
    ...shared,
    entryPoints: [entry],
    external,
    splitting: true,
    metafile: true,
    outdir: 'out',
  })
  const eager = new Set(
    Object.keys(metafile.outputs).filter((p) => metafile.outputs[p]!.entryPoint === entry),
  )
  for (const path of eager) {
    for (const i of metafile.outputs[path]!.imports) {
      if (i.kind === 'import-statement' && !i.external) eager.add(i.path)
    }
  }
  const lazy = outputFiles.filter((f) => ![...eager].some((p) => f.path.endsWith(p)))
  // a page can use either without the other
  const isVariants = (f: { path: string }) => basename(f.path).startsWith('variants')
  for (const [files, budget] of [
    [lazy.filter((f) => !isVariants(f)), LAZY_BUDGET],
    [lazy.filter(isVariants), VARIANTS_BUDGET],
  ] as const) {
    if (files.length)
      check(
        `  on demand (${files.map((f) => basename(f.path).split('-')[0]).join(' + ')})`,
        files.reduce((n, f) => n + gz(f.contents), 0),
        budget,
      )
  }
}
process.exit(failed ? 1 : 0)
