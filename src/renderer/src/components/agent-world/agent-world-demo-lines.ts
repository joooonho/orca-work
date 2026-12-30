/** Demo dialogue: what a fake agent says per tool and status. */

export const TOOLS = ['Edit', 'Bash', 'Read', 'Grep', 'WebFetch', 'Write'] as const

export const WORK_LINES: Record<(typeof TOOLS)[number], readonly string[]> = {
  Edit: ['컴포넌트 구조를 나누는 중이에요.', 'props 이름을 정리했어요.', '타입 오류 3개 고쳤어요.'],
  Bash: ['테스트 돌리는 중… 41개 통과.', 'pnpm typecheck 실행 중이에요.', '빌드 다시 해볼게요.'],
  Read: ['기존 구현부터 읽어볼게요.', '이 파일이 핵심이네요.', 'AGENTS.md 규칙 확인했어요.'],
  Grep: ['호출하는 곳을 찾는 중이에요.', '비슷한 패턴이 5군데 있어요.'],
  WebFetch: ['three.js 문서 확인 중이에요.', 'API 스펙을 읽고 있어요.'],
  Write: ['새 파일을 만들었어요.', '테스트 파일 추가했어요.']
}

export const WAITING_LINES = [
  '이 방향으로 진행해도 될까요?',
  '두 가지 방법 중 골라주세요.',
  '배포 전에 확인 부탁드려요.'
]
export const BLOCKED_LINES = [
  '권한이 필요해요: git push',
  'VPN 연결이 끊겼어요.',
  '테스트 DB에 접근할 수 없어요.'
]
export const DONE_LINES = [
  '작업 끝! PR 올릴 준비 됐어요.',
  '다 고쳤어요. 확인해보세요.',
  '리뷰 반영 완료.'
]
