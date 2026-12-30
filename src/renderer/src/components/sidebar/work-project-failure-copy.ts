import type { Repo } from '../../../../shared/types'
import type { WorkProjectFailure } from './work-member-worktrees'
import { translate } from '@/i18n/i18n'

/** One line per failed project, naming the project and why its worktree did not join the Work. */
export function describeWorkProjectFailures(
  failures: readonly WorkProjectFailure[],
  repos: readonly Repo[]
): string {
  const nameById = new Map(repos.map((repo) => [repo.id, repo.displayName]))
  return failures
    .map((failure) => {
      const name = nameById.get(failure.projectId) ?? failure.projectId
      switch (failure.reason) {
        case 'worktree_create_failed':
          return translate(
            'auto.components.sidebar.workProjectFailure.createFailed',
            '{{value0}}: the worktree could not be created.',
            { value0: name }
          )
        case 'bind_failed':
          return translate(
            'auto.components.sidebar.workProjectFailure.bindFailed',
            '{{value0}}: the worktree exists but could not be attached to the Work.',
            { value0: name }
          )
      }
    })
    .join('\n')
}
