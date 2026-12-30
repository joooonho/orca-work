import { translate } from '@/i18n/i18n'
import type { DesktopPetState } from '../../../../shared/desktop-pet-skin'

export function petStateLabel(state: DesktopPetState): string {
  switch (state) {
    case 'idle':
      return translate('desktopPet.state.idle', 'Idle')
    case 'walking':
      return translate('desktopPet.state.walking', 'Walking / driving')
    case 'working':
      return translate('desktopPet.state.working', 'Working')
    case 'attention':
      return translate('desktopPet.state.attention', 'Needs me')
    case 'celebrate':
      return translate('desktopPet.state.celebrate', 'Done / celebrate')
    case 'sleeping':
      return translate('desktopPet.state.sleeping', 'Sleeping')
  }
}

export function movementLabel(movement: string): string {
  switch (movement) {
    case 'walk':
      return translate('desktopPet.movement.walk', 'Walk / drive along the bottom')
    case 'roam':
      return translate('desktopPet.movement.roam', 'Roam anywhere')
    default:
      return translate('desktopPet.movement.stay', 'Stay put')
  }
}

export function effectLabel(effect: string): string {
  switch (effect) {
    case 'bob':
      return translate('desktopPet.effect.bob', 'Bob')
    case 'bounce':
      return translate('desktopPet.effect.bounce', 'Bounce')
    case 'shake':
      return translate('desktopPet.effect.shake', 'Shake')
    case 'flash':
      return translate('desktopPet.effect.flash', 'Flash')
    default:
      return translate('desktopPet.effect.none', 'None')
  }
}
