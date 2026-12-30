import { createContext, createRef, useContext, type RefObject } from 'react'
import type * as THREE from 'three'
import { MAX_WORLD_FLOORS } from '../../../../shared/agent-world-model'

/**
 * Floor slabs that may hide DOM labels. Html overlays always paint on top, so
 * labels on lower floors would bleed through upper floors in the stacked view;
 * raycasting only against slabs keeps occlusion cheap.
 */
export type WorldOccluders = RefObject<THREE.Mesh | null>[]

export function createWorldOccluders(): WorldOccluders {
  return Array.from({ length: MAX_WORLD_FLOORS }, () => createRef<THREE.Mesh | null>())
}

/** Only slabs that are actually mounted: drei raycasts `ref.current` blindly. */
export type MountedOccluders = RefObject<THREE.Object3D>[]

export function mountedOccluders(all: WorldOccluders, floors: readonly number[]): MountedOccluders {
  return floors.map((i) => all[i]).filter(Boolean) as MountedOccluders
}

export const WorldOccludersContext = createContext<MountedOccluders>([])

export function useWorldOccluders(): MountedOccluders {
  return useContext(WorldOccludersContext)
}
