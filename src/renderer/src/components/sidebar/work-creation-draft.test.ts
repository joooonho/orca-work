import { describe, expect, it } from 'vitest'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import {
  EMPTY_WORK_CREATION_DRAFT,
  basenameOfFolderPath,
  canSubmitWorkCreation,
  getWorkCreationBlocker,
  suggestWorkName,
  toggleSelectedProjectId,
  type WorkCreationDraft
} from './work-creation-draft'

function draftWith(overrides: Partial<WorkCreationDraft>): WorkCreationDraft {
  return { ...EMPTY_WORK_CREATION_DRAFT, ...overrides }
}

const USABLE: FolderWorkspacePathStatus = { path: '/docs/work', exists: true }

describe('getWorkCreationBlocker', () => {
  it('requires a name', () => {
    expect(getWorkCreationBlocker(draftWith({ name: '   ' }), null)).toBe('name-required')
  })

  it('allows a Work with no document folder and no projects', () => {
    expect(getWorkCreationBlocker(draftWith({ name: 'Acme chatbot' }), null)).toBeNull()
    expect(canSubmitWorkCreation(draftWith({ name: 'Acme chatbot' }), null)).toBe(true)
  })

  it('blocks until the chosen folder has been checked', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/work' })
    expect(getWorkCreationBlocker(draft, null)).toBe('folder-path-unchecked')
  })

  it('blocks a status that describes a different path than the current draft', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/other' })
    expect(getWorkCreationBlocker(draft, USABLE)).toBe('folder-path-unchecked')
  })

  it('blocks a missing folder', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/work' })
    expect(
      getWorkCreationBlocker(draft, { path: '/docs/work', exists: false, reason: 'missing' })
    ).toBe('folder-path-unusable')
  })

  it('blocks a path that is a file', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/work' })
    expect(
      getWorkCreationBlocker(draft, { path: '/docs/work', exists: false, reason: 'not-directory' })
    ).toBe('folder-path-unusable')
  })

  it('blocks an ambiguous SSH connection', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/work' })
    expect(
      getWorkCreationBlocker(draft, {
        path: '/docs/work',
        exists: false,
        reason: 'ambiguous-connection'
      })
    ).toBe('folder-path-unusable')
  })

  it('blocks an unverifiable folder rather than letting create throw', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/work' })
    expect(
      getWorkCreationBlocker(draft, { path: '/docs/work', exists: false, reason: 'unavailable' })
    ).toBe('folder-path-unusable')
  })

  it('accepts a verified folder', () => {
    const draft = draftWith({ name: 'Work', folderPath: '/docs/work' })
    expect(getWorkCreationBlocker(draft, USABLE)).toBeNull()
    expect(canSubmitWorkCreation(draft, USABLE)).toBe(true)
  })
})

describe('basenameOfFolderPath', () => {
  it('reads a POSIX path', () => {
    expect(basenameOfFolderPath('/Users/me/Obsidian/acme')).toBe('acme')
  })

  it('reads a Windows path regardless of host platform', () => {
    expect(basenameOfFolderPath('C:\\Users\\me\\Obsidian\\acme')).toBe('acme')
  })

  it('ignores trailing separators', () => {
    expect(basenameOfFolderPath('/Users/me/acme/')).toBe('acme')
    expect(basenameOfFolderPath('C:\\acme\\')).toBe('acme')
  })

  it('returns empty for a blank path', () => {
    expect(basenameOfFolderPath('   ')).toBe('')
  })
})

describe('suggestWorkName', () => {
  it('prefers the Jira key', () => {
    expect(
      suggestWorkName({
        folderPath: '/docs/acme',
        linkedTask: {
          type: 'issue',
          provider: 'jira',
          number: 0,
          title: 'PROJ-1234 Fix the gateway',
          url: 'https://example.atlassian.net/browse/PROJ-1234',
          jiraIdentifier: 'PROJ-1234'
        }
      })
    ).toBe('PROJ-1234')
  })

  it('falls back to the folder basename with no linked task', () => {
    expect(suggestWorkName({ folderPath: '/docs/acme', linkedTask: null })).toBe('acme')
  })

  it('returns empty when neither slot is filled', () => {
    expect(suggestWorkName({ folderPath: '', linkedTask: null })).toBe('')
  })
})

describe('toggleSelectedProjectId', () => {
  it('adds and removes without mutating the input', () => {
    const initial: ReadonlySet<string> = new Set(['a'])
    const withB = toggleSelectedProjectId(initial, 'b')
    expect([...withB].sort()).toEqual(['a', 'b'])
    expect([...initial]).toEqual(['a'])
    expect([...toggleSelectedProjectId(withB, 'a')]).toEqual(['b'])
  })

  it('allows an empty selection, because a Work may hold no projects', () => {
    expect([...toggleSelectedProjectId(new Set(['a']), 'a')]).toEqual([])
  })
})
