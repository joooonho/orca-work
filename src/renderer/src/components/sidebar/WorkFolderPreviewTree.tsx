import React, { useEffect, useRef, useState } from 'react'
import { AlertCircle, ChevronRight, FileText, Folder, FolderOpen, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { joinPath } from '@/lib/path'
import { cn } from '@/lib/utils'
import { isLocalPathOpenBlocked } from '@/lib/local-path-open-guard'
import { translate } from '@/i18n/i18n'
import {
  createWorkFolderPreviewTreeState,
  getDirsNeedingLoad,
  getRootEntryCount,
  setDirChildren,
  toggleDir,
  toRows,
  type WorkFolderPreviewTreeState
} from './work-folder-preview-tree-state'

type WorkFolderPreviewTreeProps = {
  rootPath: string
  connectionId?: string | null
  defaultOpen: boolean
}

/**
 * Read-only, lazily loaded peek at a Work's document or reference folder so the
 * user can confirm "this is the folder I meant" without leaving the form.
 * Structure only — files are not openable here; browsing is the RNB Explorer's job.
 */
export function WorkFolderPreviewTree({
  rootPath,
  connectionId,
  defaultOpen
}: WorkFolderPreviewTreeProps): React.JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const [open, setOpen] = useState(defaultOpen)
  const [tree, setTree] = useState<WorkFolderPreviewTreeState>(createWorkFolderPreviewTreeState)
  const requestedRef = useRef(new Set<string>())
  // Why: results for a folder the user has since replaced must not land in the new tree.
  const rootKeyRef = useRef('')
  const rootKey = `${connectionId ?? ''}\u0000${rootPath}`

  useEffect(() => {
    rootKeyRef.current = rootKey
    setTree(createWorkFolderPreviewTreeState())
    requestedRef.current = new Set()
  }, [rootKey])

  useEffect(() => {
    if (!open) {
      return
    }
    for (const dir of getDirsNeedingLoad(tree)) {
      if (requestedRef.current.has(dir)) {
        continue
      }
      requestedRef.current.add(dir)
      setTree((current) => setDirChildren(current, dir, 'loading'))
      const requestKey = rootKey
      void window.api.fs
        .readDir({
          dirPath: dir ? joinPath(rootPath, dir) : rootPath,
          connectionId: connectionId ?? undefined
        })
        .then(
          (entries) => {
            if (rootKeyRef.current === requestKey) {
              setTree((current) => setDirChildren(current, dir, entries))
            }
          },
          () => {
            if (rootKeyRef.current === requestKey) {
              setTree((current) => setDirChildren(current, dir, 'error'))
            }
          }
        )
    }
  }, [connectionId, open, rootKey, rootPath, tree])

  const remoteBlocked = isLocalPathOpenBlocked(settings, { connectionId })

  const count = getRootEntryCount(tree)
  const rootChildren = tree.childrenByDir.get('')
  const rows = open ? toRows(tree) : []
  const remoteTooltip = translate(
    'auto.components.sidebar.WorkFolderPreviewTree.remoteOpenUnavailable',
    'Remote paths cannot be opened with local apps.'
  )

  return (
    <div className="mt-1.5 rounded-md border border-border/70 bg-muted/35 text-xs">
      <div className="flex h-7 items-center gap-1 pl-1 pr-1">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1 rounded-sm px-1 text-left text-muted-foreground hover:text-foreground"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
        >
          <ChevronRight
            className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <span className="truncate">
            {rootChildren === 'error'
              ? translate(
                  'auto.components.sidebar.WorkFolderPreviewTree.unreadable',
                  'Folder contents — cannot be read'
                )
              : count === null
                ? translate(
                    'auto.components.sidebar.WorkFolderPreviewTree.contents',
                    'Folder contents'
                  )
                : translate(
                    'auto.components.sidebar.WorkFolderPreviewTree.contentsWithCount',
                    'Folder contents ({{count}})',
                    { count }
                  )}
          </span>
          {rootChildren === 'error' ? (
            <AlertCircle className="size-3 shrink-0 text-muted-foreground" />
          ) : null}
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            {/* Why: a disabled button swallows hover; the span keeps the tooltip reachable. */}
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={remoteBlocked}
                onClick={() => void window.api.shell.openPath(rootPath)}
                aria-label={translate(
                  'auto.components.sidebar.WorkFolderPreviewTree.revealFolder',
                  'Open folder in the file manager'
                )}
              >
                <FolderOpen className="size-3.5" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {remoteBlocked
              ? remoteTooltip
              : translate(
                  'auto.components.sidebar.WorkFolderPreviewTree.revealFolder',
                  'Open folder in the file manager'
                )}
          </TooltipContent>
        </Tooltip>
      </div>

      {open ? (
        <div className="scrollbar-sleek max-h-60 overflow-y-auto border-t border-border/70 py-0.5">
          {rows.length === 0 ? (
            <p className="px-3 py-1 text-muted-foreground">
              {translate('auto.components.sidebar.WorkFolderPreviewTree.empty', 'Empty folder')}
            </p>
          ) : (
            rows.map((row) => {
              const indent = { paddingLeft: `calc(${row.depth} * 12px + 8px)` }
              if (row.kind === 'loading') {
                return (
                  <div
                    key={`loading:${row.relativePath}`}
                    style={indent}
                    className="flex h-6 items-center gap-1 text-muted-foreground"
                  >
                    <Loader2 className="size-3 animate-spin" />
                  </div>
                )
              }
              if (row.kind === 'error') {
                return (
                  <div
                    key={`error:${row.relativePath}`}
                    style={indent}
                    className="flex h-6 items-center gap-1 text-muted-foreground"
                  >
                    <AlertCircle className="size-3" />
                    {translate(
                      'auto.components.sidebar.WorkFolderPreviewTree.dirUnreadable',
                      'Cannot be read'
                    )}
                  </div>
                )
              }
              const rowClassName = cn(
                'flex h-6 w-full items-center gap-1 pr-2 text-left',
                row.isSymlink && 'text-muted-foreground'
              )
              const rowContent = (
                <>
                  {row.isDirectory ? (
                    <ChevronRight
                      className={cn(
                        'size-3 shrink-0 text-muted-foreground transition-transform',
                        row.isExpanded && 'rotate-90'
                      )}
                    />
                  ) : (
                    <span className="size-3 shrink-0" />
                  )}
                  {row.isDirectory ? (
                    row.isExpanded ? (
                      <FolderOpen className="size-3 shrink-0 text-muted-foreground" />
                    ) : (
                      <Folder className="size-3 shrink-0 text-muted-foreground" />
                    )
                  ) : (
                    <FileText className="size-3 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate">{row.name}</span>
                </>
              )
              return row.isDirectory ? (
                <button
                  key={row.relativePath}
                  type="button"
                  style={indent}
                  className={cn(rowClassName, 'hover:bg-accent/50')}
                  onClick={() => setTree((current) => toggleDir(current, row.relativePath))}
                  title={row.name}
                >
                  {rowContent}
                </button>
              ) : (
                <div
                  key={row.relativePath}
                  style={indent}
                  className={rowClassName}
                  title={row.name}
                >
                  {rowContent}
                </div>
              )
            })
          )}
        </div>
      ) : null}
    </div>
  )
}
