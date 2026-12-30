import { describe, expect, it } from 'vitest'
import type { DashboardCard, DashboardSnapshot } from './dashboard-snapshot'
import {
  EMPTY_DESKTOP_PET_SNAPSHOT,
  buildDesktopPetSnapshot,
  desktopPetSnapshotSignature,
  isDesktopPetSnapshot
} from './desktop-pet-snapshot'

let seq = 0
function card(partial: Partial<DashboardCard>): DashboardCard {
  seq += 1
  return {
    paneKey: `tab${seq}:leaf`,
    ptyId: null,
    agentType: 'claude',
    bucket: 'idle',
    dotState: 'idle',
    task: `task ${seq}`,
    repoId: 'repo',
    worktreeId: 'wt-a',
    tabId: `tab${seq}`,
    leafId: 'leaf',
    repoName: 'orca',
    worktreeName: 'main',
    startedAt: 0,
    finishedAt: null,
    stateChangedAt: seq,
    unseen: false,
    ...partial
  } as DashboardCard
}

function snapshot(): DashboardSnapshot {
  const working = card({
    bucket: 'working',
    dotState: 'working',
    workId: 'w1',
    paneKey: 'p-work'
  })
  const blocked = card({
    bucket: 'attention',
    dotState: 'blocked',
    workId: 'w1',
    worktreeId: 'wt-b',
    worktreeName: 'feature'
  })
  const doneUnseen = card({ dotState: 'done', unseen: true, finishedAt: 5 })
  const doneSeen = card({ dotState: 'done', unseen: false, workId: 'w1' })
  const pm = card({
    bucket: 'working',
    dotState: 'working',
    workId: 'w1',
    folderWorkspaceId: 'f1',
    worktreeId: 'folder:f1',
    worktreeName: '문서함'
  })
  return {
    generatedAt: 42,
    cards: [working, blocked, doneUnseen, doneSeen],
    world: {
      works: [
        {
          id: 'w1',
          name: '에이크미',
          color: null,
          documentFolders: [],
          projects: []
        }
      ],
      sessionCards: [pm],
      subAgentCards: [
        card({
          bucket: 'working',
          dotState: 'working',
          parentPaneKey: 'p-work'
        }),
        card({
          bucket: 'working',
          dotState: 'working',
          parentPaneKey: 'p-work'
        }),
        card({ bucket: 'idle', dotState: 'done', parentPaneKey: 'p-work' })
      ],
      roomSends: []
    }
  }
}

describe('buildDesktopPetSnapshot', () => {
  it('counts needs-me, working, unseen done and sessions', () => {
    const pet = buildDesktopPetSnapshot(snapshot())
    expect(pet.counts).toEqual({
      attention: 1,
      working: 2,
      unseenDone: 1,
      sessions: 5
    })
    expect(pet.mood).toBe('attention')
    expect(pet.generatedAt).toBe(42)
  })

  it('groups by Work then project with session and active subagent totals', () => {
    const pet = buildDesktopPetSnapshot(snapshot())
    const working = pet.sections.working
    expect(working).toHaveLength(1)
    expect(working[0]).toMatchObject({
      workId: 'w1',
      name: '에이크미',
      sessionCount: 4,
      subagentCount: 2
    })
    const projects = Object.fromEntries(working[0].projects.map((p) => [p.key, p]))
    expect(projects['wt-a']).toMatchObject({
      name: 'orca / main',
      sessionCount: 3,
      subagentCount: 2
    })
    expect(projects['wt-a'].items[0]).toMatchObject({
      paneKey: 'p-work',
      subagents: 2
    })
    expect(projects['folder:f1']).toMatchObject({
      name: '문서함',
      sessionCount: 1
    })
    expect(pet.sections.attention[0].projects[0].key).toBe('wt-b')
  })

  it('lists only unseen done agents, ungrouped work last', () => {
    const pet = buildDesktopPetSnapshot(snapshot())
    expect(pet.sections.done).toHaveLength(1)
    expect(pet.sections.done[0]).toMatchObject({ workId: null, name: null })
  })

  it('sleeps when nothing is running and works without world extras', () => {
    const pet = buildDesktopPetSnapshot({
      generatedAt: 1,
      cards: [card({ dotState: 'done' })]
    })
    expect(pet.mood).toBe('sleeping')
    expect(pet.counts.unseenDone).toBe(0)
  })

  it('truncates long titles and caps list size', () => {
    const cards = Array.from({ length: 60 }, () =>
      card({ bucket: 'working', dotState: 'working', task: 'x'.repeat(200) })
    )
    const pet = buildDesktopPetSnapshot({ generatedAt: 1, cards })
    const items = pet.sections.working.flatMap((w) => w.projects.flatMap((p) => p.items))
    expect(items).toHaveLength(40)
    expect(items[0].title.length).toBeLessThanOrEqual(80)
    expect(pet.counts.working).toBe(60)
    expect(JSON.stringify(pet).length).toBeLessThan(20_000)
  })

  it('validates payloads and ignores generatedAt in the signature', () => {
    const pet = buildDesktopPetSnapshot(snapshot())
    expect(isDesktopPetSnapshot(pet)).toBe(true)
    expect(isDesktopPetSnapshot(EMPTY_DESKTOP_PET_SNAPSHOT)).toBe(true)
    expect(isDesktopPetSnapshot({ mood: 'x' })).toBe(false)
    expect(desktopPetSnapshotSignature({ ...pet, generatedAt: 99 })).toBe(
      desktopPetSnapshotSignature(pet)
    )
  })
})
