import { describe, expect, it } from 'vitest'
import { buildWorldLayout } from '../../../../shared/agent-world-model'
import { worldTestCard as card } from '../../../../shared/agent-world-test-cards'
import type { DashboardWorldExtras } from '../../../../shared/dashboard-snapshot'
import { buildFloorBoards } from './world-boards'
import { WorldTimeline } from './world-timeline'

const WORLD: DashboardWorldExtras = {
  works: [
    {
      id: 'work',
      name: 'Launch',
      color: null,
      documentFolders: [{ id: 'docs', name: 'Docs' }],
      projects: [{ worktreeId: 'w', repoId: 'r', repoName: 'app', worktreeName: 'main' }]
    }
  ],
  sessionCards: [
    card({
      paneKey: 'pm',
      workId: 'work',
      folderWorkspaceId: 'docs',
      task: 'Coordinate',
      startedAt: 1
    }),
    card({
      paneKey: 'notes',
      workId: 'work',
      folderWorkspaceId: 'docs',
      task: 'Release notes',
      startedAt: 2
    })
  ],
  subAgentCards: [],
  roomSends: []
}

describe('buildFloorBoards', () => {
  const layout = buildWorldLayout({
    cards: [card({ paneKey: 'dev', worktreeId: 'w', workId: 'work' })],
    world: WORLD
  })
  const floor = layout.residents.find((r) => r.paneKey === 'pm')!.floor

  it('shows the latest meeting, newest posts first, and the doc-box sessions', () => {
    const timeline = new WorldTimeline()
    timeline.record(1, { kind: 'meeting', ids: ['pm', 'dev'], topic: 'Old sync' })
    timeline.record(2, { kind: 'meeting', ids: ['pm', 'dev'], topic: 'Scope review' })
    for (let i = 0; i < 4; i++) {
      timeline.record(3 + i, { kind: 'room-post', id: 'pm', text: `post ${i}` })
    }
    const board = buildFloorBoards(timeline.all(), layout.residents, 100).get(floor)!
    expect(board.meeting).toMatchObject({ topic: 'Scope review', convener: 'pm', size: 2 })
    expect(board.posts.map((p) => p.text)).toEqual(['post 3', 'post 2', 'post 1'])
    expect(board.docSessions.map((s) => [s.title, s.pm])).toEqual([
      ['Coordinate', true],
      ['Release notes', false]
    ])
  })

  it('shows the boards as they were at a replay time', () => {
    const timeline = new WorldTimeline()
    timeline.record(1, { kind: 'meeting', ids: ['pm'], topic: 'Early' })
    timeline.record(50, { kind: 'meeting', ids: ['pm'], topic: 'Late' })
    expect(buildFloorBoards(timeline.all(), layout.residents, 10).get(floor)!.meeting?.topic).toBe(
      'Early'
    )
  })
})
