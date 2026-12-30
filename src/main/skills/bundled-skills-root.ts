import { app } from 'electron'
import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { BUNDLED_SKILL_NAME_PATTERN } from '../../shared/bundled-skill-install'

// Why: `Resources/skills` already holds the identity JSON, so the package bytes
// ship beside it under a name that cannot collide (see electron-builder config).
export const BUNDLED_SKILLS_RESOURCE_DIRECTORY = 'bundled-skills'

export function resolveBundledSkillsRoot(): string {
  return app.isPackaged
    ? join(process.resourcesPath, BUNDLED_SKILLS_RESOURCE_DIRECTORY)
    : resolve(process.cwd(), 'skills')
}

export async function listBundledSkillNames(bundleRoot: string): Promise<string[]> {
  const entries = await readdir(bundleRoot, { withFileTypes: true }).catch(() => [])
  const names: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !BUNDLED_SKILL_NAME_PATTERN.test(entry.name)) {
      continue
    }
    const skillFile = await stat(join(bundleRoot, entry.name, 'SKILL.md')).catch(() => null)
    if (skillFile?.isFile()) {
      names.push(entry.name)
    }
  }
  return names.sort((left, right) => left.localeCompare(right, 'en'))
}
