import type { DashboardCard } from './dashboard-snapshot'

/** Minimal DashboardCard factory shared by the Agent World unit tests. */
export function worldTestCard(
  overrides: Partial<DashboardCard> & { paneKey: string }
): DashboardCard {
  return {
    ptyId: null,
    agentType: 'claude',
    bucket: 'working',
    dotState: 'working',
    task: '',
    repoId: 'repo-a',
    worktreeId: 'wt-a',
    tabId: `tab:${overrides.paneKey}`,
    leafId: null,
    repoName: 'alpha',
    worktreeName: 'main',
    startedAt: 0,
    finishedAt: null,
    stateChangedAt: 0,
    unseen: false,
    ...overrides
  }
}
