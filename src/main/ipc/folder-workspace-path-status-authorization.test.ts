import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Store } from '../persistence'
import { resolveAuthorizedPath } from './filesystem-auth'
import { authorizeVerifiedLocalFolderPath } from './folder-workspace-path-status-authorization'

const emptyStore = {
  getRepos: () => [],
  getProjectGroups: () => [],
  getFolderWorkspaces: () => [],
  getSettings: () => ({})
} as unknown as Store

describe('authorizeVerifiedLocalFolderPath', () => {
  it('grants session read access to a confirmed local folder and its children', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'orca-path-status-auth-'))
    try {
      const folderPath = join(tempRoot, 'docs')
      await mkdir(folderPath)
      await expect(resolveAuthorizedPath(folderPath, emptyStore)).rejects.toThrow('Access denied')

      authorizeVerifiedLocalFolderPath(
        { scope: 'path', path: folderPath },
        { path: folderPath, exists: true }
      )

      await expect(resolveAuthorizedPath(join(folderPath, 'a.md'), emptyStore)).resolves.toBe(
        join(await realpath(folderPath), 'a.md')
      )
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  it('grants nothing for missing folders, remote paths, or non-path scopes', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'orca-path-status-auth-skip-'))
    try {
      const missing = join(tempRoot, 'missing')
      const remote = join(tempRoot, 'remote')
      const scoped = join(tempRoot, 'scoped')
      await mkdir(remote)
      await mkdir(scoped)

      authorizeVerifiedLocalFolderPath(
        { scope: 'path', path: missing },
        { path: missing, exists: false, reason: 'missing' }
      )
      authorizeVerifiedLocalFolderPath(
        { scope: 'path', path: remote, connectionId: 'ssh-1' },
        { path: remote, exists: true }
      )
      authorizeVerifiedLocalFolderPath(
        { scope: 'folder-workspace', folderWorkspaceId: 'fw-1' },
        { path: scoped, exists: true }
      )

      for (const path of [missing, remote, scoped]) {
        await expect(resolveAuthorizedPath(path, emptyStore)).rejects.toThrow('Access denied')
      }
    } finally {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })
})
