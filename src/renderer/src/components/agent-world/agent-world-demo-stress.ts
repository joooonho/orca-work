import {
  DEMO_AGENTS,
  DEMO_COMMON_PROJECT,
  DEMO_WORKS,
  type DemoAgent
} from './agent-world-demo-roster'

/** Total agents in the stress office (perf check for 50+ agents). */
export const STRESS_AGENT_COUNT = 60

const AGENT_TYPES = ['claude', 'codex', 'gemini', 'claude', 'opencode'] as const
const TASKS = ['테스트 보강', '리팩터링', '버그 수정', '문서 정리', '성능 측정', 'UI 다듬기']

/**
 * The demo roster padded with extra project agents spread over every demo
 * project, so Work floors fill up and spill onto extra floors like a big team.
 */
export function stressRoster(total = STRESS_AGENT_COUNT): DemoAgent[] {
  const places = [
    ...DEMO_WORKS.flatMap((work) =>
      work.projects.map((p) => ({ workId: work.id as string | null, placeId: p.worktreeId }))
    ),
    { workId: null, placeId: DEMO_COMMON_PROJECT.id }
  ]
  const extra = Array.from({ length: Math.max(0, total - DEMO_AGENTS.length) }, (_, i) => {
    const place = places[i % places.length]
    return {
      id: `stress-${i + 1}`,
      name: `Agent ${String(i + 1).padStart(2, '0')}`,
      agentType: AGENT_TYPES[i % AGENT_TYPES.length],
      role: 'project' as const,
      workId: place.workId,
      placeId: place.placeId,
      task: TASKS[i % TASKS.length]
    }
  })
  return [...DEMO_AGENTS, ...extra]
}
