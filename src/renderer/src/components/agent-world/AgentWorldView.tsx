import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DashboardCard, DashboardCardDotState } from '../../../../shared/dashboard-snapshot'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { translate } from '@/i18n/i18n'
import { AgentTerminalDialog } from '../dashboard-popout/AgentTerminalDialog'
import { AgentWorldDetails } from './AgentWorldDetails'
import { AgentWorldHud } from './AgentWorldHud'
import { OfficeScene } from './OfficeScene'
import { useFloorKeys } from './useFloorKeys'
import { floorAttention, nextAttention, resolveFloorView, type FloorView } from './world-floor-nav'
import type { CameraFocus } from './WorldCameraRig'
import { useOrchestrationConversations } from './useOrchestrationConversations'
import { planWorldEvents, type WorldConversation } from './orchestration-world-events'
import { floorDisplayLabel } from './world-floor-label'
import { worldNow, WorldSimulation } from './world-simulation'
import { withStatuses, WorldTimeline } from './world-timeline'
import {
  pmIdsOf,
  useDemoWorld,
  useRoomPosts,
  useWorldSnapshot,
  type WorldData
} from './useWorldFeeds'
import { applyWorldEvent, useWorldEvents, useWorldReplay, type WorldEvent } from './useWorldEvents'
import { WorldTimelineBar } from './WorldTimelineBar'
import { buildFloorBoards } from './world-boards'
import { cn } from '@/lib/utils'
import { MonitorPanel } from './MonitorPanel'
import { monitorPanelVisible } from './monitor-panel-state'
import { useMonitorPanel } from './useMonitorPanel'
import { useWorldCommands } from './useWorldCommands'
import { WorldCommandMenu } from './WorldCommandMenu'
import { useRestStages } from './useRestStages'

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    // Why: release the probe context now instead of holding a second GL context until GC.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  } catch {
    return false
  }
}

function demoParam(): string | null {
  return new URLSearchParams(window.location.search).get('demo')
}

/** Replay view of the data: each card shows the status it had at the playhead. */
function replayData(
  data: WorldData,
  statuses: ReadonlyMap<string, DashboardCardDotState>
): WorldData {
  if (!data.world) {
    return { cards: withStatuses(data.cards, statuses) }
  }
  return {
    cards: withStatuses(data.cards, statuses),
    world: {
      ...data.world,
      sessionCards: withStatuses(data.world.sessionCards, statuses),
      subAgentCards: withStatuses(data.world.subAgentCards, statuses)
    }
  }
}

/**
 * Agent World: a stylized multi-floor office where every agent is a worker.
 * Repo → floor, worktree → desk pod, status → behaviour, messages → visits.
 */
export function AgentWorldView(): React.JSX.Element {
  const snapshot = useWorldSnapshot()
  const [demoForced, setDemoForced] = useState(() => demoParam() !== null)
  // Why: ?demo=stress (or the HUD toggle) fills the office with 60 agents to check frame rate.
  const [stress, setStress] = useState(() => demoParam() === 'stress')
  const [night, setNight] = useState(false)
  // Why: null = "not chosen yet", so the world opens on the labelled building exterior.
  const [chosenFloor, setChosenFloor] = useState<FloorView | null>(null)
  const [flyTo, setFlyTo] = useState<CameraFocus | null>(null)
  const setFloorView = useCallback((view: FloorView) => {
    setFlyTo(null)
    setChosenFloor(view)
  }, [])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [terminalCard, setTerminalCard] = useState<DashboardCard | null>(null)
  const sim = useMemo(() => new WorldSimulation(), [])
  const timeline = useMemo(() => new WorldTimeline(), [])
  const replayEvents = useCallback(
    (events: WorldEvent[]) => events.forEach((e) => applyWorldEvent(sim, e, worldNow())),
    [sim]
  )
  const replayer = useWorldReplay(timeline, replayEvents)
  const { replay } = replayer
  const { dispatch, version, touch } = useWorldEvents(sim, timeline, replay === null)
  // Why: GPU-less hosts (VMs, broken drivers) can't create a context; say so instead of crashing the popout.
  const [webgl] = useState(webglAvailable)

  useEffect(() => {
    document.title = translate('agentWorld.windowTitle', 'Orca Agent World')
  }, [])

  const demoActive =
    demoForced || (snapshot.cards.length === 0 && (snapshot.world?.sessionCards.length ?? 0) === 0)
  const demo = useDemoWorld(demoActive, stress, dispatch)
  const liveData: WorldData = demoActive ? demo.data : snapshot
  useEffect(() => {
    const all = [
      ...liveData.cards,
      ...(liveData.world?.sessionCards ?? []),
      ...(liveData.world?.subAgentCards ?? [])
    ]
    if (timeline.recordStatuses(all, Date.now()) > 0) {
      touch()
    }
  }, [liveData, timeline, touch])
  // Why: keyed by content so a moving playhead only rebuilds the layout when a status flips.
  const statusesKey = replay
    ? JSON.stringify([...timeline.statusesAt(replay.t)].sort(([a], [b]) => a.localeCompare(b)))
    : ''
  const data = useMemo(
    () =>
      statusesKey
        ? replayData(
            liveData,
            new Map(JSON.parse(statusesKey) as [string, DashboardCardDotState][])
          )
        : liveData,
    [liveData, statusesKey]
  )
  const layout = useMemo(() => buildWorldLayout(data), [data])
  const cards = useMemo(() => layout.residents.map((r) => r.card), [layout])
  const pmByWork = useMemo(() => pmIdsOf(layout), [layout])
  const floorView = resolveFloorView(chosenFloor, layout.floors)
  const attention = useMemo(() => floorAttention(layout.residents), [layout])
  const jumpToAttention = useCallback(
    (floor?: number) => {
      const next = nextAttention(layout.residents, selectedId, floor)
      if (!next) {
        return
      }
      // Why: a visitor may be on another floor right now; follow where they actually are.
      setChosenFloor(sim.get(next.paneKey)?.floor ?? next.floor)
      setSelectedId(next.paneKey)
      setFlyTo({ id: next.paneKey, nonce: Date.now() })
    },
    [layout.residents, selectedId, sim]
  )
  const monitor = useMonitorPanel(layout.residents)
  const monitorPhase = monitor.state.phase
  const { open: openMonitorPanel } = monitor
  // Why: clicking an agent dollies to its own desk, so show the floor that desk is on.
  const openMonitor = useCallback(
    (paneKey: string, keepFloor = false) => {
      const home = layout.residents.find((r) => r.paneKey === paneKey)
      if (!home) {
        return
      }
      setFlyTo(null)
      // Why: a click inside the scene (e.g. a visitor from another floor) must not switch
      // floors; only the floor UI and explicit "go to" actions (HUD lists) do that.
      if (!keepFloor) {
        setChosenFloor(home.floor)
      }
      setSelectedId(paneKey)
      openMonitorPanel(paneKey)
    },
    [layout.residents, openMonitorPanel]
  )
  const onSelectAgent = useCallback(
    (paneKey: string | null) => (paneKey ? openMonitor(paneKey, true) : setSelectedId(null)),
    [openMonitor]
  )
  useFloorKeys(
    floorView,
    layout.floors,
    setFloorView,
    terminalCard === null && monitorPhase === 'closed',
    jumpToAttention
  )

  const liveCards = useMemo(
    () => [
      ...liveData.cards,
      ...(liveData.world?.sessionCards ?? []),
      ...(liveData.world?.subAgentCards ?? [])
    ],
    [liveData]
  )
  // Why: declared before the sync effect so stages are in place before anyone is routed.
  const restStages = useRestStages({
    sim,
    residents: layout.residents,
    liveCards,
    demo: demoActive,
    replayAt: replay?.t ?? null,
    timeline
  })
  useEffect(() => {
    sim.sync(layout.residents, worldNow(), layout.floors.length)
  }, [layout, sim])

  const onConversations = useCallback(
    (batch: WorldConversation[]) => {
      const plan = planWorldEvents(batch, new Set(pmByWork.values()))
      for (const meeting of plan.meetings) {
        dispatch({
          kind: 'meeting',
          ids: meeting.ids,
          topic: meeting.topic,
          room: meeting.room
        })
      }
      for (const c of plan.conversations) {
        dispatch({ kind: 'message', ...c })
      }
    },
    [pmByWork, dispatch]
  )
  // Why: a room watcher notice shows the PM walking to the messenger board, like an outbound post.
  const onRoomNotices = useCallback(
    (notices: { id: string; text: string; workId?: string }[]) =>
      notices.forEach((notice) => dispatch({ kind: 'room-post', ...notice })),
    [dispatch]
  )
  useOrchestrationConversations(!demoActive, cards, onConversations, onRoomNotices)
  useRoomPosts(!demoActive, snapshot.world, pmByWork, dispatch)

  const boardTime = replay?.t ?? Number.POSITIVE_INFINITY
  // Why: the timeline mutates in place, so `version` (bumped on every record) keys the memo.
  const boards = useMemo(
    () =>
      version >= 0 ? buildFloorBoards(timeline.all(), layout.residents, boardTime) : new Map(),
    [timeline, layout, boardTime, version]
  )
  const onReveal = useCallback(
    (paneKey: string, target: 'terminal' | 'workspace') => {
      const card = layout.residents.find((r) => r.paneKey === paneKey)?.card
      if (target === 'terminal') {
        openMonitor(paneKey)
        return
      }
      setSelectedId(paneKey)
      if (!card || demoActive) {
        return
      }
      // Why: a 문서함 session's worktreeId is a folder key, so the bridge opens that doc box.
      void window.api.dashboard.revealAgent({
        repoId: card.repoId,
        worktreeId: card.worktreeId,
        tabId: card.tabId,
        leafId: card.leafId
      })
    },
    [layout, demoActive, openMonitor]
  )

  const commands = useWorldCommands(layout, sim, demoActive, demo.command)

  const selectedResident = layout.residents.find((r) => r.paneKey === selectedId) ?? null
  const floorText = (floor: number): string | null => {
    const f = layout.floors[floor]
    return f ? `${f.index + 1}F ${floorDisplayLabel(f)}` : null
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-neutral-950 select-none">
      {webgl ? (
        <div
          className={cn(
            'absolute inset-y-0 left-0 transition-[filter] duration-300',
            // Why: the open panel takes the right two thirds; the office keeps running, dimmed, beside it.
            monitorPhase === 'open' ? 'w-[34vw] brightness-75' : 'w-full'
          )}
        >
          <OfficeScene
            layout={layout}
            sim={sim}
            floorView={floorView}
            night={night}
            restStages={restStages}
            selectedId={selectedId}
            onSelect={onSelectAgent}
            onFloorView={setFloorView}
            floorStatus={attention}
            flyTo={flyTo}
            boards={boards}
            onReveal={onReveal}
            shot={monitor.shot}
            commands={commands}
          />
        </div>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-white/70">
          {translate(
            'agentWorld.noWebgl',
            'Agent World needs WebGL, which is unavailable on this machine.'
          )}
        </div>
      )}
      <AgentWorldHud
        floors={layout.floors}
        hiddenWorks={layout.hiddenWorks}
        floorView={floorView}
        onFloorView={setFloorView}
        attention={attention}
        onAttention={jumpToAttention}
        cards={cards}
        demoActive={demoActive}
        demoForced={demoForced}
        stress={stress}
        onToggleStress={() => setStress((v) => !v)}
        onToggleDemo={() => setDemoForced((v) => !v)}
        night={night}
        onToggleNight={() => setNight((v) => !v)}
      />
      {selectedResident && monitorPhase === 'closed' ? (
        <AgentWorldDetails
          resident={selectedResident}
          layout={layout}
          onSelect={setSelectedId}
          floorLabel={selectedResident ? floorText(selectedResident.floor) : null}
          demo={demoActive}
          onClose={() => setSelectedId(null)}
          onOpenTerminal={setTerminalCard}
        />
      ) : null}
      <WorldTimelineBar
        entries={timeline.all()}
        start={timeline.start}
        end={timeline.end}
        replay={replay}
        onEnter={replayer.enter}
        onSeek={replayer.seek}
        onTogglePlay={replayer.togglePlay}
        onCycleSpeed={replayer.cycleSpeed}
        onLive={replayer.goLive}
      />
      {monitor.resident && monitorPanelVisible(monitorPhase) ? (
        <MonitorPanel
          phase={monitorPhase}
          resident={monitor.resident}
          screenRect={monitor.screenRect}
          demo={demoActive}
          floorLabel={floorText(monitor.resident.floor)}
          onClose={monitor.close}
        />
      ) : null}
      {commands.menu ? (
        <WorldCommandMenu
          key={`${commands.menu.kind}:${commands.menu.x}:${commands.menu.y}`}
          commands={commands}
          layout={layout}
          demo={demoActive}
          onReveal={(paneKey) => onReveal(paneKey, 'workspace')}
          onMonitor={openMonitor}
        />
      ) : null}
      <AgentTerminalDialog
        card={terminalCard}
        onOpenChange={(open) => !open && setTerminalCard(null)}
      />
    </div>
  )
}
