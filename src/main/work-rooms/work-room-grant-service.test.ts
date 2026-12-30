import { describe, expect, it } from 'vitest'
import { createGrantHarness, paneKeyOf } from './work-room-grant-test-doubles'
import { linkedRoom, workWithRooms } from './work-room-test-doubles'

const ROOM = 'group-88123'

function harness(options: { closedGraceMs?: number } = {}) {
  let now = 1_000_000
  const groups = [workWithRooms('w1', [linkedRoom(ROOM, 'room:88123')])]
  const h = createGrantHarness(groups, { now: () => now, ...options })
  h.probe.start(paneKeyOf(1), 'term_pm', { sessionId: 'sess-pm' })
  h.probe.start(paneKeyOf(2), 'term_worker', { sessionId: 'sess-worker' })
  return { ...h, advance: (ms: number) => (now += ms), now: () => now }
}

describe('WorkRoomGrantService.grant', () => {
  it('grants the calling terminal itself when --terminal is left out', () => {
    const { service, grants } = harness()

    const result = service.grant({
      groupId: 'w1',
      room: ROOM,
      level: 'send',
      callerPaneKey: paneKeyOf(2),
      purpose: '  견적 일정 협의  '
    })

    expect(result).toMatchObject({
      ok: true,
      room: ROOM,
      previousLevel: null,
      grant: {
        level: 'send',
        origin: 'grant',
        purpose: '견적 일정 협의',
        handle: 'term_worker',
        state: 'live'
      }
    })
    expect(grants()[0].receiver).toEqual({
      paneKey: paneKeyOf(2),
      handle: 'term_worker',
      agentSessionId: 'sess-worker',
      worktreeId: 'folder:f1'
    })
  })

  it('grants another terminal named by --terminal', () => {
    const { service } = harness()

    const result = service.grant({
      groupId: 'w1',
      room: ROOM,
      level: 'read',
      terminal: 'term_worker',
      callerPaneKey: paneKeyOf(1)
    })

    expect(result).toMatchObject({ ok: true, grant: { paneKey: paneKeyOf(2) } })
  })

  it('refuses without a running terminal to grant', () => {
    const { service } = harness()

    expect(service.grant({ groupId: 'w1', room: ROOM, level: 'read' })).toMatchObject({
      ok: false,
      errorKind: 'no-caller-terminal'
    })
    expect(
      service.grant({ groupId: 'w1', room: ROOM, level: 'read', terminal: 'term_nope' })
    ).toMatchObject({ ok: false, errorKind: 'terminal-not-found' })
  })

  it('refuses a room the Work does not link and an --until in the past', () => {
    const { service, now } = harness()
    const caller = { callerPaneKey: paneKeyOf(1), level: 'read' as const, groupId: 'w1' }

    expect(service.grant({ ...caller, room: 'direct-1' })).toMatchObject({
      ok: false,
      reason: 'room-not-linked'
    })
    expect(service.grant({ ...caller, room: ROOM, until: now() - 1 })).toMatchObject({
      ok: false,
      errorKind: 'until-in-past'
    })
  })

  it('reports the level the agent had before', () => {
    const { service } = harness()
    const base = { groupId: 'w1', room: ROOM, callerPaneKey: paneKeyOf(1) }
    service.grant({ ...base, level: 'read' })

    expect(service.grant({ ...base, level: 'send' })).toMatchObject({
      ok: true,
      previousLevel: 'read',
      grant: { level: 'send' }
    })
  })
})

describe('WorkRoomGrantService.revoke and list', () => {
  it("revokes the caller's own grant and leaves others", () => {
    const { service, grants } = harness()
    service.grant({ groupId: 'w1', room: ROOM, level: 'send', callerPaneKey: paneKeyOf(1) })
    service.grant({ groupId: 'w1', room: ROOM, level: 'read', callerPaneKey: paneKeyOf(2) })

    const result = service.revoke({ groupId: 'w1', room: ROOM, callerPaneKey: paneKeyOf(1) })

    expect(result).toMatchObject({ ok: true, revoked: [{ paneKey: paneKeyOf(1) }] })
    expect(grants().map((grant) => grant.receiver.paneKey)).toEqual([paneKeyOf(2)])
  })

  it('revokes by id for the screen, even when the agent sleeps', () => {
    const { service, probe, grants } = harness()
    const granted = service.grant({
      groupId: 'w1',
      room: ROOM,
      level: 'read',
      callerPaneKey: paneKeyOf(2)
    })
    probe.sleep(paneKeyOf(2), 'sess-worker')

    const result = service.revoke({
      groupId: 'w1',
      room: ROOM,
      grantId: granted.ok ? granted.grant.id : ''
    })

    expect(result).toMatchObject({ ok: true, revoked: [{ state: 'sleeping', handle: null }] })
    expect(grants()).toEqual([])
  })

  it('lists every grant of the Work with where its agent is now', () => {
    const { service, probe } = harness()
    service.grant({ groupId: 'w1', room: ROOM, level: 'send', callerPaneKey: paneKeyOf(1) })
    service.grant({ groupId: 'w1', room: ROOM, level: 'read', callerPaneKey: paneKeyOf(2) })
    probe.sleep(paneKeyOf(2), 'sess-worker')

    const result = service.list({ groupId: 'w1' })

    expect(result).toMatchObject({
      ok: true,
      grants: [
        { level: 'send', state: 'live', handle: 'term_pm' },
        { level: 'read', state: 'sleeping', handle: null }
      ]
    })
  })
})

describe('WorkRoomGrantService.sendGrantFor', () => {
  it('finds a send grant of the caller only, and none once it expired', () => {
    const { service, advance } = harness()
    const base = { groupId: 'w1', room: ROOM }
    service.grant({ ...base, level: 'send', callerPaneKey: paneKeyOf(1), until: 1_060_000 })
    service.grant({ ...base, level: 'read', callerPaneKey: paneKeyOf(2) })
    const ask = (paneKey?: string) =>
      service.sendGrantFor({ ...base, connectorId: 'portal-connector', callerPaneKey: paneKey })

    expect(ask(paneKeyOf(1))?.level).toBe('send')
    expect(ask(paneKeyOf(2))).toBeNull()
    expect(ask(undefined)).toBeNull()
    advance(60_000)
    expect(ask(paneKeyOf(1))).toBeNull()
  })
})

describe('WorkRoomGrantService expiry', () => {
  it('ends a grant once --until passes', () => {
    const { service, grants, advance } = harness()
    service.grant({
      groupId: 'w1',
      room: ROOM,
      level: 'read',
      callerPaneKey: paneKeyOf(1),
      until: 1_000_500
    })

    service.sweep()
    expect(grants()).toHaveLength(1)
    advance(500)
    service.sweep()
    expect(grants()).toEqual([])
  })

  it('ends a closed terminal only after it stayed closed for the grace', () => {
    const { service, probe, grants, advance } = harness({ closedGraceMs: 60_000 })
    service.grant({ groupId: 'w1', room: ROOM, level: 'read', callerPaneKey: paneKeyOf(2) })
    probe.close(paneKeyOf(2))

    service.sweep()
    advance(59_000)
    service.sweep()
    expect(grants()).toHaveLength(1)
    advance(1_000)
    service.sweep()
    expect(grants()).toEqual([])
  })

  it('keeps a grant whose PTY is down while its pane is still saved (a restart)', () => {
    const { service, probe, grants, advance } = harness({ closedGraceMs: 0 })
    service.grant({ groupId: 'w1', room: ROOM, level: 'read', callerPaneKey: paneKeyOf(2) })
    probe.stop(paneKeyOf(2))

    advance(10 * 60_000)
    service.sweep()

    expect(grants()).toHaveLength(1)
    expect(service.list({ groupId: 'w1' })).toMatchObject({ grants: [{ state: 'absent' }] })
  })

  it('never treats a hibernated agent as closed, even once its tab is gone', () => {
    const { service, probe, grants, advance } = harness({ closedGraceMs: 0 })
    service.grant({ groupId: 'w1', room: ROOM, level: 'send', callerPaneKey: paneKeyOf(2) })
    probe.sleep(paneKeyOf(2), 'sess-worker')
    probe.close(paneKeyOf(2))

    advance(60 * 60_000)
    service.sweep()

    expect(grants()).toHaveLength(1)
  })

  it('moves the grant to the pane a wake reopened the same agent session in', () => {
    const { service, probe, grants } = harness()
    service.grant({ groupId: 'w1', room: ROOM, level: 'send', callerPaneKey: paneKeyOf(2) })
    probe.sleep(paneKeyOf(2), 'sess-worker')
    probe.close(paneKeyOf(2))
    probe.start(paneKeyOf(7), 'term_woken', { sessionId: 'sess-worker' })

    service.sweep()

    expect(grants()[0].receiver).toMatchObject({ paneKey: paneKeyOf(7), handle: 'term_woken' })
    expect(
      service.sendGrantFor({
        groupId: 'w1',
        connectorId: 'portal-connector',
        room: ROOM,
        callerPaneKey: paneKeyOf(7)
      })
    ).not.toBeNull()
  })

  it('reaches the new handle when a hibernation wake keeps the pane, without rewriting the grant', () => {
    const { service, probe, grants } = harness()
    service.grant({ groupId: 'w1', room: ROOM, level: 'read', callerPaneKey: paneKeyOf(2) })
    const before = grants()
    probe.sleep(paneKeyOf(2), 'sess-worker')
    probe.start(paneKeyOf(2), 'term_after_wake', { sessionId: 'sess-worker' })

    service.sweep()

    // Why: the harness swaps the array on every write, so the same array means no write.
    expect(grants()).toBe(before)
    expect(grants()[0].receiver.paneKey).toBe(paneKeyOf(2))
    expect(service.list({ groupId: 'w1' })).toMatchObject({
      grants: [{ state: 'live', handle: 'term_after_wake' }]
    })
  })

  it("ends every grant of the pane that reported worker_done, and only that pane's", () => {
    const { service, grants } = harness()
    service.grant({ groupId: 'w1', room: ROOM, level: 'send', callerPaneKey: paneKeyOf(2) })
    service.grant({ groupId: 'w1', room: ROOM, level: 'read', callerPaneKey: paneKeyOf(1) })

    expect(service.releaseForPane(paneKeyOf(2))).toBe(1)
    expect(service.releaseForPane(undefined)).toBe(0)
    expect(grants().map((grant) => grant.receiver.paneKey)).toEqual([paneKeyOf(1)])
  })
})
