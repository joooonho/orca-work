import React, { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Check, FolderOpen, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAppStore } from '@/store'
import {
  getFolderWorkspacePathStatusDescription,
  getFolderWorkspacePathStatusTitle
} from '@/lib/folder-workspace-path-status'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import { translate } from '@/i18n/i18n'

type WorkDocumentFolderFieldProps = {
  folderPath: string
  status: FolderWorkspacePathStatus | null
  disabled?: boolean
  onChange: (next: { folderPath: string; status: FolderWorkspacePathStatus | null }) => void
}

/**
 * The document folder ("문서함") slot. The path may be pasted or picked; either
 * way it is verified through `fetchFolderWorkspacePathStatus` before the pane
 * lets `folderWorkspace.create` run, because that RPC throws a raw runtime code
 * the user cannot act on. Typing is offered because the native picker only sees
 * the local disk, which leaves SSH-hosted folders unreachable.
 */
export function WorkDocumentFolderField({
  folderPath,
  status,
  disabled,
  onChange
}: WorkDocumentFolderFieldProps): React.JSX.Element {
  const fetchFolderWorkspacePathStatus = useAppStore((s) => s.fetchFolderWorkspacePathStatus)
  const [checking, setChecking] = useState(false)
  const [text, setText] = useState(folderPath)

  // Why: the parent may replace the path (picker, clear); keep the field in sync without clobbering in-progress typing.
  useEffect(() => {
    setText(folderPath)
  }, [folderPath])

  const verify = useCallback(
    async (candidate: string) => {
      const path = candidate.trim()
      if (path.length === 0) {
        onChange({ folderPath: '', status: null })
        return
      }
      onChange({ folderPath: path, status: null })
      setChecking(true)
      try {
        const nextStatus = await fetchFolderWorkspacePathStatus(
          { scope: 'path', path },
          { force: true }
        )
        onChange({ folderPath: path, status: nextStatus })
      } finally {
        setChecking(false)
      }
    },
    [fetchFolderWorkspacePathStatus, onChange]
  )

  const handlePick = useCallback(async () => {
    const picked = await window.api.repos.pickDirectory()
    if (picked) {
      await verify(picked)
    }
  }, [verify])

  const commitTyped = useCallback(() => {
    if (text.trim() !== folderPath) {
      void verify(text)
    }
  }, [folderPath, text, verify])

  const unusable = status !== null && !status.exists
  const statusTitle = getFolderWorkspacePathStatusTitle(status)
  const statusDescription = getFolderWorkspacePathStatusDescription(status)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Input
          value={text}
          disabled={disabled || checking}
          spellCheck={false}
          autoComplete="off"
          placeholder={translate(
            'auto.components.sidebar.WorkDocumentFolderField.pathPlaceholder',
            'Paste a folder path or pick one'
          )}
          className="h-8 font-mono text-xs"
          onChange={(event) => setText(event.target.value)}
          onBlur={commitTyped}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitTyped()
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={disabled || checking}
          onClick={() => void handlePick()}
          aria-label={translate(
            'auto.components.sidebar.WorkDocumentFolderField.choose',
            'Choose folder'
          )}
        >
          {checking ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <FolderOpen className="size-3.5" />
          )}
        </Button>
        {folderPath || text ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled || checking}
            onClick={() => {
              setText('')
              onChange({ folderPath: '', status: null })
            }}
            aria-label={translate(
              'auto.components.sidebar.WorkDocumentFolderField.clear',
              'Clear document folder'
            )}
          >
            <X className="size-3.5" />
          </Button>
        ) : null}
      </div>

      {folderPath && !checking ? (
        unusable ? (
          <div className="flex items-start gap-1.5 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0">
              <span className="font-medium">{statusTitle}</span>
              {statusDescription ? <span className="block">{statusDescription}</span> : null}
            </span>
          </div>
        ) : status?.exists ? (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Check className="size-3.5 shrink-0" />
            {translate(
              'auto.components.sidebar.WorkDocumentFolderField.verified',
              'Folder exists and can host this Work.'
            )}
          </div>
        ) : null
      ) : null}
    </div>
  )
}
