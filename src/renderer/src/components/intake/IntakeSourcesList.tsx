import React from 'react'
import { Inbox, Loader2, LogIn, Mail, RefreshCw, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type {
  IntakeConnectorCallFailure,
  IntakeSourceView
} from '../../../../shared/intake-hub-types'
import { describeConnectorFailure } from './intake-error-copy'
import { judgementBadge, roomKindLabel, type JudgementTone } from './intake-judgement-copy'
import { formatIntakeMoment } from './intake-time-format'
import type { IntakeSourcesState } from './use-intake-hub'

const TONE_CLASSES: Record<JudgementTone, string> = {
  pending: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  registered: 'border-status-success-border bg-status-success-background text-status-success',
  excluded: 'border-border bg-background text-muted-foreground',
  reverted: 'border-border bg-background text-muted-foreground'
}

function RoomAvatar({ source }: { source: IntakeSourceView }): React.JSX.Element {
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
      {source.kind === 'mailbox' ? (
        <Mail className="size-3.5" />
      ) : source.kind === 'group' ? (
        <Users className="size-3.5" />
      ) : (
        Array.from(source.label || source.ref)[0]
      )}
    </span>
  )
}

function SourceRow({
  source,
  locale,
  onOpen
}: {
  source: IntakeSourceView
  locale: string
  onOpen: () => void
}): React.JSX.Element {
  const latest = source.latest
  const badge = latest ? judgementBadge(latest) : null
  const { pending, registered, excluded } = source.counts
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-border/60 px-4 py-2.5 text-left transition-colors hover:bg-accent"
        data-testid="intake-source-row"
        data-room={source.ref}
      >
        <RoomAvatar source={source} />
        <span className="min-w-0 space-y-0.5">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <span className="truncate">{source.label || source.ref}</span>
            <span className="shrink-0 rounded border border-border px-1 text-[10px] font-medium text-muted-foreground">
              {roomKindLabel(source.kind)}
            </span>
            {source.hasNew ? (
              <span
                className="size-1.5 shrink-0 rounded-full bg-primary"
                aria-label={translate(
                  'auto.components.intake.IntakeSourcesList.hasNew',
                  'New messages'
                )}
              />
            ) : null}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {latest
              ? [latest.sender, latest.excerpt.split('\n')[0]].filter(Boolean).join(' · ')
              : translate('auto.components.intake.IntakeSourcesList.noJudgement', 'Not judged yet')}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {formatIntakeMoment(latest?.at, locale)}
          </span>
          {badge ? (
            <span
              className={cn(
                'rounded-full border px-2 py-px text-[11px] font-medium',
                TONE_CLASSES[badge.tone]
              )}
              data-testid="intake-source-judgement"
            >
              {badge.label}
            </span>
          ) : null}
          {pending + registered + excluded > 0 ? (
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {translate(
                'auto.components.intake.IntakeSourcesList.counts',
                'Pending {{pending}} · Registered {{registered}} · Excluded {{excluded}}',
                { pending, registered, excluded }
              )}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

function FailureState({
  failure,
  onLogin,
  onRetry
}: {
  failure: IntakeConnectorCallFailure
  onLogin: () => void
  onRetry: () => void
}): React.JSX.Element {
  const busy = failure.reason === 'busy'
  return (
    <div
      className={cn(
        'm-4 flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs',
        busy || failure.reason === 'not-configured'
          ? 'border-border text-muted-foreground'
          : failure.reason === 'auth-required'
            ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            : 'border-destructive/40 text-destructive'
      )}
      role={busy ? 'status' : 'alert'}
      data-testid="intake-sources-state"
      data-reason={failure.reason}
    >
      {busy ? <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin" /> : null}
      <span className="flex-1">{describeConnectorFailure(failure)}</span>
      {failure.reason === 'auth-required' ? (
        <Button variant="outline" size="xs" onClick={onLogin}>
          <LogIn />
          {translate('auto.components.intake.IntakeSourcesList.login', 'Log in')}
        </Button>
      ) : failure.reason === 'failed' || failure.errorKind === 'busy' ? (
        <Button variant="outline" size="xs" onClick={onRetry}>
          {translate('auto.components.intake.IntakeSourcesList.retry', 'Try again')}
        </Button>
      ) : null}
    </div>
  )
}

/** Every room the connector reads, with what Orca last made of it (22 §3-1 ⑤). */
export function IntakeSourcesList({
  sources,
  onOpenRoom,
  onRefresh,
  onLogin
}: {
  sources: IntakeSourcesState
  onOpenRoom: (source: IntakeSourceView) => void
  onRefresh: () => void
  onLogin: () => void
}): React.JSX.Element {
  const { i18n } = useTranslation()
  return (
    <section
      className="flex min-h-0 flex-col rounded-xl border border-border bg-card"
      data-testid="intake-sources"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <Inbox className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">
          {translate('auto.components.intake.IntakeSourcesList.title', 'New messages')}
        </h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto"
              disabled={sources.phase === 'loading'}
              onClick={onRefresh}
              aria-label={translate('auto.components.intake.IntakeSourcesList.refresh', 'Refresh')}
            >
              <RefreshCw className={cn(sources.phase === 'loading' && 'animate-spin')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {translate('auto.components.intake.IntakeSourcesList.refresh', 'Refresh')}
          </TooltipContent>
        </Tooltip>
      </div>
      {sources.phase === 'loading' ? (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          {translate('auto.components.intake.IntakeSourcesList.loading', 'Asking the connector…')}
        </p>
      ) : sources.phase === 'error' ? (
        <p className="m-4 text-xs text-destructive" role="alert">
          {sources.message}
        </p>
      ) : !sources.result.ok ? (
        <FailureState failure={sources.result} onLogin={onLogin} onRetry={onRefresh} />
      ) : (
        <>
          {sources.result.errors.map((entry) => (
            <p
              key={entry.source}
              className="mx-4 mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
            >
              {translate(
                'auto.components.intake.IntakeSourcesList.sourceError',
                '{{source}} could not be read: {{message}}',
                {
                  source: entry.source,
                  message: entry.message
                }
              )}
            </p>
          ))}
          {sources.result.sources.length === 0 ? (
            <p className="px-4 py-3 text-xs text-muted-foreground">
              {translate(
                'auto.components.intake.IntakeSourcesList.empty',
                'The connector lists no rooms.'
              )}
            </p>
          ) : (
            <ul className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
              {sources.result.sources.map((source) => (
                <SourceRow
                  key={source.ref}
                  source={source}
                  locale={i18n.language}
                  onOpen={() => onOpenRoom(source)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
