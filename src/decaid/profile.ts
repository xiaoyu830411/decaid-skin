export const PROFILE_FIELD_LIMITS = {
  temperature: { min: 0, max: 105, step: 0.5 },
  seconds: { min: 0, max: 127, step: 1 },
  volume: { min: 0, max: 1023, step: 1 },
  weight: { min: 0, max: 1000, step: 1 },
  doseWeight: { min: 0.1, max: 50, step: 0.1 },
  yieldWeight: { min: 0.1, max: 1000, step: 0.1 },
  pressure: { min: 0, max: 12, step: 0.1 },
  flow: { min: 0, max: 15, step: 0.1 },
  limiterRange: { min: 0, max: 5, step: 0.1, default: 0.6 },
  exitPressure: { min: 0, max: 12, step: 0.1 },
  exitFlow: { min: 0, max: 8, step: 0.1 },
} as const

export const BEVERAGE_TYPES = ['espresso', 'pourover', 'calibrate', 'cleaning', 'manual'] as const
export type BeverageType = typeof BEVERAGE_TYPES[number]

export interface ProfileStep {
  name: string
  pump: 'pressure' | 'flow'
  transition: 'fast' | 'smooth'
  sensor: 'coffee' | 'water'
  temperature: number
  seconds: number
  volume: number
  weight: number | null
  pressure?: number
  flow?: number
  exit?: { type: 'pressure' | 'flow'; condition: 'over' | 'under'; value: number } | null
  limiter?: { value: number; range: number } | null
}

export interface ProfileData {
  version: string | null
  title: string
  author: string
  notes: string
  beverage_type: BeverageType
  steps: ProfileStep[]
  tank_temperature: number
  target_weight: number | null
  target_volume: number | null
  target_volume_count_start: number
}

export interface ProfileMetadata {
  source?: string
  filename?: string
  easyModeCategory?: string
  easyModeTags?: string[]
  easyModeDoseWeight?: number
  easyModeYieldWeight?: number
}

export interface ProfileRecord {
  id: string
  profile: ProfileData
  visibility: 'visible' | 'hidden' | 'deleted'
  isDefault?: boolean
  parentId?: string | null
  metadata?: ProfileMetadata
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isNullableNumber(value: unknown, min: number, max: number): value is number | null {
  return value === null || isNumber(value, min, max)
}

function isString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength
}

function parseStep(value: unknown): ProfileStep | null {
  if (!isRecord(value) || !isString(value.name, 200)) return null
  if (value.pump !== 'pressure' && value.pump !== 'flow') return null
  if (value.transition !== 'fast' && value.transition !== 'smooth') return null
  if (value.sensor !== 'coffee' && value.sensor !== 'water') return null
  if (!isNumber(value.temperature, PROFILE_FIELD_LIMITS.temperature.min, PROFILE_FIELD_LIMITS.temperature.max)
    || !isNumber(value.seconds, PROFILE_FIELD_LIMITS.seconds.min, PROFILE_FIELD_LIMITS.seconds.max)
    || !isNumber(value.volume, PROFILE_FIELD_LIMITS.volume.min, PROFILE_FIELD_LIMITS.volume.max)) return null
  if (!isNullableNumber(value.weight, PROFILE_FIELD_LIMITS.weight.min, PROFILE_FIELD_LIMITS.weight.max)) return null
  if (value.pump === 'pressure' && !isNumber(value.pressure, PROFILE_FIELD_LIMITS.pressure.min, PROFILE_FIELD_LIMITS.pressure.max)) return null
  if (value.pump === 'flow' && !isNumber(value.flow, PROFILE_FIELD_LIMITS.flow.min, PROFILE_FIELD_LIMITS.flow.max)) return null
  if (value.pressure !== undefined && !isNumber(value.pressure, 0, 1000)) return null
  if (value.flow !== undefined && !isNumber(value.flow, 0, 1000)) return null

  let exit: ProfileStep['exit']
  if (value.exit !== undefined && value.exit !== null) {
    if (!isRecord(value.exit)) return null
    if (value.exit.type !== 'pressure' && value.exit.type !== 'flow') return null
    if (value.exit.condition !== 'over' && value.exit.condition !== 'under') return null
    const exitLimit = value.exit.type === 'pressure' ? PROFILE_FIELD_LIMITS.exitPressure : PROFILE_FIELD_LIMITS.exitFlow
    if (!isNumber(value.exit.value, exitLimit.min, exitLimit.max)) return null
    exit = { type: value.exit.type, condition: value.exit.condition, value: value.exit.value }
  } else if (value.exit === null) {
    exit = null
  }

  let limiter: ProfileStep['limiter']
  if (value.limiter !== undefined && value.limiter !== null) {
    const limiterTarget = value.pump === 'flow' ? PROFILE_FIELD_LIMITS.pressure : PROFILE_FIELD_LIMITS.flow
    if (!isRecord(value.limiter)
      || !isNumber(value.limiter.value, limiterTarget.min, limiterTarget.max)
      || !isNumber(value.limiter.range, PROFILE_FIELD_LIMITS.limiterRange.min, PROFILE_FIELD_LIMITS.limiterRange.max)) return null
    limiter = { value: value.limiter.value, range: value.limiter.range }
  } else if (value.limiter === null) {
    limiter = null
  }

  return {
    name: value.name,
    pump: value.pump,
    transition: value.transition,
    sensor: value.sensor,
    temperature: value.temperature,
    seconds: value.seconds,
    volume: value.volume,
    weight: value.weight,
    ...(value.pressure === undefined ? {} : { pressure: value.pressure }),
    ...(value.flow === undefined ? {} : { flow: value.flow }),
    ...(exit === undefined ? {} : { exit }),
    ...(limiter === undefined ? {} : { limiter }),
  }
}

export function parseProfileData(value: unknown, options: { recorded?: boolean } = {}): ProfileData | null {
  if (!isRecord(value)) return null
  if (value.version !== null && !isString(value.version, 20)) return null
  if (!isString(value.title, 200) || value.title.trim().length === 0) return null
  if (!isString(value.author, 200) || !isString(value.notes, 20000)) return null
  if (value.beverage_type !== 'espresso' && value.beverage_type !== 'pourover'
    && value.beverage_type !== 'calibrate' && value.beverage_type !== 'cleaning'
    && value.beverage_type !== 'manual') return null
  // Recorded profiles may have no executable steps; they still remain valid history.
  if (!Array.isArray(value.steps) || (!options.recorded && value.steps.length < 1) || value.steps.length > 100) return null
  const steps = value.steps.map(parseStep)
  if (steps.some((step) => step === null)) return null
  if (!isNumber(value.tank_temperature, 0, 45)) return null
  if (!isNullableNumber(value.target_weight, 0, 2000) || !isNullableNumber(value.target_volume, 0, 2000)) return null
  if (!Number.isInteger(value.target_volume_count_start) || !isNumber(value.target_volume_count_start, 0, 20)) return null

  return {
    version: value.version,
    title: value.title,
    author: value.author,
    notes: value.notes,
    beverage_type: value.beverage_type,
    steps: steps as ProfileStep[],
    tank_temperature: value.tank_temperature,
    target_weight: value.target_weight,
    target_volume: value.target_volume,
    target_volume_count_start: value.target_volume_count_start,
  }
}

export function isValidProfileMetadata(value: unknown): value is ProfileMetadata {
  if (!isRecord(value)) return false
  if (value.source !== undefined && !isString(value.source, 100)) return false
  if (value.easyModeCategory !== undefined && !isString(value.easyModeCategory, 80)) return false
  if (value.easyModeDoseWeight !== undefined && !isNumber(
    value.easyModeDoseWeight,
    PROFILE_FIELD_LIMITS.doseWeight.min,
    PROFILE_FIELD_LIMITS.doseWeight.max,
  )) return false
  if (value.easyModeYieldWeight !== undefined && !isNumber(
    value.easyModeYieldWeight,
    PROFILE_FIELD_LIMITS.yieldWeight.min,
    PROFILE_FIELD_LIMITS.yieldWeight.max,
  )) return false
  if (value.easyModeTags !== undefined && (!Array.isArray(value.easyModeTags) || value.easyModeTags.length > 12
    || !value.easyModeTags.every((tag) => isString(tag, 24) && tag.trim().length > 0))) return false
  if (value.filename !== undefined && (typeof value.filename !== 'string'
    || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,123}\.json$/.test(value.filename))) return false
  return true
}

export function parseProfileRecord(value: unknown): ProfileRecord | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !/^profile:[0-9a-f]{20}$/.test(value.id)) return null
  if (value.visibility !== 'visible' && value.visibility !== 'hidden' && value.visibility !== 'deleted') return null
  if (typeof value.isDefault !== 'boolean') return null
  if (value.parentId !== undefined && value.parentId !== null
    && (typeof value.parentId !== 'string' || !/^profile:[0-9a-f]{20}$/.test(value.parentId))) return null
  const profile = parseProfileData(value.profile)
  if (!profile) return null
  let metadata: ProfileRecord['metadata']
  if (value.metadata !== undefined && value.metadata !== null) {
    if (!isRecord(value.metadata)) return null
    if (value.metadata.source !== undefined && !isString(value.metadata.source, 100)) return null
    if (value.metadata.easyModeCategory !== undefined && !isString(value.metadata.easyModeCategory, 80)) return null
    if (value.metadata.easyModeDoseWeight !== undefined && !isNumber(
      value.metadata.easyModeDoseWeight,
      PROFILE_FIELD_LIMITS.doseWeight.min,
      PROFILE_FIELD_LIMITS.doseWeight.max,
    )) return null
    if (value.metadata.easyModeYieldWeight !== undefined && !isNumber(
      value.metadata.easyModeYieldWeight,
      PROFILE_FIELD_LIMITS.yieldWeight.min,
      PROFILE_FIELD_LIMITS.yieldWeight.max,
    )) return null
    const tags = value.metadata.easyModeTags
    if (tags !== undefined && (!Array.isArray(tags) || tags.length > 12
      || !tags.every((tag) => isString(tag, 24) && tag.trim().length > 0))) return null
    if (value.metadata.filename !== undefined) {
      if (typeof value.metadata.filename !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,123}\.json$/.test(value.metadata.filename)) return null
    }
    metadata = {
      ...(value.metadata.source === undefined ? {} : { source: value.metadata.source as string }),
      ...(value.metadata.filename === undefined ? {} : { filename: value.metadata.filename as string }),
      ...(value.metadata.easyModeCategory === undefined ? {} : { easyModeCategory: value.metadata.easyModeCategory as string }),
      ...(value.metadata.easyModeDoseWeight === undefined ? {} : { easyModeDoseWeight: value.metadata.easyModeDoseWeight as number }),
      ...(value.metadata.easyModeYieldWeight === undefined ? {} : { easyModeYieldWeight: value.metadata.easyModeYieldWeight as number }),
      ...(tags === undefined ? {} : { easyModeTags: [...tags] as string[] }),
    }
  }
  return {
    id: value.id,
    profile,
    visibility: value.visibility,
    isDefault: value.isDefault,
    ...(value.parentId === undefined ? {} : { parentId: value.parentId as string | null }),
    ...(metadata ? { metadata } : {}),
  }
}
