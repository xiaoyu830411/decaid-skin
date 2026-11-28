import type { DeviceInfo } from '../decaid/client'

export const SCALE_REMINDER_STORE_NAMESPACE = 'easy-mode'
export const SCALE_REMINDER_STORE_KEY = 'scaleReminder'

export interface ScaleReminderSettings {
  schemaVersion: 1
  enabled: boolean
}

export const DEFAULT_SCALE_REMINDER_SETTINGS: ScaleReminderSettings = {
  schemaVersion: 1,
  enabled: true,
}

export function parseScaleReminderSettings(value: unknown): ScaleReminderSettings | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const candidate = value as { schemaVersion?: unknown; enabled?: unknown }
  if (candidate.schemaVersion !== 1 || typeof candidate.enabled !== 'boolean') return null
  return { schemaVersion: 1, enabled: candidate.enabled }
}

export function isScaleConnected(device: DeviceInfo): boolean {
  return device.state === 'connected' && device.available === true
}

export function rememberedScales(devices: DeviceInfo[]): DeviceInfo[] {
  return devices.filter((device) => device.type === 'scale' && device.state !== 'discovered')
}

export function unresolvedScales(devices: DeviceInfo[]): DeviceInfo[] {
  return rememberedScales(devices).filter((device) => !isScaleConnected(device))
}

export type ScaleReminderStatus =
  | 'checking'
  | 'unconnected'
  | 'reconnecting'
  | 'failure'
  | 'success'

export interface ScaleReminderViewInput {
  wakeActive: boolean
  activated: boolean
  devicesKnown: boolean
  reconnecting: boolean
  failures: ReadonlyMap<string, string>
  devices: DeviceInfo[]
}

export type ScaleReminderView =
  | { visible: false }
  | {
      visible: true
      status: ScaleReminderStatus
      scales: DeviceInfo[]
      unresolved: DeviceInfo[]
    }

export function resolveScaleReminderView(input: ScaleReminderViewInput): ScaleReminderView {
  if (!input.wakeActive) return { visible: false }
  if (!input.devicesKnown) {
    if (!input.activated) return { visible: false }
    return { visible: true, status: 'checking', scales: [], unresolved: [] }
  }
  const scales = rememberedScales(input.devices)
  if (scales.length === 0) return { visible: false }
  const unresolved = unresolvedScales(input.devices)
  if (unresolved.length === 0) {
    if (!input.activated) return { visible: false }
    return { visible: true, status: 'success', scales, unresolved }
  }
  if (input.reconnecting) return { visible: true, status: 'reconnecting', scales, unresolved }
  if (input.failures.size > 0) return { visible: true, status: 'failure', scales, unresolved }
  if (unresolved.some((device) => device.state === 'connecting' || device.state === 'disconnecting')) {
    return { visible: true, status: 'checking', scales, unresolved }
  }
  return { visible: true, status: 'unconnected', scales, unresolved }
}
