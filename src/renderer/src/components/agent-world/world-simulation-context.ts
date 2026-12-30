import { createContext, useContext } from 'react'
import type { WorldSimulation } from './world-simulation'

/** Lets scenery (elevator doors, boards) read the simulation without prop drilling. */
export const WorldSimulationContext = createContext<WorldSimulation | null>(null)

export function useWorldSimulation(): WorldSimulation | null {
  return useContext(WorldSimulationContext)
}
