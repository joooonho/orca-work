import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { WORK_GROUP_ID_ENV, WORK_WORKTREE_ID_ENV } from './work-group-resolution'
import {
  formatWorkSessionContext,
  WORK_SESSION_CONTEXT_HANDLERS,
  type WorkSessionContext
} from './work-session-context'
import { ORCA_AGENT_DELEGATION_PROMPT } from '../../shared/orca-agent-delegation-prompt'

const GROUP = {
  id: 'g1',
  name: 'Acme',
  parentPath: null,
  referenceFolderPaths: ['/docs/shared'],
  startDate: '2026-07-01',
  dueDate: '2026-09-18'
}

const FOLDERS = [
  { id: 'fw1', name: 'docs', folderPath: '/docs/acme', connectionId: null, projectGroupId: 'g1' },
  {
    id: 'fw2',
    name: 'gone',
    folderPath: '/x',
    connectionId: null,
    projectGroupId: 'g1',
    isArchived: true
  },
  { id: 'fw3', name: 'other', folderPath: '/y', connectionId: null, projectGroupId: 'g2' }
]

function makeClient(
  worktrees: { id: string; path: string; projectGroupId: string | null }[]
): RuntimeClient {
  const call = vi.fn(async (method: string, params?: { worktree?: string }) => {
    if (method === 'worktree.list') {
      return { result: { worktrees } }
    }
    if (method === 'worktree.show') {
      const id = params?.worktree?.replace(/^id:/, '')
      const worktree = worktrees.find((entry) => entry.id === id)
      if (!worktree) {
        throw new Error(`selector_not_found: ${params?.worktree}`)
      }
      return { result: { worktree } }
    }
    if (method === 'projectGroup.list') {
      return { result: { groups: [GROUP] } }
    }
    if (method === 'folderWorkspace.list') {
      return { result: { folderWorkspaces: FOLDERS } }
    }
    throw new Error(`unexpected method ${method}`)
  })
  return { call, isRemote: false } as unknown as RuntimeClient
}

function runContext(client: RuntimeClient, cwd: string): Promise<void> {
  return WORK_SESSION_CONTEXT_HANDLERS['work context']({
    flags: new Map(),
    client,
    cwd,
    json: false,
    rawArgs: []
  })
}

describe('work context handler', () => {
  const savedEnv: Record<string, string | undefined> = {}
  let logSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    savedEnv[WORK_GROUP_ID_ENV] = process.env[WORK_GROUP_ID_ENV]
    savedEnv[WORK_WORKTREE_ID_ENV] = process.env[WORK_WORKTREE_ID_ENV]
    delete process.env[WORK_GROUP_ID_ENV]
    delete process.env[WORK_WORKTREE_ID_ENV]
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    for (const key of [WORK_GROUP_ID_ENV, WORK_WORKTREE_ID_ENV]) {
      if (savedEnv[key] === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = savedEnv[key]
      }
    }
    logSpy.mockRestore()
  })

  it('prints the Work context for a member worktree cwd', async () => {
    const client = makeClient([{ id: 'r1::/wt/a', path: '/wt/a', projectGroupId: 'g1' }])
    await runContext(client, '/wt/a/src')

    expect(logSpy).toHaveBeenCalledTimes(1)
    const output = logSpy.mock.calls[0][0] as string
    expect(output).toContain('Work "Acme" (g1)')
    expect(output).toContain('/docs/acme')
    expect(output).toContain('/docs/shared')
    expect(output).not.toContain('/x')
    expect(output).not.toContain('/y')
  })

  // Why: the command sits on a SessionStart hook that fires in every session,
  // so every miss must be silent success, never an error line.
  it('prints nothing outside any Work context', async () => {
    const client = makeClient([{ id: 'r1::/wt/loose', path: '/wt/loose', projectGroupId: null }])
    await runContext(client, '/wt/loose')
    expect(logSpy).not.toHaveBeenCalled()
  })

  it('prints nothing when the runtime is unreachable', async () => {
    const call = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED')
    })
    const client = { call, isRemote: false } as unknown as RuntimeClient
    await expect(runContext(client, '/wt/a')).resolves.toBeUndefined()
    expect(logSpy).not.toHaveBeenCalled()
  })

  it('prints nothing for a stale env group id', async () => {
    process.env[WORK_GROUP_ID_ENV] = 'deleted-group'
    const client = makeClient([])
    await runContext(client, '/elsewhere')
    expect(logSpy).not.toHaveBeenCalled()
  })
})

describe('formatWorkSessionContext', () => {
  it('renders schedule, folders, and the details hint', () => {
    const context: WorkSessionContext = {
      group: {
        id: 'g1',
        name: 'Acme',
        referenceFolderPaths: [],
        startDate: '2026-07-01',
        dueDate: '2026-09-18'
      },
      documentFolders: [
        { id: 'fw1', name: 'docs', folderPath: '/docs/acme', connectionId: 'ssh-1' }
      ]
    }
    const output = formatWorkSessionContext(context)
    expect(output).toContain('2026-07-01 → 2026-09-18')
    expect(output).toContain('/docs/acme [ssh:ssh-1]')
    expect(output).toContain('orca work show')
    expect(output).not.toContain('Reference folders')
    // Why: a PM started with a bare `claude` only gets the delegation through this SessionStart context.
    expect(output.split('\n').slice(0, 2)).toEqual([
      '[orca] This session belongs to Work "Acme" (g1).',
      ORCA_AGENT_DELEGATION_PROMPT
    ])
    expect(output).not.toContain('Linked sources:')
  })

  it('lists linked sources one per line before the details hint', () => {
    const output = formatWorkSessionContext({
      group: {
        id: 'g1',
        name: 'Acme',
        linkedSources: [
          {
            connectorId: 'portal-connector',
            source: 'messenger',
            kind: 'direct',
            ref: 'direct-2291',
            label: '김민수',
            fetchKey: 'buddy:1234',
            allowDirectSend: false,
            linkedAt: 1
          }
        ]
      },
      documentFolders: []
    })
    expect(output).toContain(
      'Linked sources:\n  - 김민수 (direct)  ref=direct-2291  direct send: off\n  Search and read: orca work room-search --query <words> · orca work room-read --room <ref> --around <id>\nRun `orca work show`'
    )
  })
})
