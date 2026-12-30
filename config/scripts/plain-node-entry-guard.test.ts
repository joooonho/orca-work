import type { NormalizedOutputOptions, OutputBundle, OutputChunk } from 'rollup'
import { describe, expect, it } from 'vitest'
import { createPlainNodeEntryGuardPlugin } from '../../build-plugins/plain-node-entry-guard'

function chunk(fileName: string, overrides: Partial<OutputChunk> = {}): OutputChunk {
  return {
    type: 'chunk',
    fileName,
    name: fileName.replace(/\.js$/, ''),
    code: '',
    imports: [],
    dynamicImports: [],
    isEntry: false,
    ...overrides
  } as OutputChunk
}

function runGuard(chunks: OutputChunk[]): void {
  const bundle = Object.fromEntries(chunks.map((item) => [item.fileName, item])) as OutputBundle
  const { writeBundle } = createPlainNodeEntryGuardPlugin()
  const hook = writeBundle as (
    this: { meta: { watchMode: boolean } },
    options: NormalizedOutputOptions,
    bundle: OutputBundle
  ) => void
  // A directory without daemon-entry.js: reaching the smoke load means the static checks passed.
  hook.call(
    { meta: { watchMode: false } },
    { dir: '/nonexistent' } as NormalizedOutputOptions,
    bundle
  )
}

describe('plain-node entry guard: daemon chunks', () => {
  it('rejects a chunk the daemon would load after startup, even through a shared chunk', () => {
    expect(() =>
      runGuard([
        chunk('daemon-entry.js', { isEntry: true, imports: ['chunks/shared-1.js'] }),
        chunk('chunks/shared-1.js', { dynamicImports: ['chunks/late-2.js'] }),
        chunk('chunks/late-2.js')
      ])
    ).toThrow('daemon-entry loads "chunks/late-2.js" lazily from "chunks/shared-1.js"')
  })

  it('accepts static chunks and lazily loaded packages', () => {
    expect(() =>
      runGuard([
        chunk('daemon-entry.js', {
          isEntry: true,
          imports: ['chunks/shared-1.js'],
          dynamicImports: ['node:zlib']
        }),
        chunk('chunks/shared-1.js')
      ])
    ).toThrow('failed to load under plain Node')
  })
})
