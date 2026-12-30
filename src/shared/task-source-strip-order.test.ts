import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TASK_SOURCE_STRIP_ORDER,
  isTaskSourceStripItem,
  normalizeTaskSourceStripOrder,
  WORK_STRIP_ITEM
} from './task-providers'

describe('isTaskSourceStripItem', () => {
  it('accepts every provider and the Work entry', () => {
    expect(isTaskSourceStripItem('github')).toBe(true)
    expect(isTaskSourceStripItem('jira')).toBe(true)
    expect(isTaskSourceStripItem(WORK_STRIP_ITEM)).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isTaskSourceStripItem('bitbucket')).toBe(false)
    expect(isTaskSourceStripItem(null)).toBe(false)
    expect(isTaskSourceStripItem(0)).toBe(false)
  })
})

describe('normalizeTaskSourceStripOrder', () => {
  it('keeps a saved order that already covers the catalog', () => {
    const saved = [WORK_STRIP_ITEM, 'jira', 'github', 'gitlab', 'linear']
    expect(normalizeTaskSourceStripOrder(saved)).toEqual(saved)
  })

  it('appends items added to the catalog after the order was saved', () => {
    const result = normalizeTaskSourceStripOrder([WORK_STRIP_ITEM, 'github'])
    expect(result.slice(0, 2)).toEqual([WORK_STRIP_ITEM, 'github'])
    expect(new Set(result)).toEqual(new Set(DEFAULT_TASK_SOURCE_STRIP_ORDER))
  })

  it('drops duplicates and unknown entries, keeping the first occurrence', () => {
    const result = normalizeTaskSourceStripOrder([
      'jira',
      'bitbucket',
      'jira',
      WORK_STRIP_ITEM,
      null
    ])
    expect(result[0]).toBe('jira')
    expect(result[1]).toBe(WORK_STRIP_ITEM)
    expect(result.filter((item) => item === 'jira')).toHaveLength(1)
    expect(result).not.toContain('bitbucket')
  })

  it('falls back to the default order for a non-array value', () => {
    expect(normalizeTaskSourceStripOrder(undefined)).toEqual([...DEFAULT_TASK_SOURCE_STRIP_ORDER])
    expect(normalizeTaskSourceStripOrder('github')).toEqual([...DEFAULT_TASK_SOURCE_STRIP_ORDER])
  })

  it('always yields every catalog item exactly once', () => {
    const result = normalizeTaskSourceStripOrder(['linear'])
    expect(result).toHaveLength(DEFAULT_TASK_SOURCE_STRIP_ORDER.length)
    expect(new Set(result).size).toBe(result.length)
  })
})
