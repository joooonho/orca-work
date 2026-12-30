import { describe, expect, it } from 'vitest'
import { orderGroupsLikeLnb } from './work-lnb-order'

const g = (id: string, name: string, tabOrder: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  tabOrder,
  parentGroupId: null as string | null,
  ...extra
})

describe('orderGroupsLikeLnb', () => {
  it('shows only in-progress (or unset) groups, by drag order then name', () => {
    const out = orderGroupsLikeLnb([
      g('a', 'B', 2),
      g('b', 'A', 2),
      g('c', 'first', 1),
      g('d', 'done', 0, { status: 'completed' }),
      g('e', 'held', 0, { status: 'on-hold' }),
      g('f', 'live', 3, { status: 'in-progress' })
    ])
    expect(out.map((x) => x.id)).toEqual(['c', 'b', 'a', 'f'])
  })

  it('nests children depth-first under a visible parent, else promotes them', () => {
    const out = orderGroupsLikeLnb([
      g('p', 'Parent', 0),
      g('c2', 'Child 2', 2, { parentGroupId: 'p' }),
      g('c1', 'Child 1', 1, { parentGroupId: 'p' }),
      g('q', 'Next', 1),
      g('h', 'Hidden parent', 2, { status: 'completed' }),
      g('o', 'Orphan', 5, { parentGroupId: 'h' })
    ])
    expect(out.map((x) => x.id)).toEqual(['p', 'c1', 'c2', 'q', 'o'])
  })
})
