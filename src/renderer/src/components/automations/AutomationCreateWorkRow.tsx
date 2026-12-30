import React from 'react'
import { NotebookPen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'

/**
 * The picker's second create entry, next to "Add project": a Work can be made
 * here so setting up an assistant does not have to start in the sidebar.
 */
export function AutomationCreateWorkRow({
  onClick,
  onHover
}: {
  onClick: () => void
  onHover: () => void
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      data-automation-create-work
      onClick={onClick}
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onHover}
      className="h-8 w-full justify-start rounded-none px-3 text-xs font-normal"
    >
      <NotebookPen className="size-3.5 text-muted-foreground" />
      <span>
        {translate('auto.components.automations.AutomationProjectCombobox.createWork', 'New Work')}
      </span>
    </Button>
  )
}
