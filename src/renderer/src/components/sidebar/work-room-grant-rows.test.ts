import { describe, expect, it } from 'vitest'
import type { WorkRoomGrantView } from '../../../../shared/work-room-grant-views'
import { grantRows, grantableTerminals } from './work-room-grant-rows'

function grant(id: string, overrides: Partial<WorkRoomGrantView> = {}): WorkRoomGrantView {
  return {
    id,
    room: 'group-1',
    level: 'read',
    origin: 'link',
    purpose: null,
    paneKey: `tab:${id}`,
    handle: `term_${id}`,
    state: 'live',
    createdAt: 1,
    expiresAt: null,
    ...overrides
  }
}

const TERMINALS = [
  { handle: 'term_pm', title: 'PM', workspaceLabel: '문서함', agent: true },
  { handle: 'term_w', title: null, workspaceLabel: 'repo-2', agent: true },
  { handle: 'term_shell', title: 'zsh', workspaceLabel: 'repo-2', agent: false }
]

describe('grantRows', () => {
  it("lists only this room's receivers, send first, named by their terminal", () => {
    const rows = grantRows(
      [
        grant('pm'),
        grant('w', { level: 'send' }),
        grant('x', { room: 'group-2' }),
        grant('z', { handle: null, state: 'sleeping', paneKey: 'tab:z' })
      ],
      TERMINALS,
      'group-1'
    )

    expect(rows.map((row) => [row.name, row.grant.level, row.workspaceLabel])).toEqual([
      ['term_w', 'send', 'repo-2'],
      ['PM', 'read', '문서함'],
      ['tab:z', 'read', null]
    ])
  })

  it('offers only terminals that do not receive the room yet', () => {
    const rows = grantRows([grant('pm')], TERMINALS, 'group-1')

    expect(grantableTerminals(TERMINALS, rows).map((t) => t.handle)).toEqual([
      'term_w',
      'term_shell'
    ])
  })
})
