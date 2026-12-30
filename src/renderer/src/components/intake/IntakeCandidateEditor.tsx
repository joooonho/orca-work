import React, { useId } from 'react'
import { FolderOpen } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { translate } from '@/i18n/i18n'
import type { IntakeFolderPreview } from '../../../../shared/intake-hub-types'
import type { ProjectGroup } from '../../../../shared/types'
import type { IntakeAcceptKind, IntakeCandidateDraft } from './intake-candidate-draft'

function kindHint(kind: IntakeAcceptKind): string {
  switch (kind) {
    case 'work':
      return translate(
        'auto.components.intake.IntakeCandidateEditor.workHint',
        'Spans several days; gets its own document folder.'
      )
    case 'item':
      return translate(
        'auto.components.intake.IntakeCandidateEditor.itemHint',
        'Done within one day; needs a date.'
      )
    case 'attach':
      return translate(
        'auto.components.intake.IntakeCandidateEditor.attachHint',
        'Adds the original to a Work that already exists.'
      )
  }
}

function FolderPreview({ preview }: { preview: IntakeFolderPreview | null }): React.JSX.Element {
  if (!preview) {
    return (
      <p className="text-xs text-muted-foreground">
        {translate(
          'auto.components.intake.IntakeCandidateEditor.folderLoading',
          'Working out the folder…'
        )}
      </p>
    )
  }
  if (!preview.ok) {
    return (
      <p
        className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
        role="alert"
        data-testid="intake-folder-rule-missing"
      >
        {translate(
          'auto.components.intake.IntakeCandidateEditor.folderRuleMissing',
          'No base folder is set for new Works, so a new Work cannot be registered. Set one with `orca intake config --base-folder <dir>`.'
        )}
      </p>
    )
  }
  return (
    <div className="space-y-1">
      <p
        className="flex items-start gap-1.5 break-all rounded-md border border-border bg-muted/40 px-2.5 py-1.5 font-mono text-xs"
        data-testid="intake-folder-preview"
      >
        <FolderOpen className="mt-px size-3.5 shrink-0 text-muted-foreground" />
        {['…', ...preview.segments].join('/')}
      </p>
      <p className="text-[11px] text-muted-foreground">
        {preview.renamed
          ? translate(
              'auto.components.intake.IntakeCandidateEditor.folderRenamed',
              'A folder with that name exists, so a number is added.'
            )
          : translate(
              'auto.components.intake.IntakeCandidateEditor.folderHint',
              'Made from the base folder rule; the title changes it.'
            )}
      </p>
    </div>
  )
}

/** The fields a person corrects before registering; the folder is preview-only (S3-5), no project field (S3-6). */
export function IntakeCandidateEditor({
  draft,
  works,
  folderPreview,
  disabled,
  onChange
}: {
  draft: IntakeCandidateDraft
  works: readonly ProjectGroup[]
  folderPreview: IntakeFolderPreview | null
  disabled: boolean
  onChange: (patch: Partial<IntakeCandidateDraft>) => void
}): React.JSX.Element {
  const titleId = useId()
  const dateId = useId()
  const timeId = useId()
  return (
    <div className="space-y-3" data-testid="intake-candidate-editor">
      <div className="space-y-1">
        <ToggleGroup
          type="single"
          variant="outline"
          value={draft.as}
          disabled={disabled}
          onValueChange={(value) => {
            if (value) {
              onChange({ as: value as IntakeAcceptKind })
            }
          }}
          aria-label={translate(
            'auto.components.intake.IntakeCandidateEditor.kindLabel',
            'Register as'
          )}
        >
          <ToggleGroupItem value="work" className="h-8 px-3 text-xs" data-testid="intake-as-work">
            {translate('auto.components.intake.IntakeCandidateEditor.asWork', 'New Work')}
          </ToggleGroupItem>
          <ToggleGroupItem value="item" className="h-8 px-3 text-xs" data-testid="intake-as-item">
            {translate('auto.components.intake.IntakeCandidateEditor.asItem', 'Schedule item')}
          </ToggleGroupItem>
          <ToggleGroupItem
            value="attach"
            className="h-8 px-3 text-xs"
            data-testid="intake-as-attach"
          >
            {translate('auto.components.intake.IntakeCandidateEditor.asAttach', 'Attach to a Work')}
          </ToggleGroupItem>
        </ToggleGroup>
        <p className="text-[11px] text-muted-foreground">{kindHint(draft.as)}</p>
      </div>
      {draft.as === 'attach' ? (
        <div className="space-y-1">
          <Label className="text-xs">
            {translate(
              'auto.components.intake.IntakeCandidateEditor.attachTarget',
              'Work to attach to'
            )}
          </Label>
          <Select
            value={draft.workId ?? ''}
            disabled={disabled}
            onValueChange={(value) => onChange({ workId: value || null })}
          >
            <SelectTrigger className="h-8 w-full text-sm" data-testid="intake-attach-target">
              <SelectValue
                placeholder={translate(
                  'auto.components.intake.IntakeCandidateEditor.attachPlaceholder',
                  'Choose a Work'
                )}
              />
            </SelectTrigger>
            <SelectContent>
              {works.map((work) => (
                <SelectItem key={work.id} value={work.id} className="text-sm">
                  {work.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <div className="space-y-1">
        <Label htmlFor={titleId} className="text-xs">
          {translate('auto.components.intake.IntakeCandidateEditor.title', 'Name')}
        </Label>
        <Input
          id={titleId}
          value={draft.title}
          disabled={disabled}
          onChange={(event) => onChange({ title: event.target.value })}
          className="h-8 text-sm"
          data-testid="intake-draft-title"
        />
      </div>
      {draft.as === 'attach' ? null : (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <div className="space-y-1">
            <Label htmlFor={dateId} className="text-xs">
              {draft.as === 'work'
                ? translate('auto.components.intake.IntakeCandidateEditor.dueDate', 'Due date')
                : translate('auto.components.intake.IntakeCandidateEditor.date', 'Date')}
            </Label>
            <Input
              id={dateId}
              type="date"
              value={draft.date}
              disabled={disabled}
              onChange={(event) => onChange({ date: event.target.value })}
              className="h-8 text-sm"
              data-testid="intake-draft-date"
            />
          </div>
          {draft.as === 'item' ? (
            <div className="space-y-1">
              <Label htmlFor={timeId} className="text-xs">
                {translate('auto.components.intake.IntakeCandidateEditor.time', 'Time')}
              </Label>
              <Input
                id={timeId}
                type="time"
                value={draft.time}
                disabled={disabled}
                onChange={(event) => onChange({ time: event.target.value })}
                className="h-8 w-32 text-sm"
                data-testid="intake-draft-time"
              />
            </div>
          ) : null}
        </div>
      )}
      {draft.as === 'work' ? (
        <div className="space-y-1">
          <Label className="text-xs">
            {translate('auto.components.intake.IntakeCandidateEditor.folder', 'Document folder')}
          </Label>
          <FolderPreview preview={folderPreview} />
        </div>
      ) : null}
    </div>
  )
}
