import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computeWorkBuildSignature } from './work-build-signature.mjs'
import { stageWorkBuild } from './work-build-stage.mjs'
import { findPrebuiltWorkBuild, workBuildPaths } from './work-build-swap.mjs'
import { getPendingInstallReason } from './work-dependency-state.mjs'

let repoRoot
let outDir

function write(relativePath, contents) {
  const filePath = path.join(repoRoot, relativePath)
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, contents)
}

function fakeSteps(overrides = {}) {
  return {
    compileCli: (_repoRoot, cliBuildDir) => {
      mkdirSync(path.join(cliBuildDir, 'cli'), { recursive: true })
      writeFileSync(path.join(cliBuildDir, 'cli/index.js'), '')
    },
    bundleApp: (_repoRoot, buildDir) => {
      for (const entry of ['main/index.js', 'preload/index.js', 'renderer/index.html']) {
        mkdirSync(path.dirname(path.join(buildDir, entry)), { recursive: true })
        writeFileSync(path.join(buildDir, entry), 'new')
      }
    },
    finishCliBuild: () => {},
    ...overrides
  }
}

function runStage(options = {}) {
  return stageWorkBuild({ repoRoot, outDir, log: () => {}, steps: fakeSteps(), ...options })
}

beforeEach(() => {
  repoRoot = mkdtempSync(path.join(tmpdir(), 'orca-work-stage-'))
  outDir = path.join(repoRoot, 'out')
  write('src/main/index.ts', 'one')
  write('src/cli/index.ts', 'cli')
  write('out/main/index.js', 'running')
  write('out/cli/index.js', 'running')
})

afterEach(() => {
  rmSync(repoRoot, { recursive: true, force: true })
})

describe('stageWorkBuild', () => {
  it('builds next to the running output without touching it', async () => {
    await expect(runStage()).resolves.toEqual({ sourcesUnchanged: true })
    expect(readFileSync(path.join(outDir, 'main/index.js'), 'utf8')).toBe('running')
    expect(readFileSync(path.join(outDir, 'cli/index.js'), 'utf8')).toBe('running')
    expect(findPrebuiltWorkBuild(outDir, await computeWorkBuildSignature(repoRoot))).not.toBeNull()
  })

  it('leaves an earlier finished build in place when a later one fails', async () => {
    await runStage()
    const signature = await computeWorkBuildSignature(repoRoot)
    const failing = fakeSteps({
      bundleApp: () => {
        throw new Error('bundle failed')
      }
    })
    await expect(runStage({ steps: failing })).rejects.toThrow('bundle failed')
    expect(findPrebuiltWorkBuild(outDir, signature)).not.toBeNull()
    expect(readdirSync(workBuildPaths(outDir).prebuiltDir)).toEqual(['ready'])
  })

  it('marks the result stale when a source changes during the build', async () => {
    const editing = fakeSteps({ finishCliBuild: () => write('src/main/index.ts', 'two') })
    await expect(runStage({ steps: editing })).resolves.toEqual({ sourcesUnchanged: false })
    expect(findPrebuiltWorkBuild(outDir, await computeWorkBuildSignature(repoRoot))).toBeNull()
  })

  it('stages the app without a CLI only when a CLI failure is tolerated', async () => {
    const failingCli = fakeSteps({
      compileCli: () => {
        throw new Error('type error')
      }
    })
    await expect(runStage({ steps: failingCli })).rejects.toThrow('type error')
    await runStage({ steps: failingCli, tolerateCliFailure: true })
    const { readyDir } = workBuildPaths(outDir)
    expect(existsSync(path.join(readyDir, 'main/index.js'))).toBe(true)
    expect(existsSync(path.join(readyDir, 'cli/index.js'))).toBe(false)
  })
})

describe('computeWorkBuildSignature', () => {
  it('follows contents, not modification times', async () => {
    const before = await computeWorkBuildSignature(repoRoot)
    const later = new Date(Date.now() + 60_000)
    utimesSync(path.join(repoRoot, 'src/main/index.ts'), later, later)
    expect(await computeWorkBuildSignature(repoRoot)).toBe(before)
    write('src/cli/index.ts', 'changed')
    expect(await computeWorkBuildSignature(repoRoot)).not.toBe(before)
  })
})

describe('getPendingInstallReason', () => {
  it('asks for an install only when the lockfile differs from the installed one', () => {
    write('pnpm-lock.yaml', 'lock-1')
    expect(getPendingInstallReason(repoRoot)).toBe('dependencies are not installed')
    write('node_modules/.pnpm/lock.yaml', 'lock-1')
    expect(getPendingInstallReason(repoRoot)).toBeNull()
    write('pnpm-lock.yaml', 'lock-2')
    expect(getPendingInstallReason(repoRoot)).toContain('differs')
  })
})
