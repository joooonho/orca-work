import { ShieldQuestionMark } from 'lucide-react'
import type { OrchestrationPermissionAnswers } from '../../../../shared/types'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '../../store'
import { Label } from '../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

const DEFAULT_ANSWERS: OrchestrationPermissionAnswers = 'allow-and-deny'

/** Setting for 59 PR-5: what a coordinator may answer on its worker's held permission prompt. */
export function OrchestrationWorkerPermissionSetting(): React.JSX.Element {
  const value = useAppStore(
    (s) => s.settings?.orchestrationWorkerPermissionAnswers ?? DEFAULT_ANSWERS
  )
  const updateSettings = useAppStore((s) => s.updateSettings)
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-2">
          <ShieldQuestionMark className="size-4 text-muted-foreground" />
          <Label>
            {translate(
              'auto.components.settings.OrchestrationWorkerPermissionSetting.ce379edf4b',
              'Worker permission prompts'
            )}
          </Label>
        </div>
        <p className="text-xs text-muted-foreground">
          {translate(
            'auto.components.settings.OrchestrationWorkerPermissionSetting.0323dc560f',
            "When a dispatched Claude worker hits a permission prompt, Orca holds it for about 110 seconds so the coordinator can answer. The prompt stays on the worker's screen and the first answer wins."
          )}
        </p>
      </div>
      <Select
        value={value}
        onValueChange={(next) =>
          void updateSettings({
            orchestrationWorkerPermissionAnswers: next as OrchestrationPermissionAnswers
          })
        }
      >
        <SelectTrigger size="sm" className="h-7 w-[240px] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="allow-and-deny">
            {translate(
              'auto.components.settings.OrchestrationWorkerPermissionSetting.abf4d30e90',
              'Coordinator may allow or deny'
            )}
          </SelectItem>
          <SelectItem value="deny-only">
            {translate(
              'auto.components.settings.OrchestrationWorkerPermissionSetting.b01abeda18',
              'Coordinator may only deny'
            )}
          </SelectItem>
          <SelectItem value="off">
            {translate(
              'auto.components.settings.OrchestrationWorkerPermissionSetting.65135d7a49',
              'Off: only you answer'
            )}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
