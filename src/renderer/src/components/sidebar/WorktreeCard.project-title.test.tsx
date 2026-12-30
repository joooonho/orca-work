// @vitest-environment happy-dom

import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings, Repo, Worktree, WorktreeCardProperty } from '../../../../shared/types'

const fetchHostedReviewForBranch = vi.fn()
const fetchIssue = vi.fn()
const fetchLinearIssue = vi.fn()
const openModal = vi.fn()
const updateWorktreeMeta = vi.fn()

let worktreeCardProperties: WorktreeCardProperty[] = []
let settings: Partial<GlobalSettings> | null = null
const WORKTREE_CARD_IMPORT_TIMEOUT_MS = 15_000

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: unknown) => unknown) =>
    selector({
      deleteStateByWorktreeId: {},
      fetchHostedReviewForBranch,
      fetchIssue,
      fetchLinearIssue,
      gitConflictOperationByWorktree: {},
      hostedReviewCache: {},
      issueCache: {},
      linearIssueCache: {},
      openModal,
      projectGroups: [],
      remoteBranchConflictByWorktreeId: {},
      settings,
      sshConnectionStates: new Map(),
      sshTargetLabels: new Map(),
      updateWorktreeMeta,
      workspacePortScan: null,
      worktreeCardProperties
    })
}))

vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: vi.fn()
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>
}))

vi.mock('./use-worktree-activity-status', () => ({
  useWorktreeActivityStatus: () => 'idle'
}))

vi.mock('./CacheTimer', () => ({
  default: () => null,
  usePromptCacheCountdownStartedAt: () => null
}))

vi.mock('./WorktreeCardAgents', () => ({
  default: () => null
}))

vi.mock('./SshDisconnectedDialog', () => ({
  SshDisconnectedDialog: () => null
}))

vi.mock('./WorktreeContextMenu', () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
  CLOSE_ALL_CONTEXT_MENUS_EVENT: 'orca:test-close-context-menus',
  WORKTREE_NATIVE_CONTEXT_MENU_ATTR: 'data-worktree-native-context-menu',
  WORKTREE_CONTEXT_MENU_SCOPE_ATTR: 'data-orca-context-menu-scope'
}))

function makeRepo(overrides: Partial<Repo> = {}): Repo {
  return {
    id: 'repo-1',
    path: '/repo',
    displayName: 'sample-assistant',
    badgeColor: '#999999',
    repoIcon: { type: 'emoji', emoji: '🦊' },
    addedAt: 1,
    ...overrides
  }
}

function makeWorktree(overrides: Partial<Worktree> = {}): Worktree {
  return {
    id: 'repo-1::/repo/worktrees/main-3',
    repoId: 'repo-1',
    path: '/repo/worktrees/main-3',
    displayName: 'main-3',
    branch: 'refs/heads/main-3',
    head: 'abc123',
    isBare: false,
    isMainWorktree: false,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    ...overrides
  }
}

function render(element: React.JSX.Element): {
  title: HTMLElement
  metaRow: HTMLElement | null
} {
  const container = document.createElement('div')
  container.innerHTML = renderToStaticMarkup(element)
  const titleRow = container.querySelector<HTMLElement>(
    '[data-worktree-card-parent-content] .flex.min-w-0.items-center.justify-between'
  )
  if (!titleRow) {
    throw new Error('title row not rendered')
  }
  return {
    title: titleRow,
    metaRow: container.querySelector<HTMLElement>('[data-worktree-card-meta-row]')
  }
}

describe('WorktreeCard project title', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    worktreeCardProperties = ['status']
    settings = { compactWorktreeCards: false, experimentalNewWorktreeCardStyle: false }
  })

  it(
    'puts the project name in the title row and the worktree name in the meta row',
    async () => {
      const { default: WorktreeCard } = await import('./WorktreeCard')

      const { title, metaRow } = render(
        <WorktreeCard
          worktree={makeWorktree({ isMainWorktree: true })}
          repo={makeRepo()}
          isActive={false}
          projectTitle
        />
      )

      expect(title.querySelector('[data-worktree-card-project-title]')?.textContent).toBe(
        'sample-assistant'
      )
      expect(title.querySelector('[data-worktree-title-inline-rename]')).toBeNull()
      expect(title.textContent).not.toContain('primary')

      // Why: the worktree name stays the rename target, and branch == name renders once.
      const rename = metaRow?.querySelector('[data-worktree-title-inline-rename]')
      expect(rename?.textContent).toBe('main-3')
      // The tooltip mock renders its content inline, so the badge label is followed by its tooltip text.
      expect(metaRow?.textContent).toMatch(/^main-3primary/)
      expect(metaRow?.textContent?.split('main-3')).toHaveLength(2)
      expect(metaRow?.textContent).not.toContain('sample-assistant')
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )

  it(
    'keeps the branch in the meta row when it differs from the worktree name',
    async () => {
      const { default: WorktreeCard } = await import('./WorktreeCard')

      const { metaRow } = render(
        <WorktreeCard
          worktree={makeWorktree({ displayName: 'login fix', branch: 'refs/heads/fix/login' })}
          repo={makeRepo()}
          isActive={false}
          projectTitle
        />
      )

      expect(metaRow?.textContent).toBe('login fixfix/login')
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )

  it(
    'leaves ordinary cards with the worktree title and the repo chip in the meta row',
    async () => {
      const { default: WorktreeCard } = await import('./WorktreeCard')

      const { title, metaRow } = render(
        <WorktreeCard
          worktree={makeWorktree({ isMainWorktree: true })}
          repo={makeRepo()}
          isActive={false}
        />
      )

      expect(title.querySelector('[data-worktree-card-project-title]')).toBeNull()
      expect(title.querySelector('[data-worktree-title-inline-rename]')?.textContent).toBe('main-3')
      expect(title.textContent).toContain('primary')
      expect(metaRow?.textContent).toBe('sample-assistantmain-3')
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )

  it(
    'draws a card under a project header with the worktree title and no repo chip',
    async () => {
      const { default: WorktreeCard } = await import('./WorktreeCard')

      // WorktreeList passes this for a Work project that keeps its header.
      const { title, metaRow } = render(
        <WorktreeCard
          worktree={makeWorktree({ isMainWorktree: true })}
          repo={makeRepo()}
          isActive={false}
          hideRepoBadge
          projectTitle={false}
        />
      )

      expect(title.querySelector('[data-worktree-card-project-title]')).toBeNull()
      expect(title.querySelector('[data-worktree-card-project-name]')).toBeNull()
      expect(title.querySelector('[data-worktree-title-inline-rename]')?.textContent).toBe('main-3')
      expect(title.textContent).toContain('primary')
      expect(metaRow?.textContent ?? '').not.toContain('sample-assistant')
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )

  it.each([
    ['compact', { compactWorktreeCards: true, experimentalNewWorktreeCardStyle: false }],
    ['new style', { compactWorktreeCards: false, experimentalNewWorktreeCardStyle: true }]
  ] as const)(
    'spells the project name before the worktree name on a %s standalone card',
    async (_mode, cardSettings) => {
      settings = cardSettings
      const { default: WorktreeCard } = await import('./WorktreeCard')

      const { title } = render(
        <WorktreeCard worktree={makeWorktree()} repo={makeRepo()} isActive={false} projectTitle />
      )

      expect(title.querySelector('[data-worktree-card-project-title]')).toBeNull()
      expect(title.querySelector('[data-worktree-card-project-name]')?.textContent).toBe(
        'sample-assistant'
      )
      expect(title.textContent).toContain('🦊')
      const rename = title.querySelector('[data-worktree-title-inline-rename]')
      expect(rename?.textContent).toBe('main-3')
      expect(rename?.className).toContain('text-muted-foreground')
      expect(title.textContent?.indexOf('sample-assistant')).toBeLessThan(
        title.textContent?.indexOf('main-3') ?? -1
      )
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )

  it.each([
    ['detailed', { compactWorktreeCards: false, experimentalNewWorktreeCardStyle: false }],
    ['compact', { compactWorktreeCards: true, experimentalNewWorktreeCardStyle: false }],
    ['new style', { compactWorktreeCards: false, experimentalNewWorktreeCardStyle: true }]
  ] as const)(
    'spells the project name next to the pinned repo icon on a %s card',
    async (_mode, cardSettings) => {
      settings = cardSettings
      const { default: WorktreeCard } = await import('./WorktreeCard')

      const { title } = render(
        <WorktreeCard
          worktree={makeWorktree({ isPinned: true })}
          repo={makeRepo()}
          isActive={false}
          inPinnedSection
          hideRepoBadge
        />
      )

      expect(title.querySelector('[data-worktree-card-project-title]')).toBeNull()
      expect(title.textContent).toContain('🦊')
      expect(title.querySelector('[data-worktree-card-project-name]')?.textContent).toBe(
        'sample-assistant'
      )
      expect(title.querySelector('[data-worktree-title-inline-rename]')?.textContent).toBe('main-3')
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )

  it.each([
    ['compact', { compactWorktreeCards: true, experimentalNewWorktreeCardStyle: false }],
    ['new style', { compactWorktreeCards: false, experimentalNewWorktreeCardStyle: true }]
  ] as const)(
    'leaves %s cards outside a standalone project without the project name',
    async (_mode, cardSettings) => {
      settings = cardSettings
      const { default: WorktreeCard } = await import('./WorktreeCard')

      // Under a project header: the repo badge is hidden.
      const underHeader = render(
        <WorktreeCard worktree={makeWorktree()} repo={makeRepo()} isActive={false} hideRepoBadge />
      )
      // Ungrouped list: the repo chip shows, but not the name.
      const ungrouped = render(
        <WorktreeCard worktree={makeWorktree()} repo={makeRepo()} isActive={false} />
      )

      for (const { title } of [underHeader, ungrouped]) {
        expect(title.querySelector('[data-worktree-card-project-name]')).toBeNull()
        expect(title.querySelector('[data-worktree-card-project-title]')).toBeNull()
        const rename = title.querySelector('[data-worktree-title-inline-rename]')
        expect(rename?.textContent).toBe('main-3')
        expect(rename?.className).not.toContain('text-muted-foreground')
      }
      expect(underHeader.title.textContent).not.toContain('🦊')
      expect(ungrouped.title.textContent).toContain('🦊')
    },
    WORKTREE_CARD_IMPORT_TIMEOUT_MS
  )
})
