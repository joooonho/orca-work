import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallerAncestorProcess, ClaudeSessionRecord } from '../caller-process-ancestry'

const probeState = vi.hoisted(() => ({
  ancestors: [] as CallerAncestorProcess[],
  session: null as ClaudeSessionRecord | null
}))

vi.mock('../format', () => ({ printResult: vi.fn() }))
vi.mock('../caller-process-ancestry', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    realCallerProcessProbe: {
      listAncestors: () => probeState.ancestors,
      readClaudeSession: (pid: number) =>
        probeState.session?.pid === pid ? probeState.session : null
    }
  }
})

import { ORCHESTRATION_HANDLERS } from './orchestration'

const IDENTITY_ENV_KEYS = [
  'ORCA_TERMINAL_HANDLE',
  'ORCA_PANE_KEY',
  'ORCA_TAB_ID',
  'ORCA_WORKTREE_ID',
  'ORCA_WORKSPACE_ID',
  'ORCA_PROJECT_GROUP_ID'
] as const
const savedEnv = Object.fromEntries(IDENTITY_ENV_KEYS.map((key) => [key, process.env[key]]))

const PM_1234_TAB = '3ce6809b-b4da-40b7-a8a1-a774ceba2de4'
const PM_1234_LEAF = '2793b1af-0fa8-4e60-b03d-e1f05fc63049'
const PM_1234_PANE = `${PM_1234_TAB}:${PM_1234_LEAF}`
const OPENAPI_PANE = '0a896b7b-6c1e-4b2a-9d0e-1f2a3b4c5d6e:2a8c405e-7f8a-4b9c-8d0e-1f2a3b4c5d6e'
const FOLDER_1234 = '/docs/[긴급수정] PROJ-1234'

// The openapi PM's env, inherited by every session its Claude Code daemon pre-spawned.
function setOpenapiPmEnv(): void {
  process.env.ORCA_TERMINAL_HANDLE = 'term_24f692e6'
  process.env.ORCA_PANE_KEY = OPENAPI_PANE
  process.env.ORCA_WORKTREE_ID = 'folder:2731b047'
  process.env.ORCA_WORKSPACE_ID = 'folder:2731b047'
  process.env.ORCA_PROJECT_GROUP_ID = 'group-openapi'
}

function runUnderDaemon(session: ClaudeSessionRecord | null): void {
  probeState.ancestors = [
    { pid: 86142, ppid: 86137, args: 'claude bg-spare --bg-spare /tmp/x.claim.sock' },
    { pid: 60994, ppid: 12200, args: '/u/.local/bin/claude daemon run --origin transient' }
  ]
  probeState.session = session
}

function fakeClient(agentTerminalsIn1234: string[]) {
  const calls: { method: string; params: Record<string, unknown> }[] = []
  const call = vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
    calls.push({ method, params })
    switch (method) {
      case 'folderWorkspace.list':
        return {
          result: {
            folderWorkspaces: [
              { id: '19d369e5', folderPath: FOLDER_1234, projectGroupId: 'group-1234' },
              { id: '2731b047', folderPath: '/docs/openapi', projectGroupId: 'group-openapi' }
            ]
          }
        }
      case 'worktree.list':
        return { result: { worktrees: [] } }
      case 'terminal.list':
        return {
          result: {
            terminals: [
              ...agentTerminalsIn1234.map((handle) => ({
                handle,
                worktreeId: 'folder:19d369e5'
              })),
              { handle: 'term_24f692e6', worktreeId: 'folder:2731b047' }
            ]
          }
        }
      case 'terminal.isRunningAgent':
        return { result: { isRunningAgent: true } }
      case 'terminal.show':
        return {
          result: {
            terminal: { handle: params.terminal, tabId: PM_1234_TAB, leafId: PM_1234_LEAF }
          }
        }
      case 'orchestration.send':
        return { result: { message: { id: 'msg_1' } } }
      case 'orchestration.taskCreate':
        return { result: { task: { id: 'task_1', status: 'ready' } } }
      case 'orchestration.dispatch':
        return { result: { dispatch: { id: 'ctx_1', task_id: 'task_1', status: 'dispatched' } } }
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  const paramsOf = (method: string) => calls.find((entry) => entry.method === method)?.params
  return { client: { call, isRemote: false }, paramsOf }
}

const invoke = (command: string, flags: [string, string | boolean][], client: unknown) =>
  ORCHESTRATION_HANDLERS[command]({
    flags: new Map(flags),
    client,
    cwd: '/work/some-worker-worktree',
    json: true
  } as never)

beforeEach(() => {
  for (const key of IDENTITY_ENV_KEYS) {
    delete process.env[key]
  }
  probeState.ancestors = [{ pid: 2, ppid: 1, args: 'claude --dangerously-skip-permissions' }]
  probeState.session = null
})

afterEach(() => {
  for (const key of IDENTITY_ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = savedEnv[key]
    }
  }
  process.exitCode = undefined
})

const session1234: ClaudeSessionRecord = { pid: 86142, sessionId: '9486dc77', cwd: FOLDER_1234 }

describe('orchestration caller identity under the Claude Code daemon (2026-11-17)', () => {
  it('send records the 1234 PM, not the openapi PM whose env the session inherited', async () => {
    setOpenapiPmEnv()
    runUnderDaemon(session1234)
    const { client, paramsOf } = fakeClient(['term_30f91497'])
    await invoke(
      'orchestration send',
      [
        ['to', 'term_worker'],
        ['subject', 'go']
      ],
      client
    )
    expect(paramsOf('orchestration.send')).toMatchObject({
      from: 'term_30f91497',
      senderPaneKey: PM_1234_PANE
    })
  })

  it('task-create records the 1234 PM as creator', async () => {
    setOpenapiPmEnv()
    runUnderDaemon(session1234)
    const { client, paramsOf } = fakeClient(['term_30f91497'])
    await invoke('orchestration task-create', [['spec', 'do it']], client)
    expect(paramsOf('orchestration.taskCreate')).toMatchObject({
      callerTerminalHandle: 'term_30f91497'
    })
  })

  it('dispatch embeds the 1234 PM as the coordinator', async () => {
    setOpenapiPmEnv()
    runUnderDaemon(session1234)
    const { client, paramsOf } = fakeClient(['term_30f91497'])
    await invoke(
      'orchestration dispatch',
      [
        ['task', 'task_1'],
        ['to', 'term_worker']
      ],
      client
    )
    expect(paramsOf('orchestration.dispatch')).toMatchObject({ from: 'term_30f91497' })
  })

  it('worker_done from a daemon session uses the session-derived worker handle', async () => {
    setOpenapiPmEnv()
    runUnderDaemon(session1234)
    const { client, paramsOf } = fakeClient(['term_30f91497'])
    await invoke(
      'orchestration send',
      [
        ['to', 'term_pm'],
        ['type', 'worker_done'],
        ['subject', 'done']
      ],
      client
    )
    expect(paramsOf('orchestration.send')).toMatchObject({ from: 'term_30f91497' })
  })

  it('fails with untrusted_caller_identity when the folder has two agent terminals', async () => {
    setOpenapiPmEnv()
    runUnderDaemon(session1234)
    const { client, paramsOf } = fakeClient(['term_a', 'term_b'])
    await expect(
      invoke(
        'orchestration send',
        [
          ['to', 'term_worker'],
          ['subject', 'go']
        ],
        client
      )
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
    await expect(
      invoke('orchestration task-create', [['spec', 'do it']], client)
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
    expect(paramsOf('orchestration.send')).toBeUndefined()
  })

  it('accepts an explicit --from and drops the inherited pane key', async () => {
    setOpenapiPmEnv()
    runUnderDaemon(session1234)
    const { client, paramsOf } = fakeClient(['term_a', 'term_b'])
    await invoke(
      'orchestration send',
      [
        ['to', 'term_worker'],
        ['subject', 'go'],
        ['from', 'term_a']
      ],
      client
    )
    expect(paramsOf('orchestration.send')).toMatchObject({ from: 'term_a' })
    expect(paramsOf('orchestration.send')?.senderPaneKey).toBeUndefined()
    await invoke(
      'orchestration task-create',
      [
        ['spec', 'x'],
        ['from', 'term_a']
      ],
      client
    )
    expect(paramsOf('orchestration.taskCreate')).toMatchObject({ callerTerminalHandle: 'term_a' })
  })

  it('keeps the env identity verbatim outside the daemon', async () => {
    setOpenapiPmEnv()
    const { client, paramsOf } = fakeClient(['term_30f91497'])
    await invoke(
      'orchestration send',
      [
        ['to', 'term_worker'],
        ['subject', 'go']
      ],
      client
    )
    expect(paramsOf('orchestration.send')).toMatchObject({
      from: 'term_24f692e6',
      senderPaneKey: OPENAPI_PANE
    })
    expect(paramsOf('terminal.list')).toBeUndefined()
  })
})
