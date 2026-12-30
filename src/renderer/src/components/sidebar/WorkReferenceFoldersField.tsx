import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, FolderOpen, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAppStore } from '@/store'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import { WorkFolderPreviewTree } from './WorkFolderPreviewTree'
import { translate } from '@/i18n/i18n'

type WorkReferenceFoldersFieldProps = {
  paths: readonly string[]
  connectionId?: string | null
  disabled?: boolean
  onChange: (paths: string[]) => void
}

/**
 * Secondary document folders ("부 문서함"). Unlike the primary folder these get
 * no FolderWorkspace and no session — they are handed to the PM as read-only
 * places to consult on demand, so they are stored as plain paths. Existence is
 * checked only to show a preview tree and a warning; a missing path is still
 * accepted (network drives and SSH folders may be written down before they mount).
 */
export function WorkReferenceFoldersField({
  paths,
  connectionId,
  disabled,
  onChange
}: WorkReferenceFoldersFieldProps): React.JSX.Element {
  const fetchFolderWorkspacePathStatus = useAppStore((s) => s.fetchFolderWorkspacePathStatus)
  const [text, setText] = useState('')
  const [statusByPath, setStatusByPath] = useState<
    ReadonlyMap<string, FolderWorkspacePathStatus | null>
  >(new Map())
  const checkedRef = useRef(new Set<string>())

  // Why: the check doubles as the read grant for the preview tree, so every listed path (edit mode included) goes through it once.
  useEffect(() => {
    for (const path of paths) {
      if (checkedRef.current.has(path)) {
        continue
      }
      checkedRef.current.add(path)
      void fetchFolderWorkspacePathStatus(
        { scope: 'path', path, connectionId: connectionId ?? null },
        { force: true }
      ).then(
        (status) => setStatusByPath((current) => new Map(current).set(path, status)),
        () => setStatusByPath((current) => new Map(current).set(path, null))
      )
    }
  }, [connectionId, fetchFolderWorkspacePathStatus, paths])

  const add = useCallback(
    (candidate: string) => {
      const path = candidate.trim()
      if (path.length === 0 || paths.includes(path)) {
        setText('')
        return
      }
      onChange([...paths, path])
      setText('')
    },
    [onChange, paths]
  )

  const handlePick = useCallback(async () => {
    const picked = await window.api.repos.pickDirectory()
    if (picked) {
      add(picked)
    }
  }, [add])

  return (
    <div className="space-y-1.5">
      {paths.length > 0 ? (
        <ul className="space-y-1">
          {paths.map((path) => {
            const status = statusByPath.get(path)
            const missing = status != null && !status.exists
            return (
              <li key={path} className="rounded-md border border-border/70 bg-muted/35 px-2 py-1">
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 break-all font-mono text-xs text-muted-foreground">
                    {path}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={disabled}
                    onClick={() => onChange(paths.filter((entry) => entry !== path))}
                    aria-label={translate(
                      'auto.components.sidebar.WorkReferenceFoldersField.remove',
                      'Remove reference folder'
                    )}
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
                {missing ? (
                  <div className="flex items-center gap-1.5 pb-0.5 text-xs text-muted-foreground">
                    <AlertCircle className="size-3.5 shrink-0" />
                    {translate(
                      'auto.components.sidebar.WorkReferenceFoldersField.notFound',
                      'Folder not found'
                    )}
                  </div>
                ) : status?.exists ? (
                  <WorkFolderPreviewTree
                    rootPath={path}
                    connectionId={connectionId}
                    defaultOpen={false}
                  />
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      <div className="flex items-center gap-1.5">
        <Input
          value={text}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          placeholder={translate(
            'auto.components.sidebar.WorkReferenceFoldersField.pathPlaceholder',
            'Paste a folder path and press Enter'
          )}
          className="h-8 font-mono text-xs"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              add(text)
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={disabled || text.trim().length === 0}
          onClick={() => add(text)}
          aria-label={translate('auto.components.sidebar.WorkReferenceFoldersField.add', 'Add')}
        >
          <Plus className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={disabled}
          onClick={() => void handlePick()}
          aria-label={translate(
            'auto.components.sidebar.WorkReferenceFoldersField.choose',
            'Choose folder'
          )}
        >
          <FolderOpen className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
