import React from 'react'
import { FolderTree, RotateCcw } from 'lucide-react'
import type { RepoIcon } from '../../../../shared/repo-icon'
import { Button } from '@/components/ui/button'
import { RepoIconGlyph } from '@/components/repo/repo-icon'
import { RepositoryIconTabs } from '@/components/settings/RepositoryIconTabs'
import { resolveWorkHeaderColor } from './project-header-color'
import { translate } from '@/i18n/i18n'

/** The project icon tabs minus the sources that need a git remote (GitHub avatar, favicon). */
export function WorkIconField({
  value,
  color,
  disabled,
  onChange
}: {
  value: RepoIcon | null
  /** The draft's Work color, so the preview tints a Lucide icon the way the sidebar will. */
  color: string
  disabled: boolean
  onChange: (icon: RepoIcon | null) => void
}): React.JSX.Element {
  const initialTab = value?.type === 'image' ? 'avatar' : value?.type === 'emoji' ? 'emoji' : 'icon'
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3" data-work-icon-field>
      <div className="flex items-center gap-3">
        {value ? (
          <RepoIconGlyph
            repoIcon={value}
            color={resolveWorkHeaderColor(color)}
            className="size-8 shrink-0 rounded-md border border-border/70 bg-muted/30"
            iconClassName="size-4"
          />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/30 text-muted-foreground">
            <FolderTree className="size-4" />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {value
            ? (describeWorkIcon(value) ??
              translate('auto.components.sidebar.WorkIconField.custom', 'Custom image'))
            : translate('auto.components.sidebar.WorkIconField.default', 'Default')}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-xs"
          disabled={value === null}
          onClick={() => onChange(null)}
        >
          <RotateCcw className="size-3.5" />
          {translate('auto.components.sidebar.WorkIconField.reset', 'Reset')}
        </Button>
      </div>
      <RepositoryIconTabs
        initialTab={initialTab}
        selectedLucideName={value?.type === 'lucide' ? value.name : null}
        selectedEmoji={value?.type === 'emoji' ? value.emoji : ''}
        showWebsiteFavicon={false}
        onSetIcon={onChange}
      />
    </fieldset>
  )
}

function describeWorkIcon(icon: RepoIcon): string | null {
  switch (icon.type) {
    case 'lucide':
      return icon.name
    case 'emoji':
      return icon.emoji
    case 'image':
      return icon.label ?? null
  }
}
