import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace, ProjectGroup } from '../../shared/types'
import { findCommandSpec, parseArgs } from '../args'
import { formatCommandHelp } from '../help'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { COMMAND_SPECS } from '../specs'
import {
  buildWorkList,
  formatWorkList,
  formatWorkListLine,
  parseWorkStatusFilter,
  workListCommand,
  type WorkListEntry
} from './work-list'

afterEach(() => {
  vi.restoreAllMocks()
})

function group(overrides: Partial<ProjectGroup> & Pick<ProjectGroup, 'id' | 'name'>): ProjectGroup {
  return {
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  }
}

function folder(
  overrides: Partial<FolderWorkspace> &
    Pick<FolderWorkspace, 'id' | 'projectGroupId' | 'folderPath' | 'createdAt'>
): FolderWorkspace {
  return {
    name: overrides.folderPath.split('/').pop() ?? '',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    updatedAt: 0,
    ...overrides
  }
}

const ACME = '에이크미 개선'

const GROUPS: ProjectGroup[] = [
  group({ id: 'g-old', name: ACME, createdAt: 100, status: 'completed' }),
  group({
    id: 'g-new',
    name: ACME,
    createdAt: 300,
    startDate: '2026-10-13',
    dueDate: '2026-10-31'
  }),
  group({
    id: 'g-intake',
    name: 'Payment Retry',
    createdAt: 200,
    createdFrom: 'intake',
    status: 'pending'
  }),
  group({
    id: 'g-scan',
    name: '에이크미 imported',
    createdAt: 400,
    createdFrom: 'folder-scan',
    parentPath: '/src'
  }),
  group({ id: 'g-migrated', name: '에이크미 migrated', createdAt: 500, createdFrom: 'migration' })
]

const FOLDERS: FolderWorkspace[] = [
  folder({ id: 'f-new-2', projectGroupId: 'g-new', folderPath: '/vault/later', createdAt: 20 }),
  folder({
    id: 'f-new-1',
    projectGroupId: 'g-new',
    folderPath: `/vault/${ACME} (2)`,
    createdAt: 10
  }),
  folder({
    id: 'f-old',
    projectGroupId: 'g-old',
    folderPath: `/vault/${ACME}`,
    createdAt: 5,
    isArchived: true
  }),
  folder({
    id: 'f-intake-archived',
    projectGroupId: 'g-intake',
    folderPath: '/remote/old',
    createdAt: 1,
    isArchived: true
  }),
  folder({
    id: 'f-intake',
    projectGroupId: 'g-intake',
    folderPath: '/remote/retry',
    connectionId: 'ssh-1',
    createdAt: 2
  })
]

const WORKTREES = [
  { projectGroupId: 'g-new' },
  { projectGroupId: 'g-new' },
  { projectGroupId: 'g-intake' },
  { projectGroupId: null },
  {}
]

describe('buildWorkList', () => {
  it('lists Works only, newest first, with folders, counts, and the read-time status', () => {
    const works = buildWorkList({ groups: GROUPS, folderWorkspaces: FOLDERS, worktrees: WORKTREES })

    expect(works.map((work) => work.id)).toEqual(['g-new', 'g-intake', 'g-old'])
    expect(works[0]).toEqual({
      id: 'g-new',
      name: ACME,
      status: 'in-progress',
      startDate: '2026-10-13',
      dueDate: '2026-10-31',
      createdAt: 300,
      documentFolder: {
        id: 'f-new-1',
        folderPath: `/vault/${ACME} (2)`,
        connectionId: null,
        isArchived: false
      },
      documentFolders: [
        {
          id: 'f-new-1',
          folderPath: `/vault/${ACME} (2)`,
          connectionId: null,
          isArchived: false
        },
        { id: 'f-new-2', folderPath: '/vault/later', connectionId: null, isArchived: false }
      ],
      worktreeCount: 2
    })
    expect(works[1].documentFolder?.id).toBe('f-intake')
    expect(works[1].worktreeCount).toBe(1)
    expect(works[2]).toMatchObject({
      status: 'completed',
      startDate: null,
      dueDate: null,
      documentFolder: { id: 'f-old', isArchived: true },
      worktreeCount: 0
    })
  })

  it('matches --name case-insensitively and across Unicode normalization forms', () => {
    const decomposed = ACME.normalize('NFD')
    expect(decomposed).not.toBe(ACME)

    expect(
      buildWorkList({
        groups: GROUPS,
        folderWorkspaces: FOLDERS,
        worktrees: WORKTREES,
        filter: { name: decomposed }
      }).map((work) => work.id)
    ).toEqual(['g-new', 'g-old'])
    expect(
      buildWorkList({
        groups: GROUPS,
        folderWorkspaces: [],
        worktrees: [],
        filter: { name: 'payment r' }
      }).map((work) => work.id)
    ).toEqual(['g-intake'])
  })

  it('keeps only the requested statuses, reading a missing status as in-progress', () => {
    const ids = (statuses: Parameters<typeof buildWorkList>[0]['filter']) =>
      buildWorkList({ groups: GROUPS, folderWorkspaces: [], worktrees: [], filter: statuses }).map(
        (work) => work.id
      )

    expect(ids({ statuses: ['in-progress'] })).toEqual(['g-new'])
    expect(ids({ statuses: ['pending', 'completed'] })).toEqual(['g-intake', 'g-old'])
    expect(ids({ name: ACME, statuses: ['completed'] })).toEqual(['g-old'])
  })

  it('reports unknown member counts as null when the worktree listing failed', () => {
    const works = buildWorkList({ groups: GROUPS, folderWorkspaces: [], worktrees: null })

    expect(works.every((work) => work.worktreeCount === null)).toBe(true)
    expect(works.every((work) => work.documentFolder === null)).toBe(true)
  })
})

describe('parseWorkStatusFilter', () => {
  it('reads one or several comma-separated statuses', () => {
    expect(parseWorkStatusFilter(undefined)).toBeUndefined()
    expect(parseWorkStatusFilter('on-hold')).toEqual(['on-hold'])
    expect(parseWorkStatusFilter('pending, in-progress')).toEqual(['pending', 'in-progress'])
  })

  it.each(['done', 'pending,finished', ' , '])('rejects %j', (value) => {
    expect(() => parseWorkStatusFilter(value)).toThrow(
      /Unknown status ".*"\. Use one of: pending, in-progress, on-hold, completed\./
    )
  })
})

describe('work list text output', () => {
  const [newest, intake, old] = buildWorkList({
    groups: GROUPS,
    folderWorkspaces: FOLDERS,
    worktrees: WORKTREES
  })

  it('prints one line per Work', () => {
    expect(formatWorkListLine(newest)).toBe(
      `[in-progress] ${ACME}  2026-10-13 → 2026-10-31  2 worktrees  /vault/${ACME} (2) (+1 more)  id:g-new`
    )
    expect(formatWorkListLine(intake)).toBe(
      '[pending] Payment Retry  no dates  1 worktree  /remote/retry [ssh:ssh-1] (+1 more)  id:g-intake'
    )
    expect(formatWorkListLine(old)).toBe(
      `[completed] ${ACME}  no dates  0 worktrees  /vault/${ACME} [archived]  id:g-old`
    )
  })

  it('marks a missing folder, a one-sided schedule, and an unknown count', () => {
    const entry: WorkListEntry = {
      ...old,
      status: 'on-hold',
      startDate: null,
      dueDate: '2026-11-30',
      documentFolder: null,
      documentFolders: [],
      worktreeCount: null
    }

    expect(formatWorkListLine(entry)).toBe(
      `[on-hold] ${ACME}  … → 2026-11-30  ? worktrees  (no document folder)  id:g-old`
    )
  })

  it('says plainly when nothing matches, and appends warnings', () => {
    expect(formatWorkList({ works: [], warnings: [] })).toBe('No Work exists yet.')
    expect(
      formatWorkList({ works: [], warnings: [] }, { name: '에이크미', statuses: ['pending'] })
    ).toBe('No Work matches --name "에이크미" --status pending.')
    expect(formatWorkList({ works: [old], warnings: ['counts are unavailable'] })).toBe(
      `${formatWorkListLine(old)}\nWarning: counts are unavailable`
    )
  })

  it('documents --name and --status in its help', () => {
    const spec = findCommandSpec(COMMAND_SPECS, ['work', 'list'])
    expect(spec).toBeDefined()
    const help = formatCommandHelp(spec!)

    expect(help).toContain(
      'Usage: orca work list [--name <text>] [--status <status>[,<status>...]] [--json]'
    )
    expect(help).toContain('--name <text>          Only Works whose name contains this text')
    expect(help).toContain('--status <status,...>  Only these statuses')
    expect(help).toContain('Before `orca work create`, run `orca work list --name <name>`.')
  })
})

function fakeClient(options: { failWorktrees?: boolean; truncated?: boolean } = {}): {
  call: ReturnType<typeof vi.fn>
  client: RuntimeClient
} {
  const ok = (result: unknown) => ({ id: 'r', ok: true, result, _meta: { runtimeId: 'rt' } })
  const call = vi.fn(async (method: string) => {
    switch (method) {
      case 'projectGroup.list':
        return ok({ groups: GROUPS })
      case 'folderWorkspace.list':
        return ok({ folderWorkspaces: FOLDERS })
      case 'worktree.list':
        if (options.failWorktrees) {
          throw new RuntimeClientError('runtime_error', 'git worktree list failed')
        }
        return ok({ worktrees: WORKTREES, totalCount: 5000, truncated: options.truncated ?? false })
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  return { call, client: { call, isRemote: false } as unknown as RuntimeClient }
}

async function run(argv: string[], client: RuntimeClient, json = false): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const { flags } = parseArgs(['work', 'list', ...argv])
  await workListCommand({ flags, client, cwd: '/tmp', json })
  return log.mock.calls.map((args) => String(args[0])).join('\n')
}

describe('workListCommand', () => {
  it('reads Works, folders, and worktrees in one parallel round', async () => {
    const { call, client } = fakeClient()

    const output = await run(['--name', '에이크미'], client)

    expect(call.mock.calls).toEqual([
      ['projectGroup.list'],
      ['folderWorkspace.list'],
      ['worktree.list', { limit: 5000 }]
    ])
    expect(output.split('\n')).toEqual([
      expect.stringMatching(/^\[in-progress\] 에이크미 개선 .* id:g-new$/),
      expect.stringMatching(/^\[completed\] 에이크미 개선 .* id:g-old$/)
    ])
  })

  it('returns the entries and warnings as JSON', async () => {
    const { client } = fakeClient({ truncated: true })

    const output = JSON.parse(await run(['--status', 'pending'], client, true))

    expect(output.result.works).toHaveLength(1)
    expect(output.result.works[0]).toMatchObject({
      id: 'g-intake',
      name: 'Payment Retry',
      status: 'pending',
      documentFolder: { folderPath: '/remote/retry', connectionId: 'ssh-1', isArchived: false },
      worktreeCount: 1
    })
    expect(output.result.warnings).toEqual([
      'worktree.list was truncated at 5000; member counts may be low.'
    ])
    expect(output._meta).toEqual({ runtimeId: 'rt' })
  })

  it('still lists Works when the worktree listing fails', async () => {
    const { client } = fakeClient({ failWorktrees: true })

    const output = await run(['--name', 'payment'], client)

    expect(output).toBe(
      '[pending] Payment Retry  no dates  ? worktrees  /remote/retry [ssh:ssh-1] (+1 more)  id:g-intake\n' +
        'Warning: Member worktree counts are unavailable: git worktree list failed'
    )
  })

  it('rejects an unknown --status before calling the runtime', async () => {
    const { call, client } = fakeClient()

    await expect(run(['--status', 'done'], client)).rejects.toThrow('Unknown status "done"')
    expect(call).not.toHaveBeenCalled()
  })
})
