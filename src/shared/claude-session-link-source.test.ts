import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveClaudeSessionLink } from './claude-session-link'
import {
  createRealClaudeSessionLinkSource,
  parseClaudeSessionFile,
  parseContinuedInTail,
  parseOrcaEnvFromPsOutput
} from './claude-session-link-source'

describe('parseClaudeSessionFile', () => {
  it('reads the link fields and tolerates their absence', () => {
    expect(
      parseClaudeSessionFile(
        '{"pid":63296,"sessionId":"0a0b0c0d-3e13","kind":"bg","jobId":"0a0b0c0d","procStart":"Tue Nov 17 07:13:47 2026","status":"idle"}'
      )
    ).toEqual({
      pid: 63296,
      sessionId: '0a0b0c0d-3e13',
      kind: 'bg',
      jobId: '0a0b0c0d',
      parkedJobId: null,
      procStart: 'Tue Nov 17 07:13:47 2026'
    })
    expect(parseClaudeSessionFile('{"pid":1,"sessionId":"s"}')).toMatchObject({
      kind: null,
      jobId: null,
      parkedJobId: null
    })
  })

  it('rejects broken or incomplete files', () => {
    expect(parseClaudeSessionFile('{"pid":1')).toBeNull()
    expect(parseClaudeSessionFile('null')).toBeNull()
    expect(parseClaudeSessionFile('{"sessionId":"s"}')).toBeNull()
    expect(parseClaudeSessionFile('{"pid":"1","sessionId":"s"}')).toBeNull()
  })
})

describe('parseContinuedInTail', () => {
  it('reads only a trailing continued-in record', () => {
    const tail =
      '{"type":"user"}\n{"type":"continued-in","sessionId":"5328cc9a","continuedInSessionId":"0a0b0c0d-3e13-486d-b08f-1b63887ce0e4"}\n'
    expect(parseContinuedInTail(tail)).toBe('0a0b0c0d-3e13-486d-b08f-1b63887ce0e4')
    expect(
      parseContinuedInTail('{"type":"continued-in","continuedInSessionId":"x"}\n{"type":"user"}')
    ).toBeNull()
    expect(parseContinuedInTail('partial line without json')).toBeNull()
    expect(
      parseContinuedInTail('{"type":"continued-in","continuedInSessionId":"../../etc"}')
    ).toBeNull()
  })
})

describe('parseOrcaEnvFromPsOutput', () => {
  it('extracts ORCA_* identity pairs from ps eww output', () => {
    const output =
      'claude --dangerously-skip-permissions NVM_INC=/x ORCA_USER_DATA_PATH=/Users/me/Library/Application Support/orca-dev ORCA_PANE_KEY=tab:leaf ORCA_TERMINAL_HANDLE=term_1 ORCA_WORKTREE_ID=folder:f1'
    expect(parseOrcaEnvFromPsOutput(output)).toMatchObject({
      ORCA_PANE_KEY: 'tab:leaf',
      ORCA_TERMINAL_HANDLE: 'term_1',
      ORCA_WORKTREE_ID: 'folder:f1'
    })
  })
})

describe('createRealClaudeSessionLinkSource', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claude-session-link-'))
    mkdirSync(join(dir, 'sessions'))
    mkdirSync(join(dir, 'projects', '-docs'), { recursive: true })
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('lists parseable session files and skips the rest', async () => {
    writeFileSync(join(dir, 'sessions', '10.json'), '{"pid":10,"sessionId":"a","kind":"bg"}')
    writeFileSync(join(dir, 'sessions', '11.json'), '{broken')
    writeFileSync(join(dir, 'sessions', '10.abc.key'), 'secret')
    const files = await createRealClaudeSessionLinkSource(dir).listSessionFiles()
    expect(files.map((file) => file.pid)).toEqual([10])
  })

  it('finds the continued-in record of a transcript in any project directory', async () => {
    writeFileSync(
      join(dir, 'projects', '-docs', 'old.jsonl'),
      '{"type":"user"}\n{"type":"continued-in","continuedInSessionId":"new-id"}\n'
    )
    const real = createRealClaudeSessionLinkSource(dir)
    await expect(real.readContinuedIn('old')).resolves.toBe('new-id')
    await expect(real.readContinuedIn('missing')).resolves.toBeNull()
    await expect(real.readContinuedIn('../escape')).resolves.toBeNull()
  })

  it('returns empty results when the config directory does not exist', async () => {
    const real = createRealClaudeSessionLinkSource(join(dir, 'nope'))
    await expect(real.listSessionFiles()).resolves.toEqual([])
    await expect(real.readContinuedIn('old')).resolves.toBeNull()
  })
})

describe('real session files with fields Claude Code may drop', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claude-session-format-'))
    mkdirSync(join(dir, 'sessions'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('fails the link quietly instead of throwing', async () => {
    // A daemon session file without jobId, and a hand-off file without parkedJobId.
    writeFileSync(
      join(dir, 'sessions', '63296.json'),
      '{"pid":63296,"sessionId":"0a0b0c0d-3e13","kind":"bg"}'
    )
    writeFileSync(
      join(dir, 'sessions', '45460.json'),
      '{"pid":45460,"sessionId":"5328cc9a","kind":"interactive"}'
    )
    writeFileSync(join(dir, 'sessions', '70000.json'), '{"pid":70000,"sessionId":')
    const real = createRealClaudeSessionLinkSource(dir)
    await expect(resolveClaudeSessionLink(real, { pid: 63296 })).resolves.toEqual({
      ok: false,
      reason: 'missing-fields',
      daemonHosted: true
    })
    await expect(resolveClaudeSessionLink(real, { pid: 70000 })).resolves.toEqual({
      ok: false,
      reason: 'no-session-file',
      daemonHosted: null
    })
    writeFileSync(
      join(dir, 'sessions', '63296.json'),
      '{"pid":63296,"sessionId":"0a0b0c0d-3e13","jobId":"0a0b0c0d"}'
    )
    await expect(resolveClaudeSessionLink(real, { sessionId: '0a0b0c0d-3e13' })).resolves.toEqual({
      ok: false,
      reason: 'missing-fields',
      daemonHosted: null
    })
  })
})

describe.skipIf(process.platform === 'win32')('isProcessAlive start-time guard', () => {
  it('accepts a live pid and rejects a different recorded start time', async () => {
    const real = createRealClaudeSessionLinkSource('/nonexistent')
    await expect(real.isProcessAlive(process.pid, null)).resolves.toBe(true)
    await expect(real.isProcessAlive(process.pid, 'Mon Jan 1 00:00:00 2001')).resolves.toBe(false)
    // Why: an unfamiliar procStart format must not disable the link.
    await expect(real.isProcessAlive(process.pid, '2026-11-17T07:13:47Z')).resolves.toBe(true)
  })
})
