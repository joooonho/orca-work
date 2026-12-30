import { describe, expect, it } from 'vitest'

import { WORK_STRIP_ITEM } from '../../../shared/task-providers'
import { resolveInitialStripItem } from './task-page-initial-source'

describe('resolveInitialStripItem', () => {
  it('opens on Work when Work sits leftmost, so no provider list mounts first', () => {
    expect(
      resolveInitialStripItem({
        requestedTaskSource: null,
        savedStripOrder: [WORK_STRIP_ITEM, 'jira', 'github'],
        visibleTaskProviders: ['github', 'jira']
      })
    ).toBe(WORK_STRIP_ITEM)
  })

  it('opens on the leftmost provider even when another provider is the saved default', () => {
    expect(
      resolveInitialStripItem({
        requestedTaskSource: null,
        savedStripOrder: ['github', WORK_STRIP_ITEM, 'jira'],
        visibleTaskProviders: ['github', 'jira']
      })
    ).toBe('github')
  })

  it('skips a leftmost provider hidden by settings', () => {
    expect(
      resolveInitialStripItem({
        requestedTaskSource: null,
        savedStripOrder: ['gitlab', 'jira', WORK_STRIP_ITEM],
        visibleTaskProviders: ['jira']
      })
    ).toBe('jira')
  })

  it('defers to an explicitly requested source instead of the leftmost item', () => {
    expect(
      resolveInitialStripItem({
        requestedTaskSource: 'jira',
        savedStripOrder: [WORK_STRIP_ITEM, 'github'],
        visibleTaskProviders: ['github', 'jira']
      })
    ).toBeNull()
  })

  it('falls back to Work when no provider is visible', () => {
    expect(
      resolveInitialStripItem({
        requestedTaskSource: null,
        savedStripOrder: ['github'],
        visibleTaskProviders: []
      })
    ).toBe(WORK_STRIP_ITEM)
  })
})
