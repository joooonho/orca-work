import type {
  IntakeAvailableStatus,
  IntakeConnectorCallResult,
  IntakeSourcesView
} from '../../../../shared/intake-hub-types'

export type IntakeCardSource = 'messenger' | 'mail'

export type IntakeCardSession =
  | { kind: 'not-configured' }
  | { kind: 'not-checked' }
  | { kind: 'authenticated'; account: string | null; checkedAt: number }
  | { kind: 'login-required'; account: string | null; checkedAt: number; reason: string | null }
  | { kind: 'unknown'; checkedAt: number; reason: string | null }

/** One portal session serves both cards; it is what Orca last learned, not a fresh probe. */
export function cardSessionOf(status: IntakeAvailableStatus): IntakeCardSession {
  if (!status.settings.connectorPath) {
    return { kind: 'not-configured' }
  }
  const session = status.session
  if (!session) {
    return { kind: 'not-checked' }
  }
  switch (session.state) {
    case 'authenticated':
      return { kind: 'authenticated', account: session.account, checkedAt: session.checkedAt }
    case 'loggedout':
      return {
        kind: 'login-required',
        account: session.account,
        checkedAt: session.checkedAt,
        reason: session.errorKind ?? null
      }
    case 'unknown':
      return { kind: 'unknown', checkedAt: session.checkedAt, reason: session.errorKind ?? null }
  }
}

export type IntakeCardActivity = {
  /** From the last probe: rooms with new messages, or new mails. */
  newCount: number | null
  /** Why this source could not be read, from the probe or the last `sources` call. */
  error: string | null
}

function readProbeSource(entry: Record<string, unknown>): {
  source: string
  newCount: number | null
  error: string | null
} {
  const error = entry.error as { message?: unknown; kind?: unknown } | undefined
  return {
    source: typeof entry.source === 'string' ? entry.source : '',
    newCount: typeof entry.newCount === 'number' ? entry.newCount : null,
    error: error
      ? String(typeof error.message === 'string' ? error.message : (error.kind ?? 'error'))
      : null
  }
}

export function cardActivityOf(
  status: IntakeAvailableStatus,
  sources: IntakeConnectorCallResult<IntakeSourcesView> | null,
  source: IntakeCardSource
): IntakeCardActivity {
  const probe =
    status.connector?.ok === true
      ? status.connector.value.sources.map(readProbeSource).find((entry) => entry.source === source)
      : undefined
  const sourcesError =
    sources?.ok === true
      ? sources.errors.find((entry) => entry.source === source)?.message
      : undefined
  return {
    newCount: probe?.newCount ?? null,
    error: probe?.error ?? sourcesError ?? null
  }
}
