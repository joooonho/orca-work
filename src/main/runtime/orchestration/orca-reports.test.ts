import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './db'
import { ORCA_REPORT_SENDER, OrcaReports, readOrcaReport } from './orca-reports'
import type { WatchedDispatch, WorkerReport } from './worker-report'

const WORKER_PANE = 'tab-w:22222222-2222-4222-8222-222222222222'

function seed(db: OrchestrationDb, opts: { coordinator?: string | null; creator?: string } = {}) {
  const task = db.createTask({
    spec: 'Build the thing',
    taskTitle: 'Build',
    ...(opts.creator ? { createdByTerminalHandle: opts.creator } : {})
  })
  const ctx = db.createDispatchContext(task.id, 'term_worker', WORKER_PANE, {
    coordinatorHandle: opts.coordinator === undefined ? 'term_pm' : opts.coordinator
  })
  const dispatch: WatchedDispatch = {
    dispatchId: ctx.id,
    taskId: task.id,
    workerHandle: 'term_worker',
    workerPaneKey: WORKER_PANE
  }
  return { task, ctx, dispatch }
}

function setup(db: OrchestrationDb) {
  const woken: string[] = []
  const logs: string[] = []
  const reports = new OrcaReports({
    getStore: () => db,
    wake: (handle) => woken.push(handle),
    describeWorker: (handle) => (handle === 'term_worker' ? 'Claude Code · worker' : null),
    cliCommand: () => 'orca',
    log: (msg) => logs.push(msg)
  })
  return { reports, woken, logs }
}

describe('OrcaReports', () => {
  let db: OrchestrationDb | null = null
  let tempDir: string | null = null

  afterEach(() => {
    db?.close()
    db = null
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('puts an [Orca] escalation from orca in the coordinator inbox and wakes it', () => {
    db = new OrchestrationDb(':memory:')
    const { dispatch, task } = seed(db)
    const { reports, woken } = setup(db)
    const report: WorkerReport = {
      kind: 'errored',
      dispatch,
      turnKey: '2026-12-18T04:00:00.000Z',
      error: 'rate_limit',
      resetsAt: '3pm (Asia/Seoul)',
      lastAssistantMessage: `${'x'.repeat(700)}You've hit your limit · resets 3pm (Asia/Seoul)`
    }

    const msg = reports.report(report)

    expect(msg).toMatchObject({
      from_handle: ORCA_REPORT_SENDER,
      to_handle: 'term_pm',
      type: 'escalation',
      priority: 'high',
      subject: '[Orca] 작업자가 오류로 멈춤: rate_limit'
    })
    expect(msg?.body).toContain('term_worker')
    expect(msg?.body).toContain('Claude Code · worker')
    expect(msg?.body).toContain(task.id)
    expect(msg?.body).toContain('3pm (Asia/Seoul)')
    expect(msg?.body).toContain('orca orchestration send --to term_worker')
    // Why: only the tail of the last words; a whole essay would flood the coordinator.
    expect(msg?.body).not.toContain('x'.repeat(601))
    expect(readOrcaReport(msg!)).toEqual({
      key: `${dispatch.dispatchId}:errored:2026-12-18T04:00:00.000Z`,
      kind: 'errored',
      dispatchId: dispatch.dispatchId,
      taskId: task.id,
      worker: 'term_worker',
      turnKey: '2026-12-18T04:00:00.000Z',
      error: 'rate_limit',
      resetsAt: '3pm (Asia/Seoul)'
    })
    expect(woken).toEqual(['term_pm'])
  })

  it.each([
    ['finished-silent', '[Orca] 작업자가 보고 없이 턴을 끝냄', 'normal'],
    ['exited', '[Orca] 작업자 종료', 'high'],
    ['lost', '[Orca] 작업자 사라짐(앱 재시작)', 'high']
  ] as const)('words a %s report', (kind, subject, priority) => {
    db = new OrchestrationDb(':memory:')
    const { dispatch } = seed(db)
    const { reports } = setup(db)
    const msg = reports.report({ kind, dispatch, turnKey: 't1', lastAssistantMessage: 'done?' })
    expect(msg).toMatchObject({ subject, priority, type: 'escalation' })
  })

  it('words a waiting-human report with the tool and the start of its input, with room for a held request id', () => {
    db = new OrchestrationDb(':memory:')
    const { dispatch } = seed(db)
    const { reports } = setup(db)
    const msg = reports.report({
      kind: 'waiting-human',
      dispatch,
      turnKey: 'toolu_1',
      toolName: 'Bash',
      toolUseId: 'toolu_1',
      toolInputPreview: `{"command":"rm -rf build"}${'y'.repeat(500)}`
    })
    expect(msg?.subject).toBe('[Orca] 작업자가 사람 응답을 기다림: Bash')
    expect(msg?.body).toContain('rm -rf build')
    expect(msg?.body).not.toContain('y'.repeat(301))
    expect(msg?.body).toContain('사용자에게 알린다')
    expect(readOrcaReport(msg!)).toMatchObject({ toolName: 'Bash', toolUseId: 'toolu_1' })
    expect(readOrcaReport(msg!)).not.toHaveProperty('permissionRequestId')

    const held = reports.report({
      kind: 'waiting-human',
      dispatch,
      turnKey: 'toolu_2',
      toolName: 'Bash',
      permissionRequestId: 'perm_1'
    })
    expect(readOrcaReport(held!)).toMatchObject({ permissionRequestId: 'perm_1' })
    expect(held?.body).toContain('perm_1')
  })

  it('tells the coordinator how to answer a held permission request, within the setting', () => {
    db = new OrchestrationDb(':memory:')
    const { dispatch } = seed(db)
    const { reports } = setup(db)
    const expiresAt = new Date('2026-12-18T15:01:50').getTime()
    const held = reports.report({
      kind: 'waiting-human',
      dispatch,
      turnKey: 'toolu_3',
      toolName: 'Bash',
      toolInputPreview: '{"command":"git push origin main"}',
      permissionRequestId: 'perm_3',
      permissionExpiresAt: expiresAt,
      permissionAnswerMode: 'allow-and-deny'
    })
    expect(held?.body).toContain('붙잡은 권한 요청: perm_3 (15:01:50 까지 답할 수 있다')
    expect(held?.body).toContain(
      `orchestration permission --dispatch ${dispatch.dispatchId} --allow`
    )
    expect(held?.body).toContain(
      `orchestration permission --dispatch ${dispatch.dispatchId} --deny --reason "<이유>"`
    )
    expect(readOrcaReport(held!)).toMatchObject({
      permissionRequestId: 'perm_3',
      permissionExpiresAt: new Date(expiresAt).toISOString()
    })

    const denyOnly = reports.report({
      kind: 'waiting-human',
      dispatch,
      turnKey: 'toolu_4',
      toolName: 'Bash',
      permissionRequestId: 'perm_4',
      permissionAnswerMode: 'deny-only'
    })
    expect(denyOnly?.body).not.toContain('--allow')
    expect(denyOnly?.body).toContain('--deny --reason')
  })

  it('has the user revive a never-ready worker whose Claude is up before restarting it', () => {
    db = new OrchestrationDb(':memory:')
    const { dispatch } = seed(db)
    setup(db).reports.report({ kind: 'never-ready', dispatch, turnKey: 'start' })
    const body = db.getAllMessages('term_pm', 10)[0]!.body
    expect(body).toContain('화면에 Claude 가 떠 있으면 닫지 않는다. 사용자에게 알린다')
    expect(body).toContain('대신 입력하지 않는다')
    expect(body.indexOf('닫지 않는다')).toBeLessThan(body.indexOf('terminal close'))
  })

  it('reports each dispatch:kind:turn key once, even after a restart', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'orca-reports-'))
    const path = join(tempDir, 'orchestration.db')
    db = new OrchestrationDb(path)
    const { dispatch } = seed(db)
    const report: WorkerReport = { kind: 'finished-silent', dispatch, turnKey: 't1' }

    const first = setup(db).reports
    expect(first.report(report)).not.toBeNull()
    expect(first.report(report)).toBeNull()
    // Why: a second reporter (no memory of the key) still finds the filed row.
    expect(setup(db).reports.report(report)).toBeNull()

    db.close()
    db = new OrchestrationDb(path)
    const restarted = setup(db)
    expect(restarted.reports.report(report)).toBeNull()
    expect(restarted.woken).toEqual([])
    expect(restarted.reports.report({ ...report, turnKey: 't2' })).not.toBeNull()
    expect(db.getAllMessages('term_pm').filter((m) => m.from_handle === 'orca')).toHaveLength(2)
  })

  it('falls back to the task creator for dispatch rows without a coordinator', () => {
    db = new OrchestrationDb(':memory:')
    const { dispatch } = seed(db, { coordinator: null, creator: 'term_creator' })
    const { reports } = setup(db)
    expect(reports.report({ kind: 'exited', dispatch, turnKey: 'exit' })?.to_handle).toBe(
      'term_creator'
    )
  })

  it('only logs when no coordinator can be found', () => {
    db = new OrchestrationDb(':memory:')
    const { dispatch } = seed(db, { coordinator: null })
    const { reports, woken, logs } = setup(db)
    expect(reports.report({ kind: 'exited', dispatch, turnKey: 'exit' })).toBeNull()
    expect(woken).toEqual([])
    expect(logs.join('\n')).toContain('no coordinator')
  })
})
