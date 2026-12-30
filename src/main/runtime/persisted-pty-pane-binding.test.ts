import { describe, expect, it } from 'vitest'
import type { WorkspaceSessionState } from '../../shared/types'
import { findPersistedPtyPaneBinding } from './persisted-pty-pane-binding'

const LEAF_A = '11111111-1111-4111-8111-111111111111'
const LEAF_B = '22222222-2222-4222-8222-222222222222'

function session(layouts: Record<string, Record<string, string>>): WorkspaceSessionState {
  return {
    tabsByWorktree: {
      'wt-1': Object.keys(layouts).map((id) => ({ id, ptyId: null }))
    },
    terminalLayoutsByTabId: Object.fromEntries(
      Object.entries(layouts).map(([tabId, ptyIdsByLeafId]) => [
        tabId,
        { root: null, ptyIdsByLeafId }
      ])
    )
  } as unknown as WorkspaceSessionState
}

describe('findPersistedPtyPaneBinding (53)', () => {
  it('names the pane and tab that the persisted layout binds a restored PTY to', () => {
    expect(
      findPersistedPtyPaneBinding(session({ 'tab-wx': { [LEAF_A]: 'pty-wx' } }), 'pty-wx')
    ).toEqual({
      worktreeId: 'wt-1',
      tabId: 'tab-wx',
      paneKey: `tab-wx:${LEAF_A}`,
      boundLeafCount: 1
    })
  })

  it('reports split tabs and refuses ambiguous or unknown bindings', () => {
    expect(
      findPersistedPtyPaneBinding(
        session({ 'tab-1': { [LEAF_A]: 'pty-a', [LEAF_B]: 'pty-b' } }),
        'pty-b'
      )?.boundLeafCount
    ).toBe(2)
    expect(
      findPersistedPtyPaneBinding(
        session({ 'tab-1': { [LEAF_A]: 'pty-a' }, 'tab-2': { [LEAF_B]: 'pty-a' } }),
        'pty-a'
      )
    ).toBeNull()
    expect(findPersistedPtyPaneBinding(session({}), 'pty-a')).toBeNull()
  })
})
