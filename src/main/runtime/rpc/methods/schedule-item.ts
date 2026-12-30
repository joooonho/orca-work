import { defineMethod, type RpcMethod } from '../core'
import {
  ScheduleItemCreateArgs,
  ScheduleItemListArgs,
  ScheduleItemSelectorArgs,
  ScheduleItemUpdateArgs
} from './schedule-item-schemas'

export const SCHEDULE_ITEM_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'scheduleItem.list',
    params: ScheduleItemListArgs,
    handler: (params, { runtime }) => ({
      items: runtime.listScheduleItems(params ?? {})
    })
  }),
  defineMethod({
    name: 'scheduleItem.create',
    params: ScheduleItemCreateArgs,
    handler: async (params, { runtime }) => ({
      item: await runtime.createScheduleItem(params)
    })
  }),
  defineMethod({
    name: 'scheduleItem.update',
    params: ScheduleItemUpdateArgs,
    handler: async (params, { runtime }) => ({
      item: await runtime.updateScheduleItem(params.scheduleItemId, params.updates)
    })
  }),
  defineMethod({
    name: 'scheduleItem.delete',
    params: ScheduleItemSelectorArgs,
    handler: async (params, { runtime }) => runtime.deleteScheduleItem(params.scheduleItemId)
  })
]
