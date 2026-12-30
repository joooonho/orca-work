import type { DesktopPetSnapshot } from './desktop-pet-snapshot'
import type { ResolvedDesktopPetSkin } from './desktop-pet-skin'

type Rect = { x: number; y: number; width: number; height: number }

export type DesktopPetGeometry = { bounds: Rect; workArea: Rect }
export type DesktopPetPanelLayout = {
  petOffset: { x: number; y: number }
  panelAbove: boolean
}
export type DesktopPetSkinSummary = {
  id: string
  name: string
  bundled: boolean
}
export type DesktopPetInitialState = {
  snapshot: DesktopPetSnapshot | null
  skin: ResolvedDesktopPetSkin
  geometry: DesktopPetGeometry | null
  language: string | null
}
