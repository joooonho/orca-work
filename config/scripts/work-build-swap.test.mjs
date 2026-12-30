import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createCliLoader,
  findPrebuiltWorkBuild,
  hasRunnableApp,
  installPrebuiltWorkBuild,
  isInstalledWorkBuildFresh,
  rollBackUnfinishedSwap,
  workBuildPaths
} from './work-build-swap.mjs'

let outDir

function write(filePath, contents) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, contents)
}

/** Stages a build whose every file carries `label`, the way stageWorkBuild leaves it. */
function stage(label, { withCli = true } = {}) {
  const { readyDir } = workBuildPaths(outDir)
  rmSync(readyDir, { recursive: true, force: true })
  write(path.join(readyDir, 'main/index.js'), label)
  write(path.join(readyDir, `main/chunks/${label}.js`), label)
  write(path.join(readyDir, 'preload/index.js'), label)
  write(path.join(readyDir, 'renderer/index.html'), label)
  if (withCli) {
    write(path.join(readyDir, 'cli/index.js'), createCliLoader(`${label}-id`))
    write(
      path.join(readyDir, 'cli-build/cli/index.js'),
      "exports.main = async () => console.log(require('../shared/name.js'))"
    )
    write(path.join(readyDir, 'cli-build/shared/name.js'), `module.exports = '${label}'`)
  }
  write(path.join(readyDir, '.work-build-stamp'), JSON.stringify({ signature: label }))
}

function installed() {
  return ['main/index.js', 'preload/index.js', 'renderer/index.html'].map((entry) =>
    readFileSync(path.join(outDir, entry), 'utf8')
  )
}

function runCli() {
  return execFileSync(process.execPath, [path.join(outDir, 'cli/index.js')], {
    encoding: 'utf8'
  }).trim()
}

function expectCompleteBuild(label) {
  expect(installed()).toEqual([label, label, label])
  expect(readdirSync(path.join(outDir, 'main/chunks'))).toEqual([`${label}.js`])
  expect(runCli()).toBe(label)
  expect(isInstalledWorkBuildFresh(outDir, label)).toBe(true)
  expect(existsSync(workBuildPaths(outDir).swapDir)).toBe(false)
}

beforeEach(() => {
  outDir = path.join(mkdtempSync(path.join(tmpdir(), 'orca-work-swap-')), 'out')
})

afterEach(() => {
  rmSync(path.dirname(outDir), { recursive: true, force: true })
})

describe('installPrebuiltWorkBuild', () => {
  it('installs into an empty out/', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    expectCompleteBuild('v1')
  })

  it('replaces the installed build and leaves unrelated output alone', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    // The running daemon executes from out/electron-dev; out/web and out/relay are built separately.
    write(path.join(outDir, 'electron-dev/abc/Electron'), 'binary')
    write(path.join(outDir, 'web/web-index.html'), 'web')
    stage('v2')
    installPrebuiltWorkBuild(outDir)
    expectCompleteBuild('v2')
    expect(existsSync(path.join(outDir, 'electron-dev/abc/Electron'))).toBe(true)
    expect(existsSync(path.join(outDir, 'web/web-index.html'))).toBe(true)
    expect(existsSync(workBuildPaths(outDir).readyDir)).toBe(false)
  })

  it('replaces a CLI that `pnpm run build:cli` compiled in place', () => {
    write(path.join(outDir, 'cli/index.js'), "console.log('in-place')")
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    expect(runCli()).toBe('v1')
  })

  it('keeps the replaced CLI build for commands that are still loading it', () => {
    for (const label of ['v1', 'v2', 'v3']) {
      stage(label)
      installPrebuiltWorkBuild(outDir)
    }
    expect(readdirSync(workBuildPaths(outDir).cliBuildsDir).sort()).toEqual(['v2-id', 'v3-id'])
  })

  it('keeps the current CLI when the new build has none', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    stage('v2', { withCli: false })
    installPrebuiltWorkBuild(outDir)
    expect(installed()).toEqual(['v2', 'v2', 'v2'])
    expect(runCli()).toBe('v1')
  })

  // Renames of the second install: CLI build, then (old out, new in) x 3, loader, stamp.
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'puts the previous build back when rename %i fails, and can retry',
    (failingCall) => {
      stage('v1')
      installPrebuiltWorkBuild(outDir)
      stage('v2')
      let calls = 0
      const rename = (from, to) => {
        calls += 1
        if (calls === failingCall) {
          throw new Error('disk trouble')
        }
        renameSync(from, to)
      }
      expect(() => installPrebuiltWorkBuild(outDir, { rename })).toThrow('disk trouble')
      expectCompleteBuild('v1')

      expect(findPrebuiltWorkBuild(outDir, 'v2')).not.toBeNull()
      installPrebuiltWorkBuild(outDir)
      expectCompleteBuild('v2')
    }
  )

  it('does not report a finished swap as failed when only the cleanup fails', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    stage('v2')
    const remove = () => {
      throw new Error('file in use')
    }
    expect(() => installPrebuiltWorkBuild(outDir, { remove })).not.toThrow()
    expect(installed()).toEqual(['v2', 'v2', 'v2'])
    stage('v3')
    installPrebuiltWorkBuild(outDir)
    expectCompleteBuild('v3')
  })

  it('never leaves the CLI loader missing or half-written during a swap', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    stage('v2')
    const seen = []
    installPrebuiltWorkBuild(outDir, {
      rename: (from, to) => {
        seen.push(runCli())
        renameSync(from, to)
        seen.push(runCli())
      }
    })
    expect(new Set(seen)).toEqual(new Set(['v1', 'v2']))
    expect(seen.lastIndexOf('v1')).toBeLessThan(seen.indexOf('v2'))
  })
})

describe('rollBackUnfinishedSwap', () => {
  // A killed process runs no cleanup, so its journal is still there at the next start.
  it.each([2, 3, 4, 5, 6, 7, 8, 9])(
    'restores the previous build after the process died at rename %i',
    (lastCall) => {
      stage('v1')
      installPrebuiltWorkBuild(outDir)
      stage('v2')
      const script = `
        import { renameSync } from 'node:fs'
        import { installPrebuiltWorkBuild } from ${JSON.stringify(new URL('./work-build-swap.mjs', import.meta.url).href)}
        let calls = 0
        installPrebuiltWorkBuild(${JSON.stringify(outDir)}, { rename: (from, to) => {
          calls += 1
          if (calls === ${lastCall}) process.kill(process.pid, 'SIGKILL')
          renameSync(from, to)
        } })`
      expect(() =>
        execFileSync(process.execPath, ['--input-type=module', '-e', script], { stdio: 'ignore' })
      ).toThrow()
      expect(existsSync(workBuildPaths(outDir).journal)).toBe(true)

      expect(rollBackUnfinishedSwap(outDir)).toBe(true)
      expectCompleteBuild('v1')
      expect(findPrebuiltWorkBuild(outDir, 'v2')).not.toBeNull()
    }
  )

  it('does nothing after a finished swap', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    expect(rollBackUnfinishedSwap(outDir)).toBe(false)
    expectCompleteBuild('v1')
  })
})

describe('build freshness', () => {
  it('accepts a prebuilt result only for the sources it was made from', () => {
    stage('v2')
    expect(findPrebuiltWorkBuild(outDir, 'v2')).toMatchObject({ signature: 'v2' })
    expect(findPrebuiltWorkBuild(outDir, 'v3')).toBeNull()
  })

  it('rejects a prebuilt result with missing output', () => {
    stage('v2')
    rmSync(path.join(workBuildPaths(outDir).readyDir, 'renderer'), { recursive: true })
    expect(findPrebuiltWorkBuild(outDir, 'v2')).toBeNull()
  })

  it('treats installed output as stale when the sources or the output changed', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    expect(isInstalledWorkBuildFresh(outDir, 'v2')).toBe(false)
    // `pnpm dev` rewrites out/main in development mode.
    const later = new Date(Date.now() + 60_000)
    utimesSync(path.join(outDir, 'main/index.js'), later, later)
    expect(isInstalledWorkBuildFresh(outDir, 'v1')).toBe(false)
    expect(hasRunnableApp(outDir)).toBe(true)
  })

  it('does not trust the plain-date stamp older runners wrote', () => {
    stage('v1')
    installPrebuiltWorkBuild(outDir)
    writeFileSync(path.join(outDir, '.work-build-stamp'), '2026-12-24T00:03:18.000Z\n')
    expect(isInstalledWorkBuildFresh(outDir, 'v1')).toBe(false)
  })
})
