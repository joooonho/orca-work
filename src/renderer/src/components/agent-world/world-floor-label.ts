import { translate } from '@/i18n/i18n'
import { COMMON_FLOOR_LABEL, type WorldFloor } from '../../../../shared/agent-world-model'

/** The layout names the shared floor in English; show it in the UI language. */
export function floorDisplayLabel(floor: WorldFloor): string {
  if (floor.kind !== 'common') {
    return floor.label
  }
  const common = translate('agentWorld.commonFloor', 'Common floor')
  return floor.label.replace(COMMON_FLOOR_LABEL, common)
}
