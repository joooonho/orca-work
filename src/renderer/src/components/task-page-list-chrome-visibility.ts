import type { TaskProvider } from '../../../shared/types'

export type TaskPageListChromeVisibilityState = {
  taskSource: TaskProvider
  /** The Work surface replaced the body, so no provider's list chrome applies. */
  hasWorkSurface: boolean
  hasGitHubDetail: boolean
  hasGitLabDetail: boolean
  hasJiraDetail: boolean
  hasLinearIssueDetail: boolean
  hasLinearProjectContext: boolean
  hasLinearViewContext: boolean
}

export function shouldHideTaskPageListChrome({
  taskSource,
  hasWorkSurface,
  hasGitHubDetail,
  hasGitLabDetail,
  hasJiraDetail,
  hasLinearIssueDetail,
  hasLinearProjectContext,
  hasLinearViewContext
}: TaskPageListChromeVisibilityState): boolean {
  // Why: the Work surface is provider-independent — it owns the whole body, so
  // the active provider's list filters would act on a list that isn't shown.
  if (hasWorkSurface) {
    return true
  }
  // Why: provider-specific selection can intentionally survive source switches;
  // stale detail state from another provider must not hide the active list chrome.
  switch (taskSource) {
    case 'github':
      return hasGitHubDetail
    case 'gitlab':
      return hasGitLabDetail
    case 'jira':
      return hasJiraDetail
    case 'linear':
      return hasLinearIssueDetail || hasLinearProjectContext || hasLinearViewContext
  }
}
