import { describe, expect, it } from 'vitest'
import { WORK_STRIP_ITEM } from '../../../shared/task-providers'
import { moveTaskSourceStripItem, orderVisibleStripItems } from './task-source-strip-order'

describe('orderVisibleStripItems', () => {
  it('keeps the saved order and drops providers hidden by settings', () => {
    const result = orderVisibleStripItems(
      [WORK_STRIP_ITEM, 'jira', 'github', 'gitlab', 'linear'],
      ['github', 'jira']
    )
    expect(result).toEqual([WORK_STRIP_ITEM, 'jira', 'github'])
  })

  it('keeps Work even when no provider is visible', () => {
    expect(orderVisibleStripItems([WORK_STRIP_ITEM, 'github'], [])).toEqual([WORK_STRIP_ITEM])
  })

  it('normalizes a stale saved order before filtering', () => {
    const result = orderVisibleStripItems(['github'], ['github', 'linear'])
    expect(result[0]).toBe('github')
    expect(result).toContain('linear')
    expect(result).toContain(WORK_STRIP_ITEM)
    expect(result).not.toContain('jira')
  })
})

describe('moveTaskSourceStripItem', () => {
  const order = [WORK_STRIP_ITEM, 'github', 'gitlab', 'linear', 'jira'] as const

  it('moves an item forward into the target slot', () => {
    expect(moveTaskSourceStripItem(order, 'jira', WORK_STRIP_ITEM)).toEqual([
      'jira',
      WORK_STRIP_ITEM,
      'github',
      'gitlab',
      'linear'
    ])
  })

  it('moves an item backward into the target slot', () => {
    expect(moveTaskSourceStripItem(order, WORK_STRIP_ITEM, 'linear')).toEqual([
      'github',
      'gitlab',
      'linear',
      WORK_STRIP_ITEM,
      'jira'
    ])
  })

  it('returns the normalized order when the item is dropped on itself', () => {
    expect(moveTaskSourceStripItem(order, 'github', 'github')).toEqual([...order])
  })

  it('ignores an item that is not in the order', () => {
    expect(moveTaskSourceStripItem(order, 'bitbucket' as never, 'github')).toEqual([...order])
  })
})
