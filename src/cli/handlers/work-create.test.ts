import { afterEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import type { ProjectGroup, Repo, Worktree } from '../../shared/types'
import type { WorkCreateResult } from '../../shared/work-create-types'
import { parseArgs } from '../args'
import { getRepeatedStringFlag } from '../flags'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { formatWorkCreate, workCreateCommand, type WorkCreateCliResult } from './work-create'

afterEach(() => {
  vi.restoreAllMocks()
})

const REPOS: Record<string, Repo> = {
  'name:acme-app': {
    id: 'r-acme-app',
    displayName: 'acme-app',
    path: '/src/acme-app',
    kind: 'git'
  } as Repo,
  'name:portal': {
    id: 'r-portal',
    displayName: 'portal',
    path: '/src/portal',
    kind: 'git',
    worktreeBaseRef: 'origin/develop'
  } as Repo,
  'name:notes': { id: 'r-notes', displayName: 'notes', path: '/notes', kind: 'folder' } as Repo
}

const WORKTREES: Record<string, Partial<Worktree>[]> = {
  'id:r-acme-app': [
    {
      id: 'r-acme-app::/src/acme-app',
      branch: 'refs/heads/master',
      path: '/src/acme-app',
      isMainWorktree: true
    },
    { id: 'r-acme-app::/wt/master-2', branch: 'feature/x', path: '/wt/master-2' }
  ],
  'id:r-portal': [{ id: 'r-portal::/src/portal', branch: 'develop', path: '/src/portal' }]
}

const CREATED: WorkCreateResult = {
  group: { id: 'g1', name: '에이크미 개선', createdFrom: 'manual' } as ProjectGroup,
  folderWorkspace: { id: 'f1' } as WorkCreateResult['folderWorkspace'],
  folderPath: '/vault/26년 10월 이슈/10월 8일 ~ 10월 14일/에이크미 개선',
  folderFromRule: true,
  folderCreated: true,
  renamed: false,
  pmGuide: 'written'
}

function fakeClient(
  options: { failCreate?: string; failBind?: boolean; isRemote?: boolean } = {}
): { call: ReturnType<typeof vi.fn>; client: RuntimeClient } {
  const ok = (result: unknown) => ({ id: 'r', ok: true, result, _meta: { runtimeId: 'rt' } })
  const call = vi.fn(async (method: string, params: Record<string, string>) => {
    switch (method) {
      case 'repo.show': {
        const repo = REPOS[params.repo]
        if (!repo) {
          throw new RuntimeClientError('repo_not_found', 'repo_not_found')
        }
        return ok({ repo })
      }
      case 'work.create':
        return ok(CREATED)
      case 'worktree.list':
        return ok({ worktrees: WORKTREES[params.repo] ?? [], totalCount: 0, truncated: false })
      case 'repo.baseRefDefault':
        return ok({ defaultBaseRef: 'origin/master', remoteCount: 1 })
      case 'worktree.create':
        if (params.repo === options.failCreate) {
          throw new RuntimeClientError('runtime_error', 'git worktree add failed')
        }
        return ok({
          worktree: {
            id: `${params.repo.slice(3)}::/wt/${params.name}`,
            path: `/wt/${params.name}`,
            branch: params.name
          }
        })
      case 'worktree.set':
        if (options.failBind) {
          throw new RuntimeClientError('runtime_error', 'bind failed')
        }
        return ok({ worktree: {} })
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  return { call, client: { call, isRemote: options.isRemote ?? false } as unknown as RuntimeClient }
}

async function run(argv: string[], client: RuntimeClient, json = true): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const { flags } = parseArgs(['work', 'create', ...argv])
  await workCreateCommand({ flags, client, cwd: '/home/me/vault', json })
  return log.mock.calls.map((args) => String(args[0])).join('\n')
}

function methods(call: ReturnType<typeof vi.fn>): string[] {
  return call.mock.calls.map(([method]) => method as string)
}

describe('work create flags', () => {
  it('repeats --project and --reference and reads --no-pm-guide as a switch', () => {
    const { flags } = parseArgs([
      'work',
      'create',
      '--project',
      'name:acme-app',
      '--no-pm-guide',
      '--project',
      'name:portal',
      '--reference',
      '/a',
      '--reference',
      '/b'
    ])

    expect(getRepeatedStringFlag(flags, 'project')).toEqual(['name:acme-app', 'name:portal'])
    expect(getRepeatedStringFlag(flags, 'reference')).toEqual(['/a', '/b'])
    expect(flags.get('no-pm-guide')).toBe(true)
  })
})

describe('workCreateCommand', () => {
  it('sends the request with relative paths resolved against the cwd and ~ left to the host', async () => {
    const { call, client } = fakeClient()

    await run(
      [
        '--name',
        '에이크미 개선',
        '--folder',
        'docs/acme',
        '--reference',
        '~/specs',
        '--start',
        '2026-10-13',
        '--status',
        'pending',
        '--no-pm-guide'
      ],
      client
    )

    expect(call).toHaveBeenCalledWith('work.create', {
      name: '에이크미 개선',
      folderPath: join('/home/me/vault', 'docs/acme'),
      referenceFolderPaths: ['~/specs'],
      startDate: '2026-10-13',
      dueDate: undefined,
      color: undefined,
      status: 'pending',
      pmGuide: false
    })
  })

  it('leaves a relative path alone for a remote runtime', async () => {
    const { call, client } = fakeClient({ isRemote: true })

    await run(['--name', 'R', '--folder', 'docs/r'], client)

    expect(call.mock.calls[0][1]).toMatchObject({ folderPath: 'docs/r' })
  })

  it('rejects an unknown status before calling the runtime', async () => {
    const { call, client } = fakeClient()

    await expect(run(['--name', 'X', '--status', 'done'], client)).rejects.toThrow(
      'Unknown status "done"'
    )
    expect(call).not.toHaveBeenCalled()
  })

  it.each([
    ['name:missing', 'does not name exactly one project'],
    ['name:notes', 'is a folder project']
  ])('refuses --project %s before any Work is created', async (selector, message) => {
    const { call, client } = fakeClient()

    await expect(
      run(['--name', 'X', '--project', 'name:acme-app', '--project', selector], client)
    ).rejects.toThrow(message)
    expect(methods(call)).not.toContain('work.create')
  })

  it('gives each project a master-N worktree named like the screen and binds it to the Work', async () => {
    const { call, client } = fakeClient()

    const output = await run(
      ['--name', '에이크미 개선', '--project', 'name:acme-app', '--project', 'name:portal'],
      client
    )

    expect(call).toHaveBeenCalledWith('worktree.create', {
      repo: 'id:r-acme-app',
      name: 'master-3',
      baseBranch: 'master',
      branchNameOverride: 'master-3'
    })
    expect(call).toHaveBeenCalledWith('worktree.create', {
      repo: 'id:r-portal',
      name: 'develop-2',
      baseBranch: 'origin/develop',
      branchNameOverride: 'develop-2'
    })
    expect(call).toHaveBeenCalledWith('worktree.set', {
      worktree: 'id:r-acme-app::/wt/master-3',
      projectGroupId: 'g1'
    })
    const result = JSON.parse(output).result as WorkCreateCliResult
    expect(result.group.id).toBe('g1')
    expect(result.projects).toEqual([
      {
        projectId: 'r-acme-app',
        displayName: 'acme-app',
        branch: 'master-3',
        worktreeId: 'r-acme-app::/wt/master-3',
        path: '/wt/master-3',
        ok: true
      },
      expect.objectContaining({ projectId: 'r-portal', branch: 'develop-2', ok: true })
    ])
  })

  it('keeps the Work and reports the project when its worktree fails', async () => {
    const { call, client } = fakeClient({ failCreate: 'id:r-acme-app' })

    const output = await run(
      ['--name', 'X', '--project', 'name:acme-app', '--project', 'name:portal'],
      client
    )

    const result = JSON.parse(output).result as WorkCreateCliResult
    expect(result.projects[0]).toEqual({
      projectId: 'r-acme-app',
      displayName: 'acme-app',
      branch: 'master-3',
      ok: false,
      reason: 'worktree_create_failed',
      error: 'git worktree add failed'
    })
    expect(result.projects[1].ok).toBe(true)
    expect(methods(call).filter((method) => method.startsWith('projectGroup'))).toEqual([])
  })

  it('reports a worktree that exists but could not join the Work', async () => {
    const { client } = fakeClient({ failBind: true })

    const output = await run(['--name', 'X', '--project', 'name:acme-app'], client)

    expect(JSON.parse(output).result.projects[0]).toMatchObject({
      ok: false,
      reason: 'bind_failed',
      worktreeId: 'r-acme-app::/wt/master-3'
    })
  })
})

describe('formatWorkCreate', () => {
  it('says where the folder came from, what happened to the guide, and each project', () => {
    const text = formatWorkCreate({
      ...CREATED,
      renamed: true,
      group: { ...CREATED.group, status: 'pending', dueDate: '2026-10-31' },
      projects: [
        {
          projectId: 'r-acme-app',
          displayName: 'acme-app',
          branch: 'master-3',
          ok: true,
          worktreeId: 'r-acme-app::/wt/master-3',
          path: '/wt/master-3'
        },
        {
          projectId: 'r-portal',
          displayName: 'portal',
          branch: 'develop-2',
          ok: false,
          reason: 'worktree_create_failed',
          error: 'git worktree add failed'
        }
      ]
    })

    expect(text).toBe(
      [
        'Created Work 에이크미 개선 (g1)',
        `Document folder: ${CREATED.folderPath} (folder rule; the name was taken, so " (n)" was added)`,
        'PM guide: written (CLAUDE.md)',
        'Status: pending',
        'Schedule: … → 2026-10-31',
        'Projects (2):',
        '  - acme-app: master-3  /wt/master-3  id:r-acme-app::/wt/master-3',
        '  - portal: FAILED worktree_create_failed (develop-2): git worktree add failed',
        'Next: orca work show --group g1'
      ].join('\n')
    )
  })
})
