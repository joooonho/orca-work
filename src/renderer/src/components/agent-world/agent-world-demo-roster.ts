import type { DashboardWork } from '../../../../shared/dashboard-snapshot'

/**
 * Demo office mirroring how orca-work is organised: two Works, each with a PM
 * (and extra 문서함 sessions), member worktrees with their agents, a few
 * sub-agents, plus one agent outside any Work on the common floor.
 */

export type DemoRole = 'pm' | 'pm-staff' | 'project' | 'sub'

export type DemoAgent = {
  id: string
  name: string
  agentType: string
  role: DemoRole
  workId: string | null
  /** Worktree id for project/sub agents, folder id for PM sessions. */
  placeId: string
  parentId?: string
  task: string
}

type DemoProject = { id: string; repo: string; worktree: string }

const MESSENGER_PROJECTS: readonly DemoProject[] = [
  { id: 'wt:messenger:api', repo: 'acme-messenger', worktree: 'api-server' },
  { id: 'wt:messenger:web', repo: 'acme-messenger', worktree: 'web-client' },
  { id: 'wt:push:main', repo: 'acme-push', worktree: 'main' }
]
const WORLD_PROJECTS: readonly DemoProject[] = [
  { id: 'wt:orca:world', repo: 'orca-work', worktree: 'feature/agent-world' },
  { id: 'wt:orca:terminal', repo: 'orca-work', worktree: 'fix/terminal-close' }
]
export const DEMO_COMMON_PROJECT: DemoProject = {
  id: 'wt:orca:main',
  repo: 'orca-work',
  worktree: 'main'
}

function work(
  id: string,
  name: string,
  color: string,
  folders: string[],
  projects: readonly DemoProject[]
): DashboardWork {
  return {
    id,
    name,
    color,
    documentFolders: folders.map((folder, i) => ({ id: `${id}:folder:${i}`, name: folder })),
    projects: projects.map((p) => ({
      worktreeId: p.id,
      repoId: `repo:${p.repo}`,
      repoName: p.repo,
      worktreeName: p.worktree
    }))
  }
}

export const DEMO_WORKS: readonly DashboardWork[] = [
  work('work:messenger', '메신저 v2 출시', '#3d8bfd', ['메신저 v2 문서함'], MESSENGER_PROJECTS),
  work(
    'work:world',
    'Agent World 개발',
    '#43aa8b',
    ['Agent World 문서함', '리서치 노트'],
    WORLD_PROJECTS
  )
]

export const DEMO_PROJECTS: readonly DemoProject[] = [
  ...MESSENGER_PROJECTS,
  ...WORLD_PROJECTS,
  DEMO_COMMON_PROJECT
]

const M = 'work:messenger'
const W = 'work:world'

export const DEMO_AGENTS: readonly DemoAgent[] = [
  {
    id: 'pm-hana',
    name: 'PM Hana',
    agentType: 'claude',
    role: 'pm',
    workId: M,
    placeId: `${M}:folder:0`,
    task: '메신저 v2 출시 조율'
  },
  {
    id: 'doc-messenger',
    name: '릴리스 노트',
    agentType: 'claude',
    role: 'pm-staff',
    workId: M,
    placeId: `${M}:folder:0`,
    task: '릴리스 노트 초안'
  },
  {
    id: 'yuna',
    name: 'Yuna',
    agentType: 'claude',
    role: 'project',
    workId: M,
    placeId: 'wt:messenger:api',
    task: '메시지 API 페이지네이션'
  },
  {
    id: 'tae',
    name: 'Tae',
    agentType: 'opencode',
    role: 'project',
    workId: M,
    placeId: 'wt:messenger:api',
    task: '인증 미들웨어 테스트'
  },
  {
    id: 'rin',
    name: 'Rin',
    agentType: 'codex',
    role: 'project',
    workId: M,
    placeId: 'wt:messenger:web',
    task: '채팅 입력창 리디자인'
  },
  {
    id: 'jiho',
    name: 'Jiho',
    agentType: 'gemini',
    role: 'project',
    workId: M,
    placeId: 'wt:push:main',
    task: '푸시 알림 배치 전송'
  },
  {
    id: 'yuna-sub',
    name: 'Yuna·sub',
    agentType: 'claude',
    role: 'sub',
    workId: M,
    placeId: 'wt:messenger:api',
    parentId: 'yuna',
    task: '엣지 케이스 테스트 작성'
  },
  {
    id: 'rin-sub',
    name: 'Rin·sub',
    agentType: 'codex',
    role: 'sub',
    workId: M,
    placeId: 'wt:messenger:web',
    parentId: 'rin',
    task: '아이콘 에셋 정리'
  },
  {
    id: 'pm-duri',
    name: 'PM Duri',
    agentType: 'claude',
    role: 'pm',
    workId: W,
    placeId: `${W}:folder:0`,
    task: 'Agent World 로드맵'
  },
  {
    id: 'doc-research',
    name: '리서치',
    agentType: 'gemini',
    role: 'pm-staff',
    workId: W,
    placeId: `${W}:folder:1`,
    task: '게임 UI 레퍼런스 조사'
  },
  {
    id: 'doc-minutes',
    name: '회의록',
    agentType: 'claude',
    role: 'pm-staff',
    workId: W,
    placeId: `${W}:folder:0`,
    task: '회의록 정리'
  },
  {
    id: 'mina',
    name: 'Mina',
    agentType: 'claude',
    role: 'project',
    workId: W,
    placeId: 'wt:orca:world',
    task: '오피스 월드 렌더링'
  },
  {
    id: 'jun',
    name: 'Jun',
    agentType: 'codex',
    role: 'project',
    workId: W,
    placeId: 'wt:orca:world',
    task: '에이전트 이동 경로'
  },
  {
    id: 'sora',
    name: 'Sora',
    agentType: 'claude',
    role: 'project',
    workId: W,
    placeId: 'wt:orca:terminal',
    task: '터미널 닫힘 버그 수정'
  },
  {
    id: 'mina-sub-1',
    name: 'Mina·sub',
    agentType: 'claude',
    role: 'sub',
    workId: W,
    placeId: 'wt:orca:world',
    parentId: 'mina',
    task: '텍스처 생성'
  },
  {
    id: 'mina-sub-2',
    name: 'Mina·sub2',
    agentType: 'claude',
    role: 'sub',
    workId: W,
    placeId: 'wt:orca:world',
    parentId: 'mina',
    task: '셰이더 성능 측정'
  },
  {
    id: 'duri-sub',
    name: 'Duri·sub',
    agentType: 'claude',
    role: 'sub',
    workId: W,
    placeId: `${W}:folder:0`,
    parentId: 'pm-duri',
    task: '이슈 트리아지'
  },
  {
    id: 'hyun',
    name: 'Hyun',
    agentType: 'gemini',
    role: 'project',
    workId: null,
    placeId: DEMO_COMMON_PROJECT.id,
    task: '의존성 업데이트'
  }
]

export const PM_ORDERS: readonly { text: string; reply: string }[] = [
  { text: '이번 스프린트 우선순위 바뀌었어요.', reply: '확인했어요, 순서 조정할게요.' },
  { text: '진행 상황 공유 부탁해요.', reply: '70% 정도 됐어요.' },
  { text: '이 이슈 먼저 처리해 주세요.', reply: '네, 바로 볼게요.' },
  { text: '리뷰 끝나면 문서함에 정리해 주세요.', reply: '알겠습니다!' }
]
export const PROJECT_REPORTS: readonly { text: string; reply: string }[] = [
  { text: 'PM님, 작업 끝났어요. 확인해 주세요.', reply: '수고했어요, 볼게요.' },
  { text: '막힌 부분이 있어서 상의드려요.', reply: '같이 정리해 봐요.' },
  { text: 'API 스펙이 바뀌어야 할 것 같아요.', reply: '다른 팀에도 공유할게요.' }
]
export const PEER_CHATTER: readonly { text: string; reply: string }[] = [
  { text: '이 함수 같이 봐줄래요?', reply: '좋아요, 지금 볼게요.' },
  { text: '테스트 깨진 거 혹시 아세요?', reply: '제 쪽 변경 때문인 것 같아요.' },
  { text: '이 작업 넘겨드릴게요.', reply: '받았어요. 이어서 할게요.' }
]
/** PM↔PM syncs between Works: these cross floors, so they ride the elevator. */
export const CROSS_WORK_SYNCS: readonly { text: string; reply: string }[] = [
  { text: '공용 컴포넌트 일정 맞춰봐요.', reply: '다음 주 화요일 어때요?' },
  { text: '그쪽 API 변경 영향 있을까요?', reply: '문서함에 정리해 둘게요.' }
]
export const ROOM_POSTS: readonly string[] = [
  '📨 #메신저-개발: 오늘 배포 일정 공유드립니다.',
  '📨 #qa: 회귀 테스트 요청드려요.',
  '📨 #기획: 주간 진행 보고 올렸어요.'
]
/** Cross-Work agenda for executive (boardroom) meetings. */
export const EXEC_TOPICS: readonly string[] = ['분기 로드맵 조율', '공용 컴포넌트 우선순위 결정']
export const MEETING_TOPICS: readonly string[] = [
  'PM 주간 싱크',
  '릴리스 범위 확정',
  '설계 리뷰: Agent World'
]
