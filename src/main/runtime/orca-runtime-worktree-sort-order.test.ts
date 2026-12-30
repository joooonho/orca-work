import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

function setup(sortOrders: Record<string, number | undefined>) {
  const meta: Record<string, { sortOrder?: number }> = Object.fromEntries(
    Object.entries(sortOrders).map(([id, sortOrder]) => [id, { sortOrder }])
  )
  const setWorktreeMeta = vi.fn((id: string, updates: { sortOrder: number }) => {
    meta[id] = { ...meta[id], ...updates }
    return meta[id]
  })
  const runtime = new OrcaRuntimeService({
    getRepos: () => [],
    getWorktreeMeta: (id: string) => meta[id],
    getAllWorktreeMeta: () => meta,
    setWorktreeMeta
  } as never)
  const reposChanged = vi.fn()
  runtime.onClientEvent((event) => {
    if (event.type === 'reposChanged') {
      reposChanged()
    }
  })
  const rankedIds = (): string[] =>
    Object.keys(meta).sort((a, b) => (meta[b].sortOrder ?? 0) - (meta[a].sortOrder ?? 0))
  return { runtime, setWorktreeMeta, reposChanged, rankedIds }
}

describe('persistManagedWorktreeSortOrder', () => {
  it('does not write or notify when the same order is saved again', () => {
    const { runtime, setWorktreeMeta, reposChanged } = setup({})

    expect(runtime.persistManagedWorktreeSortOrder(['a', 'b', 'c'])).toEqual({ updated: 3 })
    expect(reposChanged).toHaveBeenCalledTimes(1)
    setWorktreeMeta.mockClear()
    reposChanged.mockClear()

    expect(runtime.persistManagedWorktreeSortOrder(['a', 'b', 'c'])).toEqual({ updated: 0 })
    expect(setWorktreeMeta).not.toHaveBeenCalled()
    expect(reposChanged).not.toHaveBeenCalled()
  })

  it('writes and notifies once when the order changes', () => {
    const { runtime, reposChanged, rankedIds } = setup({ a: 300, b: 200, c: 100 })

    expect(runtime.persistManagedWorktreeSortOrder(['c', 'a', 'b'])).toEqual({ updated: 3 })

    expect(rankedIds()).toEqual(['c', 'a', 'b'])
    expect(reposChanged).toHaveBeenCalledTimes(1)
  })

  it('leaves the store alone for a partial list already in relative order', () => {
    const { runtime, reposChanged, rankedIds } = setup({ a: 300, b: 200, c: 100 })

    expect(runtime.persistManagedWorktreeSortOrder(['a', 'c'])).toEqual({ updated: 0 })

    expect(rankedIds()).toEqual(['a', 'b', 'c'])
    expect(reposChanged).not.toHaveBeenCalled()
  })

  it.each([
    ['an item has no metadata', { a: 300 }],
    ['an item has no sort order', { a: 300, b: undefined }],
    ['items share a sort order', { a: 300, b: 300 }]
  ])('records the order when %s', (_label, sortOrders) => {
    const { runtime, reposChanged, rankedIds } = setup(sortOrders)

    expect(runtime.persistManagedWorktreeSortOrder(['a', 'b'])).toEqual({ updated: 2 })
    expect(rankedIds()).toEqual(['a', 'b'])
    expect(runtime.persistManagedWorktreeSortOrder(['a', 'b'])).toEqual({ updated: 0 })
    expect(reposChanged).toHaveBeenCalledTimes(1)
  })

  it('does not notify for an empty list', () => {
    const { runtime, reposChanged } = setup({ a: 1 })

    expect(runtime.persistManagedWorktreeSortOrder([])).toEqual({ updated: 0 })
    expect(reposChanged).not.toHaveBeenCalled()
  })
})
