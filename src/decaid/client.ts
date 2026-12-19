import { createLogger, type Logger } from '../logging/logger'
import { isValidProfileMetadata, parseProfileData, parseProfileRecord, type ProfileData, type ProfileMetadata, type ProfileRecord } from './profile'
import { parseShotPage, parseShotRecord, type ShotDetail, type ShotPage } from './shots'
import { parseWorkflowUtilities, type WorkflowUtilities } from './workflowUtilities'

export type { ProfileData, ProfileMetadata, ProfileRecord, ProfileStep } from './profile'
export type { ShotDetail, ShotMeasurement, ShotPage, ShotSummary } from './shots'
export type {
  HotWaterWorkflowSettings,
  RinseWorkflowSettings,
  SteamWorkflowSettings,
  WorkflowUtilities,
} from './workflowUtilities'

export const OBSERVABLE_MACHINE_STATES = [
  'booting',
  'busy',
  'idle',
  'schedIdle',
  'sleeping',
  'heating',
  'preheating',
  'espresso',
  'hotWater',
  'flush',
  'steam',
  'steamRinse',
  'skipStep',
  'cleaning',
  'descaling',
  'calibration',
  'selfTest',
  'airPurge',
  'needsWater',
  'error',
  'fwUpgrade',
] as const
export type MachineState = (typeof OBSERVABLE_MACHINE_STATES)[number]

export const WRITABLE_MACHINE_STATES = [
  'idle',
  'sleeping',
  'espresso',
  'steam',
  'hotWater',
  'flush',
  'cleaning',
  'descaling',
] as const
export type WritableMachineState = (typeof WRITABLE_MACHINE_STATES)[number]

const OBSERVABLE_MACHINE_STATE_SET = new Set<string>(OBSERVABLE_MACHINE_STATES)
const WRITABLE_MACHINE_STATE_SET = new Set<string>(WRITABLE_MACHINE_STATES)

export function isMachineState(value: unknown): value is MachineState {
  return typeof value === 'string' && OBSERVABLE_MACHINE_STATE_SET.has(value)
}

export function buildUrl(base: string, path: string): string {
  const trimmed = base.endsWith('/') ? base.slice(0, -1) : base
  return `${trimmed}${path}`
}

function buildWebSocketUrl(base: string, path: string): string {
  const httpBase = base || window.location.origin
  return buildUrl(httpBase.replace(/^http/, 'ws'), path)
}

export interface MachineStateSnapshot {
  state: MachineState
  substate: string
  timestamp?: string
  pressure?: number | null
  flow?: number | null
  targetPressure?: number | null
  targetFlow?: number | null
  mixTemperature?: number | null
  groupTemperature?: number | null
  targetMixTemperature?: number | null
  steamTemperature?: number | null
  profileFrame?: number | null
}

export interface MachineSnapshotStatus {
  phase: 'connected' | 'reconnecting' | 'stale'
  attempt: number
}

const INVALID_OPTIONAL_NUMBER = Symbol('invalid optional number')

function optionalNumber(
  value: unknown,
  min: number,
  max: number,
  integer = false,
): number | null | undefined | typeof INVALID_OPTIONAL_NUMBER {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    return INVALID_OPTIONAL_NUMBER
  }
  return value
}

function parseMachineStateSnapshot(
  value: unknown,
  onDegraded: (field: string) => void = () => {},
): MachineStateSnapshot | null {
  if (!isRecord(value) || !isRecord(value.state) || !isMachineState(value.state.state)) return null
  const substate = value.state.substate
  if (typeof substate !== 'string' || substate.length < 1 || substate.length > 64) return null
  const timestamp = value.timestamp
  const invalidTimestamp = timestamp !== undefined
    && (typeof timestamp !== 'string' || timestamp.length > 64 || !Number.isFinite(Date.parse(timestamp)))
  if (invalidTimestamp) onDegraded('timestamp')
  const degrade = (
    parsed: number | null | undefined | typeof INVALID_OPTIONAL_NUMBER,
    field: string,
  ) => {
    if (parsed !== INVALID_OPTIONAL_NUMBER) return parsed
    onDegraded(field)
    return null
  }
  const pressure = degrade(optionalNumber(value.pressure, -0.5, 16), 'pressure')
  const flow = degrade(optionalNumber(value.flow, 0, 16), 'flow')
  const targetPressure = degrade(optionalNumber(value.targetPressure, 0, 16), 'targetPressure')
  const targetFlow = degrade(optionalNumber(value.targetFlow, 0, 16), 'targetFlow')
  const mixTemperature = degrade(optionalNumber(value.mixTemperature, 0, 110), 'mixTemperature')
  const parsedGroupTemperature = optionalNumber(value.groupTemperature, 0, 110)
  const groupTemperature = typeof parsedGroupTemperature === 'number' ? parsedGroupTemperature : null
  if (parsedGroupTemperature === INVALID_OPTIONAL_NUMBER) onDegraded('groupTemperature')
  const targetMixTemperature = degrade(optionalNumber(value.targetMixTemperature, 0, 110), 'targetMixTemperature')
  const steamTemperature = degrade(optionalNumber(value.steamTemperature, 0, 200, true), 'steamTemperature')
  const profileFrame = degrade(optionalNumber(value.profileFrame, 0, 255, true), 'profileFrame')
  return {
    state: value.state.state,
    substate,
    ...(timestamp === undefined || invalidTimestamp ? {} : { timestamp: timestamp as string }),
    ...(pressure === undefined ? {} : { pressure }),
    ...(flow === undefined ? {} : { flow }),
    ...(targetPressure === undefined ? {} : { targetPressure }),
    ...(targetFlow === undefined ? {} : { targetFlow }),
    ...(mixTemperature === undefined ? {} : { mixTemperature }),
    groupTemperature,
    ...(targetMixTemperature === undefined ? {} : { targetMixTemperature }),
    ...(steamTemperature === undefined ? {} : { steamTemperature }),
    ...(profileFrame === undefined ? {} : { profileFrame }),
  }
}

export interface MachineWaterLevels {
  currentLevel: number
  refillLevel: number
}

function parseMachineWaterLevels(value: unknown): MachineWaterLevels | null {
  if (!isRecord(value)) return null
  const currentLevel = optionalNumber(value.currentLevel, 0, 1000)
  const refillLevel = optionalNumber(value.refillLevel, 0, 30)
  if (typeof currentLevel !== 'number' || typeof refillLevel !== 'number') return null
  return { currentLevel, refillLevel }
}

export interface MachineWaterLevelsConnectionStatus {
  connected: boolean
}

export interface ScaleSnapshot {
  timestamp: string
  weight: number
  weightFlow: number | null
}

export interface ScaleConnectionStatus {
  connected: boolean
}

export interface ShotDecisionData {
  frame?: number
  fromFrame?: number
  toFrame?: number
  stepExitWeight?: number
  projectedWeight?: number
  targetYield?: number
  targetVolume?: number
  projectedVolume?: number
  finalVolume?: number
}

export interface ShotDecision {
  kind: 'advance' | 'stop' | 'abort' | 'terminal' | 'finalize'
  reason: string
  details: string | null
  data: ShotDecisionData | null
}

export interface ShotStateEvent {
  event: 'state' | 'decision' | 'terminal'
  timestamp: string
  shotId: string | null
  state: 'idle' | 'preheating' | 'pouring' | 'stopping' | 'finished'
  machineState: MachineState | null
  machineSubstate: string | null
  profileFrame: number | null
  scaleConnected: boolean
  scaleLost: boolean
  machineHasAutonomousSAW: boolean
  decision: ShotDecision | null
}

const INVALID_SHOT_DATA = Symbol('invalid shot decision data')

function parseShotDecisionData(value: unknown): ShotDecisionData | null | typeof INVALID_SHOT_DATA {
  if (value === null) return null
  if (!isRecord(value)) return INVALID_SHOT_DATA
  const frame = optionalNumber(value.frame, 0, 255, true)
  const fromFrame = optionalNumber(value.fromFrame, 0, 255, true)
  const toFrame = optionalNumber(value.toFrame, 0, 255, true)
  const stepExitWeight = optionalNumber(value.stepExitWeight, 0, 1000)
  const projectedWeight = optionalNumber(value.projectedWeight, 0, 2000)
  const targetYield = optionalNumber(value.targetYield, 0, 1000)
  const targetVolume = optionalNumber(value.targetVolume, 0, 10000)
  const projectedVolume = optionalNumber(value.projectedVolume, 0, 10000)
  const finalVolume = optionalNumber(value.finalVolume, 0, 10000)
  if ([frame, fromFrame, toFrame, stepExitWeight, projectedWeight, targetYield,
    targetVolume, projectedVolume, finalVolume].includes(INVALID_OPTIONAL_NUMBER)) return INVALID_SHOT_DATA
  return {
    ...(frame === undefined ? {} : { frame }),
    ...(fromFrame === undefined ? {} : { fromFrame }),
    ...(toFrame === undefined ? {} : { toFrame }),
    ...(stepExitWeight === undefined ? {} : { stepExitWeight }),
    ...(projectedWeight === undefined ? {} : { projectedWeight }),
    ...(targetYield === undefined ? {} : { targetYield }),
    ...(targetVolume === undefined ? {} : { targetVolume }),
    ...(projectedVolume === undefined ? {} : { projectedVolume }),
    ...(finalVolume === undefined ? {} : { finalVolume }),
  } as ShotDecisionData
}

function parseShotDecision(value: unknown): ShotDecision | null {
  if (!isRecord(value)
    || !['advance', 'stop', 'abort', 'terminal', 'finalize'].includes(String(value.kind))
    || typeof value.reason !== 'string' || value.reason.length < 1 || value.reason.length > 64
    || (value.details !== null && (typeof value.details !== 'string' || value.details.length > 1000))) return null
  const data = parseShotDecisionData(value.data)
  if (data === INVALID_SHOT_DATA) return null
  return {
    kind: value.kind as ShotDecision['kind'],
    reason: value.reason,
    details: value.details,
    data,
  }
}

function parseShotStateEvent(value: unknown): ShotStateEvent | null {
  if (!isRecord(value) || !['state', 'decision', 'terminal'].includes(String(value.event))
    || typeof value.timestamp !== 'string' || value.timestamp.length > 64 || !Number.isFinite(Date.parse(value.timestamp))
    || (value.shotId !== null && (typeof value.shotId !== 'string' || value.shotId.length < 1 || value.shotId.length > 100))
    || !['idle', 'preheating', 'pouring', 'stopping', 'finished'].includes(String(value.state))
    || (value.machineState !== null && !isMachineState(value.machineState))
    || (value.machineSubstate !== null && (typeof value.machineSubstate !== 'string'
      || value.machineSubstate.length < 1 || value.machineSubstate.length > 64))
    || typeof value.scaleConnected !== 'boolean' || typeof value.scaleLost !== 'boolean'
    || typeof value.machineHasAutonomousSAW !== 'boolean') return null
  const profileFrame = optionalNumber(value.profileFrame, 0, 255, true)
  if (profileFrame === INVALID_OPTIONAL_NUMBER || profileFrame === undefined) return null
  const decision = value.decision === null ? null : parseShotDecision(value.decision)
  if (value.decision !== null && !decision) return null
  return {
    event: value.event as ShotStateEvent['event'],
    timestamp: value.timestamp,
    shotId: value.shotId,
    state: value.state as ShotStateEvent['state'],
    machineState: value.machineState,
    machineSubstate: value.machineSubstate,
    profileFrame,
    scaleConnected: value.scaleConnected,
    scaleLost: value.scaleLost,
    machineHasAutonomousSAW: value.machineHasAutonomousSAW,
    decision,
  }
}

export interface EasyModeWorkflowIdentity {
  schemaVersion: 1
  source: 'drink' | 'free'
  profileId: string
  drinkId?: string
  drinkName?: string
}

export interface WorkflowPatch {
  name: string
  profile: import('./profile').ProfileData
  context: {
    targetDoseWeight?: number
    targetYield: number
    targetWaterVolume: number
    finalBeverageType: string
    extras: Record<string, unknown> & { 'easy-mode': EasyModeWorkflowIdentity }
  }
}

export interface WorkflowSnapshot {
  id: string
  name: string
  profile: import('./profile').ProfileData
  targetYield?: number | null
  actualYield?: number | null
}

export interface DecentNativeBridge {
  exitToDashboard(): void
  switchSkin(skinId: string): boolean
  /** 宿主注入的保存文件桥；返回 { saved: true } 或 { saved: false, reason: 'cancelled' }。 */
}

interface DecentNativeWindow extends Window {
  __DECENT_HOST__?: unknown
  decentApp?: DecentNativeBridge
}

export interface AccountStatus {
  loggedIn: boolean
}

export interface InstalledSkin {
  id: string
  name: string
  description: string | null
  version: string | null
  isBundled: boolean
}

function parseInstalledSkin(value: unknown): InstalledSkin | null {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.trim().length < 1 || value.id.length > 200
    || typeof value.name !== 'string' || value.name.trim().length < 1 || value.name.length > 200
    || typeof value.isBundled !== 'boolean'
    || !(value.description === null || (typeof value.description === 'string' && value.description.length <= 4000))
    || !(value.version === null || (typeof value.version === 'string' && value.version.length <= 64))) return null
  return {
    id: value.id,
    name: value.name,
    description: value.description as string | null,
    version: value.version as string | null,
    isBundled: value.isBundled,
  }
}

export interface PluginInfo {
  id: string
  name: string
  author: string
  description: string
  version: string
  loaded: boolean
  autoLoad: boolean
  pendingUpdate: boolean
}

function parsePluginInfo(value: unknown): PluginInfo | null {
  if (!isRecord(value)
    || typeof value.id !== 'string' || value.id.trim().length < 1 || value.id.length > 200
    || typeof value.name !== 'string' || value.name.trim().length < 1 || value.name.length > 200
    || typeof value.author !== 'string' || value.author.length > 200
    || typeof value.description !== 'string' || value.description.length > 4000
    || typeof value.version !== 'string' || value.version.length > 64
    || typeof value.loaded !== 'boolean' || typeof value.autoLoad !== 'boolean'
    || !(value.pendingUpdate === null || isRecord(value.pendingUpdate))) return null
  return {
    id: value.id,
    name: value.name,
    author: value.author,
    description: value.description,
    version: value.version,
    loaded: value.loaded,
    autoLoad: value.autoLoad,
    pendingUpdate: value.pendingUpdate !== null,
  }
}

export interface DisplayState {
  wakeLockEnabled: boolean
  wakeLockOverride: boolean
  brightness: number
  requestedBrightness: number
  lowBatteryBrightnessActive: boolean
  platformSupported: { brightness: boolean; wakeLock: boolean }
}

function parseDisplayState(value: unknown): DisplayState | null {
  if (!isRecord(value) || typeof value.wakeLockEnabled !== 'boolean'
    || typeof value.wakeLockOverride !== 'boolean'
    || typeof value.brightness !== 'number' || !Number.isInteger(value.brightness) || value.brightness < 0 || value.brightness > 100
    || typeof value.requestedBrightness !== 'number' || !Number.isInteger(value.requestedBrightness) || value.requestedBrightness < 0 || value.requestedBrightness > 100
    || typeof value.lowBatteryBrightnessActive !== 'boolean'
    || !isRecord(value.platformSupported)
    || typeof value.platformSupported.brightness !== 'boolean'
    || typeof value.platformSupported.wakeLock !== 'boolean') return null
  return {
    wakeLockEnabled: value.wakeLockEnabled,
    wakeLockOverride: value.wakeLockOverride,
    brightness: value.brightness,
    requestedBrightness: value.requestedBrightness,
    lowBatteryBrightnessActive: value.lowBatteryBrightnessActive,
    platformSupported: {
      brightness: value.platformSupported.brightness,
      wakeLock: value.platformSupported.wakeLock,
    },
  }
}

export const CHARGING_MODES = ['disabled', 'longevity', 'balanced', 'highAvailability'] as const
export type ChargingMode = (typeof CHARGING_MODES)[number]
export type GatewayMode = 'disabled' | 'full' | 'tracking'
export type ThemeMode = 'system' | 'light' | 'dark'
export type LogLevel = 'WARNING' | 'INFO' | 'FINE' | 'FINEST'

export interface ChargingState {
  mode: ChargingMode
  nightModeEnabled: boolean
  currentPhase: 'inactive' | 'normal' | 'hovering' | 'chargingToMax' | 'sleeping'
  batteryPercent: number
  usbChargerOn: boolean
  isEmergency: boolean
}

export interface SystemSettingsState {
  chargingMode: ChargingMode
  nightModeEnabled: boolean
  nightModeSleepTime: number
  nightModeMorningTime: number
  lowBatteryBrightnessLimit: boolean
  chargingState: ChargingState | null
  gatewayMode: GatewayMode
  logLevel: LogLevel
  themeMode: ThemeMode
}

export type SystemSettingsPatch =
  | { chargingMode: ChargingMode }
  | { nightModeEnabled: boolean }
  | { nightModeSleepTime: number }
  | { nightModeMorningTime: number }
  | { lowBatteryBrightnessLimit: boolean }
  | { gatewayMode: GatewayMode }
  | { logLevel: LogLevel }
  | { themeMode: ThemeMode }

function includesString<T extends readonly string[]>(values: T, value: unknown): value is T[number] {
  return typeof value === 'string' && values.includes(value)
}

function parseChargingState(value: unknown): ChargingState | null | undefined {
  if (value === undefined || value === null) return null
  if (!isRecord(value) || !includesString(CHARGING_MODES, value.mode)
    || typeof value.nightModeEnabled !== 'boolean'
    || !includesString(['inactive', 'normal', 'hovering', 'chargingToMax', 'sleeping'] as const, value.currentPhase)
    || typeof value.batteryPercent !== 'number' || !Number.isInteger(value.batteryPercent) || value.batteryPercent < 0 || value.batteryPercent > 100
    || typeof value.usbChargerOn !== 'boolean' || typeof value.isEmergency !== 'boolean') return undefined
  return {
    mode: value.mode,
    nightModeEnabled: value.nightModeEnabled,
    currentPhase: value.currentPhase,
    batteryPercent: value.batteryPercent,
    usbChargerOn: value.usbChargerOn,
    isEmergency: value.isEmergency,
  }
}

function parseSystemSettingsState(value: unknown): SystemSettingsState | null {
  if (!isRecord(value) || !includesString(CHARGING_MODES, value.chargingMode)
    || typeof value.nightModeEnabled !== 'boolean'
    || typeof value.nightModeSleepTime !== 'number' || !Number.isInteger(value.nightModeSleepTime) || value.nightModeSleepTime < 0 || value.nightModeSleepTime > 1439
    || typeof value.nightModeMorningTime !== 'number' || !Number.isInteger(value.nightModeMorningTime) || value.nightModeMorningTime < 0 || value.nightModeMorningTime > 1439
    || typeof value.lowBatteryBrightnessLimit !== 'boolean'
    || !includesString(['disabled', 'full', 'tracking'] as const, value.gatewayMode)
    || !includesString(['WARNING', 'INFO', 'FINE', 'FINEST'] as const, value.logLevel)
    || !includesString(['system', 'light', 'dark'] as const, value.themeMode)) return null
  const chargingState = parseChargingState(value.chargingState)
  if (chargingState === undefined) return null
  return {
    chargingMode: value.chargingMode,
    nightModeEnabled: value.nightModeEnabled,
    nightModeSleepTime: value.nightModeSleepTime,
    nightModeMorningTime: value.nightModeMorningTime,
    lowBatteryBrightnessLimit: value.lowBatteryBrightnessLimit,
    chargingState,
    gatewayMode: value.gatewayMode,
    logLevel: value.logLevel,
    themeMode: value.themeMode,
  }
}

export interface MachineInfo {
  version: string
  model: string
  serialNumber: string
  groupHeadControllerPresent: boolean
}

export interface SystemInfo {
  version: string
  buildNumber: string
  commitShort: string
  branch: string
  fullVersion: string
  localIp: string
}

export interface SkinServerStatus {
  serving: boolean
  port: number | null
}

function boundedString(value: unknown, allowEmpty = true): value is string {
  return typeof value === 'string' && value.length <= 200 && (allowEmpty || value.trim().length > 0)
}

export interface FeedbackRequest {
  description: string
  type: 'bug' | 'feature' | 'question' | 'other'
  includeLogs: boolean
  includeSystemInfo: boolean
}

export interface FeedbackResult {
  issueUrl: string
  issueNumber: number
}

const DEVICE_TYPES = ['machine', 'scale', 'sensor', 'grinder'] as const
const DEVICE_STATES = ['discovered', 'connecting', 'connected', 'disconnecting', 'disconnected'] as const

export interface DeviceInfo {
  name: string
  id: string
  state: (typeof DEVICE_STATES)[number]
  type: (typeof DEVICE_TYPES)[number]
  available: boolean
  connectionRole?: 'primary' | 'auxiliary'
}

function parseDeviceInfo(value: unknown): DeviceInfo | null {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name.trim().length < 1 || value.name.length > 200
    || typeof value.id !== 'string' || value.id.trim().length < 1 || value.id.length > 200
    || typeof value.available !== 'boolean'
    || !DEVICE_TYPES.includes(value.type as DeviceInfo['type'])
    || !DEVICE_STATES.includes(value.state as DeviceInfo['state'])) return null
  if (value.connectionRole !== undefined && value.connectionRole !== 'primary' && value.connectionRole !== 'auxiliary') return null
  if (value.connectionRole === 'auxiliary' && (value.type !== 'scale' || value.state !== 'connected')) return null
  return {
    name: value.name,
    id: value.id,
    state: value.state as DeviceInfo['state'],
    type: value.type as DeviceInfo['type'],
    available: value.available,
    ...(value.connectionRole === undefined ? {} : { connectionRole: value.connectionRole as 'primary' | 'auxiliary' }),
  }
}

export interface DeviceConnectResult {
  deviceId: string
  operation: 'connect'
  outcome: 'connected' | 'alreadyConnected' | 'conflict' | 'failed' | 'timedOut'
  state: DeviceInfo['state']
  connectionError: { kind: string; message: string } | null
  connectionRole?: 'primary' | 'auxiliary'
}

export class DeviceOperationError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly outcome?: DeviceConnectResult['outcome'],
    readonly hostMessage?: string,
  ) {
    super(message)
    this.name = 'DeviceOperationError'
  }
}

function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 200 && !/[\u0000-\u001f]/.test(value)
}

function parseDeviceConnectResult(value: unknown, requestedId: string): DeviceConnectResult | null {
  if (!isRecord(value) || value.deviceId !== requestedId || value.operation !== 'connect'
    || !['connected', 'alreadyConnected', 'conflict', 'failed', 'timedOut'].includes(String(value.outcome))
    || !DEVICE_STATES.includes(value.state as DeviceInfo['state'])) return null
  if (value.connectionError !== null && (!isRecord(value.connectionError)
    || typeof value.connectionError.kind !== 'string' || value.connectionError.kind.length > 100
    || typeof value.connectionError.message !== 'string' || value.connectionError.message.length > 1000)) return null
  if (value.connectionRole !== undefined && value.connectionRole !== 'primary' && value.connectionRole !== 'auxiliary') return null
  return {
    deviceId: requestedId,
    operation: 'connect',
    outcome: value.outcome as DeviceConnectResult['outcome'],
    state: value.state as DeviceInfo['state'],
    connectionError: value.connectionError === null ? null : {
      kind: (value.connectionError as Record<string, unknown>).kind as string,
      message: (value.connectionError as Record<string, unknown>).message as string,
    },
    ...(value.connectionRole === undefined ? {} : { connectionRole: value.connectionRole as 'primary' | 'auxiliary' }),
  }
}

function parseDeviceList(value: unknown): DeviceInfo[] | null {
  if (!Array.isArray(value) || value.length > 200) return null
  const devices = value.map(parseDeviceInfo)
  if (devices.some((device) => device === null) || new Set(devices.map((device) => device?.id)).size !== devices.length) return null
  return devices as DeviceInfo[]
}

export interface DeviceManagementStatus {
  phase: 'connected' | 'reconnecting'
  attempt: number
}

export interface DeviceManagementSnapshot {
  devices: DeviceInfo[]
  scanning: boolean
  phase: 'idle' | 'scanning' | 'connectingMachine' | 'connectingScale' | 'ready'
  pendingAmbiguity: 'machinePicker' | 'scalePicker' | null
  error: { kind: string; message: string } | null
}

function parseDeviceManagementSnapshot(value: unknown): DeviceManagementSnapshot | null {
  if (!isRecord(value) || typeof value.scanning !== 'boolean' || !isRecord(value.connectionStatus)) return null
  const devices = parseDeviceList(value.devices)
  const status = value.connectionStatus
  if (!devices || !['idle', 'scanning', 'connectingMachine', 'connectingScale', 'ready'].includes(String(status.phase))) return null
  if (status.pendingAmbiguity !== undefined && status.pendingAmbiguity !== null
    && status.pendingAmbiguity !== 'machinePicker' && status.pendingAmbiguity !== 'scalePicker') return null
  if (status.error !== undefined && status.error !== null && (!isRecord(status.error)
    || typeof status.error.kind !== 'string' || status.error.kind.length < 1 || status.error.kind.length > 100
    || typeof status.error.message !== 'string' || status.error.message.length > 1000)) return null
  if (value.timestamp !== undefined && (typeof value.timestamp !== 'string' || value.timestamp.length > 64 || !Number.isFinite(Date.parse(value.timestamp)))) return null
  return {
    devices,
    scanning: value.scanning,
    phase: status.phase as DeviceManagementSnapshot['phase'],
    pendingAmbiguity: (status.pendingAmbiguity ?? null) as DeviceManagementSnapshot['pendingAmbiguity'],
    error: status.error == null ? null : {
      kind: (status.error as Record<string, unknown>).kind as string,
      message: (status.error as Record<string, unknown>).message as string,
    },
  }
}

export interface DeviceSnapshot {
  phase: string
  machineName: string | null
  error: { kind: string; message: string } | null
}

interface FetchResponse {
  ok: boolean
  status: number
  json(): Promise<unknown>
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array<ArrayBuffer> },
) => Promise<FetchResponse>

export interface WebSocketLike {
  onmessage: ((event: { data: unknown }) => void) | null
  onopen: ((event: unknown) => void) | null
  onerror: ((event: unknown) => void) | null
  onclose: ((event: unknown) => void) | null
  close(): void
}

export type WebSocketFactory = (url: string) => WebSocketLike

export interface DecaidClientOptions {
  baseUrl?: string
  fetchImpl?: FetchLike
  webSocketFactory?: WebSocketFactory
  nativeBridge?: DecentNativeBridge | null
  externalNavigator?: (url: string) => void
  logger?: Logger
}

export class DecaidClient {
  private readonly base: string
  private readonly fetchImpl: FetchLike
  private readonly webSocketFactory: WebSocketFactory
  private readonly nativeBridge: DecentNativeBridge | null
  private readonly externalNavigator: (url: string) => void
  private readonly embeddedHost: boolean
  private readonly log: Logger

  constructor(opts: DecaidClientOptions = {}) {
    this.base = opts.baseUrl ?? `http://${window.location.hostname}:8080`
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => fetch(url, init) as Promise<FetchResponse>)
    this.webSocketFactory = opts.webSocketFactory ?? ((url) => new WebSocket(url) as unknown as WebSocketLike)
    const nativeWindow = window as DecentNativeWindow
    this.nativeBridge = opts.nativeBridge === undefined ? nativeWindow.decentApp ?? null : opts.nativeBridge
    this.externalNavigator = opts.externalNavigator ?? ((url) => window.location.assign(url))
    this.embeddedHost = opts.nativeBridge === undefined ? Boolean(nativeWindow.__DECENT_HOST__) : opts.nativeBridge !== null
    this.log = opts.logger ?? createLogger('info')
  }

  async getWorkflow(): Promise<WorkflowSnapshot> {
    const body = await this.requestJson('GET', '/api/v1/workflow')
    if (!isRecord(body) || typeof body.id !== 'string' || body.id.length < 1 || body.id.length > 100
      || typeof body.name !== 'string' || body.name.trim().length < 1 || body.name.length > 200
      || !isRecord(body.context)) {
      this.log.error('invalid workflow snapshot', { payload: JSON.stringify(body) })
      throw new Error('invalid workflow snapshot')
    }
    const profile = parseProfileData(body.profile)
    const targetYield = optionalNumber(body.context.targetYield, 0, 1000)
    const actualYield = optionalNumber(body.context.actualYield, 0, 2000)
    if (!profile || targetYield === INVALID_OPTIONAL_NUMBER || actualYield === INVALID_OPTIONAL_NUMBER) {
      this.log.error('invalid workflow snapshot values', { id: body.id, name: body.name })
      throw new Error('invalid workflow snapshot values')
    }
    return {
      id: body.id,
      name: body.name,
      profile,
      ...(targetYield === undefined ? {} : { targetYield }),
      ...(actualYield === undefined ? {} : { actualYield }),
    }
  }

  async getMachineWaterLevels(): Promise<MachineWaterLevels> {
    const body = await this.requestJson('GET', '/api/v1/machine/waterLevels')
    const levels = parseMachineWaterLevels(body)
    if (!levels) {
      this.log.error('invalid machine water levels', { payload: JSON.stringify(body) })
      throw new Error('invalid machine water levels')
    }
    this.log.info('machine water levels loaded', { ...levels })
    return levels
  }

  async putMachineWaterRefillLevel(refillLevel: number): Promise<void> {
    if (typeof refillLevel !== 'number' || !Number.isFinite(refillLevel) || refillLevel < 0 || refillLevel > 30) {
      this.log.warn('refuse invalid machine water refill level', { refillLevel })
      throw new Error('invalid machine water refill level')
    }
    const path = '/api/v1/machine/waterLevels'
    this.log.info('POST machine water refill level', { refillLevel })
    const response = await this.fetchImpl(buildUrl(this.base, path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refillLevel }),
    })
    if (!response.ok) {
      this.log.error('machine water refill level update failed', { refillLevel, status: response.status })
      throw new Error(`POST ${path} failed: HTTP ${response.status}`)
    }
    this.log.info('machine water refill level accepted', { refillLevel, status: response.status })
  }

  async getWorkflowUtilities(): Promise<WorkflowUtilities> {
    const body = await this.requestJson('GET', '/api/v1/workflow')
    const utilities = parseWorkflowUtilities(body)
    if (!utilities) {
      this.log.error('invalid workflow utilities', { payload: JSON.stringify(body) })
      throw new Error('invalid workflow utilities')
    }
    this.log.info('GET workflow utilities succeeded', {
      steamTemperature: utilities.steamSettings.targetTemperature,
      hotWaterTemperature: utilities.hotWaterData.targetTemperature,
      rinseDuration: utilities.rinseData.duration,
    })
    return utilities
  }

  async putWorkflowUtilities(settings: WorkflowUtilities): Promise<void> {
    const validated = parseWorkflowUtilities(settings)
    if (!validated) {
      this.log.error('refuse invalid workflow utilities request')
      throw new Error('invalid workflow utilities request')
    }
    this.log.info('PUT workflow utilities', {
      steamTemperature: validated.steamSettings.targetTemperature,
      hotWaterTemperature: validated.hotWaterData.targetTemperature,
      rinseDuration: validated.rinseData.duration,
    })
    const body = await this.requestJson('PUT', '/api/v1/workflow', validated)
    const response = parseWorkflowUtilities(body)
    if (!response) {
      this.log.error('PUT workflow utilities returned invalid response', { payload: JSON.stringify(body) })
      throw new Error('invalid workflow utilities response')
    }
    if (JSON.stringify(response) !== JSON.stringify(validated)) {
      this.log.error('workflow utilities response mismatch', {
        expected: JSON.stringify(validated),
        received: JSON.stringify(response),
      })
      throw new Error('workflow utilities response mismatch')
    }
    this.log.info('PUT workflow utilities accepted')
  }

  async putWorkflow(patch: WorkflowPatch): Promise<void> {
    this.log.info('PUT workflow', {
      name: patch.name,
      profileId: patch.context.extras['easy-mode'].profileId,
      drinkId: patch.context.extras['easy-mode'].drinkId,
    })
    const resp = await this.fetchImpl(buildUrl(this.base, '/api/v1/workflow'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (!resp.ok) {
      this.log.error('PUT workflow failed', {
        status: resp.status,
        name: patch.name,
        drinkId: patch.context.extras['easy-mode'].drinkId,
      })
      throw new Error(`PUT /api/v1/workflow failed: HTTP ${resp.status}`)
    }
    const body = await resp.json()
    if (!isValidWorkflowResponse(body)) {
      this.log.error('PUT workflow returned invalid response', { name: patch.name })
      throw new Error('invalid workflow response')
    }
    this.log.info('PUT workflow accepted', { name: patch.name })
  }

  async getShots(options: { limit?: number; offset?: number } = {}): Promise<ShotPage> {
    const limit = options.limit ?? 20
    const offset = options.offset ?? 0
    if (!Number.isInteger(limit) || limit < 1 || limit > 100
      || !Number.isSafeInteger(offset) || offset < 0 || offset > (1 << 30)) {
      this.log.error('refuse invalid getShots request', { limit, offset })
      throw new Error('invalid getShots request')
    }
    try {
      const body = await this.requestJson('GET', `/api/v1/shots?limit=${limit}&offset=${offset}&order=desc`)
      const page = parseShotPage(body)
      if (!page) {
        this.log.error('invalid shots page', { limit, offset })
        throw new Error('invalid shots page')
      }
      this.log.info('GET shots succeeded', { limit, offset, count: page.items.length, total: page.total })
      return page
    } catch (error) {
      this.log.error('GET shots failed', { limit, offset, error: String(error) })
      throw error
    }
  }

  async getShot(id: string): Promise<ShotDetail> {
    if (typeof id !== 'string' || id.length < 1 || id.length > 128) {
      this.log.error('refuse invalid getShot request', { shotId: id })
      throw new Error('invalid getShot request')
    }
    try {
      const body = await this.requestJson('GET', `/api/v1/shots/${encodeURIComponent(id)}`)
      const shot = parseShotRecord(body)
      if (!shot || shot.id !== id) {
        this.log.error('invalid shot detail', { shotId: id })
        throw new Error('invalid shot detail')
      }
      this.log.info('GET shot succeeded', { shotId: id, measurementCount: shot.measurements.length })
      return shot
    } catch (error) {
      this.log.error('GET shot failed', { shotId: id, error: String(error) })
      throw error
    }
  }

  async deleteShot(id: string): Promise<void> {
    if (typeof id !== 'string' || id.length < 1 || id.length > 128) {
      this.log.error('refuse invalid deleteShot request', { shotId: id })
      throw new Error('invalid deleteShot request')
    }
    const body = await this.requestJson('DELETE', `/api/v1/shots/${encodeURIComponent(id)}`)
    if (!isRecord(body) || body.success !== true || body.id !== id) {
      this.log.error('deleteShot returned invalid response', { shotId: id, payload: JSON.stringify(body) })
      throw new Error('invalid deleteShot response')
    }
    this.log.info('shot deleted', { shotId: id })
  }

  async getProfiles(): Promise<ProfileRecord[]> {
    const body = await this.requestJson('GET', '/api/v1/profiles?includeHidden=true')
    if (!Array.isArray(body)) {
      this.log.error('invalid profiles response', { payload: JSON.stringify(body) })
      throw new Error('profiles response is not an array')
    }
    const records: ProfileRecord[] = []
    body.forEach((value, index) => {
      const record = parseProfileRecord(value)
      if (record?.visibility === 'deleted') {
        this.log.debug('ignore soft-deleted profile record', { index, id: record.id })
      } else if (record) {
        records.push(record)
      } else {
        const id = typeof value === 'object' && value !== null && 'id' in value ? String(value.id) : 'unknown'
        this.log.warn('ignore invalid or unsupported profile record', { index, id })
      }
    })
    return records
  }

  async createProfile(
    profile: ProfileData,
    options: { parentId?: string; metadata?: ProfileMetadata } = {},
  ): Promise<ProfileRecord> {
    const validated = parseProfileData(profile)
    if (!validated || (options.parentId !== undefined && !/^profile:[0-9a-f]{20}$/.test(options.parentId))
      || (options.metadata !== undefined && !isValidProfileMetadata(options.metadata))) {
      this.log.error('refuse invalid createProfile request', { title: profile?.title, parentId: options.parentId })
      throw new Error('invalid createProfile request')
    }
    const body = await this.requestJson('POST', '/api/v1/profiles', {
      profile: validated,
      ...(options.parentId === undefined ? {} : { parentId: options.parentId }),
      ...(options.metadata === undefined ? {} : { metadata: options.metadata }),
    })
    const record = parseProfileRecord(body)
    if (!record) {
      this.log.error('createProfile returned invalid record', { title: validated.title, payload: JSON.stringify(body) })
      throw new Error('invalid createProfile response')
    }
    this.log.info('created profile', { requestedTitle: validated.title, profileId: record.id })
    return record
  }

  async updateProfile(
    id: string,
    patch: { profile?: ProfileData; metadata?: ProfileMetadata | null },
  ): Promise<ProfileRecord> {
    const validated = patch.profile === undefined ? undefined : parseProfileData(patch.profile)
    if (!/^profile:[0-9a-f]{20}$/.test(id) || (patch.profile !== undefined && !validated)
      || (patch.metadata !== undefined && patch.metadata !== null && !isValidProfileMetadata(patch.metadata))) {
      this.log.error('refuse invalid updateProfile request', { profileId: id, title: patch.profile?.title })
      throw new Error('invalid updateProfile request')
    }
    const body = await this.requestJson('PUT', `/api/v1/profiles/${id}`, {
      ...(validated === undefined ? {} : { profile: validated }),
      ...(patch.metadata === undefined ? {} : { metadata: patch.metadata }),
    })
    const record = parseProfileRecord(body)
    if (!record) {
      this.log.error('updateProfile returned invalid record', { profileId: id, payload: JSON.stringify(body) })
      throw new Error('invalid updateProfile response')
    }
    this.log.info('updated profile', { previousProfileId: id, profileId: record.id })
    return record
  }

  async setProfileVisibility(id: string, visibility: 'visible' | 'hidden'): Promise<ProfileRecord> {
    if (!/^profile:[0-9a-f]{20}$/.test(id) || (visibility !== 'visible' && visibility !== 'hidden')) {
      this.log.error('refuse invalid profile visibility request', { profileId: id, visibility })
      throw new Error('invalid profile visibility request')
    }
    const body = await this.requestJson('PUT', `/api/v1/profiles/${id}/visibility`, { visibility })
    const record = parseProfileRecord(body)
    if (!record || record.visibility !== visibility) {
      this.log.error('profile visibility returned invalid record', { profileId: id, visibility, payload: JSON.stringify(body) })
      throw new Error('invalid profile visibility response')
    }
    this.log.info('profile visibility changed', { profileId: id, visibility })
    return record
  }

  async deleteProfile(id: string): Promise<void> {
    if (!/^profile:[0-9a-f]{20}$/.test(id)) {
      this.log.error('refuse invalid deleteProfile request', { profileId: id })
      throw new Error('invalid deleteProfile request')
    }
    const body = await this.requestJson('DELETE', `/api/v1/profiles/${id}`)
    if (!isRecord(body) || body.success !== true || body.id !== id) {
      this.log.error('deleteProfile returned invalid response', { profileId: id, payload: JSON.stringify(body) })
      throw new Error('invalid deleteProfile response')
    }
    this.log.info('profile deleted or hidden by host', { profileId: id })
  }

  async restoreDefaultProfile(filename: string): Promise<ProfileRecord> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,123}\.json$/.test(filename)) {
      this.log.error('refuse invalid default profile restore request', { filename })
      throw new Error('invalid default profile restore request')
    }
    const body = await this.requestJson('POST', `/api/v1/profiles/restore/${encodeURIComponent(filename)}`)
    const record = parseProfileRecord(body)
    if (!record || !record.isDefault || record.visibility !== 'visible') {
      this.log.error('restore default profile returned invalid record', { filename, payload: JSON.stringify(body) })
      throw new Error('invalid restore default profile response')
    }
    this.log.info('default profile restored', { filename, profileId: record.id })
    return record
  }

  async getMachineState(): Promise<MachineStateSnapshot> {
    const body = await this.requestJson('GET', '/api/v1/machine/state')
    const snapshot = parseMachineStateSnapshot(body, (field) => {
      this.log.warn('degrade invalid machine state field', { field, transport: 'rest' })
    })
    if (!snapshot) {
      this.log.error('invalid machine state snapshot', { payload: JSON.stringify(body) })
      throw new Error('machine state snapshot is invalid')
    }
    return snapshot
  }

  subscribeMachineSnapshots(
    onSnapshot: (snapshot: MachineStateSnapshot) => void,
    onStatus: (status: MachineSnapshotStatus) => void = () => {},
  ): () => void {
    const path = '/ws/v1/machine/snapshot'
    const url = buildWebSocketUrl(this.base, path)
    let active = true
    let attempt = 0
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let staleTimer: ReturnType<typeof setTimeout> | null = null
    let stale = false
    let socket: WebSocketLike

    const armStaleTimer = () => {
      if (staleTimer !== null) clearTimeout(staleTimer)
      staleTimer = setTimeout(() => {
        if (!active) return
        stale = true
        this.log.warn('machine snapshots became stale', { url, attempt })
        onStatus({ phase: 'stale', attempt })
      }, 5000)
    }

    const connect = () => {
      if (!active) return
      const current = this.webSocketFactory(url)
      socket = current
      this.log.info('subscribe machine snapshots', { url, attempt })
      current.onopen = () => {
        if (!active || socket !== current) return
        this.log.info('machine snapshot socket opened', { url, attempt })
        stale = false
        onStatus({ phase: 'connected', attempt })
        armStaleTimer()
        attempt = 0
      }
      current.onerror = (event) => this.log.error('machine snapshot socket error', { url, event: String(event) })
      current.onclose = (event) => {
        if (!active || socket !== current) return
        this.log.warn('machine snapshot socket closed', { url, event: String(event) })
        if (staleTimer !== null) clearTimeout(staleTimer)
        attempt += 1
        onStatus({ phase: 'reconnecting', attempt })
        reconnectTimer = setTimeout(connect, 1000)
      }
      current.onmessage = (event) => {
        if (!active || socket !== current) return
        let body: unknown
        try {
          body = JSON.parse(String(event.data))
        } catch (error) {
          this.log.warn('ignore malformed machine snapshot frame', {
            error: String(error),
            payload: String(event.data),
          })
          return
        }
        const snapshot = parseMachineStateSnapshot(body, (field) => {
          this.log.warn('degrade invalid machine snapshot field', { field, transport: 'websocket', url })
        })
        if (!snapshot) {
          this.log.warn('ignore invalid machine snapshot frame', { payload: JSON.stringify(body) })
          return
        }
        armStaleTimer()
        if (stale) {
          stale = false
          onStatus({ phase: 'connected', attempt })
        }
        onSnapshot(snapshot)
      }
    }

    connect()
    return () => {
      if (!active) return
      active = false
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      if (staleTimer !== null) clearTimeout(staleTimer)
      socket.onmessage = null
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
      this.log.info('unsubscribe machine snapshots', { url })
    }
  }

  subscribeShotState(onEvent: (event: ShotStateEvent) => void): () => void {
    const path = '/ws/v1/machine/shotState'
    const url = buildWebSocketUrl(this.base, path)
    let active = true
    let attempt = 0
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let socket: WebSocketLike

    const connect = () => {
      if (!active) return
      const current = this.webSocketFactory(url)
      socket = current
      this.log.info('subscribe shot state', { url, attempt })
      current.onopen = () => {
        if (!active || socket !== current) return
        this.log.info('shot state socket opened', { url, attempt })
        attempt = 0
      }
      current.onerror = (event) => this.log.error('shot state socket error', { url, event: String(event) })
      current.onclose = (event) => {
        if (!active || socket !== current) return
        this.log.warn('shot state socket closed', { url, event: String(event), attempt })
        attempt += 1
        reconnectTimer = setTimeout(connect, 1000)
      }
      current.onmessage = (event) => {
        if (!active || socket !== current) return
        let body: unknown
        try {
          body = JSON.parse(String(event.data))
        } catch (error) {
          this.log.warn('ignore malformed shot state frame', { error: String(error) })
          return
        }
        const parsed = parseShotStateEvent(body)
        if (!parsed) {
          this.log.warn('ignore invalid shot state frame', { payload: JSON.stringify(body) })
          return
        }
        onEvent(parsed)
      }
    }

    connect()
    return () => {
      if (!active) return
      active = false
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      socket.onmessage = null
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
      this.log.info('unsubscribe shot state', { url })
    }
  }

  subscribeMachineWaterLevels(
    onSnapshot: (snapshot: MachineWaterLevels) => void,
    onStatus: (status: MachineWaterLevelsConnectionStatus) => void = () => {},
  ): () => void {
    const path = '/ws/v1/machine/waterLevels'
    const url = buildWebSocketUrl(this.base, path)
    let active = true
    let attempt = 0
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let socket: WebSocketLike

    const connect = () => {
      if (!active) return
      const current = this.webSocketFactory(url)
      socket = current
      this.log.info('subscribe machine water levels', { url, attempt })
      current.onopen = () => {
        if (!active || socket !== current) return
        this.log.info('machine water levels socket opened', { url, attempt })
        onStatus({ connected: true })
        attempt = 0
      }
      current.onerror = (event) => this.log.error('machine water levels socket error', { url, event: String(event), attempt })
      current.onclose = (event) => {
        if (!active || socket !== current) return
        this.log.warn('machine water levels socket closed', { url, event: String(event), attempt })
        attempt += 1
        onStatus({ connected: false })
        reconnectTimer = setTimeout(connect, 1000)
      }
      current.onmessage = (event) => {
        if (!active || socket !== current) return
        let body: unknown
        try {
          body = JSON.parse(String(event.data))
        } catch (error) {
          this.log.warn('ignore malformed machine water levels frame', { error: String(error) })
          return
        }
        const levels = parseMachineWaterLevels(body)
        if (!levels) {
          this.log.warn('ignore invalid machine water levels frame', { payload: JSON.stringify(body) })
          return
        }
        onSnapshot(levels)
      }
    }

    connect()
    return () => {
      if (!active) return
      active = false
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      socket.onmessage = null
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
      this.log.info('unsubscribe machine water levels', { url })
    }
  }

  subscribeScaleSnapshots(
    onSnapshot: (snapshot: ScaleSnapshot) => void,
    onStatus: (status: ScaleConnectionStatus) => void = () => {},
  ): () => void {
    const path = '/ws/v1/scale/snapshot'
    const url = buildWebSocketUrl(this.base, path)
    let active = true
    let attempt = 0
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let socket: WebSocketLike

    const connect = () => {
      if (!active) return
      const current = this.webSocketFactory(url)
      socket = current
      this.log.info('subscribe scale snapshots', { url, attempt })
      current.onopen = () => {
        if (!active || socket !== current) return
        this.log.info('scale snapshot socket opened', { url, attempt })
        onStatus({ connected: true })
        attempt = 0
      }
      current.onerror = (event) => this.log.error('scale snapshot socket error', { url, event: String(event) })
      current.onclose = (event) => {
        if (!active || socket !== current) return
        this.log.warn('scale snapshot socket closed', { url, event: String(event), attempt })
        attempt += 1
        onStatus({ connected: false })
        reconnectTimer = setTimeout(connect, 1000)
      }
      current.onmessage = (event) => {
        if (!active || socket !== current) return
        let body: unknown
        try {
          body = JSON.parse(String(event.data))
        } catch (error) {
          this.log.warn('ignore malformed scale snapshot frame', { error: String(error) })
          return
        }
        if (!isRecord(body)) {
          this.log.warn('ignore invalid scale snapshot frame')
          return
        }
        if (body.status !== undefined) {
          if (body.status !== 'connected' && body.status !== 'disconnected') {
            this.log.warn('ignore invalid scale connection status', { status: String(body.status) })
            return
          }
          onStatus({ connected: body.status === 'connected' })
          return
        }
        const weight = optionalNumber(body.weight, -10, 2000)
        const weightFlow = optionalNumber(body.weightFlow, -5, 10)
        if (typeof body.timestamp !== 'string' || body.timestamp.length > 64 || !Number.isFinite(Date.parse(body.timestamp))
          || typeof weight !== 'number' || weightFlow === INVALID_OPTIONAL_NUMBER || weightFlow === undefined) {
          this.log.warn('ignore invalid scale measurement frame', { payload: JSON.stringify(body) })
          return
        }
        onSnapshot({ timestamp: body.timestamp, weight, weightFlow })
      }
    }

    connect()
    return () => {
      if (!active) return
      active = false
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      socket.onmessage = null
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
      this.log.info('unsubscribe scale snapshots', { url })
    }
  }

  subscribeDeviceSnapshots(onSnapshot: (snapshot: DeviceSnapshot) => void): () => void {
    const path = '/ws/v1/devices'
    const url = buildWebSocketUrl(this.base, path)
    const socket = this.webSocketFactory(url)
    let active = true
    this.log.info('subscribe device snapshots', { url })
    socket.onopen = () => this.log.info('device snapshot socket opened', { url })
    socket.onerror = (event) => this.log.error('device snapshot socket error', { url, event: String(event) })
    socket.onclose = (event) => this.log.warn('device snapshot socket closed', { url, event: String(event) })
    socket.onmessage = (event) => {
      if (!active) return
      let body: unknown
      try {
        body = JSON.parse(String(event.data))
      } catch (error) {
        this.log.warn('ignore malformed device snapshot frame', { error: String(error) })
        return
      }
      if (!isRecord(body) || !isRecord(body.connectionStatus)) {
        this.log.warn('ignore invalid device snapshot frame')
        return
      }
      const status = body.connectionStatus
      if (typeof status.phase !== 'string' || status.phase.length < 1 || status.phase.length > 64) {
        this.log.warn('ignore device snapshot with invalid phase')
        return
      }
      let deviceError: DeviceSnapshot['error'] = null
      if (status.error !== null) {
        if (!isRecord(status.error) || typeof status.error.kind !== 'string' || status.error.kind.length > 100 || typeof status.error.message !== 'string' || status.error.message.length > 1000) {
          this.log.warn('ignore device snapshot with invalid connection error')
          return
        }
        deviceError = { kind: status.error.kind, message: status.error.message }
      }
      let machineName: string | null = null
      if (body.devices !== undefined) {
        if (!Array.isArray(body.devices)) {
          this.log.warn('ignore device snapshot with invalid devices')
          return
        }
        const connectedMachines: string[] = []
        for (const device of body.devices) {
          if (!isRecord(device) || typeof device.name !== 'string' || device.name.trim().length < 1 || device.name.length > 200
            || typeof device.id !== 'string' || device.id.trim().length < 1 || device.id.length > 200
            || typeof device.state !== 'string' || device.state.length > 32
            || typeof device.type !== 'string' || device.type.length > 32
            || typeof device.available !== 'boolean') {
            this.log.warn('ignore device snapshot with invalid device entry')
            return
          }
          if (device.type === 'machine' && device.state === 'connected' && device.available) {
            connectedMachines.push(device.name.trim())
          }
        }
        if (connectedMachines.length === 1) [machineName] = connectedMachines
        if (connectedMachines.length > 1) {
          this.log.warn('device snapshot has multiple connected machines', { count: connectedMachines.length })
        }
      }
      onSnapshot({ phase: status.phase, machineName, error: deviceError })
    }
    return () => {
      if (!active) return
      active = false
      socket.onmessage = null
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
      this.log.info('unsubscribe device snapshots', { url })
    }
  }

  async getMachineInfo(): Promise<MachineInfo> {
    const body = await this.requestJson('GET', '/api/v1/machine/info')
    if (!isRecord(body) || !boundedString(body.version) || !boundedString(body.model)
      || !boundedString(body.serialNumber) || typeof body.GHC !== 'boolean') {
      throw new Error('invalid machine info')
    }
    return { version: body.version, model: body.model, serialNumber: body.serialNumber, groupHeadControllerPresent: body.GHC }
  }

  async getSystemInfo(): Promise<SystemInfo> {
    const body = await this.requestJson('GET', '/api/v1/info')
    if (!isRecord(body) || !boundedString(body.version, false) || !boundedString(body.buildNumber)
      || !boundedString(body.commitShort) || !boundedString(body.branch)
      || !boundedString(body.fullVersion, false) || !boundedString(body.localIp)) {
      throw new Error('invalid system info')
    }
    return {
      version: body.version,
      buildNumber: body.buildNumber,
      commitShort: body.commitShort,
      branch: body.branch,
      fullVersion: body.fullVersion,
      localIp: body.localIp,
    }
  }

  async getSkinServerStatus(): Promise<SkinServerStatus> {
    const body = await this.requestJson('GET', '/api/v1/webui/server/status')
    if (!isRecord(body) || typeof body.serving !== 'boolean') throw new Error('invalid skin server status')
    if (body.serving) {
      if (typeof body.port !== 'number' || !Number.isInteger(body.port) || body.port < 1 || body.port > 65535) {
        throw new Error('invalid skin server status')
      }
      this.log.info('skin server status loaded', { serving: true, port: body.port })
      return { serving: true, port: body.port }
    }
    if (body.port !== null) throw new Error('invalid skin server status')
    this.log.info('skin server status loaded', { serving: false })
    return { serving: false, port: null }
  }

  async submitFeedback(request: FeedbackRequest): Promise<FeedbackResult> {
    if (!isRecord(request)) throw new Error('invalid feedback request')
    const description = typeof request.description === 'string' ? request.description.trim() : ''
    if (description.length < 1 || description.length > 5000) throw new Error('invalid feedback description')
    if (!includesString(['bug', 'feature', 'question', 'other'] as const, request.type)
      || typeof request.includeLogs !== 'boolean' || typeof request.includeSystemInfo !== 'boolean') {
      throw new Error('invalid feedback options')
    }
    const body = await this.requestJson('POST', '/api/v1/feedback', {
      description,
      type: request.type,
      includeLogs: request.includeLogs,
      includeSystemInfo: request.includeSystemInfo,
    })
    if (!isRecord(body) || body.success !== true || typeof body.issueUrl !== 'string'
      || typeof body.issueNumber !== 'number' || !Number.isInteger(body.issueNumber) || body.issueNumber < 1) {
      throw new Error('invalid feedback result')
    }
    let issueUrl: URL
    try {
      issueUrl = new URL(body.issueUrl)
    } catch {
      throw new Error('invalid feedback issue URL')
    }
    if (issueUrl.protocol !== 'https:' || issueUrl.hostname !== 'github.com') throw new Error('invalid feedback issue URL')
    this.log.info('feedback submitted', { type: request.type, includeLogs: request.includeLogs, includeSystemInfo: request.includeSystemInfo, issueNumber: body.issueNumber })
    return { issueUrl: issueUrl.toString(), issueNumber: body.issueNumber }
  }

  async getSystemSettings(): Promise<SystemSettingsState> {
    const body = await this.requestJson('GET', '/api/v1/settings')
    const settings = parseSystemSettingsState(body)
    if (!settings) {
      this.log.warn('invalid system settings response')
      throw new Error('invalid system settings')
    }
    return settings
  }

  async updateSystemSettings(patch: SystemSettingsPatch): Promise<void> {
    if (!isRecord(patch)) throw new Error('setting patch must be an object')
    const entries = Object.entries(patch)
    if (entries.length !== 1) throw new Error('exactly one setting must be provided')
    const [key, value] = entries[0]
    const valid = key === 'chargingMode'
      ? includesString(CHARGING_MODES, value)
      : key === 'gatewayMode'
        ? includesString(['disabled', 'full', 'tracking'] as const, value)
        : key === 'logLevel'
          ? includesString(['WARNING', 'INFO', 'FINE', 'FINEST'] as const, value)
          : key === 'themeMode'
            ? includesString(['system', 'light', 'dark'] as const, value)
            : key === 'nightModeSleepTime' || key === 'nightModeMorningTime'
              ? typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1439
              : (key === 'nightModeEnabled' || key === 'lowBatteryBrightnessLimit') && typeof value === 'boolean'
    if (!valid) throw new Error(`invalid setting ${key}`)
    const body = await this.requestJson('POST', '/api/v1/settings', { [key]: value })
    if (body !== null) throw new Error('invalid settings update response')
    this.log.info('system setting updated', { key, value })
  }

  async getDisplayState(): Promise<DisplayState> {
    const body = await this.requestJson('GET', '/api/v1/display')
    const state = parseDisplayState(body)
    if (!state) throw new Error('invalid display state')
    return state
  }

  async setDisplayBrightness(brightness: number): Promise<DisplayState> {
    if (!Number.isInteger(brightness) || brightness < 0 || brightness > 100) throw new Error('invalid brightness')
    const body = await this.requestJson('PUT', '/api/v1/display/brightness', { brightness })
    const state = parseDisplayState(body)
    if (!state) throw new Error('invalid display state')
    this.log.info('display brightness updated', { requestedBrightness: brightness, actualBrightness: state.brightness })
    return state
  }

  async setDisplayWakeLock(enabled: boolean): Promise<DisplayState> {
    if (typeof enabled !== 'boolean') throw new Error('invalid wake lock state')
    const body = await this.requestJson(enabled ? 'POST' : 'DELETE', '/api/v1/display/wakelock')
    const state = parseDisplayState(body)
    if (!state) throw new Error('invalid display state')
    this.log.info('display wake lock updated', { enabled, wakeLockEnabled: state.wakeLockEnabled })
    return state
  }

  async getPlugins(): Promise<PluginInfo[]> {
    const body = await this.requestJson('GET', '/api/v1/plugins')
    if (!Array.isArray(body) || body.length > 200) throw new Error('invalid plugins')
    const plugins = body.map(parsePluginInfo)
    if (plugins.some((plugin) => plugin === null)
      || new Set(plugins.map((plugin) => plugin?.id)).size !== plugins.length) {
      this.log.warn('invalid plugins response')
      throw new Error('invalid plugins')
    }
    const validated = plugins as PluginInfo[]
    this.log.info('plugins loaded', { count: validated.length })
    return validated
  }

  async getSkins(): Promise<InstalledSkin[]> {
    const body = await this.requestJson('GET', '/api/v1/webui/skins')
    if (!Array.isArray(body) || body.length > 200) {
      this.log.warn('invalid installed skins response')
      throw new Error('invalid installed skins')
    }
    const skins = body.map(parseInstalledSkin)
    if (skins.some((skin) => skin === null) || new Set(skins.map((skin) => skin?.id)).size !== skins.length) {
      this.log.warn('invalid or duplicate installed skin entry')
      throw new Error('invalid installed skins')
    }
    const validated = skins as InstalledSkin[]
    this.log.info('installed skins loaded', { count: validated.length })
    return validated
  }

  async getDefaultSkin(): Promise<InstalledSkin> {
    const body = await this.requestJson('GET', '/api/v1/webui/skins/default')
    const skin = parseInstalledSkin(body)
    if (!skin) {
      this.log.warn('invalid default skin response')
      throw new Error('invalid default skin')
    }
    this.log.info('default skin loaded', { skinId: skin.id })
    return skin
  }

  canSwitchSkin(): boolean {
    return this.embeddedHost && typeof this.nativeBridge?.switchSkin === 'function'
  }

  requestSkinSwitch(skinId: string): boolean {
    if (!this.canSwitchSkin() || skinId.trim().length < 1 || skinId.length > 200 || /[\u0000-\u001f]/.test(skinId)) {
      this.log.warn('skin switch request rejected', { skinId, embeddedHost: this.embeddedHost })
      return false
    }
    try {
      const accepted = this.nativeBridge!.switchSkin(skinId) === true
      this.log.info('skin switch bridge responded', { skinId, accepted })
      return accepted
    } catch (error) {
      this.log.error('skin switch bridge failed', { skinId, error: String(error) })
      return false
    }
  }

  openExternal(url: string): void {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      this.log.warn('external navigation rejected malformed URL')
      throw new Error('invalid external URL')
    }
    if (url.length > 2048 || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      || parsed.username !== '' || parsed.password !== '') {
      this.log.warn('external navigation rejected unsafe URL', { protocol: parsed.protocol })
      throw new Error('invalid external URL')
    }
    this.log.info('external browser navigation requested', { host: parsed.host, path: parsed.pathname })
    this.externalNavigator(parsed.toString())
  }

  canOpenDashboard(): boolean {
    return this.embeddedHost && typeof this.nativeBridge?.exitToDashboard === 'function'
  }

  openDashboard(): void {
    if (!this.canOpenDashboard()) {
      this.log.warn('open dashboard unavailable outside embedded Decaid host')
      throw new Error('Decaid dashboard bridge unavailable')
    }
    this.log.info('request Decaid dashboard')
    this.nativeBridge!.exitToDashboard()
  }

  async getDevices(): Promise<DeviceInfo[]> {
    const body = await this.requestJson('GET', '/api/v1/devices')
    const devices = parseDeviceList(body)
    if (!devices) {
      this.log.warn('invalid devices response')
      throw new Error('invalid devices')
    }
    this.log.info('devices loaded', { count: devices.length })
    return devices
  }

  async scanDevices(): Promise<DeviceInfo[]> {
    const body = await this.requestJson('GET', '/api/v1/devices/scan?connect=false&quick=false')
    const devices = parseDeviceList(body)
    if (!devices) {
      this.log.warn('invalid device scan response')
      throw new Error('invalid device scan response')
    }
    this.log.info('device scan completed', { count: devices.length, connect: false })
    return devices
  }

  async scanAndConnectDevice(deviceId: string): Promise<DeviceConnectResult> {
    if (!isValidDeviceId(deviceId)) {
      this.log.warn('refuse invalid device scan-and-connect id')
      throw new Error('invalid deviceId')
    }
    this.log.info('scan and connect device requested', { deviceId })
    const body = await this.requestJson('GET', '/api/v1/devices/scan?connect=true&quick=false')
    const devices = parseDeviceList(body)
    if (!devices) {
      this.log.warn('invalid scan-and-connect response', { deviceId })
      throw new Error('invalid device scan response')
    }
    const device = devices.find((candidate) => candidate.id === deviceId)
    this.log.info('scan and connect device scan completed', { deviceId, deviceCount: devices.length, targetState: device?.state ?? null })
    if (device?.state === 'connected') {
      return {
        deviceId,
        operation: 'connect',
        outcome: 'connected',
        state: 'connected',
        connectionError: null,
        ...(device.connectionRole === undefined ? {} : { connectionRole: device.connectionRole }),
      }
    }
    return this.connectDevice(deviceId)
  }

  async connectDevice(deviceId: string, connectionRole?: 'primary' | 'auxiliary'): Promise<DeviceConnectResult> {
    if (!isValidDeviceId(deviceId)) {
      this.log.warn('refuse invalid device connect id')
      throw new Error('invalid deviceId')
    }
    const path = '/api/v1/devices/connect'
    this.log.info('PUT device connect', { deviceId, connectionRole: connectionRole ?? null })
    const response = await this.fetchImpl(buildUrl(this.base, path), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, ...(connectionRole === undefined ? {} : { connectionRole }) }),
    })
    const body: unknown = await response.json()
    const result = parseDeviceConnectResult(body, deviceId)
    if (!response.ok) {
      const hostError = isRecord(body) && typeof body.error === 'string' ? body.error : result?.connectionError?.message ?? null
      this.log.warn('device connect failed', { deviceId, connectionRole: connectionRole ?? null, status: response.status, outcome: result?.outcome ?? null, hostError })
      throw new DeviceOperationError(
        `device connect failed: HTTP ${response.status}${hostError ? `: ${hostError}` : ''}`,
        response.status,
        result?.outcome,
        hostError ?? undefined,
      )
    }
    if (!result) {
      this.log.warn('invalid device connect response', { deviceId, status: response.status })
      throw new Error('invalid device connect response')
    }
    if (result.outcome !== 'connected' && result.outcome !== 'alreadyConnected') {
      this.log.warn('device connect failed', { deviceId, status: response.status, outcome: result.outcome, connectionError: result.connectionError })
      throw new DeviceOperationError(
        `device connect failed: HTTP ${response.status}`,
        response.status,
        result.outcome,
        result.connectionError?.message,
      )
    }
    this.log.info('device connect succeeded', { deviceId, outcome: result.outcome, state: result.state })
    return result
  }

  subscribeDeviceManagementSnapshots(
    onSnapshot: (snapshot: DeviceManagementSnapshot) => void,
    onStatus: (status: DeviceManagementStatus) => void = () => {},
  ): () => void {
    const path = '/ws/v1/devices'
    const url = buildWebSocketUrl(this.base, path)
    let active = true
    let attempt = 0
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let socket: WebSocketLike

    const connect = () => {
      if (!active) return
      const current = this.webSocketFactory(url)
      socket = current
      this.log.info('subscribe device management snapshots', { url, attempt })
      current.onopen = () => {
        if (!active || socket !== current) return
        this.log.info('device management socket opened', { attempt })
        onStatus({ phase: 'connected', attempt })
        attempt = 0
      }
      current.onerror = (event) => this.log.error('device management socket error', { event: String(event), attempt })
      current.onclose = (event) => {
        if (!active || socket !== current) return
        this.log.warn('device management socket closed', { event: String(event), attempt })
        attempt += 1
        onStatus({ phase: 'reconnecting', attempt })
        reconnectTimer = setTimeout(connect, 1000)
      }
      current.onmessage = (event) => {
        if (!active || socket !== current) return
        let body: unknown
        try {
          body = JSON.parse(String(event.data))
        } catch (error) {
          this.log.warn('ignore malformed device management frame', { error: String(error) })
          return
        }
        const snapshot = parseDeviceManagementSnapshot(body)
        if (!snapshot) {
          this.log.warn('ignore invalid device management frame')
          return
        }
        onSnapshot(snapshot)
      }
    }

    connect()
    return () => {
      if (!active) return
      active = false
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      socket.onmessage = null
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
      this.log.info('unsubscribe device management snapshots', { url })
    }
  }

  async disconnectDevice(deviceId: string): Promise<void> {
    await this.deviceCommand('disconnect', deviceId)
  }

  async forgetDevice(deviceId: string): Promise<void> {
    await this.deviceCommand('forget', deviceId)
  }

  private async deviceCommand(operation: 'disconnect' | 'forget', deviceId: string): Promise<void> {
    if (!isValidDeviceId(deviceId)) {
      this.log.warn('refuse invalid device command id', { operation })
      throw new Error('invalid deviceId')
    }
    this.log.info('device command requested', { operation, deviceId })
    const body = await this.requestJson('PUT', `/api/v1/devices/${operation}`, { deviceId })
    if (body !== null) {
      this.log.warn('invalid device command response', { operation, deviceId })
      throw new Error(`invalid device ${operation} response`)
    }
    this.log.info('device command succeeded', { operation, deviceId })
  }

  async getAccountStatus(): Promise<AccountStatus> {
    const body = await this.requestJson('GET', '/api/v1/account/decent')
    if (!isRecord(body) || typeof body.loggedIn !== 'boolean') {
      this.log.warn('invalid account status response', { payload: JSON.stringify(body) })
      throw new Error('invalid account status')
    }
    this.log.info('account status loaded', { loggedIn: body.loggedIn })
    return { loggedIn: body.loggedIn }
  }

  async setMachineState(state: WritableMachineState): Promise<void> {
    if (!WRITABLE_MACHINE_STATE_SET.has(state)) {
      throw new Error(`refusing setMachineState(${String(state)}): not in whitelist [${WRITABLE_MACHINE_STATES.join('|')}]`)
    }
    this.log.info('request machine state change', { state })
    await this.requestJson('PUT', `/api/v1/machine/state/${state}`)
  }

  async getStore<T>(namespace: string, key: string): Promise<T | null> {
    const path = storePath(namespace, key)
    this.log.info('GET store', { path })
    const resp = await this.fetchImpl(buildUrl(this.base, path))
    if (resp.status === 404) return null
    if (!resp.ok) throw new Error(`GET store ${path} failed: HTTP ${resp.status}`)
    return (await resp.json()) as T
  }

  async setStore(namespace: string, key: string, value: unknown): Promise<void> {
    const path = storePath(namespace, key)
    this.log.info('POST store', { path })
    const resp = await this.fetchImpl(buildUrl(this.base, path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    })
    if (!resp.ok) throw new Error(`POST store ${path} failed: HTTP ${resp.status}`)
  }

  async deleteStore(namespace: string, key: string): Promise<void> {
    const path = storePath(namespace, key)
    this.log.info('DELETE store', { path })
    const resp = await this.fetchImpl(buildUrl(this.base, path), { method: 'DELETE' })
    if (resp.status === 404) return
    if (!resp.ok) throw new Error(`DELETE store ${path} failed: HTTP ${resp.status}`)
  }

  private async requestJson(method: string, path: string, body?: unknown): Promise<unknown> {
    this.log.info(`${method} ${path}`)
    const resp = await this.fetchImpl(buildUrl(this.base, path), {
      method,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
    if (!resp.ok) throw new Error(`${method} ${path} failed: HTTP ${resp.status}`)
    return resp.json()
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidWorkflowResponse(value: unknown): boolean {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name.trim().length === 0) return false
  if (!parseProfileData(value.profile) || !isRecord(value.context)) return false
  const context = value.context
  const targetDoseWeight = optionalNumber(context.targetDoseWeight, 0, 50)
  const targetWaterVolume = optionalNumber(context.targetWaterVolume, 0, 10000)
  if (targetDoseWeight === INVALID_OPTIONAL_NUMBER || targetWaterVolume === INVALID_OPTIONAL_NUMBER) return false
  if (typeof context.targetYield !== 'number' || !Number.isFinite(context.targetYield) || context.targetYield < 0 || context.targetYield > 1000) return false
  if (typeof context.finalBeverageType !== 'string' || context.finalBeverageType.length > 40) return false
  if (!isRecord(context.extras) || !isRecord(context.extras['easy-mode'])) return false
  const identity = context.extras['easy-mode']
  if (identity.schemaVersion !== 1 || (identity.source !== 'drink' && identity.source !== 'free')) return false
  if (typeof identity.profileId !== 'string' || !/^profile:[0-9a-f]{20}$/.test(identity.profileId)) return false
  if (identity.source === 'drink') {
    return typeof identity.drinkId === 'string' && identity.drinkId.length > 0 && typeof identity.drinkName === 'string' && identity.drinkName.length > 0
  }
  return true
}

function storePath(namespace: string, key: string): string {
  return `/api/v1/store/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`
}
