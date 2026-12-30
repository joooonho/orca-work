import React, { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Inbox, Loader2, Plug, RefreshCw, Send, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import type { IntakeCandidateTab } from '../../../../shared/intake-hub-types'
import { IntakeCandidatesView } from './IntakeCandidatesView'
import { IntakeHubView } from './IntakeHubView'
import { IntakeLoginDialog } from './IntakeLoginDialog'
import { IntakeSendsView } from './IntakeSendsView'
import { useIntakeHub } from './use-intake-hub'
import { useWorkRoomDrafts } from './use-work-room-drafts'

export type IntakeScreen =
  | { kind: 'hub' }
  | { kind: 'candidates'; tab: IntakeCandidateTab; candidateId: string | null }
  | { kind: 'sends' }

function CountBadge({
  count,
  testId
}: {
  count: number
  testId: string
}): React.JSX.Element | null {
  return count > 0 ? (
    <span
      className="rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold text-primary-foreground"
      data-testid={testId}
    >
      {count}
    </span>
  ) : null
}

/** The integration hub (22 §3-1) and its review box (§3-2), one top-level view. */
export default function IntakePage(): React.JSX.Element {
  useTranslation()
  const closeIntakePage = useAppStore((s) => s.closeIntakePage)
  const screenRequest = useAppStore((s) => s.intakeScreenRequest)
  const clearScreenRequest = useAppStore((s) => s.clearIntakeScreenRequest)
  const hub = useIntakeHub()
  const drafts = useWorkRoomDrafts()
  const [screen, setScreen] = useState<IntakeScreen>(() =>
    screenRequest === 'drafts' ? { kind: 'sends' } : { kind: 'hub' }
  )
  // Why: a draft notification or a Work's history link asks for the drafts while the page may already be open.
  useEffect(() => {
    if (screenRequest === 'drafts') {
      setScreen({ kind: 'sends' })
      clearScreenRequest()
    }
  }, [clearScreenRequest, screenRequest])
  const [loginOpen, setLoginOpen] = useState(false)
  const openCandidates = useCallback(
    (tab: IntakeCandidateTab = 'pending', candidateId: string | null = null) =>
      setScreen({ kind: 'candidates', tab, candidateId }),
    []
  )
  const running = hub.runningRound !== null
  // Why: a card's one-source round disables this button too, but only the round's own button says so.
  const checkingBoth = running && !hub.runningRound?.source
  const pendingCount = hub.status?.tabCounts.pending ?? 0
  const draftCount = drafts.drafts?.length ?? 0

  return (
    <main
      className="relative flex h-full min-h-0 flex-col bg-background text-foreground"
      data-testid="intake-page"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-1.5 md:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 rounded-full"
                onClick={closeIntakePage}
                aria-label={translate('auto.components.intake.IntakePage.close', 'Close')}
              >
                <X className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {translate('auto.components.intake.IntakePage.close', 'Close')}
            </TooltipContent>
          </Tooltip>
          <div className="mx-1 h-5 w-px bg-border/50" aria-hidden />
          <Plug className="size-4 text-muted-foreground" />
          {screen.kind === 'hub' ? (
            <h1 className="text-sm font-semibold">
              {translate('auto.components.intake.IntakePage.title', 'Integration hub')}
            </h1>
          ) : (
            <nav
              className="flex items-center gap-1 text-sm"
              aria-label={translate('auto.components.intake.IntakePage.breadcrumb', 'Location')}
            >
              <button
                type="button"
                className="text-muted-foreground transition-colors hover:text-foreground"
                onClick={() => setScreen({ kind: 'hub' })}
              >
                {translate('auto.components.intake.IntakePage.title', 'Integration hub')}
              </button>
              <ChevronRight className="size-3.5 text-muted-foreground" />
              <h1 className="font-semibold">
                {screen.kind === 'sends'
                  ? translate('auto.components.intake.IntakePage.sendsTitle', 'Messages to send')
                  : translate('auto.components.intake.IntakePage.candidatesTitle', 'Review box')}
              </h1>
            </nav>
          )}
        </div>
        {screen.kind === 'hub' && hub.status ? (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => openCandidates('pending')}
              data-testid="intake-open-candidates"
            >
              <Inbox />
              {translate('auto.components.intake.IntakePage.openCandidates', 'Review box')}
              <CountBadge count={pendingCount} testId="intake-candidates-count" />
            </Button>
            {drafts.drafts !== null ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setScreen({ kind: 'sends' })}
                data-testid="intake-open-sends"
              >
                <Send />
                {translate('auto.components.intake.IntakePage.openSends', 'Messages to send')}
                <CountBadge count={draftCount} testId="intake-sends-count" />
              </Button>
            ) : null}
            <Button
              size="sm"
              className="w-28"
              onClick={() => void hub.runNow()}
              disabled={running}
              data-testid="intake-run-now"
            >
              {checkingBoth ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {checkingBoth
                ? translate('auto.components.intake.IntakePage.checking', 'Checking…')
                : translate('auto.components.intake.IntakePage.runNow', 'Check now')}
            </Button>
          </div>
        ) : null}
      </header>
      {hub.status === undefined ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
          {translate('auto.components.intake.IntakePage.loading', 'Loading…')}
        </div>
      ) : hub.status === null ? (
        <div className="flex flex-1 items-center justify-center px-8 text-center text-sm text-muted-foreground">
          {translate(
            'auto.components.intake.IntakePage.unavailable',
            'The integration hub runs only on this desktop. It is not available on a remote runtime or the web client.'
          )}
        </div>
      ) : screen.kind === 'sends' ? (
        <IntakeSendsView drafts={drafts} />
      ) : screen.kind === 'hub' ? (
        <IntakeHubView
          hub={hub}
          onLogin={() => setLoginOpen(true)}
          onOpenCandidates={openCandidates}
        />
      ) : (
        <IntakeCandidatesView
          tab={screen.tab}
          candidateId={screen.candidateId}
          tabCounts={hub.status.tabCounts}
          candidatesVersion={hub.candidatesVersion}
          onNavigate={openCandidates}
        />
      )}
      <IntakeLoginDialog
        open={loginOpen}
        onOpenChange={setLoginOpen}
        onLoggedIn={() => void hub.refreshStatus()}
      />
    </main>
  )
}
