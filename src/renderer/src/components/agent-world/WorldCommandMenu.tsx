import { useEffect, useState } from 'react'
import { ExternalLink, MessageSquareText, MonitorPlay, Plus, Square } from 'lucide-react'
import type { WorldLayout } from '../../../../shared/agent-world-model'
import { residentDisplayName } from '../../../../shared/agent-world-model'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { agentMenuItems, type AgentMenuItemId } from './world-commands'
import type { WorldCommands } from './useWorldCommands'

const MENU_WIDTH = 272
const MENU_MAX_HEIGHT = 260

const ITEM_ICON: Record<AgentMenuItemId, typeof Square> = {
  instruct: MessageSquareText,
  reveal: ExternalLink,
  monitor: MonitorPlay,
  interrupt: Square
}

function itemLabel(id: AgentMenuItemId): string {
  switch (id) {
    case 'instruct':
      return translate('agentWorld.command.sendInstruction', 'Send instruction')
    case 'reveal':
      return translate('agentWorld.command.openInOrca', 'Open in Orca')
    case 'monitor':
      return translate('agentWorld.command.openMonitor', 'Open monitor panel')
    case 'interrupt':
      return translate('agentWorld.command.interrupt', 'Interrupt (Ctrl+C)')
  }
}

function reasonText(reason: string): string {
  switch (reason) {
    case 'subAgent':
      return translate(
        'agentWorld.command.reasonSubAgent',
        'Sub-agents have no terminal of their own'
      )
    case 'demo':
      return translate('agentWorld.command.reasonDemo', 'Not available in demo mode')
    case 'notRunning':
      return translate('agentWorld.command.reasonNotRunning', 'Nothing is running right now')
    default:
      return translate('agentWorld.command.reasonNoTerminal', 'Its terminal pane is closed')
  }
}

type Mode = 'menu' | 'instruct' | 'confirm-interrupt'

/** Right-click menu for an agent or an empty desk; destructive steps ask first. */
export function WorldCommandMenu({
  commands,
  layout,
  demo,
  onReveal,
  onMonitor
}: {
  commands: WorldCommands
  layout: WorldLayout
  demo: boolean
  onReveal: (paneKey: string) => void
  onMonitor: (paneKey: string) => void
}): React.JSX.Element | null {
  const { menu, close, run } = commands
  const [mode, setMode] = useState<Mode>('menu')
  const [text, setText] = useState('')
  useEffect(() => {
    if (!menu) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        close()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu, close])
  if (!menu) {
    return null
  }
  const left = Math.min(menu.x, window.innerWidth - MENU_WIDTH - 8)
  const top = Math.min(menu.y, window.innerHeight - MENU_MAX_HEIGHT - 8)
  const resident =
    menu.kind === 'agent' ? layout.residents.find((r) => r.paneKey === menu.paneKey) : undefined
  const finish = (): void => {
    setMode('menu')
    setText('')
    close()
  }
  const send = (): void => {
    if (resident && run({ kind: 'send-instruction', paneKey: resident.paneKey, text })) {
      finish()
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onMouseDown={finish}
        onContextMenu={(event) => {
          event.preventDefault()
          finish()
        }}
      />
      <div
        className="dark fixed z-50 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl"
        style={{ left, top, width: MENU_WIDTH }}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="px-2 pt-1.5 pb-1">
          <div className="truncate text-sm font-medium">
            {resident
              ? residentDisplayName(resident.card)
              : translate('agentWorld.command.emptyDesk', 'Empty desk')}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {resident
              ? `${resident.card.repoName} · ${resident.card.worktreeName}`
              : menu.kind === 'desk'
                ? menu.desk.label
                : ''}
          </div>
        </div>
        {menu.kind === 'desk' ? (
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => {
              run({ kind: 'start-session', worktreeId: menu.desk.worktreeId })
              finish()
            }}
          >
            <Plus />
            {translate('agentWorld.command.startSession', 'Start new Claude session here')}
          </Button>
        ) : null}
        {resident && mode === 'menu'
          ? agentMenuItems(resident, demo).map((item) => {
              const Icon = ITEM_ICON[item.id]
              return (
                <Button
                  key={item.id}
                  variant="ghost"
                  size="sm"
                  disabled={!item.enabled}
                  title={item.reason ? reasonText(item.reason) : undefined}
                  className="w-full justify-start"
                  onClick={() => {
                    if (item.id === 'instruct') {
                      setMode('instruct')
                    } else if (item.id === 'interrupt') {
                      setMode('confirm-interrupt')
                    } else {
                      finish()
                      ;(item.id === 'reveal' ? onReveal : onMonitor)(resident.paneKey)
                    }
                  }}
                >
                  <Icon />
                  {itemLabel(item.id)}
                </Button>
              )
            })
          : null}
        {resident && mode === 'instruct' ? (
          <div className="flex flex-col gap-1.5 p-1">
            <Textarea
              autoFocus
              rows={3}
              value={text}
              placeholder={translate('agentWorld.command.placeholder', 'What should it do next?')}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                // Why: Enter sends like a chat box; Shift+Enter keeps a newline.
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  send()
                }
              }}
            />
            <div className="flex justify-end gap-1.5">
              <Button variant="ghost" size="sm" onClick={finish}>
                {translate('agentWorld.command.cancel', 'Cancel')}
              </Button>
              <Button size="sm" disabled={!text.trim()} onClick={send}>
                {translate('agentWorld.command.send', 'Send')}
              </Button>
            </div>
          </div>
        ) : null}
        {resident && mode === 'confirm-interrupt' ? (
          <div className="flex flex-col gap-1.5 p-2 text-xs">
            <p>
              {translate(
                'agentWorld.command.interruptConfirm',
                'Interrupt this agent? Its current turn stops.'
              )}
            </p>
            <div className="flex justify-end gap-1.5">
              <Button variant="ghost" size="sm" onClick={finish}>
                {translate('agentWorld.command.cancel', 'Cancel')}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  run({ kind: 'interrupt', paneKey: resident.paneKey })
                  finish()
                }}
              >
                {translate('agentWorld.command.interruptAction', 'Interrupt')}
              </Button>
            </div>
          </div>
        ) : null}
        {demo ? (
          <div className="px-2 pt-1 pb-1.5 text-[11px] text-muted-foreground">
            {translate('agentWorld.command.demoNote', 'Demo: only the demo office changes.')}
          </div>
        ) : null}
      </div>
    </>
  )
}
