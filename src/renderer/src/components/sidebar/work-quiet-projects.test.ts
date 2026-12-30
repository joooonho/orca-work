import { describe, expect, it } from 'vitest'
import type { Worktree } from '../../../../shared/types'
import { WORK_RECENT_PROJECT_LIMIT, splitQuietWorkProjects } from './work-quiet-projects'

type Entry = { id: string; items: Worktree[] }

const makeEntry = (
  id: string,
  lastActivityAt: number,
  overrides: Partial<Worktree> = {}
): Entry => ({
  id,
  items: [{ id: `${id}::wt`, lastActivityAt, isUnread: false, ...overrides } as Worktree]
})

const split = (entries: Entry[], forced: ReadonlySet<string> = new Set()) => {
  const result = splitQuietWorkProjects(
    entries,
    (entry) => entry.items,
    (entry) => forced.has(entry.id)
  )
  return { visible: result.visible.map((e) => e.id), quiet: result.quiet.map((e) => e.id) }
}

describe('splitQuietWorkProjects', () => {
  it('keeps every project when folding would save no row', () => {
    const entries = Array.from({ length: WORK_RECENT_PROJECT_LIMIT + 1 }, (_, index) =>
      makeEntry(`p${index}`, index)
    )

    expect(split(entries).quiet).toEqual([])
  })

  it('keeps the most recently active projects in their incoming order', () => {
    const entries = [
      makeEntry('a', 10),
      makeEntry('b', 50),
      makeEntry('c', 20),
      makeEntry('d', 40),
      makeEntry('e', 30),
      makeEntry('f', 0)
    ]

    expect(split(entries)).toEqual({ visible: ['b', 'd', 'e'], quiet: ['a', 'c', 'f'] })
  })

  it('keeps unread and forced projects even when they are not recent', () => {
    const entries = [
      makeEntry('a', 10, { isUnread: true }),
      makeEntry('b', 50),
      makeEntry('c', 20),
      makeEntry('d', 40),
      makeEntry('e', 30),
      makeEntry('f', 0),
      makeEntry('g', 1)
    ]

    expect(split(entries, new Set(['f']))).toEqual({
      visible: ['a', 'b', 'd', 'e', 'f'],
      quiet: ['c', 'g']
    })
  })

  it('does not fold a lone quiet project', () => {
    const entries = [
      makeEntry('a', 10),
      makeEntry('b', 50),
      makeEntry('c', 20),
      makeEntry('d', 40),
      makeEntry('e', 30),
      makeEntry('f', 0)
    ]

    expect(split(entries, new Set(['a', 'f'])).quiet).toEqual([])
  })
})
