/**
 * Seeded intake state for the hub E2E: every person, room, and message here is made up.
 */

export const SEED_WORK_ID = 'work-e2e-checklist'
export const SEED_WORK_NAME = '가상 배포 체크리스트 정리'

export const CANDIDATE_IDS = {
  work: 'messenger:direct-701:1001-1002',
  item: 'messenger:group-702:2001#item0',
  duplicate: 'messenger:direct-703:3001-3002',
  excluded: 'messenger:group-702:2002#excluded',
  pulledMail: 'mail:mailbox-Inbox:4001#item0',
  pulledWork: 'messenger:direct-701:1005-1006'
} as const

export const CONVERSATION_ROOM = 'direct-701'
export const DUE_PHRASE = '다음 주 수요일까지'

function isoDate(daysFromToday: number): string {
  const date = new Date()
  date.setDate(date.getDate() + daysFromToday)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function at(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 3_600_000).toISOString()
}

export function origin(
  roomRef: string,
  roomLabel: string,
  roomKind: 'direct' | 'group' | 'mailbox',
  sender: string,
  refs: string[],
  excerpt: string,
  hoursAgo = 2
) {
  return {
    connectorId: 'portal-connector',
    source: roomKind === 'mailbox' ? 'mail' : 'messenger',
    roomRef,
    roomLabel,
    roomKind,
    sender,
    at: at(hoursAgo),
    refs,
    excerpt
  }
}

/** The `intake`, `intakeSettings`, and `projectGroups` keys of a seeded orca-data.json. */
export function seededIntakeProfile(paths: { connectorPath: string; baseFolder: string }) {
  const now = Date.now()
  const candidate = (fields: Record<string, unknown>) => ({
    roundId: 'round-e2e-ok',
    confidence: 'high',
    reviewReasons: [],
    state: 'pending',
    createdAt: now - 7_200_000,
    updatedAt: now - 7_200_000,
    ...fields
  })
  return {
    intakeSettings: {
      connectorId: 'portal-connector',
      connectorPath: paths.connectorPath,
      folderRule: {
        baseFolder: paths.baseFolder,
        subPathFormat: '{yy}년 {M}월 이슈/{week}/{title}',
        weekStartDay: 4
      },
      undatedItem: 'review'
    },
    intake: {
      dismissedRefs: [],
      rounds: [
        {
          id: 'round-e2e-auth',
          connectorId: 'portal-connector',
          trigger: 'manual',
          startedAt: now - 10_800_000,
          finishedAt: now - 10_798_000,
          outcome: 'auth-required',
          exitCode: 10,
          acked: false,
          read: { rooms: 0, mails: 0 },
          counts: { candidates: 0, excluded: 0, registered: 0, pending: 0 },
          errors: [{ kind: 'auth-required', message: 'the portal session expired' }]
        },
        {
          id: 'round-e2e-ok',
          connectorId: 'portal-connector',
          trigger: 'manual',
          startedAt: now - 7_200_000,
          finishedAt: now - 7_162_000,
          outcome: 'ok',
          exitCode: 0,
          acked: true,
          read: { rooms: 3, mails: 1 },
          counts: { candidates: 3, excluded: 1, registered: 0, pending: 3 },
          costUsd: 0.012
        }
      ],
      candidates: [
        candidate({
          id: CANDIDATE_IDS.work,
          kind: 'work',
          title: '테스트 서버 인증서 교체',
          due: { date: isoDate(6), phrase: DUE_PHRASE },
          origin: origin(
            'direct-701',
            '홍길동',
            'direct',
            '홍길동',
            ['1001', '1002'],
            `테스트 서버 인증서가 곧 만료됩니다.\n${DUE_PHRASE} 교체 부탁드립니다.`
          ),
          confidence: 'medium',
          reviewReasons: ['low-confidence']
        }),
        candidate({
          id: CANDIDATE_IDS.item,
          kind: 'item',
          title: '가상 점검 회의',
          due: { date: isoDate(2), time: '14:00', phrase: '모레 오후 2시' },
          origin: origin(
            'group-702',
            '가상 프로젝트방',
            'group',
            '김철수',
            ['2001'],
            '모레 오후 2시에 가상 점검 회의 하겠습니다.'
          ),
          reviewReasons: ['group-room']
        }),
        candidate({
          id: CANDIDATE_IDS.duplicate,
          kind: 'work',
          title: SEED_WORK_NAME,
          origin: origin(
            'direct-703',
            '이영희',
            'direct',
            '이영희',
            ['3001', '3002'],
            '체크리스트 정리 건으로 자료를 추가로 보냅니다.'
          ),
          reviewReasons: ['duplicate'],
          duplicateOf: { kind: 'work', id: SEED_WORK_ID, title: SEED_WORK_NAME, basis: 'title' }
        }),
        candidate({
          id: CANDIDATE_IDS.excluded,
          kind: 'none',
          title: '',
          origin: origin(
            'group-702',
            '가상 프로젝트방',
            'group',
            '김철수',
            ['2002'],
            '네 확인했습니다'
          ),
          state: 'excluded',
          excludedReason: 'ack-only'
        })
      ]
    },
    projectGroups: [
      {
        id: SEED_WORK_ID,
        name: SEED_WORK_NAME,
        parentPath: null,
        parentGroupId: null,
        createdFrom: 'manual',
        tabOrder: 0,
        isCollapsed: false,
        color: null,
        createdAt: now - 86_400_000,
        updatedAt: now - 86_400_000
      }
    ]
  }
}
