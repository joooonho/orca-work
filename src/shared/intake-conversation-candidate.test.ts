import { describe, expect, it } from 'vitest'
import {
  buildConversationCandidate,
  buildConversationCandidateId,
  isConversationIntakeCandidateId
} from './intake-conversation-candidate'
import type { IntakeReadView } from './intake-hub-types'

const READ: IntakeReadView = {
  room: { ref: 'group-12', label: '서비스 알림방', kind: 'group', source: 'messenger' },
  since: null,
  bundles: [
    {
      sender: '이서연',
      at: '2026-09-28T12:01:00+09:00',
      refs: ['9001', '10002'],
      texts: ['', '   ']
    },
    { sender: '김민수', at: '2026-09-28T11:00:00+09:00', refs: ['88'], texts: ['  '] }
  ],
  mails: [],
  readAt: 1
}

describe('buildConversationCandidateId', () => {
  it('spans the smallest to the largest ref by number, like the connector, and marks it manual', () => {
    expect(buildConversationCandidateId('messenger', 'group-12', ['10002', '9001', '9500'])).toBe(
      'messenger:group-12:9001-10002#manual'
    )
    expect(buildConversationCandidateId('mail', 'mailbox-Inbox', ['31894'])).toBe(
      'mail:mailbox-Inbox:31894#manual'
    )
    expect(isConversationIntakeCandidateId('mail:mailbox-Inbox:31894#manual')).toBe(true)
    expect(isConversationIntakeCandidateId('mail:mailbox-Inbox:31894#item0')).toBe(false)
  })
})

describe('buildConversationCandidate', () => {
  it('joins senders, takes the earliest time, and names a blank conversation after its room', () => {
    const candidate = buildConversationCandidate(READ, ['10002', '88', '9001', '88'], {
      connectorId: 'portal-connector',
      now: 5
    })

    expect(candidate).toMatchObject({
      id: 'messenger:group-12:88-10002#manual',
      roundId: 'conversation',
      title: '서비스 알림방 대화',
      confidence: 'high',
      origin: {
        sender: '김민수, 이서연',
        at: '2026-09-28T11:00:00+09:00',
        refs: ['88', '9001', '10002']
      }
    })
  })

  it('refuses an empty choice', () => {
    expect(() =>
      buildConversationCandidate(READ, [], { connectorId: 'portal-connector', now: 5 })
    ).toThrow('intake_evidence_missing')
  })
})
