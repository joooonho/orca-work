import React, { useMemo, useState } from 'react'
import { Check, Loader2, Unlink, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import type { IntakeCandidate } from '../../../../shared/intake-types'
import { isWorkGroup } from '../../../../shared/project-groups'
import {
  buildAcceptRequest,
  canAcceptCandidate,
  canDismissCandidate,
  draftProblem,
  initialDraft,
  type DraftProblem,
  type IntakeAcceptKind,
  type IntakeCandidateDraft
} from './intake-candidate-draft'
import { describeIntakeError } from './intake-error-copy'
import { excludedReasonLabel } from './intake-judgement-copy'
import { IntakeCandidateEditor } from './IntakeCandidateEditor'
import { IntakeCandidateOriginal, IntakeReviewBanner } from './IntakeCandidateOriginal'
import { useIntakeFolderPreview } from './use-intake-folder-preview'
import { useIntakeRevert } from './use-intake-revert'

function acceptLabel(kind: IntakeAcceptKind): string {
  switch (kind) {
    case 'work':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.acceptWork',
        'Register as a new Work'
      )
    case 'item':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.acceptItem',
        'Register as an item'
      )
    case 'attach':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.acceptAttach',
        'Attach to the Work'
      )
  }
}

function acceptedMessage(kind: IntakeAcceptKind): string {
  switch (kind) {
    case 'work':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.acceptedWork',
        'Registered as a new Work.'
      )
    case 'item':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.acceptedItem',
        'Registered as a schedule item.'
      )
    case 'attach':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.acceptedAttach',
        'Attached the original to the Work.'
      )
  }
}

function problemText(problem: DraftProblem): string | null {
  switch (problem) {
    case 'title-missing':
      return translate('auto.components.intake.IntakeCandidateDetail.needTitle', 'Enter a name.')
    case 'date-missing':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.needDate',
        'A schedule item needs a date.'
      )
    case 'work-missing':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.needWork',
        'Choose the Work to attach to.'
      )
    case 'folder-rule-missing':
      // Why: the folder preview already explains this one where the folder would be.
      return null
  }
}

function resultText(candidate: IntakeCandidate): string | null {
  switch (candidate.result?.kind) {
    case 'work':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.resultWork',
        'Registered as a new Work.'
      )
    case 'schedule-item':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.resultItem',
        'Registered as a schedule item.'
      )
    case 'attached':
      return translate(
        'auto.components.intake.IntakeCandidateDetail.resultAttached',
        'Attached to an existing Work.'
      )
    case undefined:
      return null
  }
}

/** One candidate: why it waits, its original, the editor, and the four actions (22 §3-2); keyed per revision by the parent. */
export function IntakeCandidateDetail({
  candidate,
  onSettled
}: {
  candidate: IntakeCandidate
  onSettled: () => void
}): React.JSX.Element {
  const projectGroups = useAppStore((s) => s.projectGroups)
  const works = useMemo(
    () => projectGroups.filter((group) => isWorkGroup(group) && !group.parentPath),
    [projectGroups]
  )
  const revert = useIntakeRevert()
  const [draft, setDraft] = useState<IntakeCandidateDraft>(() => initialDraft(candidate))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const acceptable = canAcceptCandidate(candidate)
  const folderPreview = useIntakeFolderPreview(
    candidate.id,
    draft.title,
    acceptable && draft.as === 'work'
  )
  const problem = draftProblem(draft, folderPreview?.ok === false)

  const run = async (action: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const message = await action()
      if (message) {
        toast.success(message)
        onSettled()
      }
    } catch (failure) {
      setError(describeIntakeError(failure))
    } finally {
      setBusy(false)
    }
  }

  const accept = (): Promise<void> =>
    run(async () => {
      await window.api.intake.accept(buildAcceptRequest(candidate, draft))
      return acceptedMessage(draft.as)
    })
  const dismiss = (): Promise<void> =>
    run(async () => {
      await window.api.intake.dismiss({ candidateId: candidate.id })
      return translate(
        'auto.components.intake.IntakeCandidateDetail.dismissed',
        'Dismissed. These messages will not be judged again.'
      )
    })
  const revertOne = (): Promise<void> =>
    run(async () => {
      const result = await revert({ candidateId: candidate.id })
      if (result.kind === 'cancelled') {
        return null
      }
      if (result.failures.length > 0) {
        throw new Error(result.failures.join(' '))
      }
      return translate(
        'auto.components.intake.IntakeCandidateDetail.reverted',
        'Reverted. The candidate is in the Reverted tab.'
      )
    })
  const detach = (): Promise<void> =>
    run(async () => {
      await window.api.intake.detach({ candidateId: candidate.id })
      return translate(
        'auto.components.intake.IntakeCandidateDetail.detached',
        'Detached. The original is back in Pending.'
      )
    })

  const hint = problem ? problemText(problem) : null

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="intake-candidate-detail"
      data-candidate={candidate.id}
    >
      <div className="scrollbar-sleek min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <IntakeReviewBanner
          candidate={candidate}
          onAttachToDuplicate={
            acceptable && candidate.duplicateOf?.kind === 'work'
              ? () =>
                  setDraft((current) => ({
                    ...current,
                    as: 'attach',
                    workId: candidate.duplicateOf!.id
                  }))
              : null
          }
        />
        <h2 className="text-base font-semibold">{candidate.title}</h2>
        {candidate.excludedReason ? (
          <p className="text-xs text-muted-foreground">
            {translate(
              'auto.components.intake.IntakeCandidateDetail.excludedBecause',
              'Excluded: {{reason}}',
              {
                reason: excludedReasonLabel(candidate.excludedReason)
              }
            )}
          </p>
        ) : null}
        {resultText(candidate) ? (
          <p className="text-xs text-status-success" data-testid="intake-candidate-result">
            {resultText(candidate)}
          </p>
        ) : null}
        <IntakeCandidateOriginal candidate={candidate} />
        {acceptable ? (
          <IntakeCandidateEditor
            draft={draft}
            works={works}
            folderPreview={folderPreview}
            disabled={busy}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          />
        ) : null}
      </div>
      {/* Why pr-12: the floating terminal trigger sits over this corner at its default position. */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border py-3 pl-4 pr-12">
        {error ? (
          <p
            className="basis-full text-xs text-destructive"
            role="alert"
            data-testid="intake-candidate-error"
          >
            {error}
          </p>
        ) : null}
        {canDismissCandidate(candidate) ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void dismiss()}
            data-testid="intake-dismiss"
          >
            <X />
            {translate('auto.components.intake.IntakeCandidateDetail.dismiss', 'Dismiss')}
          </Button>
        ) : null}
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        <span className="flex-1" />
        {busy ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
        {candidate.state === 'registered' ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void revertOne()}
            data-testid="intake-revert"
          >
            <Undo2 />
            {translate('auto.components.intake.IntakeCandidateDetail.revert', 'Revert')}
          </Button>
        ) : null}
        {candidate.state === 'attached' ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void detach()}
            data-testid="intake-detach"
          >
            <Unlink />
            {translate('auto.components.intake.IntakeCandidateDetail.detach', 'Detach')}
          </Button>
        ) : null}
        {acceptable ? (
          <Button
            size="sm"
            disabled={busy || problem !== null}
            onClick={() => void accept()}
            data-testid="intake-accept"
          >
            <Check />
            {acceptLabel(draft.as)}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
