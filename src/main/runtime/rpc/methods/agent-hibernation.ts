import { defineMethod, type RpcMethod } from '../core'

/** 35: lets the renderer's hibernation planner skip terminals orchestration still needs awake. */
export const AGENT_HIBERNATION_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'agentHibernation.holds',
    params: null,
    handler: (_params, { runtime }) => runtime.getAgentHibernationHolds()
  })
]
