import React from 'react'
import { Loader2, LogIn, Mail, MessageSquare, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  IntegrationCardShell,
  type IntegrationCardStatusTone
} from '@/components/settings/integration-card-shell'
import { translate } from '@/i18n/i18n'
import type { IntakeAvailableStatus } from '../../../../shared/intake-hub-types'
import type { IntakeRunningRound } from '../../../../shared/intake-types'
import {
  cardActivityOf,
  cardSessionOf,
  type IntakeCardSession,
  type IntakeCardSource
} from './intake-connector-session'
import { formatIntakeMoment } from './intake-time-format'
import type { IntakeSourcesState } from './use-intake-hub'

function sessionPill(session: IntakeCardSession): {
  tone: IntegrationCardStatusTone
  label: string
} {
  switch (session.kind) {
    case 'authenticated':
      return {
        tone: 'connected',
        label: translate('auto.components.intake.IntakeConnectorCards.connected', 'Connected')
      }
    case 'login-required':
      return {
        tone: 'attention',
        label: translate(
          'auto.components.intake.IntakeConnectorCards.loginRequired',
          'Login required'
        )
      }
    case 'unknown':
      return {
        tone: 'neutral',
        label: translate('auto.components.intake.IntakeConnectorCards.unknown', 'Unknown')
      }
    case 'not-checked':
      return {
        tone: 'neutral',
        label: translate('auto.components.intake.IntakeConnectorCards.notChecked', 'Not checked')
      }
    case 'not-configured':
      return {
        tone: 'neutral',
        label: translate('auto.components.intake.IntakeConnectorCards.notConfigured', 'Not set up')
      }
  }
}

function reasonText(reason: string | null): string | null {
  if (!reason) {
    return null
  }
  if (reason === 'busy' || reason === 'round-running') {
    return translate(
      'auto.components.intake.IntakeConnectorCards.reasonBusy',
      'a check was running'
    )
  }
  if (reason === 'timeout') {
    return translate(
      'auto.components.intake.IntakeConnectorCards.reasonTimeout',
      'no answer in time'
    )
  }
  return reason
}

function sessionLine(session: IntakeCardSession, locale: string): string {
  switch (session.kind) {
    case 'not-configured':
      return translate(
        'auto.components.intake.IntakeConnectorCards.setUpHint',
        'Set the connector with `orca intake config --connector-path <path>`.'
      )
    case 'not-checked':
      return translate(
        'auto.components.intake.IntakeConnectorCards.notCheckedLine',
        'Session not checked yet'
      )
    case 'authenticated':
      return translate(
        'auto.components.intake.IntakeConnectorCards.authenticatedLine',
        '{{account}} · checked {{time}}',
        {
          account:
            session.account ??
            translate(
              'auto.components.intake.IntakeConnectorCards.accountUnknown',
              'account not reported'
            ),
          time: formatIntakeMoment(session.checkedAt, locale)
        }
      )
    case 'login-required':
      return translate(
        'auto.components.intake.IntakeConnectorCards.loginRequiredLine',
        'Session expired or logged out ({{reason}}) · checked {{time}}',
        {
          reason: reasonText(session.reason) ?? 'auth-required',
          time: formatIntakeMoment(session.checkedAt, locale)
        }
      )
    case 'unknown':
      return translate(
        'auto.components.intake.IntakeConnectorCards.unknownLine',
        'Could not confirm the session ({{reason}}) · {{time}}',
        {
          reason:
            reasonText(session.reason) ??
            translate('auto.components.intake.IntakeConnectorCards.reasonNone', 'no reason given'),
          time: formatIntakeMoment(session.checkedAt, locale)
        }
      )
  }
}

function activityLine(source: IntakeCardSource, newCount: number | null): string | null {
  if (newCount === null) {
    return null
  }
  return source === 'messenger'
    ? translate(
        'auto.components.intake.IntakeConnectorCards.newRooms',
        '{{count}} room(s) with new messages',
        {
          count: newCount
        }
      )
    : translate('auto.components.intake.IntakeConnectorCards.newMails', '{{count}} new mail(s)', {
        count: newCount
      })
}

/** Messenger and Mail, each with its own Check now; a Jira card waits for its own connector (S3-9). */
export function IntakeConnectorCards({
  status,
  sources,
  probing,
  runningRound,
  onRunNow,
  onLogin
}: {
  status: IntakeAvailableStatus
  sources: IntakeSourcesState
  probing: boolean
  runningRound: IntakeRunningRound | null
  onRunNow: (source: IntakeCardSource) => void
  onLogin: () => void
}): React.JSX.Element {
  const { i18n } = useTranslation()
  const session = cardSessionOf(status)
  const pill = sessionPill(session)
  const sourcesResult = sources.phase === 'done' ? sources.result : null
  const cards: { source: IntakeCardSource; name: string; icon: React.ReactNode }[] = [
    {
      source: 'messenger',
      name: translate('auto.components.intake.IntakeConnectorCards.messenger', 'Messenger'),
      icon: <MessageSquare className="size-4" />
    },
    {
      source: 'mail',
      name: translate('auto.components.intake.IntakeConnectorCards.mail', 'Mail'),
      icon: <Mail className="size-4" />
    }
  ]

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {cards.map((card) => {
        const activity = cardActivityOf(status, sourcesResult, card.source)
        const line = activityLine(card.source, activity.newCount)
        // Why: one round at a time, so any round disables every Check now; only its own says so.
        const checking = runningRound?.source === card.source
        return (
          <div key={card.source} data-testid={`intake-connector-${card.source}`}>
            <IntegrationCardShell
              icon={card.icon}
              name={card.name}
              description={sessionLine(session, i18n.language)}
              statusLabel={
                activity.error
                  ? translate(
                      'auto.components.intake.IntakeConnectorCards.readFailed',
                      'Read failed'
                    )
                  : pill.label
              }
              statusTone={activity.error ? 'attention' : pill.tone}
              checking={probing}
              actions={
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-28"
                    onClick={() => onRunNow(card.source)}
                    disabled={runningRound !== null}
                    data-testid={`intake-run-now-${card.source}`}
                  >
                    {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                    {checking
                      ? translate(
                          'auto.components.intake.IntakeConnectorCards.checking',
                          'Checking…'
                        )
                      : translate(
                          'auto.components.intake.IntakeConnectorCards.runNow',
                          'Check now'
                        )}
                  </Button>
                  {session.kind === 'not-configured' ? null : (
                    <Button
                      variant={session.kind === 'login-required' ? 'default' : 'outline'}
                      size="sm"
                      onClick={onLogin}
                    >
                      <LogIn />
                      {translate('auto.components.intake.IntakeConnectorCards.login', 'Log in')}
                    </Button>
                  )}
                </>
              }
            >
              {line || activity.error ? (
                <div className="mt-2 space-y-0.5 pl-7 text-xs">
                  {line ? <p className="font-medium tabular-nums">{line}</p> : null}
                  {activity.error ? (
                    <p className="text-amber-700 dark:text-amber-300">{activity.error}</p>
                  ) : null}
                </div>
              ) : null}
            </IntegrationCardShell>
          </div>
        )
      })}
    </div>
  )
}
