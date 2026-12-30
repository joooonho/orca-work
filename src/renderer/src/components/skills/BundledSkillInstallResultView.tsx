import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type {
  BundledSkillInstallOutcome,
  BundledSkillInstallResult
} from '../../../../shared/bundled-skill-install'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'

function statusText(outcome: BundledSkillInstallOutcome): string {
  switch (outcome.status) {
    case 'installed':
      return translate('auto.components.skills.BundledSkillInstallResult.installed', 'Installed')
    case 'unchanged':
      return translate(
        'auto.components.skills.BundledSkillInstallResult.unchanged',
        'Already up to date'
      )
    case 'failed':
      return translate('auto.components.skills.BundledSkillInstallResult.failed', 'Failed')
  }
}

function PathLine({ label, path }: { label: string; path: string }): React.JSX.Element {
  return (
    <li className="flex min-w-0 gap-1.5">
      <span className="shrink-0">{label}</span>
      <code className="min-w-0 break-all font-mono">{path}</code>
    </li>
  )
}

function OutcomeRow({ outcome }: { outcome: BundledSkillInstallOutcome }): React.JSX.Element {
  const failed = outcome.status === 'failed'
  return (
    <li className="space-y-1">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
        {failed ? (
          <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
        ) : (
          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
        )}
        <span className="font-mono">{outcome.name}</span>
        <span className={cn('font-normal', failed ? 'text-destructive' : 'text-muted-foreground')}>
          {statusText(outcome)}
        </span>
      </div>
      <ul className="space-y-0.5 pl-5 text-[11px] leading-snug text-muted-foreground">
        {outcome.canonicalPath ? (
          <PathLine
            label={translate('auto.components.skills.BundledSkillInstallResult.copy', 'Copy:')}
            path={outcome.canonicalPath}
          />
        ) : null}
        {outcome.aliasPaths.map((path) => (
          <PathLine
            key={path}
            label={translate('auto.components.skills.BundledSkillInstallResult.link', 'Link:')}
            path={path}
          />
        ))}
        {outcome.copyPaths.map((path) => (
          <PathLine
            key={path}
            label={translate(
              'auto.components.skills.BundledSkillInstallResult.extraCopy',
              'Copy (links unavailable):'
            )}
            path={path}
          />
        ))}
        {outcome.backups.map((backup) => (
          <PathLine
            key={backup.originalPath}
            label={translate(
              'auto.components.skills.BundledSkillInstallResult.backup',
              'Backed up to:'
            )}
            path={backup.backupPath}
          />
        ))}
        {outcome.error ? (
          <li className="whitespace-pre-wrap break-all text-destructive">{outcome.error}</li>
        ) : null}
      </ul>
    </li>
  )
}

export function BundledSkillInstallResultView({
  result,
  error,
  className
}: {
  result: BundledSkillInstallResult | null
  error: string | null
  className?: string
}): React.JSX.Element | null {
  if (error) {
    return <p className={cn('text-[12px] text-destructive', className)}>{error}</p>
  }
  if (!result) {
    return null
  }
  const lockFile = result.lockFile
  return (
    <div
      className={cn('space-y-2 rounded-md border border-border/60 bg-muted/20 p-3', className)}
      data-bundled-skill-install-result=""
    >
      <ul className="space-y-2">
        {result.skills.map((outcome) => (
          <OutcomeRow key={outcome.name} outcome={outcome} />
        ))}
      </ul>
      {lockFile ? (
        <p className="text-[11px] leading-snug text-muted-foreground">
          {lockFile.error
            ? translate(
                'auto.components.skills.BundledSkillInstallResult.lockError',
                'Left the skills lock file unchanged: {{value0}}',
                { value0: lockFile.error }
              )
            : translate(
                'auto.components.skills.BundledSkillInstallResult.lockEdited',
                'Removed {{value0}} from the skills lock file so `npx skills update` cannot replace them. Backup: {{value1}}',
                {
                  value0: lockFile.removedEntries.join(', '),
                  value1: lockFile.backupPath ?? ''
                }
              )}
        </p>
      ) : null}
    </div>
  )
}
