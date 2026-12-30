import type { DirEntry } from '../../../../shared/types'
import {
  isDotfileRelativePath,
  shouldIncludeFileExplorerEntry
} from '../right-sidebar/file-explorer-entries'

/** Relative-path key of the (hidden) tree root. */
export const PREVIEW_TREE_ROOT = ''

export type PreviewDirChildren = readonly DirEntry[] | 'loading' | 'error'

export type WorkFolderPreviewTreeState = {
  expanded: ReadonlySet<string>
  childrenByDir: ReadonlyMap<string, PreviewDirChildren>
}

export type WorkFolderPreviewRow =
  | {
      kind: 'entry'
      relativePath: string
      name: string
      depth: number
      isDirectory: boolean
      isSymlink: boolean
      isExpanded: boolean
    }
  | { kind: 'loading'; relativePath: string; depth: number }
  | { kind: 'error'; relativePath: string; depth: number }

export function createWorkFolderPreviewTreeState(): WorkFolderPreviewTreeState {
  return { expanded: new Set([PREVIEW_TREE_ROOT]), childrenByDir: new Map() }
}

export function joinRelativePath(parent: string, name: string): string {
  return parent === PREVIEW_TREE_ROOT ? name : `${parent}/${name}`
}

/** `.git`/`node_modules` plus every dotfile — the preview has no toggle, so vault internals stay out. */
export function filterPreviewEntries(entries: readonly DirEntry[]): DirEntry[] {
  return entries.filter(
    (entry) => shouldIncludeFileExplorerEntry(entry) && !isDotfileRelativePath(entry.name)
  )
}

export function setDirChildren(
  state: WorkFolderPreviewTreeState,
  relativePath: string,
  children: PreviewDirChildren
): WorkFolderPreviewTreeState {
  const childrenByDir = new Map(state.childrenByDir)
  childrenByDir.set(
    relativePath,
    Array.isArray(children) ? filterPreviewEntries(children) : (children as PreviewDirChildren)
  )
  return { ...state, childrenByDir }
}

export function toggleDir(
  state: WorkFolderPreviewTreeState,
  relativePath: string
): WorkFolderPreviewTreeState {
  const expanded = new Set(state.expanded)
  if (expanded.has(relativePath)) {
    expanded.delete(relativePath)
  } else {
    expanded.add(relativePath)
  }
  return { ...state, expanded }
}

/** Directories that are expanded but whose contents have never been requested. */
export function getDirsNeedingLoad(state: WorkFolderPreviewTreeState): string[] {
  return [...state.expanded].filter((dir) => !state.childrenByDir.has(dir))
}

/** Count of the root's visible children, or null until the root has loaded. */
export function getRootEntryCount(state: WorkFolderPreviewTreeState): number | null {
  const root = state.childrenByDir.get(PREVIEW_TREE_ROOT)
  return Array.isArray(root) ? root.length : null
}

/** Depth-first flattening of the expanded tree; the root itself is not a row. */
export function toRows(state: WorkFolderPreviewTreeState): WorkFolderPreviewRow[] {
  const rows: WorkFolderPreviewRow[] = []
  const visit = (dir: string, depth: number): void => {
    const children = state.childrenByDir.get(dir)
    if (children === undefined || children === 'loading') {
      rows.push({ kind: 'loading', relativePath: dir, depth })
      return
    }
    if (children === 'error') {
      rows.push({ kind: 'error', relativePath: dir, depth })
      return
    }
    for (const entry of children) {
      const relativePath = joinRelativePath(dir, entry.name)
      const isExpanded = entry.isDirectory && state.expanded.has(relativePath)
      rows.push({
        kind: 'entry',
        relativePath,
        name: entry.name,
        depth,
        isDirectory: entry.isDirectory,
        isSymlink: entry.isSymlink,
        isExpanded
      })
      if (isExpanded) {
        visit(relativePath, depth + 1)
      }
    }
  }
  visit(PREVIEW_TREE_ROOT, 0)
  return rows
}
