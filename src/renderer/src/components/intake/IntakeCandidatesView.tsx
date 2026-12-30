import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { translate } from '@/i18n/i18n'
import type { IntakeCandidateTab } from '../../../../shared/intake-hub-types'
import type { IntakeCandidate } from '../../../../shared/intake-types'
import { describeIntakeError } from './intake-error-copy'
import { IntakeCandidateDetail } from './IntakeCandidateDetail'
import { IntakeCandidateList } from './IntakeCandidateList'

const TABS: IntakeCandidateTab[] = ['pending', 'registered', 'excluded', 'reverted']

function tabLabel(tab: IntakeCandidateTab): string {
  switch (tab) {
    case 'pending':
      return translate('auto.components.intake.IntakeCandidatesView.tabPending', 'Pending')
    case 'registered':
      return translate('auto.components.intake.IntakeCandidatesView.tabRegistered', 'Registered')
    case 'excluded':
      return translate('auto.components.intake.IntakeCandidatesView.tabExcluded', 'Excluded')
    case 'reverted':
      return translate('auto.components.intake.IntakeCandidatesView.tabReverted', 'Reverted')
  }
}

function emptyText(tab: IntakeCandidateTab): string {
  switch (tab) {
    case 'pending':
      return translate(
        'auto.components.intake.IntakeCandidatesView.emptyPending',
        'Nothing waits for review.'
      )
    case 'registered':
      return translate(
        'auto.components.intake.IntakeCandidatesView.emptyRegistered',
        'Nothing is registered yet.'
      )
    case 'excluded':
      return translate(
        'auto.components.intake.IntakeCandidatesView.emptyExcluded',
        'Nothing was excluded.'
      )
    case 'reverted':
      return translate(
        'auto.components.intake.IntakeCandidatesView.emptyReverted',
        'Nothing was reverted.'
      )
  }
}

type ListState =
  | { phase: 'loading' }
  | { phase: 'done'; candidates: IntakeCandidate[] }
  | { phase: 'error'; message: string }

/** Review box (22 §3-2): every judgement sits in one of four tabs; registered holds accepted and automatic (S3-1). */
export function IntakeCandidatesView({
  tab,
  candidateId,
  tabCounts,
  candidatesVersion,
  onNavigate
}: {
  tab: IntakeCandidateTab
  candidateId: string | null
  tabCounts: Record<IntakeCandidateTab, number>
  candidatesVersion: number
  onNavigate: (tab: IntakeCandidateTab, candidateId: string | null) => void
}): React.JSX.Element {
  const [list, setList] = useState<ListState>({ phase: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    window.api.intake
      .list({ tab })
      .then((candidates) => {
        if (!cancelled) {
          setList({
            phase: 'done',
            candidates: [...candidates].sort((left, right) => right.updatedAt - left.updatedAt)
          })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setList({ phase: 'error', message: describeIntakeError(error) })
        }
      })
    return () => {
      cancelled = true
    }
  }, [tab, candidatesVersion, reloadKey])

  const candidates = useMemo(() => (list.phase === 'done' ? list.candidates : []), [list])
  // Why: a candidate that left this tab after an action falls back to the first one still here.
  const selected = useMemo(
    () => candidates.find((entry) => entry.id === candidateId) ?? candidates[0] ?? null,
    [candidateId, candidates]
  )
  const reload = useCallback(() => setReloadKey((key) => key + 1), [])

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3 px-5 pb-5 md:px-8"
      data-testid="intake-candidates"
    >
      <Tabs value={tab} onValueChange={(value) => onNavigate(value as IntakeCandidateTab, null)}>
        <TabsList variant="line">
          {TABS.map((entry) => (
            <TabsTrigger key={entry} value={entry} data-testid={`intake-tab-${entry}`}>
              {tabLabel(entry)}
              <span
                className="rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground tabular-nums"
                data-testid={`intake-tab-${entry}-count`}
              >
                {tabCounts[entry]}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex w-80 shrink-0 flex-col border-r border-border">
          {list.phase === 'loading' ? (
            <p className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              {translate(
                'auto.components.intake.IntakeCandidatesView.loading',
                'Loading candidates…'
              )}
            </p>
          ) : list.phase === 'error' ? (
            <p className="p-4 text-xs text-destructive" role="alert">
              {list.message}
            </p>
          ) : candidates.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground" data-testid="intake-candidates-empty">
              {emptyText(tab)}
            </p>
          ) : (
            <IntakeCandidateList
              candidates={candidates}
              selectedId={selected?.id ?? null}
              onSelect={(id) => onNavigate(tab, id)}
            />
          )}
          {tab === 'pending' ? (
            <p className="border-t border-border p-3 text-[11px] text-muted-foreground">
              {translate(
                'auto.components.intake.IntakeCandidatesView.pendingNote',
                'A candidate waits here for one of four reasons: possible duplicate, group room, date not found in the message, or low confidence.'
              )}
            </p>
          ) : null}
        </div>
        {selected ? (
          <IntakeCandidateDetail
            key={`${selected.id}:${selected.updatedAt}:${selected.state}`}
            candidate={selected}
            onSettled={reload}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
            {translate(
              'auto.components.intake.IntakeCandidatesView.noSelection',
              'Select a candidate to review it.'
            )}
          </div>
        )}
      </div>
    </div>
  )
}
