import { parseProfileData, type ProfileData } from './profile'
import { calculateProfileId } from './profileHash'
import type { EasyModeWorkflowIdentity } from './client'

export interface ShotSummary {
  id: string
  timestamp: string
  profile: ProfileData
  profileId: string
  easyMode: EasyModeWorkflowIdentity | null
  actualYield: number | null
  stopReason: string | null
}

export interface ShotPage {
  items: ShotSummary[]
  total: number
  limit: number
  offset: number
}

export interface ShotMachineMeasurement {
  state: string
  substate: string
  timestamp: string
  pressure: number
  flow: number
  targetPressure: number
  targetFlow: number
  mixTemperature: number
  groupTemperature?: number | null
  profileFrame: number
}

export interface ShotScaleMeasurement {
  timestamp: string
  weight: number
  weightFlow: number
}

export interface ShotMeasurement {
  machine: ShotMachineMeasurement
  scale: ShotScaleMeasurement | null
  volume: number | null
}

export type ShotRecordSource = Record<string, unknown>

export interface ShotDetail extends ShotSummary {
  measurements: ShotMeasurement[]
  /** API 返回的完整原生记录；旧测试与轻量调用方可省略，分享时必须存在。 */
  source?: ShotRecordSource
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPageInteger(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum
}

function isMeasurementNumber(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
}

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})?$/

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64
    && ISO_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value))
}

function parseMachineMeasurement(value: unknown): ShotMachineMeasurement | null {
  if (!isRecord(value) || !isRecord(value.state)
    || typeof value.state.state !== 'string' || value.state.state.length < 1 || value.state.state.length > 64
    || typeof value.state.substate !== 'string' || value.state.substate.length < 1 || value.state.substate.length > 64
    || !isIsoTimestamp(value.timestamp)
    || !isMeasurementNumber(value.pressure, -0.5, 16)
    || !isMeasurementNumber(value.flow, 0, 16)
    || !isMeasurementNumber(value.targetPressure, 0, 16)
    || !isMeasurementNumber(value.targetFlow, 0, 16)
    || !isMeasurementNumber(value.mixTemperature, 0, 110)
    || !Number.isInteger(value.profileFrame) || !isMeasurementNumber(value.profileFrame, 0, 255)) return null
  return {
    state: value.state.state,
    substate: value.state.substate,
    timestamp: value.timestamp,
    pressure: value.pressure,
    flow: value.flow,
    targetPressure: value.targetPressure,
    targetFlow: value.targetFlow,
    mixTemperature: value.mixTemperature,
    groupTemperature: isMeasurementNumber(value.groupTemperature, 0, 110) ? value.groupTemperature : null,
    profileFrame: value.profileFrame,
  }
}

function parseScaleMeasurement(value: unknown): ShotScaleMeasurement | null {
  if (!isRecord(value) || !isIsoTimestamp(value.timestamp)
    || !isMeasurementNumber(value.weight, -10, 2000)
    || !isMeasurementNumber(value.weightFlow, -100, 100)) return null
  return { timestamp: value.timestamp, weight: value.weight, weightFlow: value.weightFlow }
}

function parseMeasurement(value: unknown): ShotMeasurement | null {
  if (!isRecord(value) || (value.volume !== null && !isMeasurementNumber(value.volume, 0, 10000))) return null
  const machine = parseMachineMeasurement(value.machine)
  const scale = value.scale === null ? null : parseScaleMeasurement(value.scale)
  if (!machine || (value.scale !== null && !scale)) return null
  return { machine, scale, volume: value.volume }
}

export function parseShotRecord(value: unknown): ShotDetail | null {
  const summary = parseShotSummary(value)
  if (!summary || !isRecord(value) || !Array.isArray(value.measurements) || value.measurements.length > 100000) return null
  const measurements = value.measurements.map(parseMeasurement)
  if (measurements.some((measurement) => measurement === null)) return null
  return { ...summary, measurements: measurements as ShotMeasurement[], source: value }
}

function parseEasyModeIdentity(value: unknown): EasyModeWorkflowIdentity | null {
  if (!isRecord(value) || !isRecord(value.extras)) return null
  const identity = value.extras['easy-mode']
  if (!isRecord(identity) || identity.schemaVersion !== 1
    || (identity.source !== 'drink' && identity.source !== 'free')
    || typeof identity.profileId !== 'string' || !/^profile:[0-9a-f]{20}$/.test(identity.profileId)) return null
  if (identity.source === 'free') {
    return { schemaVersion: 1, source: 'free', profileId: identity.profileId }
  }
  if (typeof identity.drinkId !== 'string' || identity.drinkId.length < 1 || identity.drinkId.length > 100
    || typeof identity.drinkName !== 'string' || identity.drinkName.trim().length < 1 || identity.drinkName.length > 200) return null
  return {
    schemaVersion: 1,
    source: 'drink',
    profileId: identity.profileId,
    drinkId: identity.drinkId,
    drinkName: identity.drinkName,
  }
}

export function parseShotSummary(value: unknown): ShotSummary | null {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length < 1 || value.id.length > 128
    || !isIsoTimestamp(value.timestamp) || !isRecord(value.workflow)) return null
  const profile = parseProfileData(value.workflow.profile, { recorded: true })
  if (!profile) return null
  const easyMode = value.workflow.context === undefined || value.workflow.context === null
    ? null
    : parseEasyModeIdentity(value.workflow.context)
  const rawYield = isRecord(value.annotations) ? value.annotations.actualYield : undefined
  const actualYield = typeof rawYield === 'number' && Number.isFinite(rawYield) && rawYield >= 0 && rawYield <= 2000
    ? rawYield
    : null
  if (value.stopReason !== undefined && value.stopReason !== null
    && (typeof value.stopReason !== 'string' || value.stopReason.trim().length < 1 || value.stopReason.length > 128)) return null
  const stopReason = typeof value.stopReason === 'string' ? value.stopReason : null
  return { id: value.id, timestamp: value.timestamp, profile, profileId: calculateProfileId(profile), easyMode, actualYield, stopReason }
}

export function parseShotPage(value: unknown): ShotPage | null {
  if (!isRecord(value) || !Array.isArray(value.items) || value.items.length > 100
    || !isPageInteger(value.total, Number.MAX_SAFE_INTEGER)
    || !isPageInteger(value.limit, 1_000_000) || value.limit < 1
    || !isPageInteger(value.offset, 1 << 30)) return null
  const items = value.items.map(parseShotSummary)
  if (items.some((item) => item === null)) return null
  return {
    items: items as ShotSummary[],
    total: value.total,
    limit: value.limit,
    offset: value.offset,
  }
}
