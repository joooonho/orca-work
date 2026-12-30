import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallerAncestorProcess, ClaudeSessionRecord } from '../caller-process-ancestry'

const probeState = vi.hoisted(() => ({
  ancestors: [] as CallerAncestorProcess[],
  session: null as ClaudeSessionRecord | null
}))

vi.mock('../format', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  printResult: vi.fn()
}))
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

import { callerPaneKeyParam } from '../work-room-caller'
import type { RuntimeClient } from '../runtime-client'
import { resolveWorkGroupId } from './work-group-resolution'
import { WORKTREE_HANDLERS } from './worktree'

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
const FOLDER_1234 = '/docs/[긴급수정] PROJ-1234'

function setOpenapiPmEnv(): void {
  process.env.ORCA_TERMINAL_HANDLE = 'term_24f692e6'
  process.env.ORCA_PANE_KEY =
    '0a896b7b-6c1e-4b2a-9d0e-1f2a3b4c5d6e:2a8c405e-7f8a-4b9c-8d0e-1f2a3b4c5d6e'
  process.env.ORCA_WORKTREE_ID = 'folder:2731b047'
  process.env.ORCA_WORKSPACE_ID = 'folder:2731b047'
  process.env.ORCA_PROJECT_GROUP_ID = 'group-openapi'
}

function runUnderDaemon(): void {
  probeState.ancestors = [
    { pid: 86142, ppid: 86137, args: 'claude bg-spare --bg-spare /tmp/x.claim.sock' },
    { pid: 60994, ppid: 12200, args: '/u/.local/bin/claude daemon run --origin transient' }
  ]
  probeState.session = { pid: 86142, sessionId: '9486dc77', cwd: FOLDER_1234 }
}

function fakeClient(agentHandles: string[]) {
  const call = vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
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
        return {
          result: {
            worktrees: [{ id: 'repo-1::/work/repo', path: '/work/repo', repoId: 'repo-1' }]
          }
        }
      case 'terminal.list':
        return {
          result: {
            terminals: agentHandles.map((handle) => ({ handle, worktreeId: 'folder:19d369e5' }))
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
      case 'worktree.create':
        return {
          result: {
            worktree: { id: 'repo-1::/work/repo/child', path: '/work/repo/child', branch: 'child' },
            lineage: null,
            warnings: []
          }
        }
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  return { call, isRemote: false } as unknown as RuntimeClient & { call: typeof call }
}

beforeEach(() => {
  for (const key of IDENTITY_ENV_KEYS) {
    delete process.env[key]
  }
  probeState.ancestors = []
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
})

describe('caller identity consumers under the Claude Code daemon', () => {
  it('defaults the Work to the session folder, not the inherited ORCA_PROJECT_GROUP_ID', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    await expect(
      resolveWorkGroupId(new Map(), '/work/repo', fakeClient(['term_30f91497']))
    ).resolves.toBe('group-1234')
  })

  it('keeps the env Work outside the daemon', async () => {
    setOpenapiPmEnv()
    const client = fakeClient(['term_30f91497'])
    await expect(resolveWorkGroupId(new Map(), '/work/repo', client)).resolves.toBe('group-openapi')
    expect(client.call).not.toHaveBeenCalled()
  })

  it('an explicit --group needs no identity', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    const client = fakeClient(['term_a', 'term_b'])
    await expect(
      resolveWorkGroupId(new Map([['group', 'g-explicit']]), '/work/repo', client)
    ).resolves.toBe('g-explicit')
  })

  it('names the session pane as the room caller', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    await expect(callerPaneKeyParam(fakeClient(['term_30f91497']))).resolves.toEqual({
      callerPaneKey: `${PM_1234_TAB}:${PM_1234_LEAF}`
    })
  })

  it('refuses a room caller it cannot pin down', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    await expect(callerPaneKeyParam(fakeClient(['term_a', 'term_b']))).rejects.toMatchObject({
      code: 'untrusted_caller_identity'
    })
  })

  const createFlags = (extra: [string, string | boolean][] = []) =>
    new Map<string, string | boolean>([['repo', 'id:repo-1'], ['name', 'child'], ...extra])

  it('worktree create infers the parent from the session folder', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    const client = fakeClient(['term_30f91497'])
    await WORKTREE_HANDLERS['worktree create']({
      flags: createFlags(),
      client,
      cwd: '/work/repo',
      json: true
    } as never)
    const createParams = client.call.mock.calls.find(([method]) => method === 'worktree.create')
    expect(createParams?.[1]).toMatchObject({
      envParentWorkspace: 'folder:19d369e5',
      callerTerminalHandle: 'term_30f91497'
    })
  })

  it('worktree create --no-parent drops the untrusted caller instead of failing', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    const client = fakeClient(['term_a', 'term_b'])
    await WORKTREE_HANDLERS['worktree create']({
      flags: createFlags([['no-parent', true]]),
      client,
      cwd: '/work/repo',
      json: true
    } as never)
    const createParams = client.call.mock.calls.find(([method]) => method === 'worktree.create')
    expect(createParams?.[1]).toMatchObject({ noParent: true, callerTerminalHandle: undefined })
    expect(createParams?.[1]).not.toHaveProperty('envParentWorkspace')
  })

  it('worktree create fails instead of guessing a parent', async () => {
    setOpenapiPmEnv()
    runUnderDaemon()
    await expect(
      WORKTREE_HANDLERS['worktree create']({
        flags: createFlags(),
        client: fakeClient([]),
        cwd: '/work/repo',
        json: true
      } as never)
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
  })
})
