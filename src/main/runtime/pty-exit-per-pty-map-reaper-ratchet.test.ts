/**
 * Ratchet: `onPtyExit` is the reaper for per-PTY runtime state, and every
 * per-PTY-keyed collection on the runtime must be accounted for there.
 *
 * `ptyLifecycleGenerationById` was added next to the siblings the reaper already
 * deleted and was simply never added to the list. Nothing failed, so it
 * accumulated one number per PTY for the life of the process. A hand-maintained
 * delete list has no way to notice the next omission; this does.
 *
 * The field list is read off a real instance rather than parsed out of the source,
 * so a map declared anywhere on the runtime is covered the moment it exists. Every
 * field must land in exactly one bucket, and the "cleaned by a helper" bucket is
 * verified against the helper's real source rather than trusted as an allowlist.
 *
 * Ported from upstream #18320. Upstream splits the runtime into mixin modules;
 * this fork keeps it in one file, so the reaper and helpers are sliced out of
 * `orca-runtime.ts` by method name instead of read as whole modules.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

const repoRoot = resolve(__dirname, '../../..')
const RUNTIME_MODULE = 'src/main/runtime/orca-runtime.ts'
const REAPER_SIGNATURE = '  onPtyExit(ptyId: string'

/** `fooByPtyId`, plus the older `ById` spellings that are still keyed by pty id. */
const PTY_KEYED_FIELD = /(?:ByPtyId|Pty[A-Za-z]*ById)$/i

/** Cleared by a helper the reaper calls; the helper is verified below, not trusted. */
const CLEARED_BY_REAPER_HELPER: Record<string, { helper: string }> = {
  waitBlockedCheckStateByPtyId: { helper: 'clearWaitBlockedCheckState' },
  ptyTitleTrackersByPtyId: { helper: 'disposePtyTitleTracker' }
}

/** Outlives the exit on purpose; each is reaped by its own later teardown. */
const INTENTIONALLY_RETAINED: Record<string, string> = {
  ptysById:
    'the record carries lastExitCode for `ps` and reconnect; pruneDisconnectedPtyRecords owns it',
  leavesByPtyId:
    'rebuilt from the renderer graph by rebuildLeafPtyIndex; the leaf shows the exit state until tab teardown',
  handleByPtyId:
    'the terminal handle stays addressable after exit; dropDisconnectedPtyRecord retires it'
}

/** Comments are stripped so a commented-out delete cannot satisfy the ratchet. */
function readRuntimeSource(): string {
  return readFileSync(join(repoRoot, RUNTIME_MODULE), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** Brace-matches one method body out of the runtime source, starting at its signature. */
function methodBody(source: string, signature: string): string {
  const start = source.indexOf(signature)
  if (start < 0) {
    throw new Error(`method not found: ${signature}`)
  }
  // Skip the parameter list: a default like `options = {}` would otherwise open the body.
  const paramsEnd = source.indexOf(')', start)
  const open = source.indexOf('{', source.indexOf(':', paramsEnd))
  let depth = 0
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') {
      depth += 1
    } else if (source[index] === '}') {
      depth -= 1
      if (depth === 0) {
        return source.slice(open, index + 1)
      }
    }
  }
  throw new Error(`unterminated method: ${signature}`)
}

function ptyKeyedFieldNames(): string[] {
  const runtime = new OrcaRuntimeService() as unknown as Record<string, unknown>
  return Object.keys(runtime).filter((key) => {
    const value = runtime[key]
    return PTY_KEYED_FIELD.test(key) && (value instanceof Map || value instanceof Set)
  })
}

describe('onPtyExit per-PTY map reaper coverage', () => {
  const fields = ptyKeyedFieldNames()
  const runtimeSource = readRuntimeSource()
  const reaperSource = methodBody(runtimeSource, REAPER_SIGNATURE)

  it('does not accept a commented-out delete as coverage', () => {
    // Upstream's first draft of this ratchet passed against a tree where the fix
    // was commented out, because the comment still contained the call text.
    expect(reaperSource).not.toContain('Safe against respawn')
    expect(reaperSource).toContain('this.ptyLifecycleGenerationById.delete(ptyId)')
  })

  it('finds the per-PTY fields it claims to scan', () => {
    // Guards the detector itself: a rename that breaks the regex would otherwise
    // make this whole file pass by scanning nothing.
    expect(fields.length).toBeGreaterThan(15)
    expect(fields).toContain('ptyLifecycleGenerationById')
    expect(fields).toContain('providerVisibleRetryAtByPtyId')
  })

  it('accounts for every per-PTY-keyed collection on the runtime', () => {
    const unaccounted = fields.filter(
      (field) =>
        !reaperSource.includes(`this.${field}.delete(ptyId)`) &&
        !(field in CLEARED_BY_REAPER_HELPER) &&
        !(field in INTENTIONALLY_RETAINED)
    )
    expect(
      unaccounted,
      'onPtyExit must delete these per-PTY entries, or they must be classified in this test'
    ).toEqual([])
  })

  it('keeps every classification about a field that still exists', () => {
    const known = new Set(fields)
    const stale = [
      ...Object.keys(CLEARED_BY_REAPER_HELPER),
      ...Object.keys(INTENTIONALLY_RETAINED)
    ].filter((field) => !known.has(field))
    expect(stale, 'classified fields that no longer exist').toEqual([])
  })

  it('verifies each helper is called by the reaper and deletes the field it is credited with', () => {
    for (const [field, { helper }] of Object.entries(CLEARED_BY_REAPER_HELPER)) {
      expect(reaperSource, `onPtyExit must call ${helper}`).toContain(`this.${helper}(ptyId)`)
      expect(
        methodBody(runtimeSource, `  private ${helper}(ptyId: string`),
        `${helper} must delete ${field}`
      ).toContain(`this.${field}.delete(ptyId)`)
    }
  })
})

describe('per-PTY lifecycle generation retention (leak regression)', () => {
  type Internals = {
    ptyLifecycleGenerationById: Map<string, number>
    getPtyLifecycleGeneration: (ptyId: string) => number
    dropDisconnectedPtyRecord: (ptyId: string) => void
  }

  it('retains no lifecycle generation after a spawn/exit cycle', () => {
    const runtime = new OrcaRuntimeService()
    const internals = runtime as unknown as Internals
    for (let index = 0; index < 50; index += 1) {
      const ptyId = `pty-${index}`
      runtime.onPtySpawned(ptyId)
      runtime.onPtyExit(ptyId, 0)
    }
    expect(internals.ptyLifecycleGenerationById.size).toBe(0)
  })

  it('does not re-mint a reaped generation when the archived record is pruned later', () => {
    // dropDisconnectedPtyRecord advances the generation to fence in-flight work,
    // which would otherwise re-add the entry onPtyExit had already deleted.
    const runtime = new OrcaRuntimeService()
    const internals = runtime as unknown as Internals
    runtime.onPtySpawned('pty-pruned')
    runtime.onPtyExit('pty-pruned', 0)
    internals.dropDisconnectedPtyRecord('pty-pruned')
    expect(internals.ptyLifecycleGenerationById.size).toBe(0)
  })

  it('never hands a respawn a generation a pre-exit capture could still match', () => {
    const runtime = new OrcaRuntimeService()
    const internals = runtime as unknown as Internals
    runtime.onPtySpawned('pty-1')
    const beforeExit = internals.getPtyLifecycleGeneration('pty-1')
    runtime.onPtyExit('pty-1', 0)

    runtime.onPtySpawned('pty-1')
    const afterRespawn = internals.getPtyLifecycleGeneration('pty-1')

    expect(afterRespawn).toBeGreaterThan(beforeExit)
    // Stable once re-minted, so a post-respawn capture keeps matching itself.
    expect(internals.getPtyLifecycleGeneration('pty-1')).toBe(afterRespawn)
  })
})
