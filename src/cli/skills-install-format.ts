import type {
  BundledSkillInstallOutcome,
  BundledSkillInstallResult
} from '../shared/bundled-skill-install'

function outcomeLines(outcome: BundledSkillInstallOutcome): string[] {
  const status =
    outcome.status === 'installed'
      ? 'installed'
      : outcome.status === 'unchanged'
        ? 'already up to date'
        : `failed: ${outcome.error ?? 'unknown error'}`
  return [
    `${outcome.name}: ${status}`,
    ...(outcome.canonicalPath ? [`  copy: ${outcome.canonicalPath}`] : []),
    ...outcome.aliasPaths.map((path) => `  link: ${path}`),
    ...outcome.copyPaths.map((path) => `  copy (links unavailable): ${path}`),
    ...outcome.backups.map(
      (backup) => `  backed up ${backup.originalPath} -> ${backup.backupPath}`
    ),
    // Why: a partial failure still placed the canonical copy; the error explains the rest.
    ...(outcome.status === 'failed' || !outcome.error ? [] : [`  warning: ${outcome.error}`])
  ]
}

export function formatBundledSkillInstall(result: BundledSkillInstallResult): string {
  const lines = result.skills.flatMap(outcomeLines)
  const lock = result.lockFile
  if (lock?.error) {
    lines.push(`skills lock: left unchanged (${lock.error}): ${lock.path}`)
  } else if (lock) {
    const backup = lock.backupPath ? ` (backup: ${lock.backupPath})` : ''
    lines.push(`skills lock: removed ${lock.removedEntries.join(', ')} from ${lock.path}${backup}`)
  }
  return lines.length > 0 ? lines.join('\n') : '(no skills installed)'
}
