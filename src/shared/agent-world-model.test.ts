import { describe, expect, it } from 'vitest'
import {
  buildWorldLayout,
  COMMON_FLOOR_LABEL,
  MAX_WORLD_FLOORS,
  residentDisplayName
} from './agent-world-model'
import { PM_STAFF_POD, PODS_PER_FLOOR, pmDesk } from './agent-world-office-layout'
import { worldTestCard as card } from './agent-world-test-cards'
import type { DashboardWork } from './dashboard-snapshot'

const WORK: DashboardWork = {
  id: 'work-1',
  name: 'Launch',
  color: '#3d8bfd',
  documentFolders: [
    { id: 'folder-main', name: 'Launch docs' },
    { id: 'folder-extra', name: 'Notes' }
  ],
  projects: [
    { worktreeId: 'wt-b', repoId: 'r1', repoName: 'app', worktreeName: 'b' },
    { worktreeId: 'wt-a', repoId: 'r1', repoName: 'app', worktreeName: 'a' },
    { worktreeId: 'wt-empty', repoId: 'r2', repoName: 'zz', worktreeName: 'main' }
  ]
}

function session(paneKey: string, folder: string, startedAt: number) {
  return card({
    paneKey,
    workId: WORK.id,
    folderWorkspaceId: folder,
    worktreeId: `folder:${folder}`,
    startedAt
  })
}

describe('buildWorldLayout', () => {
  it('puts agents outside any Work on a common floor, pods per worktree', () => {
    const layout = buildWorldLayout({
      cards: [
        card({ paneKey: 'p3', repoName: 'zeta', worktreeId: 'w3', worktreeName: 'b' }),
        card({ paneKey: 'p1', repoName: 'alpha', worktreeId: 'w1', worktreeName: 'x' }),
        card({ paneKey: 'p2', repoName: 'alpha', worktreeId: 'w2', worktreeName: 'a' })
      ]
    })
    expect(layout.floors.map((f) => [f.kind, f.label])).toEqual([['common', COMMON_FLOOR_LABEL]])
    expect(layout.floors[0].pods.map((p) => p.label)).toEqual([
      'alpha · a',
      'alpha · x',
      'zeta · b'
    ])
    expect(layout.residents.every((r) => r.role === 'project')).toBe(true)
  })

  it('lays a Work out as a floor: PM office, PM staff pod, one pod per project', () => {
    const layout = buildWorldLayout({
      cards: [
        card({ paneKey: 'a1', worktreeId: 'wt-a', workId: WORK.id }),
        card({ paneKey: 'b1', worktreeId: 'wt-b', workId: WORK.id }),
        card({ paneKey: 'loner', worktreeId: 'wt-x' })
      ],
      world: {
        works: [WORK],
        sessionCards: [
          session('staff-late', 'folder-main', 300),
          session('pm', 'folder-main', 100),
          session('staff-other', 'folder-extra', 50)
        ],
        subAgentCards: [],
        roomSends: []
      }
    })
    expect(layout.floors.map((f) => f.kind)).toEqual(['common', 'work'])
    const work = layout.floors[1]
    expect(work).toMatchObject({ label: 'Launch', hasPmOffice: true, color: '#3d8bfd' })
    expect(work.pods.map((p) => [p.podIndex, p.kind, p.label])).toEqual([
      [PM_STAFF_POD, 'pm-staff', ''],
      [1, 'project', 'app · a'],
      [2, 'project', 'app · b'],
      [3, 'project', 'zz · main']
    ])
    const byKey = Object.fromEntries(layout.residents.map((r) => [r.paneKey, r]))
    // The earliest session in the primary folder is the PM, even if another folder started first.
    expect(byKey.pm).toMatchObject({ role: 'pm', floor: 1, desk: pmDesk() })
    expect(byKey['staff-late']).toMatchObject({ role: 'pm-staff', podIndex: PM_STAFF_POD })
    expect(byKey['staff-other']).toMatchObject({ role: 'pm-staff', podIndex: PM_STAFF_POD })
    expect(byKey.a1).toMatchObject({ floor: 1, podIndex: 1, role: 'project' })
    expect(byKey.loner).toMatchObject({ floor: 0 })
  })

  it('places sub-agents around their parent pod, including grandchildren and PM children', () => {
    const layout = buildWorldLayout({
      cards: [
        card({ paneKey: 'a1', worktreeId: 'wt-a', workId: WORK.id }),
        card({ paneKey: 'child', worktreeId: 'wt-a', workId: WORK.id, parentPaneKey: 'a1' })
      ],
      world: {
        works: [WORK],
        sessionCards: [session('pm', 'folder-main', 1)],
        subAgentCards: [
          card({ paneKey: 'grandchild', parentPaneKey: 'child' }),
          card({ paneKey: 'pm-task', parentPaneKey: 'pm' }),
          card({ paneKey: 'orphan', parentPaneKey: 'missing' })
        ],
        roomSends: []
      }
    })
    const byKey = Object.fromEntries(layout.residents.map((r) => [r.paneKey, r]))
    // A child with its own pane sits at its worktree's desk; pane-less Task subagents stand.
    expect(byKey.child).toMatchObject({ role: 'project', podIndex: 1 })
    // Subs sit at a free desk in their parent's pod, next to the parent when possible.
    expect(byKey.child).toMatchObject({ podIndex: 1, seatIndex: 1 })
    expect(byKey.grandchild).toMatchObject({ role: 'sub', seated: true, podIndex: 1, seatIndex: 3 })
    expect(byKey['pm-task']).toMatchObject({ role: 'sub', seated: true, podIndex: PM_STAFF_POD })
    expect(layout.juniorTables).toHaveLength(0)
    // A sub-agent whose parent is unknown is just a regular agent.
    expect(byKey.orphan).toBeUndefined()
  })

  it('seats a PM-dispatched agent in its own worktree at that project pod, not as a sub', () => {
    const layout = buildWorldLayout({
      cards: [
        card({ paneKey: 'wt-agent', worktreeId: 'wt-b', workId: WORK.id, parentPaneKey: 'pm' }),
        card({ paneKey: 'a1', worktreeId: 'wt-a', workId: WORK.id }),
        card({ paneKey: 'cross', worktreeId: 'wt-b', workId: WORK.id, parentPaneKey: 'a1' })
      ],
      world: {
        works: [WORK],
        sessionCards: [
          session('pm', 'folder-main', 1),
          { ...session('pm-pane-child', 'folder-main', 2), parentPaneKey: 'pm' }
        ],
        subAgentCards: [],
        roomSends: []
      }
    })
    const byKey = Object.fromEntries(layout.residents.map((r) => [r.paneKey, r]))
    // app · b is pod 2; both worktree sessions sit there as project desk residents.
    expect(byKey['wt-agent']).toMatchObject({ role: 'project', podIndex: 2 })
    expect(byKey.cross).toMatchObject({ role: 'project', podIndex: 2 })
    // A PM-spawned session with its own pane in the PM's 문서함 sits in a staff seat.
    expect(byKey['pm-pane-child']).toMatchObject({ role: 'pm-staff', podIndex: PM_STAFF_POD })
  })

  it('grows a full pod into a free neighbour slot, then stands the rest by the pod', () => {
    const members = ['a', 'b', 'c', 'd'].map((k) =>
      card({ paneKey: k, worktreeId: 'wt-a', workId: WORK.id })
    )
    const subs = Array.from({ length: 6 }, (_, i) =>
      card({ paneKey: `sub${i}`, parentPaneKey: 'a' })
    )
    const layout = buildWorldLayout({
      cards: members,
      world: { works: [WORK], sessionCards: [], subAgentCards: subs, roomSends: [] }
    })
    const work = layout.floors.find((f) => f.kind === 'work')!
    const byKey = Object.fromEntries(layout.residents.map((r) => [r.paneKey, r]))
    // pods: 0 staff, 1 app·a (full), 2 app·b, 3 zz·main → app·a grows into free pod 4 (across).
    const grown = work.pods.find((p) => p.extends === 1)
    expect(grown).toMatchObject({ podIndex: 5, label: '', worktreeId: 'wt-a' })
    const seated = subs.filter((c) => byKey[c.paneKey].seated)
    expect(seated).toHaveLength(4)
    expect(seated.every((c) => byKey[c.paneKey].podIndex === 5)).toBe(true)
    const standing = subs.filter((c) => !byKey[c.paneKey].seated)
    expect(standing.map((c) => byKey[c.paneKey].podIndex)).toEqual([1, 1])
    expect(layout.juniorTables).toHaveLength(2)
  })

  it('seats PM staff past the four chairs in a grown staff pod', () => {
    const staff = Array.from({ length: 7 }, (_, i) => session(`s${i}`, 'folder-main', i + 1))
    const layout = buildWorldLayout({
      cards: [],
      world: {
        works: [{ ...WORK, projects: [] }],
        sessionCards: [session('pm', 'folder-main', 0), ...staff],
        subAgentCards: [card({ paneKey: 'pm-task', parentPaneKey: 'pm' })],
        roomSends: []
      }
    })
    const byKey = Object.fromEntries(layout.residents.map((r) => [r.paneKey, r]))
    expect(staff.map((c) => byKey[c.paneKey].role)).toEqual(Array(7).fill('pm-staff'))
    expect(['s4', 's5', 's6'].map((k) => byKey[k].podIndex)).toEqual([1, 1, 1])
    expect(byKey['pm-task']).toMatchObject({ role: 'sub', seated: true, podIndex: 1 })
    expect(layout.juniorTables).toHaveLength(0)
  })

  it('spills a crowded worktree into another pod and keeps seat order stable', () => {
    const cards = ['e', 'a', 'c', 'b', 'd'].map((k) => card({ paneKey: k }))
    const layout = buildWorldLayout({ cards })
    const seats = layout.residents.map((r) => `${r.paneKey}:${r.podIndex}:${r.seatIndex}`)
    expect(seats).toEqual(['a:0:0', 'b:0:1', 'c:0:2', 'd:0:3', 'e:1:0'])
  })

  it('spills pods onto a continuation floor and caps the building height', () => {
    const many = Array.from({ length: PODS_PER_FLOOR + 1 }, (_, i) =>
      card({ paneKey: `p${i}`, worktreeId: `w${String(i).padStart(2, '0')}` })
    )
    expect(buildWorldLayout({ cards: many }).floors.map((f) => f.label)).toEqual([
      COMMON_FLOOR_LABEL,
      `${COMMON_FLOOR_LABEL} (2)`
    ])
    const works = Array.from({ length: MAX_WORLD_FLOORS + 2 }, (_, i) => ({
      ...WORK,
      id: `w${i}`,
      name: `Work ${i}`
    }))
    const layout = buildWorldLayout({
      cards: [],
      world: { works, sessionCards: [], subAgentCards: [], roomSends: [] }
    })
    expect(layout.floors).toHaveLength(MAX_WORLD_FLOORS)
  })

  it('prefers the orchestration display name for name tags', () => {
    expect(residentDisplayName(card({ paneKey: 'x', displayName: 'Mina' }))).toBe('Mina')
    expect(residentDisplayName(card({ paneKey: 'x', worktreeName: 'main' }))).toBe('claude · main')
  })

  describe('LNB-driven Work floors', () => {
    const bare = (id: string, name: string, inLnb?: boolean): DashboardWork => ({
      id,
      name,
      color: null,
      documentFolders: [],
      projects: [],
      ...(inLnb === undefined ? {} : { inLnb })
    })
    const extras = (works: DashboardWork[], sessionCards = [] as ReturnType<typeof card>[]) => ({
      works,
      sessionCards,
      subAgentCards: [],
      roomSends: []
    })

    it('keeps the LNB order instead of sorting by name', () => {
      const layout = buildWorldLayout({
        cards: [],
        world: extras([bare('b', 'Zeta'), bare('a', 'Alpha'), bare('c', '비서')])
      })
      expect(layout.floors.map((f) => f.label)).toEqual(['Zeta', 'Alpha', '비서'])
    })

    it('skips Works the LNB hides but keeps their agents off the common floor', () => {
      const layout = buildWorldLayout({
        cards: [card({ paneKey: 'x', workId: 'done', worktreeId: 'wt-x' })],
        world: extras([bare('done', 'Finished', false), bare('live', 'Live', true)])
      })
      expect(layout.floors.map((f) => f.label)).toEqual(['Live'])
      expect(layout.hiddenWorks).toEqual([])
    })

    it('lists Works past the floor cap under hiddenWorks with their active state', () => {
      const works = Array.from({ length: MAX_WORLD_FLOORS + 2 }, (_, i) => bare(`w${i}`, `W${i}`))
      const busy = card({
        paneKey: 'pm-last',
        workId: `w${MAX_WORLD_FLOORS + 1}`,
        folderWorkspaceId: 'f',
        worktreeId: 'folder:f',
        dotState: 'waiting'
      })
      const layout = buildWorldLayout({ cards: [], world: extras(works, [busy]) })
      expect(layout.floors).toHaveLength(MAX_WORLD_FLOORS)
      expect(layout.hiddenWorks.map((w) => [w.name, w.active])).toEqual([
        [`W${MAX_WORLD_FLOORS}`, false],
        [`W${MAX_WORLD_FLOORS + 1}`, true]
      ])
    })

    it('marks floors with working/waiting/blocked agents as active (lit), others dark', () => {
      const pm = (paneKey: string, workId: string, dotState: 'working' | 'done' | 'blocked') =>
        card({
          paneKey,
          workId,
          folderWorkspaceId: `f-${workId}`,
          worktreeId: `folder:f-${workId}`,
          dotState
        })
      const layout = buildWorldLayout({
        cards: [],
        world: extras(
          [bare('a', 'A'), bare('b', 'B'), bare('c', 'C')],
          [pm('pa', 'a', 'working'), pm('pb', 'b', 'done'), pm('pc', 'c', 'blocked')]
        )
      })
      expect(layout.floors.map((f) => [f.label, f.active])).toEqual([
        ['A', true],
        ['B', false],
        ['C', true]
      ])
    })
  })

  it('fits a common floor plus 15 LNB Works in the 16-floor building', () => {
    const works = Array.from({ length: 15 }, (_, i) => ({
      ...WORK,
      id: `w${i}`,
      name: `Work ${i}`,
      projects: []
    }))
    const layout = buildWorldLayout({
      cards: [card({ paneKey: 'loose', worktreeId: 'wt-loose' })],
      world: { works, sessionCards: [], subAgentCards: [], roomSends: [] }
    })
    expect(MAX_WORLD_FLOORS).toBe(50)
    expect(layout.floors).toHaveLength(16)
    expect(layout.hiddenWorks).toEqual([])
  })
})
