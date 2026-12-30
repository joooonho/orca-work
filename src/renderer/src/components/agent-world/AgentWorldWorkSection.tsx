import { translate } from '@/i18n/i18n'
import {
  residentDisplayName,
  type WorldLayout,
  type WorldResident,
  type WorldRole
} from '../../../../shared/agent-world-model'
import { STATE_COLORS } from './character-appearance'

function roleLabel(role: WorldRole): string {
  switch (role) {
    case 'pm':
      return translate('agentWorld.role.pm', 'PM')
    case 'pm-staff':
      return translate('agentWorld.role.pmStaff', 'PM session')
    case 'project':
      return translate('agentWorld.role.project', 'Project agent')
    case 'sub':
      return translate('agentWorld.role.sub', 'Sub-agent')
  }
}

function Heading({ children }: { children: string }): React.JSX.Element {
  return (
    <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-white/50">
      {children}
    </span>
  )
}

function ResidentButton({
  resident,
  onSelect
}: {
  resident: WorldResident
  onSelect: (paneKey: string) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="flex items-center gap-1.5 rounded px-1 py-0.5 text-left text-[12px] text-white/85 hover:bg-white/10"
      onClick={() => onSelect(resident.paneKey)}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: STATE_COLORS[resident.card.dotState] }}
      />
      <span className="truncate">{residentDisplayName(resident.card)}</span>
    </button>
  )
}

/** Work context for the selected agent: role, Work, and (for a PM) its projects and sessions. */
export function AgentWorldWorkSection({
  resident,
  layout,
  onSelect
}: {
  resident: WorldResident
  layout: WorldLayout
  onSelect: (paneKey: string) => void
}): React.JSX.Element {
  const work = layout.floors.find((f) => f.work?.id === resident.card.workId)?.work
  const children = layout.residents.filter((r) => r.card.parentPaneKey === resident.paneKey)
  const parent = layout.residents.find((r) => r.paneKey === resident.card.parentPaneKey)
  const sessions =
    resident.role === 'pm'
      ? layout.residents.filter((r) => r.role === 'pm-staff' && r.card.workId === work?.id)
      : []

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="rounded bg-white/15 px-1.5 py-0.5 font-semibold">
          {roleLabel(resident.role)}
        </span>
        {work ? (
          <span className="flex items-center gap-1 text-white/80">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: work.color ?? '#9ca3af' }}
            />
            {work.name}
          </span>
        ) : (
          <span className="text-white/60">{translate('agentWorld.noWork', 'Not in a Work')}</span>
        )}
      </div>
      {resident.role === 'pm' && work ? (
        <div className="flex flex-col gap-1">
          <Heading>{translate('agentWorld.details.projects', 'Projects')}</Heading>
          {work.projects.length === 0 ? (
            <span className="text-[12px] text-white/60">—</span>
          ) : (
            work.projects.map((project) => {
              const agents = layout.residents.filter(
                (r) => r.card.worktreeId === project.worktreeId && r.role === 'project'
              )
              return (
                <div key={project.worktreeId} className="flex flex-col">
                  <span className="truncate text-[12px] text-white/90">
                    {project.repoName} · {project.worktreeName}
                  </span>
                  <div className="flex flex-wrap pl-2">
                    {agents.map((agent) => (
                      <ResidentButton key={agent.paneKey} resident={agent} onSelect={onSelect} />
                    ))}
                  </div>
                </div>
              )
            })
          )}
          <Heading>{translate('agentWorld.details.sessions', 'Document-box sessions')}</Heading>
          <span className="text-[11px] text-white/60">
            {work.documentFolders.map((folder) => folder.name).join(', ') || '—'}
          </span>
          <div className="flex flex-wrap">
            {sessions.map((session) => (
              <ResidentButton key={session.paneKey} resident={session} onSelect={onSelect} />
            ))}
          </div>
        </div>
      ) : null}
      {parent ? (
        <div className="flex flex-col gap-1">
          <Heading>{translate('agentWorld.details.parent', 'Spawned by')}</Heading>
          <ResidentButton resident={parent} onSelect={onSelect} />
        </div>
      ) : null}
      {children.length > 0 ? (
        <div className="flex flex-col gap-1">
          <Heading>{translate('agentWorld.details.subAgents', 'Sub-agents')}</Heading>
          <div className="flex flex-wrap">
            {children.map((child) => (
              <ResidentButton key={child.paneKey} resident={child} onSelect={onSelect} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
