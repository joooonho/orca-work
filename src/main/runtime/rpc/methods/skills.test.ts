import { describe, expect, it, vi } from 'vitest'
import type { RpcContext } from '../core'

vi.mock('../../../skills/skill-discovery-target', () => ({
  resolveSkillDiscoveryTarget: vi.fn((target) => ({ kind: 'native-host', cwd: target?.cwd })),
  discoverSkillsOnTarget: vi.fn(async () => ({ skills: [], sources: [], scannedAt: 1 }))
}))

vi.mock('../../../skills/bundled-skill-install-service', () => ({
  installBundledSkillsForRequest: vi.fn(async (request: unknown) => ({
    skills: [],
    backupRoot: null,
    lockFile: null,
    request
  }))
}))

import { SKILL_METHODS } from './skills'
import { installBundledSkillsForRequest } from '../../../skills/bundled-skill-install-service'
import { resolveSkillDiscoveryTarget } from '../../../skills/skill-discovery-target'

const WSL_RUNTIME = {
  status: 'resolved',
  runtime: {
    kind: 'wsl',
    hostPlatform: 'wsl',
    projectId: 'project-1',
    distro: 'Ubuntu',
    reason: 'project-override',
    cacheKey: 'wsl:Ubuntu'
  }
} as const

function makeContext(overrides: {
  resolveProjectRuntimeForWorktree?: (worktreeId: string | null | undefined) => unknown
}): RpcContext {
  return {
    runtime: {
      listRepos: () => [],
      resolveProjectRuntimeForWorktree:
        overrides.resolveProjectRuntimeForWorktree ?? (() => undefined)
    }
  } as unknown as RpcContext
}

function discoverMethod() {
  const method = SKILL_METHODS.find((entry) => entry.name === 'skills.discover')
  if (!method) {
    throw new Error('skills.discover method not registered')
  }
  return method
}

describe('skills.discover RPC', () => {
  it('resolves the project runtime from the owning runtime store when the caller omits it', async () => {
    const resolveProjectRuntimeForWorktree = vi.fn(() => WSL_RUNTIME)
    await discoverMethod().handler(
      { cwd: 'C:\\repo', worktreeId: 'worktree-1' },
      makeContext({ resolveProjectRuntimeForWorktree })
    )
    expect(resolveProjectRuntimeForWorktree).toHaveBeenCalledWith('worktree-1')
    expect(vi.mocked(resolveSkillDiscoveryTarget)).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectRuntime: WSL_RUNTIME })
    )
  })

  it('prefers a caller-supplied project runtime over store resolution', async () => {
    const resolveProjectRuntimeForWorktree = vi.fn()
    await discoverMethod().handler(
      { cwd: '/repo', worktreeId: 'worktree-1', projectRuntime: WSL_RUNTIME },
      makeContext({ resolveProjectRuntimeForWorktree })
    )
    expect(resolveProjectRuntimeForWorktree).not.toHaveBeenCalled()
    expect(vi.mocked(resolveSkillDiscoveryTarget)).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectRuntime: WSL_RUNTIME })
    )
  })
})

describe('skills.installBundled RPC', () => {
  function installMethod() {
    const method = SKILL_METHODS.find((entry) => entry.name === 'skills.installBundled')
    if (!method?.params) {
      throw new Error('skills.installBundled method not registered')
    }
    return method as typeof method & { params: NonNullable<typeof method.params> }
  }

  it('hands validated names to the shared bundled installer', async () => {
    const method = installMethod()
    const params = method.params.parse({ names: ['orca-cli', 'orchestration'] })
    await method.handler(params, makeContext({}))

    expect(vi.mocked(installBundledSkillsForRequest)).toHaveBeenLastCalledWith({
      names: ['orca-cli', 'orchestration']
    })
  })

  it('defaults to the CLI pair when no names are given', () => {
    expect(installMethod().params.parse(undefined)).toEqual({})
  })

  it('rejects names that could escape the skills directory', () => {
    expect(installMethod().params.safeParse({ names: ['../../etc'] }).success).toBe(false)
    expect(installMethod().params.safeParse({ names: ['orca-cli'], force: true }).success).toBe(
      false
    )
  })
})
