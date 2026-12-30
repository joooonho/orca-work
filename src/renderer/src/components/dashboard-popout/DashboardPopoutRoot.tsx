import { lazy, Suspense } from 'react'
import { AgentKanbanBoard } from './AgentKanbanBoard'
import { useDashboardSnapshot } from './useDashboardSnapshot'

// Why: three.js is heavy; only the world view should pay for loading it.
const AgentWorldView = lazy(() =>
  import('../agent-world/AgentWorldView').then((m) => ({ default: m.AgentWorldView }))
)

type DashboardPopoutRootProps = {
  /** The layout requested via popout.html?view=<name>: "kanban" (default) or
   *  "world"; unknown views fall back to kanban. */
  view: string | null
}

function KanbanPopout(): React.JSX.Element {
  const snapshot = useDashboardSnapshot()
  return <AgentKanbanBoard snapshot={snapshot} />
}

/**
 * Root of the pop-out dashboard window. Subscribes to the live snapshot relayed
 * from the main window and renders the requested layout.
 */
export function DashboardPopoutRoot({ view }: DashboardPopoutRootProps): React.JSX.Element {
  if (view === 'world') {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-neutral-950" />}>
        <AgentWorldView />
      </Suspense>
    )
  }
  return <KanbanPopout />
}
