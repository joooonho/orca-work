import { INTAKE_DEFAULT_SUB_PATH_FORMAT, INTAKE_DEFAULT_WEEK_START_DAY } from './intake-folder-rule'
import {
  INTAKE_UNDATED_ITEM_POLICIES,
  type IntakeSettings,
  type IntakeUndatedItemPolicy,
  type IntakeWeekday
} from './intake-types'

export const DEFAULT_INTAKE_CONNECTOR_ID = 'portal-connector'

// Why: paths are machine-specific, so neither the connector nor the vault gets a default.
export function createDefaultIntakeSettings(): IntakeSettings {
  return {
    connectorId: DEFAULT_INTAKE_CONNECTOR_ID,
    connectorPath: null,
    folderRule: {
      baseFolder: null,
      subPathFormat: INTAKE_DEFAULT_SUB_PATH_FORMAT,
      weekStartDay: INTAKE_DEFAULT_WEEK_START_DAY
    },
    undatedItem: 'review'
  }
}

/** Absolute on any platform, or `~`-relative (expanded by the main process). */
export function isIntakeSettingsPath(value: string): boolean {
  return /^(\/|~(\/|\\|$)|[A-Za-z]:[\\/]|\\\\)/.test(value)
}

function normalizePath(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed && isIntakeSettingsPath(trimmed) ? trimmed : null
}

function isWeekday(value: unknown): value is IntakeWeekday {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6
}

function isUndatedItemPolicy(value: unknown): value is IntakeUndatedItemPolicy {
  return INTAKE_UNDATED_ITEM_POLICIES.some((policy) => policy === value)
}

export function normalizeIntakeSettings(value: unknown): IntakeSettings {
  const defaults = createDefaultIntakeSettings()
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const rule =
    raw.folderRule && typeof raw.folderRule === 'object'
      ? (raw.folderRule as Record<string, unknown>)
      : {}
  return {
    connectorId:
      typeof raw.connectorId === 'string' && raw.connectorId.trim()
        ? raw.connectorId.trim()
        : defaults.connectorId,
    connectorPath: normalizePath(raw.connectorPath),
    folderRule: {
      baseFolder: normalizePath(rule.baseFolder),
      subPathFormat:
        typeof rule.subPathFormat === 'string' && rule.subPathFormat.includes('{title}')
          ? rule.subPathFormat
          : defaults.folderRule.subPathFormat,
      weekStartDay: isWeekday(rule.weekStartDay)
        ? rule.weekStartDay
        : defaults.folderRule.weekStartDay
    },
    undatedItem: isUndatedItemPolicy(raw.undatedItem) ? raw.undatedItem : defaults.undatedItem
  }
}

export type IntakeSettingsUpdate = {
  connectorPath?: string | null
  baseFolder?: string | null
  subPathFormat?: string
  weekStartDay?: number
  undatedItem?: IntakeUndatedItemPolicy
}

/** Rejects a bad value instead of dropping it, so a typo in `orca intake config` is reported. */
export function applyIntakeSettingsUpdate(
  settings: IntakeSettings,
  update: IntakeSettingsUpdate
): IntakeSettings {
  const next: IntakeSettings = { ...settings, folderRule: { ...settings.folderRule } }
  if (update.connectorPath !== undefined) {
    if (update.connectorPath !== null && !isIntakeSettingsPath(update.connectorPath.trim())) {
      throw new Error('intake_settings_connector_path_not_absolute')
    }
    next.connectorPath = update.connectorPath?.trim() || null
  }
  if (update.baseFolder !== undefined) {
    if (update.baseFolder !== null && !isIntakeSettingsPath(update.baseFolder.trim())) {
      throw new Error('intake_settings_base_folder_not_absolute')
    }
    next.folderRule.baseFolder = update.baseFolder?.trim() || null
  }
  if (update.subPathFormat !== undefined) {
    if (!update.subPathFormat.includes('{title}')) {
      throw new Error('intake_settings_sub_path_needs_title')
    }
    next.folderRule.subPathFormat = update.subPathFormat
  }
  if (update.weekStartDay !== undefined) {
    if (!isWeekday(update.weekStartDay)) {
      throw new Error('intake_settings_week_start_invalid')
    }
    next.folderRule.weekStartDay = update.weekStartDay
  }
  if (update.undatedItem !== undefined) {
    next.undatedItem = update.undatedItem
  }
  return next
}
