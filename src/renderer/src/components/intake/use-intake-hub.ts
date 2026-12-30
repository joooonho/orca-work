import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  IntakeAvailableStatus,
  IntakeChangedEvent,
  IntakeConnectorCallResult,
  IntakeSourcesView
} from '../../../../shared/intake-hub-types'
import type {
  IntakeRound,
  IntakeRoundSource,
  IntakeRunningRound
} from '../../../../shared/intake-types'
import { describeIntakeError } from './intake-error-copy'

export type IntakeSourcesState =
  | { phase: 'loading' }
  | { phase: 'done'; result: IntakeConnectorCallResult<IntakeSourcesView> }
  | { phase: 'error'; message: string }

export type IntakeHub = {
  /** undefined while loading; null when the hub cannot run in this window. */
  status: IntakeAvailableStatus | null | undefined
  rounds: IntakeRound[]
  runningRound: IntakeRunningRound | null
  sources: IntakeSourcesState
  probing: boolean
  /** Bumped whenever candidates may have changed, so the review list reloads. */
  candidatesVersion: number
  runNowError: string | null
  refreshStatus: (probe?: boolean) => Promise<void>
  refreshSources: () => Promise<void>
  /** Without a source the round reads both messenger and mail. */
  runNow: (source?: IntakeRoundSource) => Promise<void>
}

const ROUND_HISTORY_LIMIT = 10

/** The hub's state; every change made elsewhere (CLI, another window) arrives through `intake:changed`. */
export function useIntakeHub(): IntakeHub {
  const [status, setStatus] = useState<IntakeAvailableStatus | null | undefined>(undefined)
  const [rounds, setRounds] = useState<IntakeRound[]>([])
  const [runningRound, setRunningRound] = useState<IntakeRunningRound | null>(null)
  const [sources, setSources] = useState<IntakeSourcesState>({ phase: 'loading' })
  const [probing, setProbing] = useState(false)
  const [candidatesVersion, setCandidatesVersion] = useState(0)
  const [runNowError, setRunNowError] = useState<string | null>(null)
  const mounted = useRef(true)

  const refreshStatus = useCallback(async (probe = false): Promise<void> => {
    if (probe) {
      setProbing(true)
    }
    try {
      const next = await window.api.intake.status(probe ? { probe: true } : undefined)
      if (!mounted.current) {
        return
      }
      if (next?.available === true) {
        setStatus(next)
        setRunningRound(next.runningRound)
      } else {
        setStatus(null)
      }
    } catch {
      if (mounted.current) {
        setStatus(null)
      }
    } finally {
      if (probe && mounted.current) {
        setProbing(false)
      }
    }
  }, [])

  const refreshRounds = useCallback(async (): Promise<void> => {
    try {
      const next = await window.api.intake.rounds({ limit: ROUND_HISTORY_LIMIT })
      if (mounted.current) {
        setRounds(next.rounds)
        setRunningRound(next.running)
      }
    } catch {
      // The status call reports an unavailable hub; the history just stays as it was.
    }
  }, [])

  const refreshSources = useCallback(async (): Promise<void> => {
    setSources({ phase: 'loading' })
    try {
      const result = await window.api.intake.sources()
      if (mounted.current) {
        setSources({ phase: 'done', result })
      }
    } catch (error) {
      if (mounted.current) {
        setSources({ phase: 'error', message: describeIntakeError(error) })
      }
    }
  }, [])

  const runNow = useCallback(async (source?: IntakeRoundSource): Promise<void> => {
    setRunNowError(null)
    try {
      const started = await window.api.intake.runNow(source ? { source } : undefined)
      if (mounted.current) {
        // Why the started round's source: a press during another round joins that round instead.
        setRunningRound({
          id: started.id,
          trigger: started.trigger,
          ...(started.source ? { source: started.source } : {}),
          startedAt: started.startedAt
        })
      }
    } catch (error) {
      if (mounted.current) {
        setRunNowError(describeIntakeError(error))
      }
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    const onChanged = (event: IntakeChangedEvent): void => {
      setRunningRound(event.runningRound)
      if (event.reason === 'round-finished') {
        void refreshRounds()
        void refreshStatus()
        void refreshSources()
      } else {
        void refreshStatus()
      }
      if (event.reason !== 'round-started' && event.reason !== 'session-changed') {
        setCandidatesVersion((version) => version + 1)
      }
    }
    // Why: after a renderer crash reload the preload bridge can be missing a namespace (dev HMR skew);
    // a missing listener must not crash the Intake page.
    const unsubscribe = window.api.intake?.onChanged?.(onChanged)
    void (async () => {
      // Why this order: counts and history answer at once; the probe and sources wait on the connector.
      await Promise.all([refreshStatus(), refreshRounds()])
      await refreshStatus(true)
      await refreshSources()
    })()
    return () => {
      mounted.current = false
      unsubscribe?.()
    }
  }, [refreshRounds, refreshSources, refreshStatus])

  return {
    status,
    rounds,
    runningRound,
    sources,
    probing,
    candidatesVersion,
    runNowError,
    refreshStatus,
    refreshSources,
    runNow
  }
}
