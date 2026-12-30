import { defineMethod, type RpcMethod } from '../core'
import { SkillDiscoveryTargetSchema } from '../../../../shared/skills'
import { BundledSkillInstallRequestSchema } from '../../../../shared/bundled-skill-install'
import { installBundledSkillsForRequest } from '../../../skills/bundled-skill-install-service'
import {
  discoverSkillsOnTarget,
  resolveSkillDiscoveryTarget
} from '../../../skills/skill-discovery-target'

export const SKILL_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'skills.discover',
    params: SkillDiscoveryTargetSchema.default({}),
    handler: async (params, { runtime }) => {
      // Why: the executing runtime owns WSL project preferences. Remote callers
      // send worktree identity only; trusting their projectRuntime absence
      // would scan this host's native filesystem for a WSL-configured project.
      const target = params.projectRuntime
        ? params
        : {
            ...params,
            projectRuntime: runtime.resolveProjectRuntimeForWorktree(params.worktreeId)
          }
      return discoverSkillsOnTarget(resolveSkillDiscoveryTarget(target), runtime.listRepos())
    }
  }),
  defineMethod({
    name: 'skills.installBundled',
    params: BundledSkillInstallRequestSchema.default({}),
    // Why: `orca skills install` must copy the same bytes, with the same backup and
    // lock-file rules, as the settings button, so it reuses the app's installer.
    handler: async (params) => installBundledSkillsForRequest(params)
  })
]
