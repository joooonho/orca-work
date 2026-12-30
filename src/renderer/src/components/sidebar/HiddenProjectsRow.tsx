import React from 'react'
import { ChevronRight, EyeOff, FolderClosed } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'

/**
 * The way back for a hidden project. Projects have no counterpart to the Work
 * list, so this line is the only thing keeping a hidden one reachable — it stays
 * on screen whenever anything is hidden. The `quiet` variant folds a Work's
 * least recently active projects instead.
 */
export function HiddenProjectsRow({
  count,
  expanded,
  onToggle,
  variant = 'hidden',
  paddingLeft
}: {
  count: number
  expanded: boolean
  onToggle: () => void
  variant?: 'hidden' | 'quiet'
  paddingLeft?: number
}): React.JSX.Element {
  const Icon = variant === 'quiet' ? FolderClosed : EyeOff
  return (
    <button
      type="button"
      data-hidden-projects-row
      data-expanded={expanded ? '' : undefined}
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      style={paddingLeft === undefined ? undefined : { paddingLeft }}
    >
      <ChevronRight
        className={cn('size-3 shrink-0 transition-transform', expanded && 'rotate-90')}
        aria-hidden
      />
      <Icon className="size-3 shrink-0" aria-hidden />
      <span className="truncate">
        {variant === 'quiet'
          ? translate(
              'auto.components.sidebar.HiddenProjectsRow.quietLabel',
              '{{value0}} more project(s)',
              { value0: count }
            )
          : translate(
              'auto.components.sidebar.HiddenProjectsRow.label',
              '{{value0}} hidden project(s)',
              { value0: count }
            )}
      </span>
    </button>
  )
}

export default HiddenProjectsRow
