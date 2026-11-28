import { describe, expect, it } from 'vitest'
import type { DeviceInfo } from '../decaid/client'
import {
  DEFAULT_SCALE_REMINDER_SETTINGS,
  isScaleConnected,
  parseScaleReminderSettings,
  rememberedScales,
  resolveScaleReminderView,
  unresolvedScales,
} from './scaleReminder'

function device(overrides: Partial<DeviceInfo>): DeviceInfo {
  return {
    name: 'Scale',
    id: 'scale-1',
    state: 'disconnected',
    type: 'scale',
    available: true,
    ...overrides,
  }
}

describe('scale reminder settings', () => {
  it('parses a supported persisted setting', () => {
    expect(parseScaleReminderSettings({ schemaVersion: 1, enabled: false })).toEqual({
      schemaVersion: 1,
      enabled: false,
    })
  })

  it.each([
    ['missing version', { enabled: true }],
    ['unsupported version', { schemaVersion: 2, enabled: true }],
    ['non-boolean enabled', { schemaVersion: 1, enabled: 'yes' }],
    ['array payload', []],
    ['null payload', null],
  ])('rejects %s', (_label, value) => {
    expect(parseScaleReminderSettings(value)).toBeNull()
  })

  it('uses enabled as the safe default', () => {
    expect(DEFAULT_SCALE_REMINDER_SETTINGS).toEqual({ schemaVersion: 1, enabled: true })
  })
})

describe('scale reminder devices', () => {
  it('requires both connected state and availability', () => {
    expect(isScaleConnected(device({ state: 'connected', available: true }))).toBe(true)
    expect(isScaleConnected(device({ state: 'connected', available: false }))).toBe(false)
    expect(isScaleConnected(device({ state: 'connecting', available: true }))).toBe(false)
  })

  it('includes remembered primary and auxiliary scales but excludes unpaired discoveries', () => {
    const devices = [
      device({ id: 'primary', state: 'disconnected' }),
      device({ id: 'auxiliary', state: 'connected', connectionRole: 'auxiliary' }),
      device({ id: 'discovered', state: 'discovered' }),
      device({ id: 'machine', type: 'machine' }),
    ]

    expect(rememberedScales(devices).map((item) => item.id)).toEqual(['primary', 'auxiliary'])
  })

  it('returns only remembered scales that are not connected and available', () => {
    const devices = [
      device({ id: 'ready', state: 'connected', available: true }),
      device({ id: 'offline', state: 'disconnected', available: false }),
      device({ id: 'unavailable', state: 'connected', available: false }),
      device({ id: 'discovered', state: 'discovered' }),
    ]

    expect(unresolvedScales(devices).map((item) => item.id)).toEqual(['offline', 'unavailable'])
  })
})

describe('resolveScaleReminderView', () => {
  const baseInput = {
    wakeActive: true,
    activated: false,
    devicesKnown: true,
    reconnecting: false,
    failures: new Map<string, string>(),
    devices: [] as DeviceInfo[],
  }

  it('stays hidden outside the current wake', () => {
    const view = resolveScaleReminderView({
      ...baseInput,
      wakeActive: false,
      devices: [device({ id: 'offline', state: 'disconnected' })],
    })

    expect(view).toEqual({ visible: false })
  })

  it('stays hidden before activation while the device list is unknown', () => {
    const view = resolveScaleReminderView({ ...baseInput, devicesKnown: false })

    expect(view).toEqual({ visible: false })
  })

  it('stays hidden when no scale has been remembered', () => {
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      devices: [device({ id: 'machine', type: 'machine' })],
    })

    expect(view).toEqual({ visible: false })
  })

  it('reports an unconnected remembered scale after activation', () => {
    const offline = device({ id: 'offline', state: 'disconnected' })
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      devices: [offline, device({ id: 'machine', type: 'machine' })],
    })

    expect(view).toEqual({
      visible: true,
      status: 'unconnected',
      scales: [offline],
      unresolved: [offline],
    })
  })

  it('reports success once every remembered scale is connected and available', () => {
    const ready = device({ id: 'ready', state: 'connected', available: true })
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      devices: [ready],
    })

    expect(view).toEqual({
      visible: true,
      status: 'success',
      scales: [ready],
      unresolved: [],
    })
  })

  it('stays hidden before activation when every remembered scale is already connected', () => {
    const view = resolveScaleReminderView({
      ...baseInput,
      devices: [device({ id: 'ready', state: 'connected', available: true })],
    })

    expect(view).toEqual({ visible: false })
  })

  it('reports reconnecting while a batch reconnect is running', () => {
    const offline = device({ id: 'offline', state: 'disconnected' })
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      reconnecting: true,
      devices: [offline],
    })

    expect(view).toEqual({
      visible: true,
      status: 'reconnecting',
      scales: [offline],
      unresolved: [offline],
    })
  })

  it('reports failure when a reconnect attempt recorded a failure', () => {
    const offline = device({ id: 'offline', state: 'disconnected' })
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      failures: new Map([['offline', 'timeout']]),
      devices: [offline],
    })

    expect(view).toEqual({
      visible: true,
      status: 'failure',
      scales: [offline],
      unresolved: [offline],
    })
  })

  it.each(['connecting', 'disconnecting'] as const)(
    'reports checking while a scale is %s',
    (state) => {
      const busy = device({ id: 'busy', state })
      const view = resolveScaleReminderView({
        ...baseInput,
        activated: true,
        devices: [busy],
      })

      expect(view).toEqual({
        visible: true,
        status: 'checking',
        scales: [busy],
        unresolved: [busy],
      })
    },
  )

  it('prefers success over stale failure records once every scale is connected', () => {
    const ready = device({ id: 'ready', state: 'connected', available: true })
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      failures: new Map([['ready', 'timeout']]),
      devices: [ready],
    })

    expect(view).toEqual({
      visible: true,
      status: 'success',
      scales: [ready],
      unresolved: [],
    })
  })

  it('reports checking after activation while the device list is temporarily unknown', () => {
    const view = resolveScaleReminderView({
      ...baseInput,
      activated: true,
      devicesKnown: false,
    })

    expect(view).toEqual({
      visible: true,
      status: 'checking',
      scales: [],
      unresolved: [],
    })
  })
})
