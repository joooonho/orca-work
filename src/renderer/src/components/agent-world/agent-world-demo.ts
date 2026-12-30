import type {
  DashboardBucket,
  DashboardCard,
  DashboardCardDotState,
  DashboardWorldExtras
} from '../../../../shared/dashboard-snapshot'
import {
  DEMO_AGENTS,
  DEMO_PROJECTS,
  DEMO_WORKS,
  EXEC_TOPICS,
  MEETING_TOPICS,
  CROSS_WORK_SYNCS,
  PEER_CHATTER,
  PM_ORDERS,
  PROJECT_REPORTS,
  ROOM_POSTS,
  type DemoAgent
} from './agent-world-demo-roster'
import {
  BLOCKED_LINES,
  DONE_LINES,
  TOOLS,
  WAITING_LINES,
  WORK_LINES
} from './agent-world-demo-lines'

/**
 * Simulated office for demo mode: fake Works whose agents change status, tool,
 * and messages over time, plus PM↔project conversations, PM-led meetings, and
 * messenger posts, so the world is lively without any real agents running.
 */

export type DemoEvent =
  | { kind: 'message'; from: string; to: string; text: string; reply: string; call?: boolean }
  | { kind: 'meeting'; ids: string[]; topic: string }
  | { kind: 'room-post'; id: string; text: string }

const STATE_WEIGHTS: readonly [DashboardCardDotState, number][] = [
  ['working', 58],
  ['waiting', 9],
  ['blocked', 5],
  ['done', 13],
  ['idle', 15]
]

function bucketFor(state: DashboardCardDotState): DashboardBucket {
  if (state === 'working') {
    return 'working'
  }
  return state === 'blocked' || state === 'waiting' ? 'attention' : 'idle'
}

/** Small deterministic PRNG so the demo is reproducible in tests. */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class AgentWorldDemo {
  private readonly random: () => number
  private readonly cards = new Map<string, DashboardCard>()
  private readonly nextChangeAt = new Map<string, number>()
  private nextChatAt: number
  private nextMeetingAt: number
  private nextPostAt: number
  private nextExecAt: number
  private nextCallAt: number

  private agents: readonly DemoAgent[]

  constructor(now: number, seed = 7, agents: readonly DemoAgent[] = DEMO_AGENTS) {
    this.agents = agents
    this.random = createRandom(seed)
    this.nextChatAt = now + 3
    this.nextMeetingAt = now + 12
    this.nextPostAt = now + 20
    this.nextExecAt = now + 25
    this.nextCallAt = now + 10
    this.agents.forEach((agent, i) => {
      // Mostly busy at start so the first frame looks like a working office.
      const state: DashboardCardDotState =
        i % 5 === 4 ? (['waiting', 'done', 'blocked'] as const)[i % 3] : 'working'
      this.cards.set(agent.id, this.makeCard(agent, state, now))
      this.nextChangeAt.set(agent.id, now + 5 + this.random() * 10)
    })
  }

  private pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.random() * items.length) % items.length]
  }

  private pickState(): DashboardCardDotState {
    const total = STATE_WEIGHTS.reduce((sum, [, w]) => sum + w, 0)
    let roll = this.random() * total
    for (const [state, weight] of STATE_WEIGHTS) {
      roll -= weight
      if (roll <= 0) {
        return state
      }
    }
    return 'working'
  }

  private message(state: DashboardCardDotState, tool: (typeof TOOLS)[number]): string | undefined {
    switch (state) {
      case 'working':
        return this.pick(WORK_LINES[tool])
      case 'waiting':
        return this.pick(WAITING_LINES)
      case 'blocked':
        return this.pick(BLOCKED_LINES)
      case 'done':
        return this.pick(DONE_LINES)
      case 'idle':
        return undefined
    }
  }

  private makeCard(agent: DemoAgent, state: DashboardCardDotState, now: number): DashboardCard {
    const tool = this.pick(TOOLS)
    const message = this.message(state, tool)
    const nowMs = now * 1000
    const project = DEMO_PROJECTS.find((p) => p.id === agent.placeId)
    const work = DEMO_WORKS.find((w) => w.id === agent.workId)
    const folder = work?.documentFolders.find((f) => f.id === agent.placeId)
    const location = folder
      ? {
          repoId: `folder:${folder.id}`,
          worktreeId: `folder:${folder.id}`,
          repoName: work?.name ?? '',
          worktreeName: folder.name,
          folderWorkspaceId: folder.id
        }
      : {
          repoId: `repo:${project?.repo ?? 'demo'}`,
          worktreeId: agent.placeId,
          repoName: project?.repo ?? 'demo',
          worktreeName: project?.worktree ?? agent.placeId
        }
    return {
      ...location,
      ...(agent.workId ? { workId: agent.workId } : {}),
      ...(agent.parentId ? { parentPaneKey: agent.parentId } : {}),
      paneKey: agent.id,
      ptyId: null,
      agentType: agent.agentType,
      bucket: bucketFor(state),
      dotState: state,
      task: agent.task,
      lastUserMessage: agent.task,
      lastAgentMessage: message,
      tabId: `demo-tab:${agent.id}`,
      leafId: null,
      // Why: the PM is the earliest session in its 문서함, same rule as for real Works.
      startedAt: nowMs - (agent.role === 'pm' ? 90 : 30) * 60_000,
      finishedAt: state === 'done' ? nowMs : null,
      stateChangedAt: nowMs,
      unseen: false,
      askSummary: state === 'waiting' ? message : undefined,
      toolName: state === 'working' ? tool : undefined,
      displayName: agent.name
    }
  }

  /** Same split the real snapshot uses: project cards, then Work extras. */
  snapshot(): { cards: DashboardCard[]; world: DashboardWorldExtras } {
    const cards: DashboardCard[] = []
    const sessionCards: DashboardCard[] = []
    const subAgentCards: DashboardCard[] = []
    for (const agent of this.agents) {
      const card = this.cards.get(agent.id)
      if (!card) {
        continue
      }
      if (agent.role === 'pm' || agent.role === 'pm-staff') {
        sessionCards.push(card)
      } else if (agent.role === 'sub') {
        subAgentCards.push(card)
      } else {
        cards.push(card)
      }
    }
    return { cards, world: { works: [...DEMO_WORKS], sessionCards, subAgentCards, roomSends: [] } }
  }

  private workers(workId: string | null): DemoAgent[] {
    return this.agents.filter((a) => a.workId === workId && a.role === 'project')
  }

  private conversation(): DemoEvent | null {
    const pm = this.pick(this.agents.filter((a) => a.role === 'pm'))
    const team = this.workers(pm.workId)
    if (team.length === 0) {
      return null
    }
    const member = this.pick(team)
    const roll = this.random()
    const otherPm = this.agents.find((a) => a.role === 'pm' && a.id !== pm.id)
    if (roll > 0.85 && otherPm) {
      return { kind: 'message', from: pm.id, to: otherPm.id, ...this.pick(CROSS_WORK_SYNCS) }
    }
    if (roll < 0.5) {
      return { kind: 'message', from: pm.id, to: member.id, ...this.pick(PM_ORDERS) }
    }
    if (roll < 0.75) {
      return { kind: 'message', from: member.id, to: pm.id, ...this.pick(PROJECT_REPORTS) }
    }
    const peer = team.find((a) => a.id !== member.id)
    return peer
      ? { kind: 'message', from: member.id, to: peer.id, ...this.pick(PEER_CHATTER) }
      : null
  }

  /** Demo-only command hooks (agent-world-demo-commands.ts); real sessions are never touched. */
  patchCard(id: string, patch: Partial<DashboardCard>): boolean {
    const card = this.cards.get(id)
    if (card) {
      this.cards.set(id, { ...card, ...patch })
    }
    return Boolean(card)
  }

  addAgent(agent: DemoAgent, now: number): void {
    this.agents = [...this.agents, agent]
    this.cards.set(agent.id, this.makeCard(agent, 'working', now))
    this.nextChangeAt.set(agent.id, now + 20)
  }

  agentsAt(placeId: string): readonly DemoAgent[] {
    return this.agents.filter((a) => a.placeId === placeId)
  }

  pmIds(): Set<string> {
    return new Set(this.agents.filter((a) => a.role === 'pm').map((a) => a.id))
  }

  /** One sender messaging every other PM: planWorldEvents turns it into a boardroom meeting. */
  private executiveBrief(): DemoEvent[] {
    const pms = this.agents.filter((a) => a.role === 'pm')
    const staff = this.agents.filter((a) => a.role === 'pm-staff')
    // Why: alternate a non-PM chair (doc-box session) with a PM chair when enough PMs exist.
    const sender = pms.length >= 3 && this.random() < 0.5 ? this.pick(pms) : this.pick(staff)
    const topic = this.pick(EXEC_TOPICS)
    return pms
      .filter((pm) => pm.id !== sender.id)
      .map((pm) => ({
        kind: 'message' as const,
        from: sender.id,
        to: pm.id,
        text: topic,
        reply: '👍'
      }))
  }

  /** Advance the simulation; returns whether cards changed plus new events. */
  tick(now: number): { changed: boolean; events: DemoEvent[] } {
    let changed = false
    const events: DemoEvent[] = []
    for (const agent of this.agents) {
      if (now < (this.nextChangeAt.get(agent.id) ?? 0)) {
        continue
      }
      const prev = this.cards.get(agent.id)
      const card = this.makeCard(agent, this.pickState(), now)
      // Why: re-rolling the same state isn't a change; keep its start so the idle grace isn't reset.
      this.cards.set(
        agent.id,
        prev?.dotState === card.dotState
          ? { ...card, stateChangedAt: prev.stateChangedAt, finishedAt: prev.finishedAt }
          : card
      )
      // Why: finished agents stay finished long enough to outlast the demo's 20 s grace.
      const rest = card.dotState === 'done' || card.dotState === 'idle'
      this.nextChangeAt.set(
        agent.id,
        now + (rest ? 40 + this.random() * 25 : 8 + this.random() * 14)
      )
      changed = true
    }
    if (now >= this.nextChatAt) {
      this.nextChatAt = now + 6 + this.random() * 6
      const event = this.conversation()
      if (event) {
        events.push(event)
      }
    }
    if (now >= this.nextMeetingAt) {
      this.nextMeetingAt = now + 35 + this.random() * 20
      const pm = this.pick(this.agents.filter((a) => a.role === 'pm'))
      const team = this.workers(pm.workId).map((a) => a.id)
      const topic = this.pick(MEETING_TOPICS)
      events.push({ kind: 'meeting', ids: [pm.id, ...team.slice(0, 3)], topic })
    }
    if (now >= this.nextExecAt && this.agents.some((a) => a.role === 'pm-staff')) {
      this.nextExecAt = now + 50 + this.random() * 20
      events.push(...this.executiveBrief())
    }
    if (now >= this.nextCallAt) {
      // Why: a worker reporting back by phone (like worker_done); the sim plays it as a call.
      this.nextCallAt = now + 30 + this.random() * 15
      const pm = this.pick(this.agents.filter((a) => a.role === 'pm'))
      const team = this.workers(pm.workId)
      if (team.length > 0) {
        const report = this.pick(PROJECT_REPORTS)
        events.push({ kind: 'message', from: this.pick(team).id, to: pm.id, ...report, call: true })
      }
    }
    if (now >= this.nextPostAt) {
      this.nextPostAt = now + 25 + this.random() * 15
      const pm = this.pick(this.agents.filter((a) => a.role === 'pm'))
      events.push({ kind: 'room-post', id: pm.id, text: this.pick(ROOM_POSTS) })
    }
    return { changed, events }
  }
}
