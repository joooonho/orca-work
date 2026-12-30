import { describe, expect, it } from 'vitest'
import { getAutomationRuleFilePath } from './automation-rule-file'

describe('getAutomationRuleFilePath', () => {
  it('points at the agent rule file inside a folder workspace', () => {
    expect(
      getAutomationRuleFilePath(
        { workspaceId: 'folder:fw-1', agentId: 'claude' },
        '/docs/assistant'
      )
    ).toBe('/docs/assistant/CLAUDE.md')
    expect(
      getAutomationRuleFilePath({ workspaceId: 'folder:fw-1', agentId: 'codex' }, '/docs/assistant')
    ).toBe('/docs/assistant/AGENTS.md')
  })

  it('normalizes Windows paths to forward slashes, which Windows accepts', () => {
    expect(
      getAutomationRuleFilePath(
        { workspaceId: 'folder:fw-1', agentId: 'claude' },
        'C:\\docs\\assistant'
      )
    ).toBe('C:/docs/assistant/CLAUDE.md')
  })

  it('stays silent for worktree automations, where the repo already owns its rule file', () => {
    expect(
      getAutomationRuleFilePath({ workspaceId: 'repo-1::/repo/wt', agentId: 'claude' }, '/repo/wt')
    ).toBeNull()
  })

  it('returns null without a workspace path or for agents with no known rule file', () => {
    expect(
      getAutomationRuleFilePath({ workspaceId: 'folder:fw-1', agentId: 'claude' }, null)
    ).toBeNull()
    expect(
      getAutomationRuleFilePath({ workspaceId: 'folder:fw-1', agentId: 'opencode' }, '/docs')
    ).toBeNull()
  })
})
