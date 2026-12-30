import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallerAncestorProcess, ClaudeSessionRecord } from '../caller-process-ancestry'

const probeState = vi.hoisted(() => ({
  ancestors: [] as CallerAncestorProcess[],
  session: null as ClaudeSessionRecord | null
}))
const printed = vi.hoisted(() => ({ value: null as unknown }))

vi.mock('../format', () => ({
  printResult: (response: { result: unknown }) => {
    printed.value = response.result
  }
}))
vi.mock('../caller-process-ancestry', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  realCallerProcessProbe: {
    listAncestors: () => probeState.ancestors,
    readClaudeSession: (pid: number) =>
      probeState.session?.pid === pid ? probeState.session : null
  }
}))

import { formatTerminalWhoami, terminalWhoamiHandler } from './terminal-whoami'

const ENV_KEYS = [
  'ORCA_TERMINAL_HANDLE',
  'ORCA_PANE_KEY',
  'ORCA_TAB_ID',
  'ORCA_WORKTREE_ID',
  'ORCA_WORKSPACE_ID',
  'ORCA_PROJECT_GROUP_ID'
] as const
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))

const TAB = '3ce6809b-b4da-40b7-a8a1-a774ceba2de4'
const LEAF = '2793b1af-0fa8-4e60-b03d-e1f05fc63049'
const OPENAPI_PANE = '0a896b7b-6c1e-4b2a-9d0e-1f2a3b4c5d6e:2a8c405e-7f8a-4b9c-8d0e-1f2a3b4c5d6e'
const FOLDER_1234 = '/docs/PROJ-1234'

function fakeClient() {
  const call = vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
    switch (method) {
      case 'folderWorkspace.list':
        return {
          result: {
            folderWorkspaces: [
              { id: '19d369e5', folderPath: FOLDER_1234, projectGroupId: 'group-1234' }
            ]
          }
        }
      case 'worktree.list':
        return { result: { worktrees: [] } }
      case 'worktree.show':
        return { result: { worktree: { id: 'repo::/w', projectGroupId: 'group-member' } } }
      case 'terminal.list':
        return {
          result: { terminals: [{ handle: 'term_30f91497', worktreeId: 'folder:19d369e5' }] }
        }
      case 'terminal.isRunningAgent':
        return { result: { isRunningAgent: true } }
      case 'terminal.show':
        return {
          result: {
            terminal: {
              handle: params.terminal,
              tabId: TAB,
              leafId: LEAF,
              worktreeId: params.terminal === 'term_member' ? 'repo::/w' : 'folder:19d369e5'
            }
          }
        }
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  return { call, isRemote: false }
}

const run = (flags: [string, string][] = []) =>
  terminalWhoamiHandler({
    flags: new Map(flags),
    client: fakeClient(),
    cwd: '/somewhere',
    json: true
  } as never)

beforeEach(() => {
  for (const key of ENV_KEYS) {
    delete process.env[key]
  }
  process.env.ORCA_TERMINAL_HANDLE = 'term_24f692e6'
  process.env.ORCA_PANE_KEY = OPENAPI_PANE
  process.env.ORCA_WORKTREE_ID = 'folder:2731b047'
  process.env.ORCA_PROJECT_GROUP_ID = 'group-openapi'
  probeState.ancestors = []
  probeState.session = null
  printed.value = null
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = savedEnv[key]
    }
  }
})

describe('orca terminal whoami', () => {
  it('reports the env identity in a regular terminal', async () => {
    await run()
    expect(printed.value).toEqual({
      handle: 'term_24f692e6',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:2731b047',
      workId: 'group-openapi',
      source: 'env',
      claudeSession: null,
      sessionLink: null,
      rejectedEnv: null
    })
  })

  it('re-derives the terminal under a Claude Code daemon and names what it ignored', async () => {
    probeState.ancestors = [
      { pid: 86142, ppid: 60994, args: 'claude bg-spare --bg-spare /tmp/x.claim.sock' }
    ]
    probeState.session = { pid: 86142, sessionId: '9486dc77', cwd: FOLDER_1234 }
    await run()
    expect(printed.value).toMatchObject({
      handle: 'term_30f91497',
      paneKey: `${TAB}:${LEAF}`,
      worktreeId: 'folder:19d369e5',
      workId: 'group-1234',
      source: 'claude-session',
      claudeSession: { sessionId: '9486dc77' },
      rejectedEnv: { terminalHandle: 'term_24f692e6' }
    })
    expect(formatTerminalWhoami(printed.value as never)).toContain(
      'ignored inherited ORCA_TERMINAL_HANDLE: term_24f692e6'
    )
  })

  it('names the session hand-off it followed', () => {
    const text = formatTerminalWhoami({
      handle: 'term_629d1cb7',
      paneKey: 'tab:leaf',
      worktreeId: 'folder:f5785172',
      workId: 'group-assistant',
      source: 'claude-session-link',
      claudeSession: { pid: 63296, sessionId: '0a0b0c0d', cwd: '/vault' },
      sessionLink: {
        hostedPid: 63296,
        sessionId: '0a0b0c0d',
        jobId: '0a0b0c0d',
        handoffPid: 45460
      },
      rejectedEnv: { terminalHandle: 'term_24f692e6', paneKey: null }
    })
    expect(text).toContain('source: claude-session-link')
    expect(text).toContain('sessionLink: daemon job 0a0b0c0d (pid 63296) handed off by pid 45460')
  })

  it('describes an explicit --terminal and looks up its Work by membership', async () => {
    await run([['terminal', 'term_member']])
    expect(printed.value).toMatchObject({
      handle: 'term_member',
      worktreeId: 'repo::/w',
      workId: 'group-member',
      source: 'explicit'
    })
  })
})
