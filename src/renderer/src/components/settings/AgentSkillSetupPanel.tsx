import { useCallback, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Download, Loader2, RefreshCw } from 'lucide-react'
import { IntegrationStatusPill } from '../integration-status-pill'
import { SkillFreshnessStatusPill } from '../skills/SkillFreshnessStatusPill'
import { BundledSkillInstallResultView } from '../skills/BundledSkillInstallResultView'
import { Button } from '../ui/button'
import { useBundledSkillInstall } from '@/hooks/useBundledSkillInstall'
import { notifyInstalledAgentSkillsChanged } from '@/hooks/useInstalledAgentSkills'
import { useMountedRef } from '@/hooks/useMountedRef'
import { isOrcaCliAvailableOnPath } from '@/lib/agent-skill-cli-prerequisite'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'

type AgentSkillSetupPanelVariant = 'card' | 'inline'
type SkillPrerequisiteStatus = Awaited<ReturnType<typeof window.api.cli.getInstallStatus>>

type AgentSkillSetupPanelProps = {
  title: string
  description: ReactNode
  // Why: the app copies its own bundled skill folders; no shell command or
  // network fetch is involved, so the panel takes names instead of a command.
  skillNames: readonly string[]
  // Why: WSL agents read skills inside the distro, which the host installer
  // cannot write yet; the panel says so instead of offering a broken install.
  runtime?: 'host' | 'wsl'
  installed: boolean
  loading: boolean
  error: string | null
  installDisabled?: boolean
  leading?: ReactNode
  icon?: ReactNode
  variant?: AgentSkillSetupPanelVariant
  className?: string
  // Why: when an enclosing surface (e.g. a modal) already shows the title and
  // status, hide the panel's own header row to avoid a duplicate heading.
  hideHeader?: boolean
  preInstallNotice?: ReactNode
  getPrerequisiteStatus?: () => Promise<SkillPrerequisiteStatus>
  isPrerequisiteAvailable?: (status: SkillPrerequisiteStatus) => boolean
  onBeforeInstall?: () => void | Promise<void>
  showInstallWhenInstalled?: boolean
  showRecheckWhenInstalled?: boolean
  installLabel?: string
  installedInstallLabel?: string
  // Why: defaults to 'outline' so settings panels stay unchanged; modals that make
  // Install the sole footer CTA pass 'default' for a filled primary hierarchy.
  installVariant?: ComponentProps<typeof Button>['variant']
  actionHint?: ReactNode
  openingHint?: ReactNode
  footer?: ReactNode
  onRecheck: () => void | Promise<unknown>
  // Why: when set, the installed pill reflects skill freshness and Re-check also
  // refreshes the freshness inventory. Callers omit it for non-local runtimes,
  // which the local-host-only freshness scan cannot vouch for.
  freshnessSkillName?: string
}

export function AgentSkillSetupPanel({
  title,
  description,
  skillNames,
  runtime = 'host',
  installed,
  loading,
  error,
  installDisabled = false,
  leading,
  icon,
  variant = 'card',
  className,
  hideHeader = false,
  preInstallNotice,
  getPrerequisiteStatus,
  isPrerequisiteAvailable = isOrcaCliAvailableOnPath,
  onBeforeInstall,
  showInstallWhenInstalled = true,
  showRecheckWhenInstalled = true,
  installLabel = 'Install',
  installedInstallLabel = 'Update',
  installVariant = 'outline',
  actionHint,
  openingHint,
  footer,
  onRecheck,
  freshnessSkillName
}: AgentSkillSetupPanelProps): React.JSX.Element {
  const [preparing, setPreparing] = useState(false)
  const bundledInstall = useBundledSkillInstall()
  const busy = preparing || bundledInstall.installing
  const wslUnsupported = runtime === 'wsl'
  const [preInstallNoticeVisible, setPreInstallNoticeVisible] = useState(
    Boolean(preInstallNotice && !installed)
  )
  const mountedRef = useMountedRef()
  const readPrerequisiteStatus = useCallback(
    () => (getPrerequisiteStatus ?? window.api.cli.getInstallStatus)(),
    [getPrerequisiteStatus]
  )

  useEffect(() => {
    if (!preInstallNotice) {
      setPreInstallNoticeVisible(false)
      return
    }

    let canceled = false
    const refreshCliNotice = async (): Promise<void> => {
      try {
        const status = await readPrerequisiteStatus()
        if (!canceled) {
          setPreInstallNoticeVisible(!isPrerequisiteAvailable(status))
        }
      } catch {
        if (!canceled) {
          setPreInstallNoticeVisible(true)
        }
      }
    }

    void refreshCliNotice()
    window.addEventListener('focus', refreshCliNotice)
    return () => {
      canceled = true
      window.removeEventListener('focus', refreshCliNotice)
    }
  }, [isPrerequisiteAvailable, preInstallNotice, readPrerequisiteStatus])

  const refreshPreInstallNotice = async (): Promise<void> => {
    if (!preInstallNotice) {
      return
    }
    try {
      const status = await readPrerequisiteStatus()
      if (mountedRef.current) {
        setPreInstallNoticeVisible(!isPrerequisiteAvailable(status))
      }
    } catch {
      if (mountedRef.current) {
        setPreInstallNoticeVisible(true)
      }
    }
  }

  const runInstall = async (): Promise<void> => {
    if (busy) {
      return
    }
    setPreparing(true)
    try {
      await onBeforeInstall?.()
      await refreshPreInstallNotice()
    } catch {
      if (mountedRef.current) {
        setPreparing(false)
      }
      return
    }
    if (!mountedRef.current) {
      return
    }
    setPreparing(false)
    if (await bundledInstall.install(skillNames)) {
      await onRecheck()
    }
  }

  const actionRow = (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {!installed || showInstallWhenInstalled ? (
        <Button
          type="button"
          variant={installVariant}
          size="sm"
          onClick={() => void runInstall()}
          disabled={installDisabled || wslUnsupported || busy}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {preparing
            ? translate('auto.components.settings.AgentSkillSetupPanel.5f818f12ab', 'Preparing...')
            : bundledInstall.installing
              ? translate(
                  'auto.components.settings.AgentSkillSetupPanel.installing',
                  'Installing...'
                )
              : installed
                ? installedInstallLabel
                : installLabel}
        </Button>
      ) : null}
      {!installed || showRecheckWhenInstalled ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5"
          onClick={() => {
            void onRecheck()
            if (freshnessSkillName) {
              notifyInstalledAgentSkillsChanged()
            }
          }}
          disabled={loading}
        >
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          {translate('auto.components.settings.AgentSkillSetupPanel.c689392435', 'Re-check')}
        </Button>
      ) : null}
      {busy ? (
        <p className="basis-full text-[12px] leading-snug text-muted-foreground">
          {openingHint ??
            translate(
              'auto.components.settings.AgentSkillSetupPanel.installingHint',
              'Copying the skills bundled with this app.'
            )}
        </p>
      ) : null}
      {wslUnsupported ? (
        <p className="basis-full text-[12px] leading-snug text-muted-foreground">
          {translate(
            'auto.components.settings.AgentSkillSetupPanel.wslUnsupported',
            'Installing skills into WSL is not supported yet. Switch the agent runtime to this device to install the skills bundled with Orca.'
          )}
        </p>
      ) : null}
    </div>
  )

  return (
    <div
      className={cn(
        'min-w-0',
        variant === 'card' ? 'rounded-xl border border-border bg-muted/20' : null,
        className
      )}
    >
      <div className={variant === 'card' ? 'p-5' : 'pt-1.5'}>
        {hideHeader ? (
          error ? (
            <p className="text-[12px] text-destructive">{error}</p>
          ) : null
        ) : (
          <div className="flex items-center gap-4">
            {leading}
            {icon ? (
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground">
                {icon}
              </div>
            ) : null}
            <div className="min-w-0 flex-1 self-center">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-[15px] font-semibold leading-tight text-foreground">{title}</h3>
                {loading && !installed ? (
                  <IntegrationStatusPill tone="neutral">
                    {translate(
                      'auto.components.settings.AgentSkillSetupPanel.68a468752e',
                      'Checking...'
                    )}
                  </IntegrationStatusPill>
                ) : installed ? (
                  freshnessSkillName ? (
                    <SkillFreshnessStatusPill skillName={freshnessSkillName} />
                  ) : (
                    <IntegrationStatusPill tone="connected">
                      {translate(
                        'auto.components.settings.AgentSkillSetupPanel.9fcebceb2a',
                        'Installed'
                      )}
                    </IntegrationStatusPill>
                  )
                ) : (
                  <IntegrationStatusPill tone="attention">
                    {translate(
                      'auto.components.settings.AgentSkillSetupPanel.5289300939',
                      'Not installed'
                    )}
                  </IntegrationStatusPill>
                )}
              </div>
              {error ? <p className="mt-1 text-[12px] text-destructive">{error}</p> : null}
            </div>
          </div>
        )}
        <div className={cn('max-w-none', hideHeader ? null : 'mt-3')}>
          <p className="text-[13px] leading-snug text-muted-foreground">{description}</p>
          {actionRow}
          <BundledSkillInstallResultView
            className="mt-3"
            result={bundledInstall.result}
            error={bundledInstall.error}
          />
          {actionHint ? <div className="mt-2">{actionHint}</div> : null}
          {!installed && preInstallNotice && preInstallNoticeVisible ? (
            <p className="mt-3 text-[12px] leading-snug text-muted-foreground">
              {preInstallNotice}
            </p>
          ) : null}
        </div>
        {footer ? <div className="mt-5 border-t border-border/60 pt-5">{footer}</div> : null}
      </div>
    </div>
  )
}
