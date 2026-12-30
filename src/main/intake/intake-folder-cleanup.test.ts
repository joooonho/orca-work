import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isStrictlyInsideFolder,
  listCreatedFolders,
  removeCreatedFolders,
  sharedCreatedFolders
} from './intake-folder-cleanup'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-intake-cleanup-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('an empty or relative base folder bounds nothing', () => {
  it('is never a parent, because relative() would read it against the cwd', () => {
    const child = join(root, 'month')
    expect(isStrictlyInsideFolder(root, child)).toBe(true)
    expect(isStrictlyInsideFolder('', child)).toBe(false)
    expect(isStrictlyInsideFolder('.', child)).toBe(false)
    expect(isStrictlyInsideFolder('vault', join('vault', 'month'))).toBe(false)
  })

  it('records, shares, and removes no folder', () => {
    const work = join(root, 'month', 'week', 'title')
    mkdirSync(work, { recursive: true })
    const recorded = { createdFolders: [join(root, 'month'), join(root, 'month', 'week')] }

    expect(listCreatedFolders('', join(root, 'month', 'week'), join(root, 'month'))).toEqual([])
    expect(sharedCreatedFolders('', join(root, 'month', 'week'), [recorded as never])).toEqual([])
    rmSync(work, { recursive: true })
    expect(
      removeCreatedFolders(recorded.createdFolders, { baseFolder: '', workFolder: work })
    ).toEqual([])
    expect(existsSync(join(root, 'month', 'week'))).toBe(true)
  })
})
