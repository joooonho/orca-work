import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(fileURLToPath(new URL('../../../../../', import.meta.url)))
const rendererRoot = path.join(repoRoot, 'src/renderer/src')
const componentsRoot = path.join(rendererRoot, 'components')

// Why: each caller must hand the panel bundled skill names; a new caller should be
// reviewed here so it cannot reintroduce a terminal command or a network fetch.
const panelCallers = new Map<string, string>([
  [
    'src/renderer/src/components/emulator-pane/MobileEmulatorAgentSetupGuideSteps.tsx',
    'skillNames={[ORCA_CLI_SKILL_NAME]}'
  ],
  [
    'src/renderer/src/components/feature-wall/BrowserUseSkillSetupCard.tsx',
    'skillNames={[ORCA_CLI_SKILL_NAME]}'
  ],
  [
    'src/renderer/src/components/floating-terminal/FloatingTerminalOrchestrationDialog.tsx',
    'skillNames={[ORCHESTRATION_SKILL_NAME]}'
  ],
  [
    'src/renderer/src/components/settings/BrowserUseSkillStep.tsx',
    'skillNames={[ORCA_CLI_SKILL_NAME]}'
  ],
  ['src/renderer/src/components/settings/CliSection.tsx', 'skillNames={[ORCA_CLI_SKILL_NAME]}'],
  [
    'src/renderer/src/components/settings/ComputerUseSkillSetupPanel.tsx',
    'skillNames={[COMPUTER_USE_SKILL_NAME]}'
  ],
  [
    'src/renderer/src/components/settings/EphemeralVmsPane.tsx',
    'skillNames={[EPHEMERAL_VMS_SKILL_NAME]}'
  ],
  // Why: a legacy-only Linear install refreshes the legacy name, so the name comes from the shared resolver.
  [
    'src/renderer/src/components/settings/LinearAgentSkillPane.tsx',
    'skillNames={[updateTarget.skillName]}'
  ],
  [
    'src/renderer/src/components/settings/MobileEmulatorAgentControlRow.tsx',
    'skillNames={[ORCA_CLI_SKILL_NAME]}'
  ],
  [
    'src/renderer/src/components/settings/OrchestrationPane.tsx',
    'skillNames={[ORCHESTRATION_SKILL_NAME]}'
  ],
  [
    'src/renderer/src/components/settings/OrchestrationSetupCard.tsx',
    'skillNames={[ORCHESTRATION_SKILL_NAME]}'
  ],
  ['src/renderer/src/components/sidebar/LinearAgentSkillSetupDialog.tsx', 'skillNames={skillNames}']
])

function relativeRepoPath(filePath: string): string {
  return path.relative(repoRoot, filePath).split(path.sep).join('/')
}

function productionSources(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const entryPath = path.join(dir, entry)
    if (statSync(entryPath).isDirectory()) {
      found.push(...productionSources(entryPath))
    } else if (/\.tsx?$/.test(entryPath) && !entryPath.includes('.test.')) {
      found.push(entryPath)
    }
  }
  return found
}

function panelBlocks(source: string): string[] {
  return source.match(/<AgentSkillSetupPanel\b[\s\S]*?\n\s*\/>/g) ?? []
}

describe('AgentSkillSetupPanel bundled-install call sites', () => {
  it('routes every production panel caller through bundled skill names', () => {
    const callers = productionSources(componentsRoot)
      .filter((filePath) => readFileSync(filePath, 'utf8').includes('<AgentSkillSetupPanel'))
      .map(relativeRepoPath)
      .sort()
    expect(callers).toEqual([...panelCallers.keys()].sort())

    for (const [relativePath, expected] of panelCallers) {
      const blocks = panelBlocks(readFileSync(path.join(repoRoot, relativePath), 'utf8'))
      expect(blocks.length, `${relativePath} renders the panel`).toBeGreaterThan(0)
      for (const block of blocks) {
        expect(block, relativePath).toContain(expected)
        expect(block, relativePath).not.toMatch(/\b(command|installedCommand|terminal\w*)=/)
      }
    }
  })

  it('keeps npx skill commands out of every renderer install and update path', () => {
    for (const filePath of productionSources(rendererRoot)) {
      const source = readFileSync(filePath, 'utf8')
      const relativePath = relativeRepoPath(filePath)
      expect(source, relativePath).not.toMatch(/npx skills (add|update)\s+[\w$@{]/)
      expect(source, relativePath).not.toContain('ORCA_SKILLS_REPOSITORY_URL')
    }
  })
})
