import { DEMO_PROJECTS, DEMO_WORKS } from './agent-world-demo-roster'
import type { AgentWorldDemo } from './agent-world-demo'
import type { WorldCommandRequest } from './world-commands'

/** Canned reply so the demo agent visibly takes the order. */
const DEMO_ACK = '네, 바로 진행할게요.'
const DEMO_INTERRUPTED = '⏹ 중단했어요. 다음 지시를 기다릴게요.'

/**
 * Plays an Agent World command against the demo office only: the instructed
 * agent starts working on it, an interrupt stops it, and a new session gets a
 * fresh desk. Returns whether the demo changed (so the caller re-snapshots).
 */
export function applyDemoCommand(
  demo: AgentWorldDemo,
  request: WorldCommandRequest,
  now: number
): boolean {
  const nowMs = now * 1000
  switch (request.kind) {
    case 'send-instruction':
      return demo.patchCard(request.paneKey, {
        dotState: 'working',
        bucket: 'working',
        task: request.text,
        lastUserMessage: request.text,
        lastAgentMessage: DEMO_ACK,
        stateChangedAt: nowMs
      })
    case 'interrupt':
      return demo.patchCard(request.paneKey, {
        dotState: 'idle',
        bucket: 'idle',
        toolName: undefined,
        lastAgentMessage: DEMO_INTERRUPTED,
        stateChangedAt: nowMs
      })
    case 'start-session': {
      const project = DEMO_PROJECTS.find((p) => p.id === request.worktreeId)
      if (!project) {
        return false
      }
      const workId =
        DEMO_WORKS.find((w) => w.projects.some((p) => p.worktreeId === project.id))?.id ?? null
      const count = demo.agentsAt(project.id).length
      demo.addAgent(
        {
          id: `demo-new:${project.id}:${count}:${Math.round(nowMs)}`,
          name: `New ${count + 1}`,
          agentType: 'claude',
          role: 'project',
          workId,
          placeId: project.id,
          task: 'New session'
        },
        now
      )
      return true
    }
  }
}
