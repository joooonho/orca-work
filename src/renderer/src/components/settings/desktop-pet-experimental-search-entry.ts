import { translate } from '@/i18n/i18n'
import type { SettingsSearchEntry } from './settings-search'
import { translateSearchKeyword } from './settings-search-keywords'

export function getDesktopPetExperimentalSearchEntry(): SettingsSearchEntry {
  return {
    title: translate('desktopPet.settings.title', 'Desktop pet'),
    description: translate(
      'desktopPet.settings.description',
      'A character that wanders your whole desktop and shows what your agents are doing.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.experimental.search.0d24759f14',
        'experimental'
      ),
      ...translateSearchKeyword('desktopPet.settings.keyword.pet', 'pet'),
      ...translateSearchKeyword('desktopPet.settings.keyword.desktop', 'desktop'),
      ...translateSearchKeyword('desktopPet.settings.keyword.skin', 'skin'),
      ...translateSearchKeyword('desktopPet.settings.keyword.character', 'character')
    ]
  }
}
