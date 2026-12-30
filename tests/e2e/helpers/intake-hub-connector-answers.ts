/**
 * What the fake portal-connector answers in the hub E2E; every person and message here is made up.
 */

import { CANDIDATE_IDS, at, origin } from './intake-hub-seed'

const SOURCES = {
  sources: [
    {
      ref: 'direct-701',
      label: '홍길동',
      kind: 'direct',
      source: 'messenger',
      hasNew: true,
      lastRef: '1102'
    },
    {
      ref: 'group-702',
      label: '가상 프로젝트방',
      kind: 'group',
      source: 'messenger',
      hasNew: false,
      lastRef: '2002'
    },
    {
      ref: 'direct-703',
      label: '이영희',
      kind: 'direct',
      source: 'messenger',
      hasNew: false,
      lastRef: '3002'
    },
    {
      ref: 'mailbox-Inbox',
      label: '받은메일함',
      kind: 'mailbox',
      source: 'mail',
      hasNew: true,
      newCount: 1,
      unseen: 1,
      total: 12
    }
  ],
  errors: []
}

const READ_DIRECT = {
  room: { ref: 'direct-701', label: '홍길동', kind: 'direct', source: 'messenger' },
  since: '1100',
  bundles: [
    {
      sender: '홍길동',
      at: at(1),
      refs: ['1101', '1102'],
      texts: ['가상 장비 점검 결과를 공유드립니다.', '다음 주 금요일까지 결과 정리 부탁드려요.']
    }
  ]
}

const PULL = {
  contractVersion: 1,
  round: new Date().toISOString(),
  read: { rooms: 2, mails: 1 },
  candidates: [
    {
      id: CANDIDATE_IDS.pulledMail,
      kind: 'item',
      title: '가상 보안 점검 회신',
      origin: origin(
        'mailbox-Inbox',
        '받은메일함',
        'mailbox',
        '가상 보안팀',
        ['4001'],
        '[가상] 점검 결과 회신 요청',
        1
      ),
      confidence: 'low'
    },
    {
      id: CANDIDATE_IDS.pulledWork,
      kind: 'work',
      title: '가상 로그 수집 설정',
      origin: origin(
        'direct-701',
        '홍길동',
        'direct',
        '홍길동',
        ['1005', '1006'],
        '가상 로그 수집 설정을 부탁드립니다.',
        1
      ),
      confidence: 'medium'
    }
  ],
  excluded: [
    {
      id: 'messenger:group-702:2003#excluded',
      reason: 'ack-only',
      origin: origin('group-702', '가상 프로젝트방', 'group', '김철수', ['2003'], '감사합니다', 1)
    }
  ],
  errors: [
    {
      source: 'messenger',
      roomRef: 'group-704',
      roomLabel: '가상 공지방',
      kind: 'server',
      message: 'history request returned 500'
    }
  ],
  cursor: 'c1.e2e-cursor',
  usage: {
    costUsd: 0.008,
    durationMs: 1500,
    llmCalls: 2,
    llmFailures: 0,
    maxCallUsd: 0.1,
    maxRoundUsd: 0.3
  }
}

export type FakeStep = {
  exit?: number
  stdout?: unknown
  stdoutFile?: string
  delayMs?: number
  /** Answers these flags with a usage error, as a portal-connector built before them would. */
  unknownFlags?: string[]
}

export type FakeScenario = Record<string, FakeStep>

/** What the fake portal-connector answers per command; tests replace single commands. */
export function defaultScenario(): FakeScenario {
  return {
    status: { stdoutFile: './status-authenticated.json' },
    sources: { stdout: SOURCES },
    read: { stdout: READ_DIRECT },
    pull: { exit: 20, stdout: PULL, delayMs: 2_500 },
    ack: { stdoutFile: './ack-advanced.json' },
    login: { stdout: { state: 'authenticated', account: 'tester', credentialSaved: true } }
  }
}

export const LOGIN_REJECTED: FakeStep = {
  exit: 10,
  stdout: { error: { kind: 'auth-required', message: 'the portal rejected the credentials' } }
}
export const SOURCES_AUTH_REQUIRED: FakeStep = {
  exit: 10,
  stdout: { error: { kind: 'auth-required', message: 'login required' } }
}
export const SOURCES_FAILED: FakeStep = {
  exit: 1,
  stdout: { error: { kind: 'server', message: 'portal returned 502' } }
}
