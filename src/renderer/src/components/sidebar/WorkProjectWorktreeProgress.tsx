import React from 'react'
import { Check, Loader2, X } from 'lucide-react'
import type { WorkProjectProgress } from './work-member-worktrees'
import { translate } from '@/i18n/i18n'

/**
 * Per-project status while a Work is being created or edited: each selected
 * project gets its own worktree, and SSH repos can take a while, so the row
 * shows where the loop is instead of one global spinner.
 */
export function WorkProjectWorktreeProgress({
  status
}: {
  status: WorkProjectProgress
}): React.JSX.Element {
  switch (status) {
    case 'creating':
      return (
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          {translate(
            'auto.components.sidebar.WorkProjectWorktreeProgress.creating',
            'Creating worktree…'
          )}
        </span>
      )
    case 'binding':
      return (
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          {translate('auto.components.sidebar.WorkProjectWorktreeProgress.binding', 'Attaching…')}
        </span>
      )
    case 'done':
      return (
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Check className="size-3" aria-hidden />
          {translate('auto.components.sidebar.WorkProjectWorktreeProgress.done', 'Attached')}
        </span>
      )
    case 'failed':
      return (
        <span className="flex items-center gap-1 text-[11px] text-destructive">
          <X className="size-3" aria-hidden />
          {translate('auto.components.sidebar.WorkProjectWorktreeProgress.failed', 'Failed')}
        </span>
      )
  }
}
