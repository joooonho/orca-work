import { z } from 'zod'

/** Shared by the runtime RPC and the desktop IPC so the boundary rules are written once. */
export const ScheduleDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
/** Empty string clears the time (all-day). */
export const ScheduleTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm')
  .or(z.literal(''))

export const ScheduleItemListArgs = z
  .object({
    projectGroupId: z.string().min(1).optional(),
    from: ScheduleDate.optional(),
    to: ScheduleDate.optional()
  })
  .optional()

export const ScheduleItemCreateArgs = z.object({
  title: z.string().trim().min(1, 'Missing schedule item title'),
  date: ScheduleDate,
  time: ScheduleTime.optional(),
  projectGroupId: z.string().min(1).nullable().optional(),
  note: z.string().optional(),
  color: z.string().optional()
})

export const ScheduleItemUpdateArgs = z.object({
  scheduleItemId: z.string().min(1, 'Missing schedule item id'),
  updates: z.object({
    title: z.string().trim().min(1).optional(),
    date: ScheduleDate.optional(),
    time: ScheduleTime.optional(),
    projectGroupId: z.string().min(1).nullable().optional(),
    note: z.string().optional(),
    /** Empty string clears the color (inherit the Work's). */
    color: z.string().optional(),
    done: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
    intakeSeenAt: z.number().finite().optional()
  })
})

export const ScheduleItemSelectorArgs = z.object({
  scheduleItemId: z.string().min(1, 'Missing schedule item id')
})
