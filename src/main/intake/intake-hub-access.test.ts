import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  killRunningConnectors,
  runConnectorProcess,
  type ConnectorRunner
} from './connector-process'
import { IntakeService } from './intake-service'
import { createMemoryIntake, type MemoryIntake } from './intake-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)
const WORK_ID = 'messenger:direct-2291:88213-88215'
const PASSWORD = 'p@ss word\n"quoted"'

const READ_DIRECT = {
  room: { ref: 'direct-2291', label: '김민수', kind: 'direct', source: 'messenger' },
  since: '88200',
  bundles: [
    {
      sender: '김민수',
      at: '2026-09-28T11:40:00+09:00',
      refs: ['88213', '88214', '88215'],
      texts: [
        '샘플 결제 포털 인증서가 10/2에 만료됩니다.',
        '참고로 VIP 두 대입니다',
        '교체 부탁드려요'
      ]
    }
  ]
}

const READ_MAILBOX = {
  room: { ref: 'mailbox-Inbox', label: '받은메일함', kind: 'mailbox', source: 'mail' },
  since: null,
  mails: [
    {
      ref: '31894',
      sender: '운영팀',
      subject: '[점검] 9월 정기 점검 결과 회신 요청',
      at: '2026-09-29T09:00:00+09:00',
      preview: '이번 달 중 회신 부탁드립니다'
    }
  ]
}

const SOURCES = {
  sources: [
    {
      ref: 'direct-2291',
      label: '김민수',
      kind: 'direct',
      source: 'messenger',
      hasNew: true,
      lastRef: '88215',
      fetchKey: 'buddy:4520'
    },
    {
      ref: 'group-12',
      label: '서비스 알림방',
      kind: 'group',
      source: 'messenger',
      hasNew: false,
      lastRef: '90001',
      fetchKey: 'room:12'
    },
    {
      ref: 'group-55',
      label: '조용한 방',
      kind: 'group',
      source: 'messenger',
      hasNew: false,
      lastRef: null,
      fetchKey: '--help'
    }
  ],
  errors: [{ source: 'mail', error: { kind: 'server', message: 'mail list returned 500' } }]
}

let dir: string
let log: string
let memory: MemoryIntake
let scenario: Record<string, unknown>

// Why: node runs the fake connector on every platform, including Windows where a .mjs is not executable.
const runFake: ConnectorRunner = (request) =>
  runConnectorProcess({
    ...request,
    executablePath: process.execPath,
    args: [FAKE_CONNECTOR, ...request.args],
    env: {
      ...process.env,
      FAKE_PORTAL_CONNECTOR_LOG: log,
      FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify(scenario)
    }
  })

function service(): IntakeService {
  return new IntakeService({ store: memory, ops: memory, runConnector: runFake })
}

function invoked(): string[] {
  return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
}

async function runRound(intake: IntakeService): Promise<void> {
  intake.runNow()
  await intake.waitForRunningRound()
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-intake-hub-'))
  log = join(dir, 'invocations.log')
  memory = createMemoryIntake({
    connectorPath: FAKE_CONNECTOR,
    folderRule: {
      baseFolder: join(dir, 'vault'),
      subPathFormat: '{yy}년 {M}월 이슈/{week}/{title}',
      weekStartDay: 4
    }
  })
  scenario = {
    pull: { exit: 20, stdoutFile: './pull-partial.json' },
    ack: { stdoutFile: './ack-advanced.json' },
    sources: { exit: 20, stdout: SOURCES },
    read: { stdout: READ_DIRECT }
  }
})

afterEach(() => {
  // Why: a test that leaves a pull hanging must not leave its fake connector running.
  killRunningConnectors()
  rmSync(dir, { recursive: true, force: true })
})

describe('hub connector calls', () => {
  it('lists sources with each room’s newest judgement and the mailbox error', async () => {
    const intake = service()
    await runRound(intake)

    const result = await intake.sources({ waitMs: 1_000 })

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    const byRef = new Map(result.sources.map((source) => [source.ref, source]))
    expect(byRef.get('direct-2291')).toMatchObject({
      hasNew: true,
      lastRef: '88215',
      latest: { candidateId: `${WORK_ID}#item0`, state: 'pending', sender: '김민수' },
      counts: { pending: 2, registered: 0, excluded: 0 }
    })
    expect(byRef.get('group-12')).toMatchObject({
      latest: { state: 'excluded', excludedReason: 'ack-only' },
      counts: { pending: 0, registered: 0, excluded: 1 }
    })
    expect(byRef.get('group-55')).toMatchObject({ latest: null, counts: { pending: 0 } })
    expect(result.sources.map((source) => source.fetchKey)).toEqual(['buddy:4520', 'room:12', null])
    expect(result.errors).toEqual([
      { source: 'mail', kind: 'server', message: 'mail list returned 500' }
    ])
  })

  it('answers busy for a connector lock or a running round without reading it as a login problem', async () => {
    scenario.sources = {
      exit: 1,
      stdout: { error: { kind: 'busy', message: 'pid 4242 holds the lock' } }
    }
    const intake = service()
    expect(await intake.sources({ waitMs: 1_000 })).toMatchObject({
      ok: false,
      reason: 'busy',
      errorKind: 'busy'
    })

    scenario.pull = { hang: true }
    intake.runNow()
    const before = invoked().length
    expect(await intake.read('direct-2291', { waitMs: 1_000 })).toMatchObject({
      ok: false,
      reason: 'busy',
      errorKind: 'round-running'
    })
    expect(
      invoked()
        .slice(before)
        .some((line) => line.startsWith('read'))
    ).toBe(false)
    expect((await intake.status()).session).toBeNull()
  })

  it('lists every room with --all only when asked, and passes `complete` through', async () => {
    const OLD_ROOM = {
      ref: 'group-901',
      label: '작년 프로젝트방',
      kind: 'group',
      source: 'messenger',
      hasNew: false,
      lastRef: '100',
      fetchKey: 'room:901'
    }
    scenario['sources --all'] = {
      stdout: { sources: [...SOURCES.sources, OLD_ROOM], complete: false }
    }
    const intake = service()

    const recent = await intake.sources({ waitMs: 1_000 })
    const all = await intake.allSources({ waitMs: 1_000 })

    expect(recent).toMatchObject({ ok: true })
    expect(recent.ok && 'complete' in recent).toBe(false)
    expect(all).toMatchObject({ ok: true, complete: false })
    expect(all.ok && all.sources.map((source) => source.ref)).toContain('group-901')
    expect(invoked()).toEqual(['sources --json', 'sources --json --all'])
  })

  it('names an old connector that refuses --all, and keeps the default list working', async () => {
    scenario.sources = { exit: 20, stdout: SOURCES, unknownFlags: ['--all'] }
    const intake = service()

    expect(await intake.allSources({ waitMs: 1_000 })).toMatchObject({
      ok: false,
      reason: 'failed',
      errorKind: 'all-sources-unsupported',
      exitCode: 2
    })
    expect(await intake.sources({ waitMs: 1_000 })).toMatchObject({ ok: true })

    // Why: a connector that ignores the flag answers its default list, which is not every room.
    scenario['sources --all'] = { stdout: { sources: SOURCES.sources } }
    expect(await intake.allSources({ waitMs: 1_000 })).toMatchObject({
      ok: false,
      errorKind: 'all-sources-unsupported'
    })
  })

  it('reads a room after its watermark and marks the session logged out on exit 10', async () => {
    const intake = service()
    const read = await intake.read('direct-2291', { waitMs: 1_000 })
    expect(read).toMatchObject({
      ok: true,
      room: { ref: 'direct-2291' },
      since: '88200',
      mails: []
    })
    expect(invoked()).toEqual(['read --room direct-2291 --json'])

    scenario.read = {
      exit: 10,
      stdout: { error: { kind: 'auth-required', message: 'session expired' } }
    }
    expect(await intake.read('direct-2291', { waitMs: 1_000 })).toMatchObject({
      ok: false,
      reason: 'auth-required'
    })
    expect((await intake.status()).session).toMatchObject({
      state: 'loggedout',
      learnedFrom: 'read'
    })
  })

  it('logs in through stdin only and keeps neither the id nor the password', async () => {
    const stdin = join(dir, 'stdin')
    scenario.login = {
      echoStdinTo: stdin,
      stdout: { state: 'authenticated', account: 'sample', credentialSaved: true }
    }
    const intake = service()

    const result = await intake.login({ username: 'sample', password: PASSWORD }, { waitMs: 1_000 })

    expect(result).toEqual({
      ok: true,
      state: 'authenticated',
      account: 'sample',
      credentialSaved: true
    })
    expect(invoked()).toEqual(['login --stdin'])
    expect(JSON.parse(readFileSync(stdin, 'utf8'))).toEqual({
      username: 'sample',
      password: PASSWORD
    })
    expect(JSON.stringify(memory.state())).not.toContain('p@ss')
    expect(JSON.stringify(memory.getIntakeSettings())).not.toContain('p@ss')
    expect((await intake.status()).session).toMatchObject({
      state: 'authenticated',
      account: 'sample'
    })

    scenario.login = {
      exit: 10,
      stdout: { error: { kind: 'auth-required', message: '로그인이 거절되었습니다' } }
    }
    const rejected = await intake.login(
      { username: 'sample', password: PASSWORD },
      { waitMs: 1_000 }
    )
    expect(rejected).toMatchObject({ ok: false, reason: 'auth-required' })
    expect(JSON.stringify(rejected)).not.toContain('p@ss')
  })
})

describe('a candidate made from a conversation', () => {
  it('takes its excerpt from the last read, flags the same evidence, and is deterministic', async () => {
    const intake = service()
    await runRound(intake)
    expect(() =>
      intake.createFromConversation({ roomRef: 'direct-2291', refs: ['88213'] })
    ).toThrow('intake_read_required')
    await intake.read('direct-2291', { waitMs: 1_000 })
    expect(() =>
      intake.createFromConversation({ roomRef: 'direct-2291', refs: ['99999'] })
    ).toThrow('intake_evidence_not_in_read')

    const made = intake.createFromConversation({ roomRef: 'direct-2291', refs: ['88215', '88213'] })

    expect(made).toMatchObject({
      created: true,
      candidate: {
        id: `${WORK_ID}#manual`,
        kind: 'work',
        state: 'pending',
        title: '샘플 결제 포털 인증서가 10/2에 만료됩니다.',
        origin: {
          roomLabel: '김민수',
          roomKind: 'direct',
          sender: '김민수',
          at: '2026-09-28T11:40:00+09:00',
          refs: ['88213', '88215'],
          excerpt: '샘플 결제 포털 인증서가 10/2에 만료됩니다.\n교체 부탁드려요'
        },
        reviewReasons: ['duplicate'],
        duplicateOf: { kind: 'candidate', id: WORK_ID, basis: 'evidence' }
      }
    })
    expect(
      intake.createFromConversation({ roomRef: 'direct-2291', refs: ['88213', '88215'] })
    ).toMatchObject({
      created: false,
      candidate: { id: `${WORK_ID}#manual` }
    })
  })

  it('is accepted, reverted, and made again like any other candidate', async () => {
    const intake = service()
    scenario.read = { stdout: READ_MAILBOX }
    await intake.read('mailbox-Inbox', { waitMs: 1_000 })
    const { candidate } = intake.createFromConversation({
      roomRef: 'mailbox-Inbox',
      refs: ['31894']
    })
    expect(candidate).toMatchObject({
      id: 'mail:mailbox-Inbox:31894#manual',
      title: '[점검] 9월 정기 점검 결과 회신 요청',
      origin: {
        sender: '운영팀',
        excerpt: '[점검] 9월 정기 점검 결과 회신 요청\n이번 달 중 회신 부탁드립니다'
      }
    })
    expect(candidate).not.toHaveProperty('duplicateOf')

    const accepted = await intake.accept({
      candidateId: candidate.id,
      title: '정기 점검 회신',
      date: '2026-10-02'
    })
    expect(accepted.work).toMatchObject({
      name: '정기 점검 회신',
      status: 'pending',
      dueDate: '2026-10-02'
    })
    expect(readFileSync(join(accepted.folderPath!, '원문.md'), 'utf8')).toContain(
      '회차 `conversation`'
    )
    expect(() =>
      intake.createFromConversation({ roomRef: 'mailbox-Inbox', refs: ['31894'] })
    ).toThrow('intake_candidate_exists')

    await intake.revert({ candidateId: candidate.id })
    expect(memory.groups).toEqual([])
    expect(
      intake.createFromConversation({ roomRef: 'mailbox-Inbox', refs: ['31894'] })
    ).toMatchObject({
      created: true,
      candidate: { state: 'pending' }
    })
  })

  it('previews the folder an accept would make without making it', async () => {
    const intake = service()
    await runRound(intake)
    const vault = join(dir, 'vault')
    const week = ['26년 9월 이슈', '9월 24일 ~ 9월 30일']

    expect(intake.previewFolder({ candidateId: WORK_ID })).toEqual({
      ok: true,
      baseFolder: vault,
      segments: [...week, '샘플 결제 포털 SSL 인증서 교체'],
      folderPath: join(vault, ...week, '샘플 결제 포털 SSL 인증서 교체'),
      renamed: false
    })
    expect(existsSync(vault)).toBe(false)

    mkdirSync(join(vault, ...week, '교체 1차'), { recursive: true })
    expect(intake.previewFolder({ candidateId: WORK_ID, title: '교체: 1차' })).toMatchObject({
      segments: [...week, '교체 1차 (2)'],
      renamed: true
    })

    memory.updateIntakeSettings({ baseFolder: null })
    expect(intake.previewFolder({ candidateId: WORK_ID })).toEqual({
      ok: false,
      reason: 'folder-rule-missing'
    })
  })
})
