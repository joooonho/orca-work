import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = join(import.meta.dirname, 'dev-from-work-profile.sh')
const DATA = join('profiles', 'local-default', 'orca-data.json')
// Why: spawnSync blocks the event loop, so Vitest's timeout cannot stop a hung script; this bound does.
const RUN_LIMIT_MS = 30_000

let root
let fakeBin
let launchLog

function writeProfile(dir, data, mtimeSeconds) {
  mkdirSync(join(dir, 'profiles', 'local-default'), { recursive: true })
  writeFileSync(join(dir, DATA), data)
  utimesSync(join(dir, DATA), mtimeSeconds, mtimeSeconds)
}

function run(...args) {
  const result = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    timeout: RUN_LIMIT_MS,
    // Why: a fake pnpm records the launch, so no test ever starts the app or sees a real profile.
    env: { PATH: `${fakeBin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: join(root, 'home') }
  })
  return { code: result.status, stderr: result.stderr, launched: existsSync(launchLog) }
}

describe.skipIf(process.platform === 'win32')('dev-from-work-profile.sh', () => {
  beforeEach(() => {
    // Why: the script resolves symlinks (macOS /var → /private/var), so compare against the real path.
    root = realpathSync(mkdtempSync(join(tmpdir(), 'dev-from-work-')))
    fakeBin = join(root, 'bin')
    launchLog = join(root, 'launch.log')
    mkdirSync(fakeBin)
    writeFileSync(
      join(fakeBin, 'pnpm'),
      `#!/bin/sh\necho "ORCA_DEV_USER_DATA_PATH=$ORCA_DEV_USER_DATA_PATH args=$*" > "${launchLog}"\n`
    )
    chmodSync(join(fakeBin, 'pnpm'), 0o755)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('refuses to run unless both profiles are named', () => {
    const work = join(root, 'work')
    writeProfile(work, 'work', 2_000_000_000)
    for (const args of [[], ['--from', work], ['--to', join(root, 'copy')], ['--from']]) {
      const result = run(...args)
      expect(result.code).toBe(2)
      expect(result.launched).toBe(false)
    }
    expect(run().stderr).toContain('both --from and --to are required')
  })

  it('refuses a non-empty folder it did not make and leaves it untouched', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    writeProfile(work, 'work', 2_000_000_000)
    writeProfile(copy, 'someone else', 1_000_000_000)

    const result = run('--from', work, '--to', copy)

    expect(result).toMatchObject({ code: 1, launched: false })
    expect(result.stderr).toContain('no .orca-dev-copy')
    expect(readFileSync(join(copy, DATA), 'utf8')).toBe('someone else')
    expect(readdirSync(root).some((name) => name.startsWith('copy.bak-'))).toBe(false)
  })

  it('refuses to replace data the work profile has no counterpart for', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    mkdirSync(work)
    writeFileSync(join(work, 'settings.json'), '{}')
    writeProfile(copy, 'only in the copy', 1_000_000_000)
    writeFileSync(join(copy, '.orca-dev-copy'), 'source=x\n')

    const result = run('--from', work, '--to', copy)

    expect(result).toMatchObject({ code: 1, launched: false })
    expect(result.stderr).toContain('the work profile has no')
    expect(readFileSync(join(copy, DATA), 'utf8')).toBe('only in the copy')
  })

  it('refreshes a copy the dev app used, keeping what it wrote in the backup (R4-4)', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    writeProfile(work, 'work', 1_000_000_000)
    writeProfile(copy, 'used in dev', 2_000_000_000)
    writeFileSync(join(copy, '.orca-dev-copy'), 'source=x\n')

    const result = run('--from', work, '--to', copy)

    expect(result).toMatchObject({ code: 0, launched: true })
    expect(readFileSync(join(copy, DATA), 'utf8')).toBe('work')
    const backups = readdirSync(root).filter((name) => name.startsWith('copy.bak-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(root, backups[0], DATA), 'utf8')).toBe('used in dev')
  })

  // Why: four refreshes start dozens of processes, which a loaded full run slowed to 44 s.
  it(
    'keeps only the newest backup, without the caches the app rebuilds (R4-4)',
    () => {
      const work = join(root, 'work')
      const copy = join(root, 'copy')
      writeProfile(work, 'work', 1_000_000_000)
      expect(run('--from', work, '--to', copy).code).toBe(0)
      for (const round of [1, 2, 3]) {
        // The work app ran in between, so the source is newer than the copy each time.
        writeProfile(copy, `dev ${round}`, 1_000_000_000 + round * 10)
        for (const cache of ['Cache', 'Code Cache', join('Partitions', 'p', 'GPUCache')]) {
          mkdirSync(join(copy, cache), { recursive: true })
          writeFileSync(join(copy, cache, 'blob'), 'x')
        }
        writeProfile(work, `work ${round}`, 1_000_000_000 + round * 10 + 5)

        expect(run('--from', work, '--to', copy).code).toBe(0)
      }

      const backups = readdirSync(root).filter((name) => name.startsWith('copy.bak-'))
      expect(backups).toHaveLength(1)
      const backup = join(root, backups[0])
      expect(readFileSync(join(backup, DATA), 'utf8')).toBe('dev 3')
      expect(existsSync(join(backup, 'Cache'))).toBe(false)
      expect(existsSync(join(backup, 'Code Cache'))).toBe(false)
      expect(existsSync(join(backup, 'Partitions', 'p', 'GPUCache'))).toBe(false)
      expect(existsSync(join(backup, 'Partitions', 'p'))).toBe(true)
    },
    4 * RUN_LIMIT_MS
  )

  it('never deletes a backup holding data newer than the work profile, or a folder it did not make', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    writeProfile(work, 'stale work', 1_000_000_000)
    const precious = join(root, 'copy.bak-20260101-000000')
    writeProfile(precious, 'weeks of work', 2_000_000_000)
    writeFileSync(join(precious, '.orca-dev-copy'), 'source=x\n')
    const unmarked = join(root, 'copy.bak-someone')
    writeProfile(unmarked, 'not ours', 1)
    writeProfile(copy, 'copy', 500_000_000)
    writeFileSync(join(copy, '.orca-dev-copy'), 'source=x\n')

    const result = run('--from', work, '--to', copy)

    expect(result.code).toBe(0)
    expect(readFileSync(join(precious, DATA), 'utf8')).toBe('weeks of work')
    expect(readFileSync(join(unmarked, DATA), 'utf8')).toBe('not ours')
    expect(readdirSync(root).filter((name) => name.startsWith('copy.bak-'))).toHaveLength(3)
  })

  it('refuses while the source or the copy app is running', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    writeProfile(work, 'work', 2_000_000_000)
    // Why: this test process is alive, so its pid stands in for a running app.
    writeFileSync(join(work, 'orca-runtime.json'), JSON.stringify({ pid: process.pid }))

    const result = run('--from', work, '--to', copy)

    expect(result).toMatchObject({ code: 1, launched: false })
    expect(result.stderr).toContain('the work app is running')
    expect(existsSync(copy)).toBe(false)

    rmSync(join(work, 'orca-runtime.json'))
    mkdirSync(copy)
    writeFileSync(join(copy, 'orca-runtime.json'), JSON.stringify({ pid: process.pid }))
    expect(run('--from', work, '--to', copy).stderr).toContain('the dev app is running')
  })

  it('refuses a copy that is the source or nests with it', () => {
    const work = join(root, 'work')
    writeProfile(work, 'work', 2_000_000_000)

    expect(run('--from', work, '--to', work).code).toBe(1)
    expect(run('--from', work, '--to', join(work, 'inner')).code).toBe(1)
    expect(run('--from', work, '--to', root).code).toBe(1)
  })

  it('moves the previous copy aside, copies the source, marks it, and launches on it', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    writeProfile(work, 'fresh work', 2_000_000_000)
    mkdirSync(join(work, 'Cache'))
    writeFileSync(join(work, 'orca-runtime.json'), JSON.stringify({ pid: 999_999_999 }))
    writeProfile(copy, 'old copy', 1_000_000_000)
    writeFileSync(join(copy, '.orca-dev-copy'), 'source=x\n')

    const result = run('--from', work, '--to', copy)

    expect(result.code).toBe(0)
    const backups = readdirSync(root).filter((name) => name.startsWith('copy.bak-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(root, backups[0], DATA), 'utf8')).toBe('old copy')
    expect(readFileSync(join(copy, DATA), 'utf8')).toBe('fresh work')
    expect(readFileSync(join(copy, '.orca-dev-copy'), 'utf8')).toContain(`source=${work}`)
    expect(existsSync(join(copy, 'Cache'))).toBe(false)
    expect(existsSync(join(copy, 'orca-runtime.json'))).toBe(false)
    expect(readFileSync(launchLog, 'utf8').trim()).toBe(`ORCA_DEV_USER_DATA_PATH=${copy} args=dev`)
    expect(readFileSync(join(work, DATA), 'utf8')).toBe('fresh work')
  })

  it('copies into a missing or empty folder without a backup', () => {
    const work = join(root, 'work')
    writeProfile(work, 'work', 2_000_000_000)
    const empty = join(root, 'empty')
    mkdirSync(empty)

    expect(run('--from', work, '--to', join(root, 'missing')).code).toBe(0)
    expect(run('--from', work, '--to', empty).code).toBe(0)

    expect(readFileSync(join(root, 'missing', DATA), 'utf8')).toBe('work')
    expect(readFileSync(join(empty, DATA), 'utf8')).toBe('work')
    expect(readdirSync(root).some((name) => name.includes('.bak-'))).toBe(false)
  })

  it('launches on an existing copy with --no-copy only when the script made it', () => {
    const work = join(root, 'work')
    const copy = join(root, 'copy')
    writeProfile(work, 'work', 2_000_000_000)
    writeProfile(copy, 'kept', 1_000_000_000)

    expect(run('--from', work, '--to', copy, '--no-copy')).toMatchObject({
      code: 1,
      launched: false
    })
    writeFileSync(join(copy, '.orca-dev-copy'), 'source=x\n')
    expect(run('--from', work, '--to', copy, '--no-copy').code).toBe(0)
    expect(readFileSync(join(copy, DATA), 'utf8')).toBe('kept')
  })
})
