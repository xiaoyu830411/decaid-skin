import { describe, it, expect, afterEach, vi } from 'vitest'
import { DecaidClient, buildUrl, isMachineState, type FetchLike, type ProfileRecord, type WorkflowPatch } from './client'
import type { ProfileData, ProfileMetadata, ProfileStep } from './profile'

interface RecordedCall {
  url: string
  init?: { method?: string; headers?: Record<string, string>; body?: string }
}

afterEach(() => {
  vi.useRealTimers()
})

const profileRecordFixture: ProfileRecord & Record<string, unknown> = {
  id: 'profile:0123456789abcdef0123',
  profile: {
    version: '2',
    title: 'Adaptive v2',
    author: 'Decent',
    notes: 'A real DE1 v2 profile.',
    beverage_type: 'espresso',
    steps: [
      {
        name: 'Extraction',
        pump: 'flow',
        transition: 'smooth',
        temperature: 93,
        sensor: 'coffee',
        seconds: 30,
        volume: 100,
        weight: 0,
        flow: 1.5,
        pressure: 3,
        exit: { type: 'pressure', condition: 'over', value: 9 },
        limiter: { value: 9.5, range: 0.6 },
      },
    ],
    tank_temperature: 0,
    target_weight: 36,
    target_volume: 36,
    target_volume_count_start: 3,
  },
  metadataHash: 'metadata-hash',
  compoundHash: 'compound-hash',
  parentId: null,
  visibility: 'visible',
  isDefault: true,
  createdAt: '2026-11-14T00:00:00.000Z',
  updatedAt: '2026-11-14T00:00:00.000Z',
  metadata: { source: 'bundled', filename: 'best_practice.json' },
}

function fakeFetch(
  log: RecordedCall[],
  responder: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => { ok: boolean; status: number; body?: unknown },
) {
  return async (url: string, init?: Parameters<FetchLike>[1]) => {
    const textInit = init as { method?: string; headers?: Record<string, string>; body?: string } | undefined
    log.push({ url, init: textInit })
    const r = responder(url, textInit)
    return { ok: r.ok, status: r.status, json: async () => r.body }
  }
}

describe('buildUrl', () => {
  it('拼接 base 与路径不重复斜杠', () => {
    expect(buildUrl('http://h:3000', '/api/v1/x')).toBe('http://h:3000/api/v1/x')
  })
  it('base 带尾斜杠也安全', () => {
    expect(buildUrl('http://h:3000/', '/api/v1/x')).toBe('http://h:3000/api/v1/x')
  })
  it('空 base 时为同源相对路径', () => {
    expect(buildUrl('', '/api/v1/x')).toBe('/api/v1/x')
  })
})

describe('isMachineState 边界校验', () => {
  it('接受 Decaid 全部可观察状态，包括预热、缺水和清洁', () => {
    expect(isMachineState('espresso')).toBe(true)
    expect(isMachineState('preheating')).toBe(true)
    expect(isMachineState('needsWater')).toBe(true)
    expect(isMachineState('cleaning')).toBe(true)
    expect(isMachineState('fwUpgrade')).toBe(true)
  })
  it('拒绝未知状态与非法类型', () => {
    expect(isMachineState('not-a-state')).toBe(false)
    expect(isMachineState('')).toBe(false)
    expect(isMachineState(42)).toBe(false)
    expect(isMachineState({})).toBe(false)
    expect(isMachineState(null)).toBe(false)
  })
})

describe('DecaidClient', () => {
  it('默认从当前 Skin hostname 连接 Decaid 8080 端口，而非 Skin 自己的端口', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 404 })),
    })

    await client.getStore('easy-mode', 'onboarding')

    expect(log[0].url).toBe(`http://${window.location.hostname}:8080/api/v1/store/easy-mode/onboarding`)
  })


  it('subscribeMachineSnapshots 解析真实快照帧并通知订阅者', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    let openedUrl = ''
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      baseUrl: 'http://machine.local:8080',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: (url) => {
        openedUrl = url
        return socket
      },
    })

    client.subscribeMachineSnapshots(onSnapshot)
    socket.onmessage?.({
      data: JSON.stringify({
        timestamp: '2026-11-14T08:00:00.000Z',
        state: { state: 'espresso', substate: 'pouring' },
        pressure: 9.1,
        flow: 2.5,
        targetPressure: 9,
        targetFlow: 2.5,
        mixTemperature: 93.2,
        groupTemperature: 96.2,
        profileFrame: 2,
      }),
    })

    expect(openedUrl).toBe('ws://machine.local:8080/ws/v1/machine/snapshot')
    expect(onSnapshot).toHaveBeenCalledWith({
      state: 'espresso',
      substate: 'pouring',
      timestamp: '2026-11-14T08:00:00.000Z',
      pressure: 9.1,
      flow: 2.5,
      targetPressure: 9,
      targetFlow: 2.5,
      mixTemperature: 93.2,
      groupTemperature: 96.2,
      profileFrame: 2,
    })
  })


  it('实时 groupTemperature 缺失或非法时只降级温度，其他快照数据仍送达', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    client.subscribeMachineSnapshots(onSnapshot)
    const frame = {
      timestamp: '2026-11-14T08:00:00.000Z',
      state: { state: 'espresso', substate: 'pouring' },
      pressure: 9.1,
      flow: 2.5,
      mixTemperature: 93.2,
    }

    for (const groupTemperature of [undefined, null, '96', 111]) {
      socket.onmessage?.({ data: JSON.stringify({ ...frame, groupTemperature }) })
    }

    expect(onSnapshot).toHaveBeenCalledTimes(4)
    for (const call of onSnapshot.mock.calls) {
      expect(call[0]).toEqual(expect.objectContaining({
        state: 'espresso', substate: 'pouring', pressure: 9.1, flow: 2.5,
        mixTemperature: 93.2, groupTemperature: null,
      }))
    }
  })


  it('压力、流量和机器目标字段非法时只降级对应字段，其余实测仍送达', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    client.subscribeMachineSnapshots(onSnapshot)
    const frame = {
      timestamp: '2026-11-14T08:00:00.000Z',
      state: { state: 'espresso', substate: 'pouring' },
      pressure: 9.1,
      flow: 2.5,
      targetPressure: 9,
      targetFlow: 2.5,
      mixTemperature: 93.2,
      profileFrame: 1,
    }

    socket.onmessage?.({ data: JSON.stringify({ ...frame, targetPressure: 17 }) })
    socket.onmessage?.({ data: JSON.stringify({ ...frame, pressure: 17, flow: -1, targetFlow: 16.1 }) })

    expect(onSnapshot).toHaveBeenCalledTimes(2)
    expect(onSnapshot.mock.calls[0][0]).toEqual(expect.objectContaining({
      pressure: 9.1, flow: 2.5, targetPressure: null, targetFlow: 2.5, mixTemperature: 93.2,
    }))
    expect(onSnapshot.mock.calls[1][0]).toEqual(expect.objectContaining({
      pressure: null, flow: null, targetPressure: 9, targetFlow: null, mixTemperature: 93.2,
    }))
  })


  it('蒸气快照解析整数蒸气温度，非法目标或蒸气温度只降级对应字段', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    client.subscribeMachineSnapshots(onSnapshot)
    const frame = {
      timestamp: '2026-11-14T08:00:00.000Z',
      state: { state: 'steam', substate: 'pouring' },
      pressure: 1.4,
      flow: 0.8,
      steamTemperature: 150,
      targetMixTemperature: 75,
    }
    socket.onmessage?.({ data: JSON.stringify(frame) })
    socket.onmessage?.({ data: JSON.stringify({ ...frame, steamTemperature: 150.5 }) })
    socket.onmessage?.({ data: JSON.stringify({ ...frame, targetMixTemperature: 111 }) })

    expect(onSnapshot).toHaveBeenCalledTimes(3)
    expect(onSnapshot).toHaveBeenNthCalledWith(1, {
      state: 'steam', substate: 'pouring', timestamp: frame.timestamp,
      pressure: 1.4, flow: 0.8, steamTemperature: 150, targetMixTemperature: 75, groupTemperature: null,
    })
    expect(onSnapshot).toHaveBeenNthCalledWith(2, expect.objectContaining({
      pressure: 1.4, flow: 0.8, steamTemperature: null, targetMixTemperature: 75,
    }))
    expect(onSnapshot).toHaveBeenNthCalledWith(3, expect.objectContaining({
      pressure: 1.4, flow: 0.8, steamTemperature: 150, targetMixTemperature: null,
    }))
  })


  it('忽略非法 JSON 和未知状态，后续有效快照仍可送达', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    client.subscribeMachineSnapshots(onSnapshot)

    expect(() => socket.onmessage?.({ data: '{broken' })).not.toThrow()
    socket.onmessage?.({ data: JSON.stringify({ state: { state: 'not-a-state' } }) })
    socket.onmessage?.({ data: JSON.stringify({ state: { state: 'idle', substate: 'idle' } }) })

    expect(onSnapshot).toHaveBeenCalledTimes(1)
    expect(onSnapshot).toHaveBeenCalledWith({ state: 'idle', substate: 'idle', groupTemperature: null })
  })

  it('取消订阅后不再派送已排队的帧，重复取消不会重复关闭连接', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    const unsubscribe = client.subscribeMachineSnapshots(onSnapshot)
    const queuedHandler = socket.onmessage

    unsubscribe()
    unsubscribe()
    queuedHandler?.({ data: JSON.stringify({ state: { state: 'idle', substate: 'idle' } }) })

    expect(socket.close).toHaveBeenCalledTimes(1)
    expect(onSnapshot).not.toHaveBeenCalled()
  })

  it('机器快照断线后自动重连，取消订阅后不再重连', () => {
    vi.useFakeTimers()
    const sockets = Array.from({ length: 2 }, () => ({
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }))
    let socketCount = 0
    const onSnapshot = vi.fn()
    const onStatus = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => sockets[socketCount++],
    })
    const unsubscribe = client.subscribeMachineSnapshots(onSnapshot, onStatus)

    const firstClose = sockets[0].onclose
    firstClose?.({})
    vi.advanceTimersByTime(999)
    expect(socketCount).toBe(1)
    vi.advanceTimersByTime(1)
    expect(socketCount).toBe(2)
    if (socketCount !== 2) return
    sockets[1].onopen?.({})
    sockets[1].onmessage?.({ data: JSON.stringify({ state: { state: 'espresso', substate: 'pouring' } }) })
    expect(onSnapshot).toHaveBeenCalledWith({ state: 'espresso', substate: 'pouring', groupTemperature: null })
    expect(onStatus).toHaveBeenCalledWith({ phase: 'reconnecting', attempt: 1 })
    expect(onStatus).toHaveBeenCalledWith({ phase: 'connected', attempt: 1 })

    const queuedClose = sockets[1].onclose
    unsubscribe()
    queuedClose?.({})
    vi.advanceTimersByTime(10000)
    expect(socketCount).toBe(2)
  })

  it('五秒没有有效快照时标记陈旧，非法帧不刷新时效，恢复后回到已连接', () => {
    vi.useFakeTimers()
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onStatus = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    client.subscribeMachineSnapshots(vi.fn(), onStatus)
    socket.onopen?.({})

    vi.advanceTimersByTime(4000)
    socket.onmessage?.({ data: '{broken' })
    vi.advanceTimersByTime(999)
    expect(onStatus).not.toHaveBeenCalledWith({ phase: 'stale', attempt: 0 })
    vi.advanceTimersByTime(1)
    expect(onStatus).toHaveBeenCalledWith({ phase: 'stale', attempt: 0 })

    socket.onmessage?.({ data: JSON.stringify({ state: { state: 'idle', substate: 'idle' } }) })
    expect(onStatus).toHaveBeenLastCalledWith({ phase: 'connected', attempt: 0 })
  })

  it('subscribeShotState 解析真实停止事件和开放原因，并拒绝非法事件数据', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    let openedUrl = ''
    const onEvent = vi.fn()
    const client = new DecaidClient({
      baseUrl: 'http://machine.local:8080',
      webSocketFactory: (url) => {
        openedUrl = url
        return socket
      },
    })
    client.subscribeShotState(onEvent)
    const event = {
      event: 'decision',
      timestamp: '2026-11-18T08:00:30.000Z',
      shotId: 'shot-123',
      state: 'pouring',
      machineState: 'espresso',
      machineSubstate: 'pouring',
      profileFrame: 2,
      scaleConnected: true,
      scaleLost: false,
      machineHasAutonomousSAW: false,
      decision: {
        kind: 'stop',
        reason: 'futureStopReason',
        details: 'A future host reason',
        data: { targetYield: 36, projectedWeight: 36.4, ignored: 'not trusted' },
      },
    }

    socket.onmessage?.({ data: JSON.stringify(event) })
    socket.onmessage?.({ data: JSON.stringify({ ...event, decision: { ...event.decision, data: { frame: -1 } } }) })
    socket.onmessage?.({ data: JSON.stringify({ ...event, profileFrame: 300 }) })

    expect(openedUrl).toBe('ws://machine.local:8080/ws/v1/machine/shotState')
    expect(onEvent).toHaveBeenCalledTimes(1)
    expect(onEvent).toHaveBeenCalledWith({
      ...event,
      decision: {
        kind: 'stop',
        reason: 'futureStopReason',
        details: 'A future host reason',
        data: { targetYield: 36, projectedWeight: 36.4 },
      },
    })
  })

  it('subscribeMachineWaterLevels 只发布严格校验后的毫米水位帧', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    let openedUrl = ''
    const onSnapshot = vi.fn()
    const onStatus = vi.fn()
    const client = new DecaidClient({
      baseUrl: 'http://machine.local:8080',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: (url) => {
        openedUrl = url
        return socket
      },
    })

    client.subscribeMachineWaterLevels(onSnapshot, onStatus)
    socket.onopen?.({})
    socket.onmessage?.({ data: JSON.stringify({ currentLevel: 42.5, refillLevel: 12 }) })
    socket.onmessage?.({ data: '{bad json' })
    socket.onmessage?.({ data: JSON.stringify({ currentLevel: '42.5', refillLevel: 12 }) })
    socket.onmessage?.({ data: JSON.stringify({ currentLevel: -1, refillLevel: 12 }) })

    expect(openedUrl).toBe('ws://machine.local:8080/ws/v1/machine/waterLevels')
    expect(onStatus).toHaveBeenCalledWith({ connected: true })
    expect(onSnapshot).toHaveBeenCalledTimes(1)
    expect(onSnapshot).toHaveBeenCalledWith({ currentLevel: 42.5, refillLevel: 12 })
  })

  it('水位 WebSocket 断线后重连并标记不可用，退订后不再重连', () => {
    vi.useFakeTimers()
    const sockets = Array.from({ length: 2 }, () => ({
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }))
    let socketCount = 0
    const onStatus = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => sockets[socketCount++],
    })
    const unsubscribe = client.subscribeMachineWaterLevels(vi.fn(), onStatus)

    sockets[0].onopen?.({})
    const firstClose = sockets[0].onclose
    firstClose?.({})
    expect(onStatus).toHaveBeenLastCalledWith({ connected: false })
    vi.advanceTimersByTime(999)
    expect(socketCount).toBe(1)
    vi.advanceTimersByTime(1)
    expect(socketCount).toBe(2)
    if (socketCount !== 2) return
    sockets[1].onopen?.({})
    expect(onStatus).toHaveBeenLastCalledWith({ connected: true })

    const queuedClose = sockets[1].onclose
    unsubscribe()
    queuedClose?.({})
    vi.advanceTimersByTime(10000)
    expect(socketCount).toBe(2)
    expect(sockets[1].close).toHaveBeenCalledTimes(1)
  })

  it('subscribeScaleSnapshots 分离真实秤重帧与连接状态，并拒绝非法数值', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    let openedUrl = ''
    const onSnapshot = vi.fn()
    const onStatus = vi.fn()
    const client = new DecaidClient({
      baseUrl: 'http://machine.local:8080',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: (url) => {
        openedUrl = url
        return socket
      },
    })
    client.subscribeScaleSnapshots(onSnapshot, onStatus)

    socket.onmessage?.({ data: JSON.stringify({ status: 'disconnected' }) })
    socket.onmessage?.({ data: JSON.stringify({ status: 'connected' }) })
    socket.onmessage?.({ data: JSON.stringify({ timestamp: '2026-11-14T08:00:00.000Z', weight: '12.3', weightFlow: 1.2 }) })
    socket.onmessage?.({ data: JSON.stringify({ timestamp: '2026-11-14T08:00:00.100Z', weight: 12.3, weightFlow: 1.2, battery: 80, timerValue: 100 }) })

    expect(openedUrl).toBe('ws://machine.local:8080/ws/v1/scale/snapshot')
    expect(onStatus.mock.calls).toEqual([[{ connected: false }], [{ connected: true }]])
    expect(onSnapshot).toHaveBeenCalledTimes(1)
    expect(onSnapshot).toHaveBeenCalledWith({
      timestamp: '2026-11-14T08:00:00.100Z',
      weight: 12.3,
      weightFlow: 1.2,
    })
  })

  it('秤快照断线后自动重连，取消订阅后不再重连', () => {
    vi.useFakeTimers()
    const sockets = Array.from({ length: 2 }, () => ({
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }))
    let socketCount = 0
    const onStatus = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => sockets[socketCount++],
    })
    const unsubscribe = client.subscribeScaleSnapshots(vi.fn(), onStatus)

    sockets[0].onopen?.({})
    const firstClose = sockets[0].onclose
    firstClose?.({})
    expect(onStatus).toHaveBeenLastCalledWith({ connected: false })
    vi.advanceTimersByTime(999)
    expect(socketCount).toBe(1)
    vi.advanceTimersByTime(1)
    expect(socketCount).toBe(2)
    if (socketCount !== 2) return
    sockets[1].onopen?.({})
    expect(onStatus).toHaveBeenLastCalledWith({ connected: true })

    const queuedClose = sockets[1].onclose
    unsubscribe()
    queuedClose?.({})
    vi.advanceTimersByTime(10000)
    expect(socketCount).toBe(2)
  })

  it('getProfiles 读取真实 ProfileRecord 并保留默认文件名与内容 id', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: [profileRecordFixture] })),
    })

    const records = await client.getProfiles()

    expect(log[0].url).toBe('http://h/api/v1/profiles?includeHidden=true')
    expect(records).toHaveLength(1)
    expect(records[0].id).toBe('profile:0123456789abcdef0123')
    expect(records[0].profile.title).toBe('Adaptive v2')
    expect(records[0].profile.steps[0].pump).toBe('flow')
    expect(records[0].metadata?.filename).toBe('best_practice.json')
  })

  it('getProfiles 校验并保留 EasyMode 标签，拒绝非法标签数组', async () => {
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({
        ok: true,
        status: 200,
        body: [
          { ...profileRecordFixture, metadata: { ...profileRecordFixture.metadata, easyModeTags: ['花香', '低压力'] } },
          { ...profileRecordFixture, id: 'profile:11111111111111111111', metadata: { easyModeTags: '花香' } },
          { ...profileRecordFixture, id: 'profile:22222222222222222222', metadata: { easyModeTags: ['a'.repeat(25)] } },
          { ...profileRecordFixture, id: 'profile:33333333333333333333', metadata: { easyModeTags: Array.from({ length: 13 }, (_, index) => String(index)) } },
        ],
      })),
    })

    const records = await client.getProfiles()

    expect(records).toHaveLength(1)
    expect(records[0].metadata?.easyModeTags).toEqual(['花香', '低压力'])
  })

  it('getProfiles 校验并保留默认建议粉重与液重，拒绝非法建议值', async () => {
    const suggested = {
      ...profileRecordFixture,
      metadata: { ...profileRecordFixture.metadata, easyModeDoseWeight: 18, easyModeYieldWeight: 40.5 },
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({
        ok: true,
        status: 200,
        body: [
          suggested,
          { ...profileRecordFixture, id: 'profile:11111111111111111111', metadata: { easyModeDoseWeight: '18' } },
          { ...profileRecordFixture, id: 'profile:22222222222222222222', metadata: { easyModeDoseWeight: 0 } },
          { ...profileRecordFixture, id: 'profile:33333333333333333333', metadata: { easyModeDoseWeight: 50.1 } },
          { ...profileRecordFixture, id: 'profile:44444444444444444444', metadata: { easyModeYieldWeight: 1000.1 } },
        ],
      })),
    })

    const records = await client.getProfiles()

    expect(records).toHaveLength(1)
    expect(records[0].metadata?.easyModeDoseWeight).toBe(18)
    expect(records[0].metadata?.easyModeYieldWeight).toBe(40.5)
  })

  it('getProfiles 保留五种真实萃取类型，跳过非法、旧别名或已删除记录', async () => {
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({
        ok: true,
        status: 200,
        body: [
          profileRecordFixture,
          null,
          { ...profileRecordFixture, id: '../bad' },
          { ...profileRecordFixture, id: 'profile:11111111111111111111', profile: { ...profileRecordFixture.profile, title: '' } },
          { ...profileRecordFixture, id: 'profile:22222222222222222222', profile: { ...profileRecordFixture.profile, steps: [] } },
          { ...profileRecordFixture, id: 'profile:33333333333333333333', profile: { ...profileRecordFixture.profile, steps: [{ ...profileRecordFixture.profile.steps[0], pump: 'unknown' }] } },
          { ...profileRecordFixture, id: 'profile:44444444444444444444', profile: { ...profileRecordFixture.profile, beverage_type: 'calibrate' } },
          { ...profileRecordFixture, id: 'profile:55555555555555555555', visibility: 'deleted' },
          { ...profileRecordFixture, id: 'profile:66666666666666666666', profile: { ...profileRecordFixture.profile, tank_temperature: '0' } },
          { ...profileRecordFixture, id: 'profile:77777777777777777777', profile: { ...profileRecordFixture.profile, steps: [{ ...profileRecordFixture.profile.steps[0], exit: { type: 'pressure', condition: 'sideways', value: 9 } }] } },
          { ...profileRecordFixture, id: 'profile:88888888888888888888', metadata: { filename: '../best_practice.json' } },
          { ...profileRecordFixture, id: 'profile:99999999999999999999', profile: { ...profileRecordFixture.profile, beverage_type: 'cleaning' } },
          { ...profileRecordFixture, id: 'profile:aaaaaaaaaaaaaaaaaaaa', profile: { ...profileRecordFixture.profile, beverage_type: 'manual' } },
          { ...profileRecordFixture, id: 'profile:bbbbbbbbbbbbbbbbbbbb', profile: { ...profileRecordFixture.profile, beverage_type: 'tea' } },
          { ...profileRecordFixture, id: 'profile:cccccccccccccccccccc', profile: { ...profileRecordFixture.profile, beverage_type: 'filter' } },
        ],
      })),
    })

    const records = await client.getProfiles()

    expect(records.map((record) => record.id)).toEqual([
      profileRecordFixture.id,
      'profile:44444444444444444444',
      'profile:99999999999999999999',
      'profile:aaaaaaaaaaaaaaaaaaaa',
    ])
  })

  it('createProfile 在发送 HTTP 前拒绝超出机器安全边界的阶段字段', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 201, body: profileRecordFixture })),
    })
    const base = profileRecordFixture.profile
    const step = base.steps[0]
    const invalidSteps: ProfileStep[] = [
      { ...step, temperature: 106 },
      { ...step, seconds: 128 },
      { ...step, volume: 1024 },
      { ...step, weight: 1001 },
      { ...step, flow: 16 },
      { ...step, pump: 'pressure', pressure: 13 },
      { ...step, exit: { type: 'pressure', condition: 'over', value: 13 } },
      { ...step, exit: { type: 'flow', condition: 'over', value: 9 } },
      { ...step, limiter: { value: 16, range: 0.6 } },
      { ...step, limiter: { value: 9, range: 6 } },
    ]

    for (const invalidStep of invalidSteps) {
      const profile: ProfileData = { ...base, steps: [invalidStep] }
      await expect(client.createProfile(profile)).rejects.toThrow('invalid createProfile request')
    }
    expect(log).toHaveLength(0)
  })

  it('createProfile 在发送 HTTP 前拒绝超出官方安全范围的全局字段', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 201, body: profileRecordFixture })),
    })
    const base = profileRecordFixture.profile
    const invalidProfiles: ProfileData[] = [
      { ...base, tank_temperature: 46 },
      { ...base, target_weight: 2001 },
      { ...base, target_volume: 2001 },
      { ...base, target_volume_count_start: 21 },
    ]

    for (const profile of invalidProfiles) {
      await expect(client.createProfile(profile)).rejects.toThrow('invalid createProfile request')
    }
    expect(log).toHaveLength(0)
  })

  it('createProfile 和 updateProfile 在发送 HTTP 前拒绝非法默认建议值', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 201, body: profileRecordFixture })),
    })
    const invalidMetadata: ProfileMetadata[] = [
      { easyModeDoseWeight: 0 },
      { easyModeDoseWeight: 50.1 },
      { easyModeYieldWeight: 0 },
      { easyModeYieldWeight: 1000.1 },
      { easyModeDoseWeight: Number.NaN },
    ]

    for (const metadata of invalidMetadata) {
      await expect(client.createProfile(profileRecordFixture.profile, { metadata })).rejects.toThrow('invalid createProfile request')
      await expect(client.updateProfile(profileRecordFixture.id, { metadata })).rejects.toThrow('invalid updateProfile request')
    }
    expect(log).toHaveLength(0)
  })

  it('createProfile 接受安全边界、合法小数值与 absent/null 条件并原样保留', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, (_url, init) => {
        const profile = JSON.parse(init?.body ?? '{}').profile as ProfileData
        return { ok: true, status: 201, body: { ...profileRecordFixture, profile, isDefault: false } }
      }),
    })
    const base = profileRecordFixture.profile
    const step = base.steps[0]
    const profile: ProfileData = {
      ...base,
      steps: [
        { ...step, temperature: 105, seconds: 12.5, volume: 1023, weight: 1000, flow: 15, pressure: 900, exit: { type: 'flow', condition: 'under', value: 8 }, limiter: { value: 12, range: 5 } },
        { ...step, temperature: 0, seconds: 0, volume: 0, weight: null, flow: 0, pressure: 900, exit: undefined, limiter: undefined },
        { ...step, pump: 'pressure', pressure: 12, flow: 900, weight: 0, exit: null, limiter: null },
      ],
    }

    const record = await client.createProfile(profile)

    expect(record.profile).toEqual(profile)
    expect(record.profile.steps[1]).not.toHaveProperty('exit')
    expect(record.profile.steps[1]).not.toHaveProperty('limiter')
    expect(record.profile.steps[2].exit).toBeNull()
    expect(record.profile.steps[2].limiter).toBeNull()
    expect(log).toHaveLength(1)
  })

  it('createProfile 通过真实 POST 创建用户曲线，保留父级与 EasyMode 显示分类并校验响应', async () => {
    const log: RecordedCall[] = []
    const created = {
      ...profileRecordFixture,
      id: 'profile:abcdef0123456789abcd',
      isDefault: false,
      parentId: profileRecordFixture.id,
      metadata: { source: 'easy-mode', easyModeCategory: '美式' },
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 201, body: created })),
    })

    const record = await client.createProfile(profileRecordFixture.profile, {
      parentId: profileRecordFixture.id,
      metadata: { source: 'easy-mode', easyModeCategory: '美式' },
    })

    expect(log[0].url).toBe('http://h/api/v1/profiles')
    expect(log[0].init?.method).toBe('POST')
    expect(JSON.parse(log[0].init?.body ?? '{}')).toEqual({
      profile: profileRecordFixture.profile,
      parentId: profileRecordFixture.id,
      metadata: { source: 'easy-mode', easyModeCategory: '美式' },
    })
    expect(record.id).toBe(created.id)
    expect(record.isDefault).toBe(false)
    expect(record.parentId).toBe(profileRecordFixture.id)
    expect(record.metadata?.easyModeCategory).toBe('美式')
  })

  it('createProfile 接受宿主内容去重返回的软删除记录，以便调用方恢复可见', async () => {
    const log: RecordedCall[] = []
    const deleted = {
      ...profileRecordFixture,
      id: 'profile:abcdef0123456789abcd',
      visibility: 'deleted',
      isDefault: false,
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 201, body: deleted })),
    })

    const record = await client.createProfile(profileRecordFixture.profile)

    expect(log).toHaveLength(1)
    expect(record.id).toBe(deleted.id)
    expect(record.visibility).toBe('deleted')
  })

  it('updateProfile 通过 PUT 保存内容与显示分类，并接受内容变化后的新记录 id', async () => {
    const log: RecordedCall[] = []
    const changedProfile = {
      ...profileRecordFixture.profile,
      title: 'My daily espresso',
      steps: [{ ...profileRecordFixture.profile.steps[0], seconds: 32 }],
    }
    const updated = {
      ...profileRecordFixture,
      id: 'profile:99999999999999999999',
      isDefault: false,
      profile: changedProfile,
      metadata: { source: 'easy-mode', easyModeCategory: '日常' },
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: updated })),
    })

    const record = await client.updateProfile(profileRecordFixture.id, {
      profile: changedProfile,
      metadata: { source: 'easy-mode', easyModeCategory: '日常' },
    })

    expect(log[0].url).toBe(`http://h/api/v1/profiles/${profileRecordFixture.id}`)
    expect(log[0].init?.method).toBe('PUT')
    expect(JSON.parse(log[0].init?.body ?? '{}')).toEqual({
      profile: changedProfile,
      metadata: { source: 'easy-mode', easyModeCategory: '日常' },
    })
    expect(record.id).toBe('profile:99999999999999999999')
    expect(record.profile.steps[0].seconds).toBe(32)
  })

  it('管理曲线可见性、软删除与内置恢复，并校验每个宿主响应', async () => {
    const log: RecordedCall[] = []
    const hidden = { ...profileRecordFixture, visibility: 'hidden' }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, (url, _init) => {
        if (url.endsWith('/visibility')) return { ok: true, status: 200, body: hidden }
        if (url.endsWith('/restore/best_practice.json')) return { ok: true, status: 200, body: profileRecordFixture }
        return { ok: true, status: 200, body: { success: true, message: 'Profile deleted', id: profileRecordFixture.id } }
      }),
    })

    const hiddenRecord = await client.setProfileVisibility(profileRecordFixture.id, 'hidden')
    await client.deleteProfile(profileRecordFixture.id)
    const restored = await client.restoreDefaultProfile('best_practice.json')

    expect(hiddenRecord.visibility).toBe('hidden')
    expect(restored.visibility).toBe('visible')
    expect(log.map((call) => ({ url: call.url, method: call.init?.method, body: call.init?.body && JSON.parse(call.init.body) }))).toEqual([
      { url: `http://h/api/v1/profiles/${profileRecordFixture.id}/visibility`, method: 'PUT', body: { visibility: 'hidden' } },
      { url: `http://h/api/v1/profiles/${profileRecordFixture.id}`, method: 'DELETE', body: undefined },
      { url: 'http://h/api/v1/profiles/restore/best_practice.json', method: 'POST', body: undefined },
    ])
  })

  it('getWorkflow 读取当前真实 Workflow，保留非 EasyMode 来源的可用信息', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: {
          id: 'cfa51ac5-82ee-4b17-848a-5bab67d9c723',
          name: '其他来源',
          profile: profileRecordFixture.profile,
          context: { targetYield: 36, actualYield: null, extras: { dye: { v: 1 } } },
          steamSettings: {},
          hotWaterData: {},
          rinseData: {},
        },
      })),
    })

    const workflow = await client.getWorkflow()

    expect(log[0].url).toBe('http://h/api/v1/workflow')
    expect(workflow).toEqual({
      id: 'cfa51ac5-82ee-4b17-848a-5bab67d9c723',
      name: '其他来源',
      profile: profileRecordFixture.profile,
      targetYield: 36,
      actualYield: null,
    })
  })

  it('getMachineWaterLevels 读取真实毫米水位与缺水阈值', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: { currentLevel: 45.2, refillLevel: 10 } })),
    })

    await expect(client.getMachineWaterLevels()).resolves.toEqual({ currentLevel: 45.2, refillLevel: 10 })

    expect(log).toHaveLength(1)
    expect(log[0].url).toBe('http://h/api/v1/machine/waterLevels')
    expect(log[0].init?.method).toBe('GET')
  })

  it('getMachineWaterLevels 拒绝非数字、负值和超防御范围响应', async () => {
    const invalidBodies = [
      { currentLevel: '45.2', refillLevel: 10 },
      { currentLevel: -0.1, refillLevel: 10 },
      { currentLevel: 1001, refillLevel: 10 },
      { currentLevel: 45.2, refillLevel: -1 },
      { currentLevel: 45.2, refillLevel: 31 },
      { currentLevel: null, refillLevel: 10 },
      { currentLevel: 45.2 },
    ]
    for (const body of invalidBodies) {
      const client = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
      })
      await expect(client.getMachineWaterLevels()).rejects.toThrow('invalid machine water levels')
    }
  })

  it('getMachineWaterLevels 保留 HTTP 500 与无水位 504 错误', async () => {
    for (const status of [500, 504]) {
      const client = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: false, status, body: { error: 'unavailable' } })),
      })
      await expect(client.getMachineWaterLevels()).rejects.toThrow(`GET /api/v1/machine/waterLevels failed: HTTP ${status}`)
    }
  })

  it('putMachineWaterRefillLevel 写入 0–30mm 阈值并接受无响应体的 202', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: async (url, init) => {
        log.push({ url, init: init as RecordedCall['init'] })
        return {
          ok: true,
          status: 202,
          json: async () => { throw new Error('202 response has no JSON body') },
        }
      },
    })

    await expect(client.putMachineWaterRefillLevel(12)).resolves.toBeUndefined()

    expect(log).toHaveLength(1)
    expect(log[0].url).toBe('http://h/api/v1/machine/waterLevels')
    expect(log[0].init?.method).toBe('POST')
    expect(JSON.parse(log[0].init?.body ?? '{}')).toEqual({ refillLevel: 12 })
  })

  it('putMachineWaterRefillLevel 拒绝非法输入且不发送请求', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 202 })),
    })

    for (const level of [-0.1, 30.1, Number.NaN, Number.POSITIVE_INFINITY, '12' as unknown as number]) {
      await expect(client.putMachineWaterRefillLevel(level)).rejects.toThrow('invalid machine water refill level')
    }
    expect(log).toHaveLength(0)
  })

  it('getWorkflowUtilities 读取并严格校验热水、蒸气与冲洗的真实参数', async () => {
    const utilities = {
      steamSettings: { targetTemperature: 150, duration: 50, flow: 0.8, stopAtTemperature: 65 },
      hotWaterData: { targetTemperature: 75, duration: 30, volume: 50, flow: 10 },
      rinseData: { targetTemperature: 90, duration: 10, flow: 6 },
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body: { id: 'workflow-id', ...utilities } })),
    })

    await expect(client.getWorkflowUtilities()).resolves.toEqual(utilities)

    const invalidBodies = [
      { ...utilities, steamSettings: { ...utilities.steamSettings, targetTemperature: 134 } },
      { ...utilities, hotWaterData: { ...utilities.hotWaterData, volume: 251 } },
      { ...utilities, rinseData: { ...utilities.rinseData, flow: '6' } },
      { ...utilities, steamSettings: null },
    ]
    for (const body of invalidBodies) {
      const invalidClient = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
      })
      await expect(invalidClient.getWorkflowUtilities()).rejects.toThrow('invalid workflow utilities')
    }
  })

  it('putWorkflowUtilities 整体写入三组参数，保留其他 Workflow 字段并核对真实响应', async () => {
    const utilities = {
      steamSettings: { targetTemperature: 155, duration: 60, flow: 0.9, stopAtTemperature: 65 },
      hotWaterData: { targetTemperature: 80, duration: 35, volume: 60, flow: 10 },
      rinseData: { targetTemperature: 92, duration: 12, flow: 6.5 },
    }
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: { id: 'workflow-id', name: '其他来源', ...utilities } })),
    })

    await client.putWorkflowUtilities(utilities)

    expect(log).toHaveLength(1)
    expect(log[0].url).toBe('http://h/api/v1/workflow')
    expect(log[0].init?.method).toBe('PUT')
    expect(JSON.parse(log[0].init?.body ?? '{}')).toEqual(utilities)
    expect(JSON.parse(log[0].init?.body ?? '{}')).not.toHaveProperty('profile')
    expect(JSON.parse(log[0].init?.body ?? '{}')).not.toHaveProperty('context')

    const mismatchedClient = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({
        ok: true,
        status: 200,
        body: { ...utilities, hotWaterData: { ...utilities.hotWaterData, volume: 61 } },
      })),
    })
    await expect(mismatchedClient.putWorkflowUtilities(utilities)).rejects.toThrow('workflow utilities response mismatch')
  })

  it('putWorkflow 发送局部 deep-merge，并校验宿主返回的完整 Workflow', async () => {
    const log: RecordedCall[] = []
    const patch: WorkflowPatch = {
      name: '浓缩',
      profile: profileRecordFixture.profile,
      context: {
        targetDoseWeight: 18,
        targetYield: 36,
        targetWaterVolume: 36,
        finalBeverageType: 'espresso',
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'drink',
            drinkId: 'espresso',
            drinkName: '浓缩',
            profileId: profileRecordFixture.id,
          },
        },
      },
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: {
          id: 'workflow-id',
          ...patch,
          steamSettings: {},
          hotWaterData: {},
          rinseData: {},
        },
      })),
    })

    await client.putWorkflow(patch)

    expect(log[0].url).toBe('http://h/api/v1/workflow')
    expect(log[0].init?.method).toBe('PUT')
    expect(log[0].init?.body).toBe(JSON.stringify(patch))
  })

  it('putWorkflow 接受自由创作不发送粉重、分别发送液重和无秤容量回退的 Workflow', async () => {
    const log: RecordedCall[] = []
    const patch = {
      name: '自由创作',
      profile: profileRecordFixture.profile,
      context: {
        targetYield: 20,
        targetWaterVolume: 45,
        finalBeverageType: 'espresso',
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'free',
            profileId: profileRecordFixture.id,
          },
        },
      },
    } as WorkflowPatch
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: { id: 'workflow-id', ...patch, steamSettings: {}, hotWaterData: {}, rinseData: {} },
      })),
    })

    await client.putWorkflow(patch)

    const body = JSON.parse(log[0].init?.body ?? '{}')
    expect(body.context.targetYield).toBe(20)
    expect(body.context.targetWaterVolume).toBe(45)
    expect(body.context).not.toHaveProperty('targetDoseWeight')
  })

  it('putWorkflow 拒绝 HTTP 200 中的非法 Profile、Context 或饮品身份', async () => {
    const patch: WorkflowPatch = {
      name: '浓缩',
      profile: profileRecordFixture.profile,
      context: {
        targetDoseWeight: 18,
        targetYield: 36,
        targetWaterVolume: 36,
        finalBeverageType: 'espresso',
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'drink',
            drinkId: 'espresso',
            drinkName: '浓缩',
            profileId: profileRecordFixture.id,
          },
        },
      },
    }
    const invalidBodies = [
      { ...patch, profile: { ...patch.profile, title: '' } },
      { ...patch, context: null },
      { ...patch, context: { ...patch.context, extras: { 'easy-mode': { schemaVersion: '1' } } } },
    ]

    for (const body of invalidBodies) {
      const client = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
      })
      await expect(client.putWorkflow(patch)).rejects.toThrow(/invalid workflow response/i)
    }
  })

  it('subscribeDeviceSnapshots 派送上传失败与宿主恢复事件', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    let openedUrl = ''
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      baseUrl: 'http://machine.local:8080',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: (url) => {
        openedUrl = url
        return socket
      },
    })

    client.subscribeDeviceSnapshots(onSnapshot)
    socket.onmessage?.({
      data: JSON.stringify({
        devices: [
          { name: 'DE1-XYZ', id: 'de1-1', state: 'connected', type: 'machine', available: true },
          { name: 'Decent Scale', id: 'scale-1', state: 'connected', type: 'scale', available: true },
          { name: 'DE1-OLD', id: 'de1-old', state: 'disconnected', type: 'machine', available: true },
        ],
        connectionStatus: {
          phase: 'connected',
          error: {
            kind: 'profileUploadFailed',
            severity: 'warning',
            message: '机器可能还没收到配方',
            timestamp: '2026-11-14T00:00:00Z',
          },
        },
      }),
    })
    socket.onmessage?.({
      data: JSON.stringify({
        devices: [{ name: 'DE1-XYZ', id: 'de1-1', state: 'disconnected', type: 'machine', available: true }],
        connectionStatus: { phase: 'idle', error: null },
      }),
    })

    expect(openedUrl).toBe('ws://machine.local:8080/ws/v1/devices')
    expect(onSnapshot).toHaveBeenNthCalledWith(1, {
      phase: 'connected',
      machineName: 'DE1-XYZ',
      error: { kind: 'profileUploadFailed', message: '机器可能还没收到配方' },
    })
    expect(onSnapshot).toHaveBeenNthCalledWith(2, { phase: 'idle', machineName: null, error: null })
  })

  it('subscribeDeviceManagementSnapshots 校验并派送真实扫描与设备快照', () => {
    const socket = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onopen: null as ((event: unknown) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onclose: null as ((event: unknown) => void) | null,
      close: vi.fn(),
    }
    const onSnapshot = vi.fn()
    const client = new DecaidClient({
      baseUrl: 'http://machine.local:8080',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => socket,
    })
    client.subscribeDeviceManagementSnapshots(onSnapshot)

    socket.onmessage?.({ data: JSON.stringify({ devices: [], scanning: 'false', connectionStatus: { phase: 'ready', error: null } }) })
    socket.onmessage?.({ data: JSON.stringify({
      timestamp: '2026-11-19T00:00:00.000Z',
      devices: [{ name: 'DE1-XYZ', id: 'AA:BB', state: 'discovered', type: 'machine', available: true }],
      scanning: false,
      connectionStatus: { phase: 'ready', pendingAmbiguity: null, error: null },
    }) })

    expect(onSnapshot).toHaveBeenCalledTimes(1)
    expect(onSnapshot).toHaveBeenCalledWith({
      devices: [{ name: 'DE1-XYZ', id: 'AA:BB', state: 'discovered', type: 'machine', available: true }],
      scanning: false,
      phase: 'ready',
      pendingAmbiguity: null,
      error: null,
    })
  })

  it('设备管理 WebSocket 断线后重连，取消订阅后停止重连', () => {
    vi.useFakeTimers()
    const sockets: Array<{
      onmessage: ((event: { data: unknown }) => void) | null
      onopen: ((event: unknown) => void) | null
      onerror: ((event: unknown) => void) | null
      onclose: ((event: unknown) => void) | null
      close: ReturnType<typeof vi.fn>
    }> = []
    const onStatus = vi.fn()
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
      webSocketFactory: () => {
        const socket = { onmessage: null, onopen: null, onerror: null, onclose: null, close: vi.fn() }
        sockets.push(socket)
        return socket
      },
    })
    const unsubscribe = client.subscribeDeviceManagementSnapshots(vi.fn(), onStatus)

    sockets[0].onclose?.({})
    expect(onStatus).toHaveBeenLastCalledWith({ phase: 'reconnecting', attempt: 1 })
    vi.advanceTimersByTime(1000)
    expect(sockets).toHaveLength(2)
    sockets[1].onopen?.({})
    expect(onStatus).toHaveBeenLastCalledWith({ phase: 'connected', attempt: 1 })
    unsubscribe()
    sockets[1].onclose?.({})
    vi.advanceTimersByTime(5000)
    expect(sockets).toHaveLength(2)
    expect(sockets[1].close).toHaveBeenCalledTimes(1)
  })

  it('getShots 请求递减分页并解析摘要，不要求列表返回 measurements', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: {
          items: [{
            id: 'shot-2026-001',
            timestamp: '2026-11-19T08:00:00+08:00',
            workflow: {
              id: 'workflow-1',
              name: '浓缩',
              description: '',
              profile: profileRecordFixture.profile,
              context: {
                targetYield: 36,
                extras: {
                  'easy-mode': {
                    schemaVersion: 1,
                    source: 'drink',
                    profileId: 'profile:6a601718091872d5167f',
                    drinkId: 'espresso',
                    drinkName: '浓缩',
                  },
                },
              },
            },
            annotations: { actualYield: 35.5 },
          }],
          total: 21,
          limit: 20,
          offset: 0,
        },
      })),
    })

    const page = await client.getShots({ limit: 20, offset: 0 })

    expect(log[0].url).toBe('http://h/api/v1/shots?limit=20&offset=0&order=desc')
    expect(log[0].init?.method).toBe('GET')
    expect(page.total).toBe(21)
    expect(page.limit).toBe(20)
    expect(page.offset).toBe(0)
    expect(page.items).toHaveLength(1)
    expect(page.items[0]).toMatchObject({
      id: 'shot-2026-001',
      timestamp: '2026-11-19T08:00:00+08:00',
      profile: profileRecordFixture.profile,
      easyMode: {
        source: 'drink',
        profileId: 'profile:6a601718091872d5167f',
        drinkId: 'espresso',
        drinkName: '浓缩',
      },
      actualYield: 35.5,
    })
    expect(page.items[0]).not.toHaveProperty('measurements')
  })

  it('getShots 接受宿主 recorded Profile 的合法空 steps，并按历史曲线读取', async () => {
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({
        ok: true,
        status: 200,
        body: {
          items: [{
            id: 'shot-recorded-without-steps',
            timestamp: '2026-11-19T00:00:00.000Z',
            workflow: {
              profile: {
                ...profileRecordFixture.profile,
                title: 'Unknown profile',
                steps: [],
              },
            },
          }],
          total: 1,
          limit: 20,
          offset: 0,
        },
      })),
    })

    const page = await client.getShots()

    expect(page.items).toHaveLength(1)
    expect(page.items[0].profile.title).toBe('Unknown profile')
    expect(page.items[0].profile.steps).toEqual([])
  })

  it('getShots 按宿主稳定序列化与 SHA-256 对拍内嵌 Profile 的内容 id', async () => {
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({
        ok: true,
        status: 200,
        body: {
          items: [{
            id: 'shot-hash-golden',
            timestamp: '2026-11-19T00:00:00.000Z',
            workflow: { profile: profileRecordFixture.profile },
          }],
          total: 1,
          limit: 20,
          offset: 0,
        },
      })),
    })

    const page = await client.getShots()

    expect(page.items[0].profileId).toBe('profile:6a601718091872d5167f')
  })

  it('getShots 拒绝非法分页或摘要，并把不可靠 EasyMode 身份降为无归属', async () => {
    const validItem = {
      id: 'shot-boundary',
      timestamp: '2026-11-19T00:00:00.000Z',
      workflow: {
        profile: profileRecordFixture.profile,
        context: { extras: { 'easy-mode': { schemaVersion: 1, source: 'drink', profileId: 'not-a-profile-id' } } },
      },
    }
    let body: unknown = { items: [validItem], total: 1, limit: 20, offset: 0 }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
    })

    const page = await client.getShots()
    expect(page.items[0].easyMode).toBeNull()

    body = { items: [validItem], total: -1, limit: 20, offset: 0 }
    await expect(client.getShots()).rejects.toThrow('invalid shots page')
    body = { items: [{ ...validItem, timestamp: 'not-a-date' }], total: 1, limit: 20, offset: 0 }
    await expect(client.getShots()).rejects.toThrow('invalid shots page')
    body = { items: [{ ...validItem, timestamp: '11/19/2026' }], total: 1, limit: 20, offset: 0 }
    await expect(client.getShots()).rejects.toThrow('invalid shots page')
  })

  it('getShot 按 id 拉取并校验完整机器、秤与容量 measurements', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: {
          id: 'shot-2026-001',
          timestamp: '2026-11-19T00:00:00.000Z',
          workflow: { profile: profileRecordFixture.profile },
          measurements: [{
            machine: {
              timestamp: '2026-11-19T00:00:02.000Z',
              state: { state: 'espresso', substate: 'pouring' },
              flow: 2.5,
              pressure: 9,
              targetFlow: 2,
              targetPressure: 9,
              mixTemperature: 93,
              groupTemperature: 93,
              targetMixTemperature: 93,
              targetGroupTemperature: 93,
              profileFrame: 0,
              steamTemperature: 0,
            },
            scale: {
              timestamp: '2026-11-19T00:00:02.010Z',
              weight: 12.2,
              weightFlow: 1.1,
              battery: 80,
              timerValue: 2000,
            },
            volume: 10.5,
          }, {
            machine: {
              timestamp: '2026-11-19T00:00:03.000Z',
              state: { state: 'espresso', substate: 'pouringDone' },
              flow: 0,
              pressure: 0,
              targetFlow: 0,
              targetPressure: 0,
              mixTemperature: 93,
              groupTemperature: 93,
              targetMixTemperature: 93,
              targetGroupTemperature: 93,
              profileFrame: 0,
              steamTemperature: 0,
            },
            scale: null,
            volume: null,
          }],
        },
      })),
    })

    const shot = await client.getShot('shot-2026-001')

    expect(log[0].url).toBe('http://h/api/v1/shots/shot-2026-001')
    expect(shot.id).toBe('shot-2026-001')
    expect(shot.measurements).toEqual([{
      machine: {
        timestamp: '2026-11-19T00:00:02.000Z',
        state: 'espresso',
        substate: 'pouring',
        flow: 2.5,
        pressure: 9,
        targetFlow: 2,
        targetPressure: 9,
        mixTemperature: 93,
        groupTemperature: 93,
        profileFrame: 0,
      },
      scale: {
        timestamp: '2026-11-19T00:00:02.010Z',
        weight: 12.2,
        weightFlow: 1.1,
      },
      volume: 10.5,
    }, {
      machine: {
        timestamp: '2026-11-19T00:00:03.000Z',
        state: 'espresso',
        substate: 'pouringDone',
        flow: 0,
        pressure: 0,
        targetFlow: 0,
        targetPressure: 0,
        mixTemperature: 93,
        groupTemperature: 93,
        profileFrame: 0,
      },
      scale: null,
      volume: null,
    }])
  })

  it('getShot 将缺失或非法 groupTemperature 作为缺失值并保留其他真实测量', async () => {
    const measurement = (groupTemperature?: unknown) => ({
      machine: {
        timestamp: '2026-11-19T00:00:02.000Z',
        state: { state: 'espresso', substate: 'pouring' },
        flow: 2.5,
        pressure: 9,
        targetFlow: 2,
        targetPressure: 9,
        mixTemperature: 93,
        groupTemperature,
        profileFrame: 0,
      },
      scale: null,
      volume: null,
    })
    let body: unknown
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
    })

    for (const groupTemperature of [undefined, null, '93', 111]) {
      body = {
        id: 'shot-expected', timestamp: '2026-11-19T00:00:00.000Z',
        workflow: { profile: profileRecordFixture.profile }, measurements: [measurement(groupTemperature)],
      }
      const shot = await client.getShot('shot-expected')
      expect(shot.measurements[0].machine.groupTemperature).toBeNull()
      expect(shot.measurements[0].machine.mixTemperature).toBe(93)
    }

    body = {
      id: 'shot-expected', timestamp: '2026-11-19T00:00:00.000Z',
      workflow: { profile: profileRecordFixture.profile }, measurements: [measurement(94.5)],
    }
    const shot = await client.getShot('shot-expected')
    expect(shot.measurements[0].machine.groupTemperature).toBe(94.5)
  })

  it('getShot 保留完整原生 ShotRecord 供无损分享', async () => {
    const source = {
      id: 'shot-native-source',
      timestamp: '2026-11-19T00:00:00.000Z',
      createdAt: '2026-11-19T00:00:01.000Z',
      updatedAt: '2026-11-19T00:00:02.000Z',
      workflow: {
        id: 'workflow-native',
        name: '原生工作流',
        description: '完整保留',
        profile: profileRecordFixture.profile,
        context: { targetDoseWeight: 18, targetYield: 36 },
        futureExtension: { nested: [1, 'two', true, null] },
      },
      measurements: [],
      annotations: { espressoNotes: '原生注释', actualYield: 35.8, extras: { future: 'kept' } },
      stopReason: 'targetWeight',
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body: source })),
    })

    const shot = await client.getShot('shot-native-source')

    expect(shot.source).toEqual(source)
  })

  it('getShot 拒绝 id 不匹配和越界机器、秤或容量测量值', async () => {
    const measurement = {
      machine: {
        timestamp: '2026-11-19T00:00:02.000Z',
        state: { state: 'espresso', substate: 'pouring' },
        flow: 2.5,
        pressure: 9,
        targetFlow: 2,
        targetPressure: 9,
        mixTemperature: 93,
        profileFrame: 0,
      },
      scale: { timestamp: '2026-11-19T00:00:02.010Z', weight: 12.2, weightFlow: 1.1 },
      volume: 10.5,
    }
    const validDetail = {
      id: 'shot-other',
      timestamp: '2026-11-19T00:00:00.000Z',
      workflow: { profile: profileRecordFixture.profile },
      measurements: [measurement],
    }
    let body: unknown = validDetail
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
    })

    await expect(client.getShot('shot-expected')).rejects.toThrow('invalid shot detail')
    body = { ...validDetail, id: 'shot-expected', measurements: [{ ...measurement, machine: { ...measurement.machine, pressure: 17 } }] }
    await expect(client.getShot('shot-expected')).rejects.toThrow('invalid shot detail')
    body = { ...validDetail, id: 'shot-expected', measurements: [{ ...measurement, scale: { ...measurement.scale, weight: 2001 } }] }
    await expect(client.getShot('shot-expected')).rejects.toThrow('invalid shot detail')
    body = { ...validDetail, id: 'shot-expected', measurements: [{ ...measurement, volume: 10001 }] }
    await expect(client.getShot('shot-expected')).rejects.toThrow('invalid shot detail')
  })

  it('getShot 保留宿主真实停止原因，并拒绝非法原因数据', async () => {
    const validDetail = {
      id: 'shot-stop-reason',
      timestamp: '2026-11-19T00:00:00.000Z',
      stopReason: 'targetWeight',
      workflow: { profile: profileRecordFixture.profile },
      measurements: [],
    }
    let body: unknown = validDetail
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
    })

    const shot = await client.getShot('shot-stop-reason')
    expect(shot.stopReason).toBe('targetWeight')

    body = { ...validDetail, stopReason: 42 }
    await expect(client.getShot('shot-stop-reason')).rejects.toThrow('invalid shot detail')
  })

  it('deleteShot 调用真实删除端点并核对宿主确认的记录 id', async () => {
    const log: RecordedCall[] = []
    let body: unknown = { success: true, id: 'shot 2026/001' }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body })),
    })

    await client.deleteShot('shot 2026/001')

    expect(log[0].url).toBe('http://h/api/v1/shots/shot%202026%2F001')
    expect(log[0].init?.method).toBe('DELETE')
    body = { success: true, id: 'shot-other' }
    await expect(client.deleteShot('shot 2026/001')).rejects.toThrow('invalid deleteShot response')
  })

  it('getDevices 与 scanDevices 使用真实设备清单，扫描不自动连接', async () => {
    const log: RecordedCall[] = []
    const body = [{ name: 'DE1-XYZ', id: 'AA:BB', state: 'discovered', type: 'machine', available: true }]
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body })),
    })

    await expect(client.getDevices()).resolves.toEqual(body)
    await expect(client.scanDevices()).resolves.toEqual(body)
    expect(log.map((call) => [call.init?.method, call.url])).toEqual([
      ['GET', 'http://h/api/v1/devices'],
      ['GET', 'http://h/api/v1/devices/scan?connect=false&quick=false'],
    ])
  })

  it('scanAndConnectDevice 用扫描让已记住但不在实时清单的设备重新连接', async () => {
    const log: RecordedCall[] = []
    const device = { name: 'Decent Scale', id: 'AA:BB', state: 'connected', type: 'scale', available: true, connectionRole: 'primary' }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: [device] })),
    })

    await expect(client.scanAndConnectDevice('AA:BB')).resolves.toEqual({
      deviceId: 'AA:BB', operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null, connectionRole: 'primary',
    })
    expect(log.map((call) => [call.init?.method, call.url])).toEqual([
      ['GET', 'http://h/api/v1/devices/scan?connect=true&quick=false'],
    ])
  })

  it('connectDevice 只在用户选择后发送真实 deviceId 并校验连接结果', async () => {
    const log: RecordedCall[] = []
    const result = { deviceId: 'AA:BB', operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: result })),
    })

    await expect(client.connectDevice('AA:BB')).resolves.toEqual(result)
    expect(log[0].url).toBe('http://h/api/v1/devices/connect')
    expect(log[0].init?.method).toBe('PUT')
    expect(log[0].init?.body).toBe(JSON.stringify({ deviceId: 'AA:BB' }))
  })

  it('connectDevice 按明确选择提交 primary 或 auxiliary 角色', async () => {
    const log: RecordedCall[] = []
    const result = { deviceId: 'AA:BB', operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: result })),
    })

    await client.connectDevice('AA:BB', 'primary')
    await client.connectDevice('AA:BB', 'auxiliary')
    expect(log.map((call) => call.init?.body)).toEqual([
      JSON.stringify({ deviceId: 'AA:BB', connectionRole: 'primary' }),
      JSON.stringify({ deviceId: 'AA:BB', connectionRole: 'auxiliary' }),
    ])
  })

  it('disconnectDevice 与 forgetDevice 分别执行断开和解除记住，不混用接口', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: null })),
    })

    await client.disconnectDevice('AA:BB')
    await client.forgetDevice('AA:BB')
    expect(log.map((call) => [call.url, call.init?.method, call.init?.body])).toEqual([
      ['http://h/api/v1/devices/disconnect', 'PUT', JSON.stringify({ deviceId: 'AA:BB' })],
      ['http://h/api/v1/devices/forget', 'PUT', JSON.stringify({ deviceId: 'AA:BB' })],
    ])
  })

  it('设备接口保留连接冲突结果并拒绝非法 deviceId', async () => {
    const log: RecordedCall[] = []
    const conflict = { deviceId: 'AA:BB', operation: 'connect', outcome: 'conflict', state: 'discovered', connectionError: null }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: false, status: 409, body: conflict })),
    })

    await expect(client.connectDevice('AA:BB')).rejects.toMatchObject({ status: 409, outcome: 'conflict' })
    await expect(client.connectDevice('')).rejects.toThrow('invalid deviceId')
    expect(log).toHaveLength(1)
  })

  it('connectDevice 保留设备不在实时清单时的 404 与宿主错误上下文', async () => {
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: false, status: 404, body: { error: 'Device not found' } })),
    })

    await expect(client.connectDevice('AA:BB')).rejects.toMatchObject({
      name: 'DeviceOperationError',
      status: 404,
      message: 'device connect failed: HTTP 404: Device not found',
    })
  })

  it('connectDevice 保留宿主明确返回的 inventory-only 原因', async () => {
    const hostMessage = 'Device is inventory-only and cannot be controlled here: AA:BB'
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: false, status: 409, body: { error: hostMessage } })),
    })

    await expect(client.connectDevice('AA:BB')).rejects.toMatchObject({ status: 409, hostMessage })
  })

  it('getAccountStatus 读取 Decent 账号授权状态', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: { loggedIn: true } })),
    })

    await expect(client.getAccountStatus()).resolves.toEqual({ loggedIn: true })
    expect(log[0].url).toBe('http://h/api/v1/account/decent')
    expect(log[0].init?.method).toBe('GET')
  })

  it('getAccountStatus 拒绝未校验的授权响应', async () => {
    for (const body of [null, {}, { loggedIn: 'true' }, { loggedIn: 1 }]) {
      const client = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
      })
      await expect(client.getAccountStatus()).rejects.toThrow('invalid account status')
    }
  })

  it('getPlugins 读取真实插件清单并校验状态字段', async () => {
    const log: RecordedCall[] = []
    const plugin = {
      id: 'dye2', name: 'DYE2', author: 'Decent', description: 'Scale driver', version: '1.2.3',
      loaded: true, autoLoad: true, source: null, pendingUpdate: null,
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: [plugin] })),
    })

    await expect(client.getPlugins()).resolves.toEqual([{
      id: 'dye2', name: 'DYE2', author: 'Decent', description: 'Scale driver', version: '1.2.3',
      loaded: true, autoLoad: true, pendingUpdate: false,
    }])
    expect(log[0]).toMatchObject({ url: 'http://h/api/v1/plugins', init: { method: 'GET' } })

    const invalid = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body: [{ ...plugin, loaded: 'yes' }] })),
    })
    await expect(invalid.getPlugins()).rejects.toThrow('invalid plugins')
  })

  it('显示设置读取并写入真实亮度与屏幕唤醒状态', async () => {
    const log: RecordedCall[] = []
    const display = {
      wakeLockEnabled: true, wakeLockOverride: true, brightness: 60, requestedBrightness: 60,
      lowBatteryBrightnessActive: false, platformSupported: { brightness: true, wakeLock: true },
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, (_url, init) => ({
        ok: true, status: 200,
        body: init?.method === 'PUT' ? { ...display, brightness: 20, requestedBrightness: 55, lowBatteryBrightnessActive: true } : display,
      })),
    })

    await expect(client.getDisplayState()).resolves.toEqual(display)
    await expect(client.setDisplayBrightness(55)).resolves.toMatchObject({ brightness: 20, requestedBrightness: 55 })
    await client.setDisplayWakeLock(false)
    expect(log.map((entry) => [entry.url, entry.init?.method, entry.init?.body])).toEqual([
      ['http://h/api/v1/display', 'GET', undefined],
      ['http://h/api/v1/display/brightness', 'PUT', JSON.stringify({ brightness: 55 })],
      ['http://h/api/v1/display/wakelock', 'DELETE', undefined],
    ])
    await expect(client.setDisplayBrightness(101)).rejects.toThrow('invalid brightness')
    expect(log).toHaveLength(3)
  })

  it('系统偏好读取充电与高级设置，每次只写入一个受校验的键', async () => {
    const log: RecordedCall[] = []
    const settings = {
      chargingMode: 'balanced', nightModeEnabled: true, nightModeSleepTime: 1380, nightModeMorningTime: 420,
      lowBatteryBrightnessLimit: true,
      chargingState: { mode: 'balanced', nightModeEnabled: true, currentPhase: 'normal', batteryPercent: 68, usbChargerOn: false, isEmergency: false },
      gatewayMode: 'disabled', logLevel: 'INFO', themeMode: 'system',
    }
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, (_url, init) => ({ ok: true, status: 200, body: init?.method === 'POST' ? null : settings })),
    })

    await expect(client.getSystemSettings()).resolves.toEqual(settings)
    await expect(client.updateSystemSettings({ chargingMode: 'longevity' })).resolves.toBeUndefined()
    expect(log.map((entry) => [entry.url, entry.init?.method, entry.init?.body])).toEqual([
      ['http://h/api/v1/settings', 'GET', undefined],
      ['http://h/api/v1/settings', 'POST', JSON.stringify({ chargingMode: 'longevity' })],
    ])
    await expect(client.updateSystemSettings({ chargingMode: 'disabled', themeMode: 'dark' })).rejects.toThrow('exactly one setting')
    expect(log).toHaveLength(2)
  })

  it('机器信息与系统信息只展示真实响应中的已校验字段', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, (url) => ({
        ok: true, status: 200,
        body: url.endsWith('/machine/info')
          ? { version: '1.4.5', model: 'DE1PRO', serialNumber: 'SN-123', GHC: true, extra: { ignored: true } }
          : { version: '0.9.0', buildNumber: '123', commitShort: 'abc1234', branch: 'main', fullVersion: '0.9.0+123', localIp: '192.168.1.8' },
      })),
    })

    await expect(client.getMachineInfo()).resolves.toEqual({ version: '1.4.5', model: 'DE1PRO', serialNumber: 'SN-123', groupHeadControllerPresent: true })
    await expect(client.getSystemInfo()).resolves.toEqual({ version: '0.9.0', buildNumber: '123', commitShort: 'abc1234', branch: 'main', fullVersion: '0.9.0+123', localIp: '192.168.1.8' })
    expect(log.map((entry) => entry.url)).toEqual(['http://h/api/v1/machine/info', 'http://h/api/v1/info'])
  })

  it('系统反馈提交真实描述与隐私选项，并校验返回的问题链接', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 201, body: { success: true, issueUrl: 'https://github.com/decentespresso/decaid/issues/42', issueNumber: 42 } })),
    })
    const request = { description: 'The sleep screen is clear.', type: 'question' as const, includeLogs: false, includeSystemInfo: true }

    await expect(client.submitFeedback(request)).resolves.toEqual({ issueUrl: 'https://github.com/decentespresso/decaid/issues/42', issueNumber: 42 })
    expect(log[0]).toMatchObject({ url: 'http://h/api/v1/feedback', init: { method: 'POST', body: JSON.stringify(request) } })
    await expect(client.submitFeedback({ ...request, description: '   ' })).rejects.toThrow('invalid feedback description')
    expect(log).toHaveLength(1)
  })

  it('getSkins 读取真实已安装 Skin 列表并保留显示信息', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: [{
          id: 'easy-mode',
          name: 'EasyMode',
          path: '/tmp/easy-mode',
          description: 'Simple drinks',
          version: '0.1.0',
          isBundled: false,
          reaMetadata: { skinId: 'easy-mode' },
        }],
      })),
    })

    await expect(client.getSkins()).resolves.toEqual([{
      id: 'easy-mode', name: 'EasyMode', description: 'Simple drinks', version: '0.1.0', isBundled: false,
    }])
    expect(log[0].url).toBe('http://h/api/v1/webui/skins')
    expect(log[0].init?.method).toBe('GET')
  })

  it('getDefaultSkin 读取宿主当前默认 Skin，不虚构 isCurrent 字段', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: { id: 'easy-mode', name: 'EasyMode', description: null, version: '0.1.0', isBundled: false },
      })),
    })

    await expect(client.getDefaultSkin()).resolves.toMatchObject({ id: 'easy-mode', name: 'EasyMode' })
    expect(log[0].url).toBe('http://h/api/v1/webui/skins/default')
    expect(log[0].init?.method).toBe('GET')
  })

  it('requestSkinSwitch 只调用内嵌换肤桥并返回桥是否接受请求', () => {
    const switchSkin = vi.fn().mockReturnValue(true)
    const client = new DecaidClient({
      nativeBridge: { exitToDashboard: vi.fn(), switchSkin },
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
    })

    expect(client.canSwitchSkin()).toBe(true)
    expect(client.requestSkinSwitch('streamline.js')).toBe(true)
    expect(switchSkin).toHaveBeenCalledWith('streamline.js')
  })

  it('删除 KV 键：不存在视为已删除，其他失败抛错', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: {} })),
    })
    await expect(client.deleteStore('easy-mode', 'shareDownload')).resolves.toBeUndefined()
    expect(log[0].url).toBe('http://h/api/v1/store/easy-mode/shareDownload')
    expect(log[0].init?.method).toBe('DELETE')

    const missing = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: false, status: 404 })),
    })
    await expect(missing.deleteStore('easy-mode', 'shareDownload')).resolves.toBeUndefined()

    const failing = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: false, status: 500 })),
    })
    await expect(failing.deleteStore('easy-mode', 'shareDownload')).rejects.toThrow('HTTP 500')
  })

  it('读取 skin 服务实际端口用于扫码下载，非法响应拒绝', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: { serving: true, path: '/x', port: 24800, ip: '0.0.0.0' } })),
    })
    await expect(client.getSkinServerStatus()).resolves.toEqual({ serving: true, port: 24800 })
    expect(log[0].url).toBe('http://h/api/v1/webui/server/status')

    const stopped = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body: { serving: false, path: null, port: null, ip: null } })),
    })
    await expect(stopped.getSkinServerStatus()).resolves.toEqual({ serving: false, port: null })

    for (const body of [
      { serving: true, port: null },
      { serving: true, port: 0 },
      { serving: true, port: 70000 },
      { serving: 'yes', port: 24800 },
      { serving: false, port: 24800 },
    ]) {
      const invalid = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
      })
      await expect(invalid.getSkinServerStatus()).rejects.toThrow('invalid skin server status')
    }
  })

  it('getSkins 拒绝非法条目和重复 id，避免切换到错误 Skin', async () => {
    const valid = { id: 'easy-mode', name: 'EasyMode', description: null, version: null, isBundled: false }
    for (const body of [{}, [null], [{ ...valid, id: '' }], [{ ...valid, isBundled: 'false' }], [valid, valid]]) {
      const client = new DecaidClient({
        baseUrl: 'http://h',
        fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body })),
      })
      await expect(client.getSkins()).rejects.toThrow('invalid installed skins')
    }
  })

  it('通过可替换导航适配器打开系统浏览器，并拒绝非 HTTP 地址', () => {
    const externalNavigator = vi.fn()
    const client = new DecaidClient({
      externalNavigator,
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
    })

    client.openExternal('http://127.0.0.1:24800/?historyShare=0123456789abcdef0123456789abcdef')

    expect(externalNavigator).toHaveBeenCalledWith('http://127.0.0.1:24800/?historyShare=0123456789abcdef0123456789abcdef')
    expect(() => client.openExternal('javascript:alert(1)')).toThrow('invalid external URL')
    expect(externalNavigator).toHaveBeenCalledTimes(1)
  })

  it('内嵌宿主桥只请求打开 Decaid 仪表盘，不模拟账号登录或退出', () => {
    const exitToDashboard = vi.fn()
    const client = new DecaidClient({
      nativeBridge: { exitToDashboard, switchSkin: vi.fn() },
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200 })),
    })

    expect(client.canOpenDashboard()).toBe(true)
    client.openDashboard()
    expect(exitToDashboard).toHaveBeenCalledTimes(1)
  })

  it('getMachineState 请求正确端点并解析快照', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch(log, () => ({
        ok: true,
        status: 200,
        body: { state: { state: 'idle', substate: 'idle' }, timestamp: '2026-11-14T08:00:00.000Z' },
      })),
    })
    const snap = await client.getMachineState()
    expect(snap.state).toBe('idle')
    expect(snap.substate).toBe('idle')
    expect(log[0].url).toBe('http://h/api/v1/machine/state')
  })

  it('快照 state 非法时抛错（不信任外部数据）', async () => {
    const client = new DecaidClient({
      baseUrl: 'http://h',
      fetchImpl: fakeFetch([], () => ({ ok: true, status: 200, body: { state: { state: 42, substate: 'x' } } })),
    })
    await expect(client.getMachineState()).rejects.toThrow(/state/i)
  })

  it('setMachineState 白名单外状态直接拒绝且不发请求', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({ baseUrl: 'http://h', fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200 })) })
    await expect(client.setMachineState('transport' as never)).rejects.toThrow(/transport/)
    expect(log).toHaveLength(0)
  })

  it('setMachineState 发 PUT 到状态端点', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({ baseUrl: 'http://h', fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200 })) })
    await client.setMachineState('steam')
    expect(log[0].url).toBe('http://h/api/v1/machine/state/steam')
    expect(log[0].init?.method).toBe('PUT')
  })

  it('维护操作允许明确请求 cleaning 与 descaling 真实状态', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({ baseUrl: 'http://h', fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200 })) })
    await client.setMachineState('cleaning')
    await client.setMachineState('descaling')
    expect(log.map((entry) => [entry.url, entry.init?.method])).toEqual([
      ['http://h/api/v1/machine/state/cleaning', 'PUT'],
      ['http://h/api/v1/machine/state/descaling', 'PUT'],
    ])
  })

  it('getStore 200 返回解析值', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      baseUrl: '',
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200, body: { schemaVersion: 1 } })),
    })
    const v = await client.getStore('easy-mode', 'drinks')
    expect(v).toEqual({ schemaVersion: 1 })
    expect(log[0].url).toBe('/api/v1/store/easy-mode/drinks')
  })

  it('getStore 404 返回 null', async () => {
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: false, status: 404 })),
    })
    expect(await client.getStore('easy-mode', 'missing')).toBeNull()
  })

  it('setStore 以 JSON POST 到命名空间键', async () => {
    const log: RecordedCall[] = []
    const client = new DecaidClient({
      fetchImpl: fakeFetch(log, () => ({ ok: true, status: 200 })),
    })
    await client.setStore('easy-mode', 'drinks', { a: 1 })
    expect(log[0].url).toBe(`http://${window.location.hostname}:8080/api/v1/store/easy-mode/drinks`)
    expect(log[0].init?.method).toBe('POST')
    expect(log[0].init?.body).toBe(JSON.stringify({ a: 1 }))
  })

  it('非 2xx 且非 404 时抛错并带状态码', async () => {
    const client = new DecaidClient({
      fetchImpl: fakeFetch([], () => ({ ok: false, status: 500 })),
    })
    await expect(client.getStore('easy-mode', 'drinks')).rejects.toThrow(/500/)
  })
})
