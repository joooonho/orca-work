import type { NativeChatMessage } from '../../../../shared/native-chat-types'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { hashString } from './world-character-goals'

/**
 * Made-up terminal output and session transcripts for demo agents, so the
 * monitor panel can be checked without real panes. Deterministic per agent.
 */

const TERMINAL_SCRIPT: readonly string[] = [
  '$ pnpm test --filter {file}',
  ' RUN  v3.2.4',
  ' ✓ {file}.test.ts (12 tests) 41ms',
  '⏺ Read({file}.ts)',
  '  ⎿  Read 182 lines',
  '⏺ Edit({file}.ts)',
  '  ⎿  Updated {file}.ts with 6 additions and 2 removals',
  '$ pnpm exec oxlint src/{file}.ts',
  'Found 0 warnings and 0 errors.',
  '⏺ Bash(git diff --stat)',
  '  ⎿   src/{file}.ts | 8 ++++++--',
  '✻ Thinking…',
  '> 다음 단계: 리뷰 코멘트 반영',
  '$ git commit -m "fix: {file} edge case"',
  '[feature/{file} 3f2c1a9] fix: {file} edge case'
]

const FILES = ['auth-session', 'chat-room', 'release-notes', 'push-queue', 'profile-card']

function fileFor(card: DashboardCard): string {
  return FILES[hashString(card.paneKey) % FILES.length]
}

/** The `tick`-th line of this agent's looping fake terminal stream. */
export function demoTerminalLine(card: DashboardCard, tick: number): string {
  const offset = hashString(card.paneKey) % TERMINAL_SCRIPT.length
  const line = TERMINAL_SCRIPT[(offset + tick) % TERMINAL_SCRIPT.length]
  return line.replaceAll('{file}', fileFor(card))
}

function text(id: string, role: 'user' | 'assistant', at: number, body: string): NativeChatMessage {
  return { id, role, blocks: [{ type: 'text', text: body }], timestamp: at, source: 'transcript' }
}

/** A short fake session: the task prompt, a tool run, a reply, and the latest message. */
export function demoTranscript(card: DashboardCard, now: number): NativeChatMessage[] {
  const file = fileFor(card)
  const start = now - 9 * 60_000
  const key = card.paneKey
  const messages: NativeChatMessage[] = [
    text(`${key}:1`, 'user', start, card.task || '작업을 시작해 주세요.'),
    text(
      `${key}:2`,
      'assistant',
      start + 40_000,
      `좋아요. 먼저 \`${file}.ts\`를 읽고 영향 범위를 확인할게요.`
    ),
    {
      id: `${key}:3`,
      role: 'assistant',
      blocks: [
        { type: 'tool-call', name: 'Read', input: { file_path: `src/${file}.ts` } },
        { type: 'tool-result', output: `export function ${file.replace('-', '')}() { … }` },
        { type: 'tool-call', name: 'Bash', input: { command: `pnpm test --filter ${file}` } },
        { type: 'tool-result', output: '✓ 12 tests passed' }
      ],
      timestamp: start + 120_000,
      source: 'transcript'
    },
    text(
      `${key}:4`,
      'assistant',
      start + 300_000,
      `**정리**\n\n- \`${file}.ts\`의 경계 조건을 고쳤어요.\n- 테스트 12개 통과.\n\n이대로 커밋할까요?`
    ),
    text(`${key}:5`, 'user', start + 420_000, '좋아요, 커밋하고 다음 항목 진행해 주세요.')
  ]
  if (card.lastAgentMessage) {
    // Why: the live line is the newest turn, after the scripted history.
    messages.push(text(`${key}:last`, 'assistant', now - 30_000, card.lastAgentMessage))
  }
  return messages
}
