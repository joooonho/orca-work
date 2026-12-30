import { describe, expect, it } from 'vitest'
import {
  createWorkFolderPreviewTreeState,
  filterPreviewEntries,
  getDirsNeedingLoad,
  getRootEntryCount,
  PREVIEW_TREE_ROOT,
  setDirChildren,
  toggleDir,
  toRows
} from './work-folder-preview-tree-state'

const dir = (name: string) => ({ name, isDirectory: true, isSymlink: false })
const file = (name: string) => ({ name, isDirectory: false, isSymlink: false })

describe('work-folder-preview-tree-state', () => {
  it('starts with only the root expanded and needing a load', () => {
    const state = createWorkFolderPreviewTreeState()
    expect(getDirsNeedingLoad(state)).toEqual([PREVIEW_TREE_ROOT])
    expect(getRootEntryCount(state)).toBeNull()
    expect(toRows(state)).toEqual([{ kind: 'loading', relativePath: PREVIEW_TREE_ROOT, depth: 0 }])
  })

  it('hides dotfiles, .git and node_modules', () => {
    expect(
      filterPreviewEntries([
        dir('.obsidian'),
        dir('.git'),
        dir('node_modules'),
        file('.DS_Store'),
        dir('docs'),
        file('README.md')
      ])
    ).toEqual([dir('docs'), file('README.md')])
  })

  it('flattens expanded directories depth-first in the loaded order', () => {
    let state = createWorkFolderPreviewTreeState()
    state = setDirChildren(state, PREVIEW_TREE_ROOT, [dir('analysis'), dir('refs'), file('a.md')])
    expect(getRootEntryCount(state)).toBe(3)
    state = toggleDir(state, 'analysis')
    expect(getDirsNeedingLoad(state)).toEqual(['analysis'])
    state = setDirChildren(state, 'analysis', [file('00.md'), file('.hidden')])

    expect(
      toRows(state).map((row) => (row.kind === 'entry' ? row.relativePath : row.kind))
    ).toEqual(['analysis', 'analysis/00.md', 'refs', 'a.md'])
    expect(toRows(state)[1]).toMatchObject({ depth: 1, isDirectory: false })
    expect(toRows(state)[0]).toMatchObject({ isExpanded: true })
  })

  it('collapsing a directory removes its rows but keeps the cached children', () => {
    let state = createWorkFolderPreviewTreeState()
    state = setDirChildren(state, PREVIEW_TREE_ROOT, [dir('analysis')])
    state = toggleDir(state, 'analysis')
    state = setDirChildren(state, 'analysis', [file('00.md')])
    state = toggleDir(state, 'analysis')

    expect(toRows(state)).toHaveLength(1)
    expect(state.childrenByDir.get('analysis')).toHaveLength(1)
    expect(getDirsNeedingLoad(state)).toEqual([])
  })

  it('renders loading and error rows under their directory', () => {
    let state = createWorkFolderPreviewTreeState()
    state = setDirChildren(state, PREVIEW_TREE_ROOT, [dir('a'), dir('b')])
    state = toggleDir(toggleDir(state, 'a'), 'b')
    state = setDirChildren(state, 'a', 'loading')
    state = setDirChildren(state, 'b', 'error')

    expect(toRows(state).map((row) => row.kind)).toEqual(['entry', 'loading', 'entry', 'error'])
    expect(toRows(state)[3]).toMatchObject({ relativePath: 'b', depth: 1 })
  })
})
