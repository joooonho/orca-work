import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { planOrcaDelegationPromptArgs } from '../../shared/orca-agent-delegation-prompt'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../shared/constants'
import type { FolderWorkspace, ProjectGroup, Repo } from '../../shared/types'

vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp') }
}))

const FOLDER_ID = 'folder-workspace-pm'
const GROUP_ID = 'group-pm'
const REPO_ID = 'repo-pm'
const SKIP_PERMISSIONS = '--dangerously-skip-permissions'
const DELEGATION = planOrcaDelegationPromptArgs({ agent: 'claude', shell: 'posix', existing: [] })

function makeFolderWorkspace(folderPath: string, connectionId?: string): FolderWorkspace {
  return {
    id: FOLDER_ID,
    projectGroupId: GROUP_ID,
    name: 'Work docs',
    folderPath,
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    createdAt: 1,
    updatedAt: 1,
    ...(connectionId ? { connectionId } : {})
  }
}

function makeProjectGroup(parentPath: string): ProjectGroup {
  return {
    id: GROUP_ID,
    name: 'Work',
    parentPath,
    parentGroupId: null,
    createdFrom: 'folder-scan',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 1,
    updatedAt: 1
  }
}

function makeRepo(path: string, connectionId: string | null = null): Repo {
  return {
    id: REPO_ID,
    path,
    displayName: 'app',
    badgeColor: 'blue',
    addedAt: 1,
    connectionId
  } as Repo
}

function makeStore(args: {
  folderPath: string
  agentDefaultArgs?: Record<string, string>
  repo?: Repo
}) {
  const folderWorkspace = makeFolderWorkspace(args.folderPath)
  return {
    getRepos: () => (args.repo ? [args.repo] : []),
    getRepo: (id: string) => (args.repo?.id === id ? args.repo : undefined),
    getProjectGroups: () => [makeProjectGroup(args.folderPath)],
    getFolderWorkspaces: () => [folderWorkspace],
    getSettings: () => ({
      disabledTuiAgents: [],
      agentCmdOverrides: {},
      agentDefaultArgs: args.agentDefaultArgs ?? { claude: SKIP_PERMISSIONS },
      agentDefaultEnv: {}
    })
  }
}

function startRuntime(store: ReturnType<typeof makeStore>) {
  const runtime = new OrcaRuntimeService(store as never)
  const spawn = vi.fn().mockResolvedValue({ id: 'pty-1' })
  runtime.setPtyController({
    spawn,
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null
  })
  const spawnedCommand = (): string | undefined =>
    (spawn.mock.calls[0]?.[0] as { command?: string } | undefined)?.command
  return { runtime, spawnedCommand }
}

/** Replaces selector resolution (git/SSH scans) with a fixed launch scope. */
function stubLaunchScope(
  runtime: OrcaRuntimeService,
  scope: {
    id: string
    path: string
    connectionId: string | null
    repo: Repo | null
    folderWorkspace: FolderWorkspace | null
  }
): void {
  const internals = runtime as unknown as {
    resolveTerminalWorkspaceLaunchScope: (selector: string) => Promise<typeof scope>
  }
  vi.spyOn(internals, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue(scope)
}

function countOccurrences(text: string | undefined, needle: string): number {
  return (text ?? '').split(needle).length - 1
}

describe('OrcaRuntimeService bare agent terminal creates', () => {
  let folderPath: string

  beforeEach(async () => {
    folderPath = await mkdtemp(join(tmpdir(), 'orca-bare-agent-folder-'))
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(folderPath, { recursive: true, force: true })
  })

  it.each([
    { label: 'id-prefixed folder selector (PM guide form)', selector: `id:folder:${FOLDER_ID}` },
    { label: 'canonical folder selector', selector: `folder:${FOLDER_ID}` }
  ])('launches a Work folder PM with defaults and delegation: $label', async ({ selector }) => {
    const { runtime, spawnedCommand } = startRuntime(makeStore({ folderPath }))

    await runtime.createTerminal(selector, { command: 'claude', title: 'pm' })

    expect(spawnedCommand()).toBe(`claude ${DELEGATION} '${SKIP_PERMISSIONS}'`)
  })

  it('launches a worktree worker with the same command line as a folder PM', async () => {
    const worktreePath = join(folderPath, 'app')
    const repo = makeRepo(worktreePath)
    const { runtime, spawnedCommand } = startRuntime(makeStore({ folderPath, repo }))
    stubLaunchScope(runtime, {
      id: `${REPO_ID}::${worktreePath}`,
      path: worktreePath,
      connectionId: null,
      repo,
      folderWorkspace: null
    })

    await runtime.createTerminal(`id:${REPO_ID}::${worktreePath}`, {
      command: 'claude',
      title: 'worker'
    })

    expect(spawnedCommand()).toBe(`claude ${DELEGATION} '${SKIP_PERMISSIONS}'`)
  })

  it('applies defaults to an SSH Work folder PM', async () => {
    const remoteFolder = makeFolderWorkspace('/srv/work-docs', 'ssh-1')
    const { runtime, spawnedCommand } = startRuntime(makeStore({ folderPath }))
    stubLaunchScope(runtime, {
      id: `folder:${FOLDER_ID}`,
      path: remoteFolder.folderPath,
      connectionId: 'ssh-1',
      repo: null,
      folderWorkspace: remoteFolder
    })

    await runtime.createTerminal(`id:folder:${FOLDER_ID}`, { command: 'claude', title: 'pm' })

    expect(spawnedCommand()).toBe(`claude ${DELEGATION} '${SKIP_PERMISSIONS}'`)
  })

  it('adds no second delegation flag when the defaults already append a system prompt', async () => {
    const { runtime, spawnedCommand } = startRuntime(
      makeStore({
        folderPath,
        agentDefaultArgs: { claude: `${SKIP_PERMISSIONS} --append-system-prompt mine` }
      })
    )

    await runtime.createTerminal(`id:folder:${FOLDER_ID}`, { command: 'claude', title: 'pm' })

    const command = spawnedCommand()
    expect(countOccurrences(command, '--append-system-prompt')).toBe(1)
    expect(countOccurrences(command, SKIP_PERMISSIONS)).toBe(1)
    expect(command).not.toContain(DELEGATION)
  })

  it('keeps a folder command that already carries the flags as written', async () => {
    const { runtime, spawnedCommand } = startRuntime(makeStore({ folderPath }))
    const userCommand = `claude ${SKIP_PERMISSIONS} --append-system-prompt mine`

    await runtime.createTerminal(`id:folder:${FOLDER_ID}`, { command: userCommand, title: 'pm' })

    expect(spawnedCommand()).toBe(userCommand)
  })

  it('leaves the floating terminal, which has no workspace, as a raw shell command', async () => {
    const { runtime, spawnedCommand } = startRuntime(makeStore({ folderPath }))

    await runtime.createTerminal(FLOATING_TERMINAL_WORKTREE_ID, {
      command: 'claude',
      title: 'floating'
    })

    expect(spawnedCommand()).toBe('claude')
  })
})
