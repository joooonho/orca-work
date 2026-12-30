import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DashboardCard,
  DashboardSnapshot,
  DashboardWorldExtras
} from '../../../../shared/dashboard-snapshot'
import { EMPTY_DASHBOARD_SNAPSHOT } from '../../../../shared/dashboard-snapshot'
import type { WorldLayout } from '../../../../shared/agent-world-model'
import { AgentWorldDemo } from './agent-world-demo'
import { stressRoster } from './agent-world-demo-stress'
import { newRoomPosts } from './world-room-posts'
import { worldNow } from './world-simulation'
import type { WorldEvent } from './useWorldEvents'
import { planWorldEvents } from './orchestration-world-events'
import { applyDemoCommand } from './agent-world-demo-commands'
import type { WorldCommandRequest } from './world-commands'

/** Data sources feeding the world: the dashboard snapshot, demo mode, and Work-room sends. */

export type WorldData = { cards: DashboardCard[]; world?: DashboardWorldExtras }
const EMPTY_WORLD_DATA: WorldData = { cards: [] }
const DEMO_TICK_MS = 1000

/** Plain snapshot subscription: the kanban hook's view transitions would
 *  snapshot the WebGL canvas on every column change. */
export function useWorldSnapshot(): DashboardSnapshot {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(EMPTY_DASHBOARD_SNAPSHOT)
  useEffect(() => {
    const unsubscribe = window.api.dashboard.onSnapshot(setSnapshot)
    void window.api.dashboard.requestSnapshot()
    return unsubscribe
  }, [])
  return snapshot
}

/** Demo messages go through the same meeting rules as real orchestration traffic. */
function dispatchDemoEvents(
  events: readonly WorldEvent[],
  pmIds: ReadonlySet<string>,
  onEvent: (event: WorldEvent) => void
): void {
  const messages = events.filter((e) => e.kind === 'message')
  const plan = planWorldEvents(messages, pmIds)
  for (const meeting of plan.meetings) {
    onEvent({ kind: 'meeting', ...meeting })
  }
  for (const event of events) {
    if (event.kind !== 'message') {
      onEvent(event)
    }
  }
  for (const c of plan.conversations) {
    onEvent({ kind: 'message', ...c })
  }
}

/** Drives the fake office while demo mode is active; its events go through the world bus. */
export function useDemoWorld(
  active: boolean,
  stress: boolean,
  onEvent: (event: WorldEvent) => void
): { data: WorldData; command: (request: WorldCommandRequest) => void } {
  const [data, setData] = useState<WorldData>(EMPTY_WORLD_DATA)
  const demoRef = useRef<AgentWorldDemo | null>(null)
  const command = useCallback((request: WorldCommandRequest) => {
    const demo = demoRef.current
    if (demo && applyDemoCommand(demo, request, worldNow())) {
      setData(demo.snapshot())
    }
  }, [])
  const onEventRef = useRef(onEvent)
  useEffect(() => {
    onEventRef.current = onEvent
  })
  useEffect(() => {
    if (!active) {
      return
    }
    const demo = new AgentWorldDemo(worldNow(), 7, stress ? stressRoster() : undefined)
    demoRef.current = demo
    setData(demo.snapshot())
    const timer = window.setInterval(() => {
      const { changed, events } = demo.tick(worldNow())
      if (changed) {
        setData(demo.snapshot())
      }
      dispatchDemoEvents(events, demo.pmIds(), onEventRef.current)
    }, DEMO_TICK_MS)
    return () => {
      window.clearInterval(timer)
      demoRef.current = null
    }
  }, [active, stress])
  return { data, command }
}

export function pmIdsOf(layout: WorldLayout): Map<string, string> {
  const byWork = new Map<string, string>()
  for (const resident of layout.residents) {
    if (resident.role === 'pm' && resident.card.workId) {
      byWork.set(resident.card.workId, resident.paneKey)
    }
  }
  return byWork
}

/** Real Work activity: PM messenger posts from the snapshot's recent work-room sends. */
export function useRoomPosts(
  enabled: boolean,
  world: DashboardWorldExtras | undefined,
  pmByWork: ReadonlyMap<string, string>,
  onEvent: (event: WorldEvent) => void
): void {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!enabled || !world) {
      return
    }
    if (!seen.current) {
      // Why: baseline on first sight so opening the world doesn't replay old sends.
      seen.current = new Set(world.roomSends.map((send) => send.id))
      return
    }
    for (const post of newRoomPosts(world.roomSends, seen.current)) {
      const pm = pmByWork.get(post.workId)
      if (pm) {
        onEvent({ kind: 'room-post', id: pm, text: post.text, workId: post.workId })
      }
    }
  }, [enabled, world, pmByWork, onEvent])
}
