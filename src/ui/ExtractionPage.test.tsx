import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { ExtractionPage } from './ExtractionPage'
import { initI18n } from '../i18n'
import type { MachineSnapshotStatus, MachineStateSnapshot, ProfileRecord, ScaleConnectionStatus, ScaleSnapshot, ShotStateEvent, WorkflowSnapshot } from '../decaid/client'
import { parseShotRecord } from '../decaid/shots'

const workflow: WorkflowSnapshot = {
  id: 'cfa51ac5-82ee-4b17-848a-5bab67d9c723',
  name: '浓缩',
  targetYield: 36,
  actualYield: null,
  profile: {
    version: '2',
    title: 'Two stage',
    author: 'Decent',
    notes: '',
    beverage_type: 'espresso',
    steps: [
      { name: 'Bloom', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 10, volume: 0, weight: 0, flow: 2.5 },
      { name: 'Extraction', pump: 'pressure', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 20, volume: 0, weight: 0, pressure: 9 },
    ],
    tank_temperature: 0,
    target_weight: 36,
    target_volume: 36,
    target_volume_count_start: 0,
  },
}

const pouring: MachineStateSnapshot = {
  state: 'espresso',
  substate: 'pouring',
  timestamp: '2026-11-14T08:00:02.000Z',
  pressure: 9.1,
  flow: 2.5,
  targetPressure: 9,
  targetFlow: 2.5,
  mixTemperature: 93.2,
  profileFrame: 1,
}

// jsdom 没有 AnimationEvent，React 18 因此注册 WebKit 前缀的动画事件。
function fireRangeAnimationEnd(element: Element, animationName: string) {
  const event = new Event('webkitAnimationEnd', { bubbles: true })
  Object.defineProperty(event, 'animationName', { value: animationName })
  fireEvent(element, event)
}

function shotEvent(overrides: Partial<ShotStateEvent> = {}): ShotStateEvent {
  return {
    event: 'state',
    timestamp: '2026-11-14T08:00:00.000Z',
    shotId: 'shot-1',
    state: 'pouring',
    machineState: 'espresso',
    machineSubstate: 'preinfusion',
    profileFrame: 0,
    scaleConnected: true,
    scaleLost: false,
    machineHasAutonomousSAW: false,
    decision: null,
    ...overrides,
  }
}

function persistedShot(id = 'shot-1') {
  return parseShotRecord({
    id,
    timestamp: '2026-11-14T08:00:00.000Z',
    stopReason: 'targetWeight',
    annotations: { actualYield: 36 },
    workflow: { id: workflow.id, name: workflow.name, profile: workflow.profile, context: {} },
    measurements: [],
  })!
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function fakeClient() {
  let onScale: ((snapshot: ScaleSnapshot) => void) | undefined
  let onScaleStatus: ((status: ScaleConnectionStatus) => void) | undefined
  let onShotState: ((event: ShotStateEvent) => void) | undefined
  return {
    getWorkflow: vi.fn().mockResolvedValue(workflow),
    getProfiles: vi.fn().mockResolvedValue([]),
    setMachineState: vi.fn().mockResolvedValue(undefined),
    getShot: vi.fn(),
    getSystemInfo: vi.fn().mockResolvedValue({ version: '1.0.0', buildNumber: '1', commitShort: 'test', branch: 'test', fullVersion: '1.0.0-test', localIp: '192.168.1.20' }),
    getSkinServerStatus: vi.fn().mockResolvedValue({ serving: true, port: 8888 }),
    setStore: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn(),
    subscribeShotState: vi.fn((listener: (event: ShotStateEvent) => void) => {
      onShotState = listener
      return vi.fn()
    }),
    subscribeScaleSnapshots: vi.fn((
      listener: (snapshot: ScaleSnapshot) => void,
      statusListener?: (status: ScaleConnectionStatus) => void,
    ) => {
      onScale = listener
      onScaleStatus = statusListener
      return vi.fn()
    }),
    emitScale(snapshot: ScaleSnapshot) {
      onScale?.(snapshot)
    },
    emitScaleStatus(status: ScaleConnectionStatus) {
      onScaleStatus?.(status)
    },
    emitShotState(event: ShotStateEvent) {
      onShotState?.(event)
    },
  }
}

async function renderPage(
  client = fakeClient(),
  snapshot = pouring,
  connection: MachineSnapshotStatus = { phase: 'connected', attempt: 0 },
  language = 'zh',
) {
  const i18n = await initI18n(language)
  await i18n.changeLanguage(language)
  const onReturn = vi.fn()
  const view = render(
    <I18nextProvider i18n={i18n}>
      <ExtractionPage
        client={client}
        snapshot={snapshot}
        connection={connection}
        returnLabel="返回主页"
        onReturn={onReturn}
      />
    </I18nextProvider>,
  )
  const update = (nextSnapshot: MachineStateSnapshot, nextConnection = connection) => view.rerender(
    <I18nextProvider i18n={i18n}>
      <ExtractionPage
        client={client}
        snapshot={nextSnapshot}
        connection={nextConnection}
        returnLabel="返回主页"
        onReturn={onReturn}
      />
    </I18nextProvider>,
  )
  return { client, onReturn, update }
}

async function renderReadyPage(
  client: ReturnType<typeof fakeClient>,
  firstSnapshot: MachineStateSnapshot = pouring,
) {
  const page = await renderPage(client, {
    ...pouring,
    state: 'preheating',
    substate: 'preheating',
    timestamp: '2026-11-14T07:59:59.000Z',
  })
  await screen.findByRole('heading', { name: '浓缩', level: 1 })
  page.update(firstSnapshot)
  return page
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('萃取详情页', () => {
  it.each([
    ['zh', '“万金油”曲线'],
    ['en', 'I got your back'],
  ] as const)('萃取页官方曲线在 %s 界面复用译名', async (language, expectedTitle) => {
    const client = fakeClient()
    const officialWorkflow: WorkflowSnapshot = {
      ...workflow,
      profile: { ...workflow.profile, title: 'I got your back' },
    }
    const officialRecord: ProfileRecord = {
      id: 'profile:00000000000000000088',
      visibility: 'visible',
      isDefault: true,
      metadata: { source: 'bundled', filename: 'I_got_your_back.json' },
      profile: officialWorkflow.profile,
    }
    client.getWorkflow.mockResolvedValue(officialWorkflow)
    client.getProfiles.mockResolvedValue([officialRecord])
    await renderPage(client, pouring, { phase: 'connected', attempt: 0 }, language)

    expect(await screen.findByText(expectedTitle)).toBeTruthy()
  })

  it('显示真实 Workflow、遥测、当前 Profile 阶段，停止只请求机器回 idle', async () => {
    const { client } = await renderPage()

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByText('Two stage')).toBeTruthy()
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain('萃取')
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).not.toContain('闷蒸')
    expect(screen.getByText('9.1')).toBeTruthy()
    expect(screen.getByText('2.5')).toBeTruthy()

    client.emitScale({ timestamp: '2026-11-14T08:00:02.100Z', weight: 12.3, weightFlow: 1.1 })
    expect(await screen.findByText('12.3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
  })

  it('顶部水温位于压力左侧，实时与完成快照显示 groupTemperature 瞬时值', async () => {
    const { update } = await renderPage(fakeClient(), {
      ...pouring,
      mixTemperature: 90,
      groupTemperature: 96,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    const metrics = () => document.querySelectorAll('.extraction-summary-metrics > div')

    expect(metrics()).toHaveLength(5)
    expect([...metrics()].map((metric) => metric.querySelector('span')?.textContent)).toEqual([
      '水温', '压力', '流速', '时长', '出杯液重',
    ])
    expect(metrics()[0].textContent).toBe('水温96.0°C')
    expect(metrics()[0].textContent).not.toContain('90.0')
    expect(metrics()[1].textContent).toBe('压力9.1bar')

    update({
      ...pouring,
      timestamp: '2026-11-14T08:00:06.000Z',
      mixTemperature: 94,
      groupTemperature: 98,
    })
    expect(metrics()[0].textContent).toBe('水温98.0°C')
    expect(metrics()[0].textContent).not.toContain('94.0')

    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:07.000Z',
      pressure: 0,
      flow: 0,
      mixTemperature: 100,
      groupTemperature: 99,
    })
    await waitFor(() => expect(document.querySelector('.extraction-shell.is-finished')).not.toBeNull())
    expect(metrics()[0].textContent).toBe('水温99.0°C')
    expect(metrics()[0].textContent).not.toContain('100.0')
    expect(metrics()[1].textContent).toBe('压力0.0bar')

    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:08.000Z',
      pressure: 5,
      flow: 6,
      mixTemperature: 102,
      groupTemperature: 105,
    })
    expect(metrics()[0].textContent).toBe('水温99.0°C')
    expect(metrics()[1].textContent).toBe('压力0.0bar')
  })

  it('英文实时与完成页共用短指标和设备状态标签', async () => {
    const { client, update } = await renderPage(
      fakeClient(),
      { ...pouring, groupTemperature: 96 },
      { phase: 'connected', attempt: 0 },
      'en',
    )
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitScaleStatus({ connected: true }))

    const labels = () => [...document.querySelectorAll('.extraction-summary-metrics > div > span')]
      .map((element) => element.textContent)
    const statuses = () => [...document.querySelectorAll('.extraction-device-statuses [role="status"]')]
      .map((element) => element.textContent)
    expect(labels()).toEqual(['Temp', 'Pressure', 'Flow', 'Time', 'Weight'])
    expect(statuses()).toEqual(['Scale', 'DE1'])

    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:07.000Z',
      groupTemperature: 99,
    })
    await waitFor(() => expect(document.querySelector('.extraction-shell.is-finished')).not.toBeNull())
    expect(labels()).toEqual(['Temp', 'Pressure', 'Flow', 'Time', 'Weight'])
    expect(statuses()).toEqual(['Scale', 'DE1'])
  })

  it('当前实时或完成快照缺少 groupTemperature 时水温显示缺失且不沿用旧值或 mixTemperature', async () => {
    const { update } = await renderPage(fakeClient(), {
      ...pouring,
      mixTemperature: 90,
      groupTemperature: 96,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    const metrics = () => document.querySelectorAll('.extraction-summary-metrics > div')

    update({ ...pouring, mixTemperature: 94, groupTemperature: null })
    expect(metrics()[0].textContent).toBe('水温--')
    expect(metrics()[0].textContent).not.toContain('94.0')
    expect(metrics()[0].textContent).not.toContain('96.0')

    update({ ...pouring, mixTemperature: 94, groupTemperature: 95 })
    expect(metrics()[0].textContent).toBe('水温95.0°C')
    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:07.000Z',
      mixTemperature: 100,
      groupTemperature: null,
    })
    await waitFor(() => expect(document.querySelector('.extraction-shell.is-finished')).not.toBeNull())
    expect(metrics()[0].textContent).toBe('水温--')
    expect(metrics()[0].textContent).not.toContain('95.0')
    expect(metrics()[0].textContent).not.toContain('100.0')
  })

  it('停止按钮使用清晰可辨的实心方块图标', async () => {
    await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const square = screen.getByRole('button', { name: '停止' }).querySelector('rect')
    expect(square?.getAttribute('x')).toBe('3')
    expect(square?.getAttribute('y')).toBe('3')
    expect(square?.getAttribute('width')).toBe('18')
    expect(square?.getAttribute('height')).toBe('18')
    expect(square?.getAttribute('rx')).toBe('2')
  })

  it('停止请求在飞时防重复，失败后显示错误并允许重试', async () => {
    const client = fakeClient()
    let finishFirst: (() => void) | undefined
    client.setMachineState.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishFirst = () => resolve()
    }))
    await renderPage(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const stop = screen.getByRole('button', { name: '停止' }) as HTMLButtonElement
    fireEvent.click(stop)
    expect(stop.disabled).toBe(true)
    fireEvent.click(stop)
    expect(client.setMachineState).toHaveBeenCalledTimes(1)
    await act(async () => finishFirst?.())
    await waitFor(() => expect((screen.getByRole('button', { name: '停止' }) as HTMLButtonElement).disabled).toBe(false))

    client.setMachineState.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect((await screen.findByRole('alert')).textContent).toBe('停止请求失败，请重试。')
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    await waitFor(() => expect(client.setMachineState).toHaveBeenCalledTimes(3))
    expect(client.setMachineState).toHaveBeenLastCalledWith('idle')
  })

  it('无 shotState 时累计真实预浸和 pouring 快照，晚到完成帧不延长总时长', async () => {
    const { update } = await renderPage(fakeClient(), {
      ...pouring,
      state: 'preheating',
      substate: 'preheating',
      timestamp: '2026-11-14T07:59:59.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    update({ ...pouring, substate: 'preinfusion', profileFrame: 0, timestamp: '2026-11-14T08:00:00.000Z' })
    update({ ...pouring, timestamp: '2026-11-14T08:00:06.000Z', pressure: 8.7 })
    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    await waitFor(() => expect(metrics[3].textContent).toBe('时长00:06'))

    update({ ...pouring, substate: 'pouringDone', timestamp: '2026-11-14T08:00:30.000Z', pressure: 0, flow: 0 })
    await waitFor(() => expect(metrics[3].textContent).toBe('时长00:06'))
  })

  it('shotState 提供开始与停止时刻时，沿用 1.2.2 的实时计时主路径并在停止后锁定', async () => {
    const { client, update } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, timestamp: '2026-11-14T08:00:06.400Z' })
    await waitFor(() => expect(document.querySelectorAll('.extraction-summary-metrics > div')[3].textContent).toBe('时长00:06'))

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:10.800Z',
      state: 'stopping',
      machineSubstate: 'pouringDone',
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:12.000Z',
      pressure: 0,
      flow: 0,
    })

    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    await waitFor(() => expect(metrics[3].textContent).toBe('时长00:10'))
    expect(metrics[3].textContent).not.toContain('00:12')
  })

  it('顶部总时长从首个 preinfusion 机器样本开始，并在真实停止时刻锁定', async () => {
    const client = fakeClient()
    const { update } = await renderPage(client, {
      ...pouring,
      state: 'preheating',
      substate: 'preheating',
      timestamp: '2026-11-14T07:59:59.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    const metric = () => document.querySelectorAll('.extraction-summary-metrics > div')[3]
    const preinfusionEvent = (timestamp: string) => shotEvent({
      timestamp,
      machineSubstate: 'preinfusion',
      profileFrame: 0,
    })

    act(() => client.emitShotState(preinfusionEvent('2026-11-14T08:00:00.000Z')))
    update({ ...pouring, substate: 'preinfusion', profileFrame: 0, timestamp: '2026-11-14T08:00:00.000Z' })
    act(() => client.emitShotState(preinfusionEvent('2026-11-14T08:00:02.000Z')))
    update({ ...pouring, substate: 'preinfusion', profileFrame: 0, timestamp: '2026-11-14T08:00:02.000Z' })
    act(() => client.emitShotState(shotEvent({
      timestamp: '2026-11-14T08:00:03.000Z',
      machineSubstate: 'pouring',
      profileFrame: 1,
    })))
    update({ ...pouring, timestamp: '2026-11-14T08:00:03.000Z', profileFrame: 1 })
    update({ ...pouring, timestamp: '2026-11-14T08:00:14.000Z', profileFrame: 1 })
    await waitFor(() => expect(metric().textContent).toBe('时长00:14'))

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:14.000Z',
      state: 'stopping',
      machineSubstate: 'pouringDone',
      profileFrame: 1,
      decision: { kind: 'stop', reason: 'manualStop', details: null, data: null },
    })))
    update({ ...pouring, substate: 'pouringDone', timestamp: '2026-11-14T08:00:14.000Z', profileFrame: 1 })
    await waitFor(() => expect(metric().textContent).toBe('时长00:14'))
  })

  it('萃取结束显示 shotState 的真实停止原因，后续收尾事件不覆盖它', async () => {
    const { client, update } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:10.800Z',
      state: 'stopping',
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({ ...pouring, substate: 'pouringDone', timestamp: '2026-11-14T08:00:12.000Z' })

    await waitFor(() => expect(document.querySelector('.completion-title')?.textContent).toContain('达到目标液重，萃取已停止'))
    expect(screen.queryByText('这杯浓缩好了')).toBeNull()

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:12.100Z',
      state: 'finished',
      decision: { kind: 'finalize', reason: 'stoppingBackstop', details: null, data: null },
    })))
    expect(document.querySelector('.completion-title')?.textContent).toContain('达到目标液重，萃取已停止')
  })

  it.each([
    ['targetVolume', '达到目标容量，萃取已停止'],
    ['apiStop', '收到停止指令，萃取已停止'],
    ['appStop', '收到 Decaid 停止指令，萃取已停止'],
    ['machineEnded', '机器报告萃取结束'],
    ['noScale', '秤不可用，萃取已中止'],
    ['error', '机器错误，萃取已中止'],
    ['disconnected', '连接断开，萃取已中止'],
    ['futureStopReason', '萃取已结束，宿主原因：futureStopReason'],
  ])('结束原因 %s 如实映射为可理解的结果', async (reason, expected) => {
    const { client, update } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      state: 'stopping',
      decision: { kind: 'stop', reason, details: null, data: null },
    })))
    update({ ...pouring, substate: 'pouringDone' })

    await waitFor(() => expect(document.querySelector('.completion-title')?.textContent).toContain(expected))
  })

  it('曲线只显示已到达阶段，并在真实推进时刻添加下一阶段竖线', async () => {
    const { client, update } = await renderPage(fakeClient(), { ...pouring, profileFrame: 0 })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, profileFrame: 0 })

    let track = [...document.querySelectorAll('.extraction-phase-track > span')]
    expect(track.map((element) => element.textContent)).toEqual(['1闷蒸'])
    expect(track[0].className).toBe('active')
    expect(document.querySelectorAll('.stage-boundary')).toHaveLength(0)

    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z' })
    expect(document.querySelectorAll('.extraction-phase-track > span')).toHaveLength(1)
    expect(document.querySelectorAll('.stage-boundary')).toHaveLength(0)

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })

    track = [...document.querySelectorAll('.extraction-phase-track > span')]
    expect(track.map((element) => element.textContent)).toEqual(['1闷蒸', '2萃取'])
    expect(track[0].className).toBe('')
    expect(track[1].className).toBe('active')
    const boundaries = document.querySelectorAll('.stage-boundary')
    expect(boundaries).toHaveLength(1)
    expect(boundaries[0].getAttribute('data-frame')).toBe('1')
    expect(boundaries[0].getAttribute('x1')).toBe('960')
    expect(boundaries[0].getAttribute('x2')).toBe('960')
  })

  it('阶段液重跳过后保留真实原因，并随机器帧进入下一阶段', async () => {
    const { client, update } = await renderPage(fakeClient(), { ...pouring, profileFrame: 0 })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z' })

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 0,
      decision: {
        kind: 'advance',
        reason: 'profileSkip',
        details: null,
        data: { frame: 0, stepExitWeight: 12, projectedWeight: 12.4 },
      },
    })))

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe('达到阶段液重，已跳过本阶段')
    expect(document.querySelectorAll('.extraction-phase-track > span')).toHaveLength(1)

    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.200Z' })

    expect(document.querySelectorAll('.extraction-phase-track > span')).toHaveLength(2)
    expect(document.querySelector('.phase-end-reason')?.textContent).toBe('达到阶段液重，已跳过本阶段')
    expect(document.querySelector('.phase-card-heading b')?.textContent).toBe('00:06')
    expect(document.querySelector('.stage-boundary')?.getAttribute('x1')).toBe('960')
  })

  it('阶段推进时根据继续条件和最近真实样本显示有依据的推测原因', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: [
          { ...workflow.profile.steps[0], seconds: 0, exit: { type: 'pressure' as const, condition: 'over' as const, value: 8 } },
          workflow.profile.steps[1],
        ],
      },
    })
    const { update } = await renderPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
      pressure: 4,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z', pressure: 7.5 })
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:05.800Z', pressure: 8.3 })
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z', pressure: 9 })

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe(
      '数据推测：压力超过 8 bar，最近样本 8.3 bar',
    )
  })

  it('阶段时间与液重同时符合时列出全部数据依据，不武断只选一个原因', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: [
          { ...workflow.profile.steps[0], seconds: 6, weight: 12 },
          workflow.profile.steps[1],
        ],
      },
    })
    const { update } = await renderPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:05.800Z' })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:05.800Z', weight: 12.2, weightFlow: 1 }))
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe(
      '数据推测：达到阶段时长 6 秒，实际 6 秒；达到阶段液重 12 g，最近样本 12.2 g',
    )
  })

  it('阶段容量只根据本阶段真实流量积分估算，不使用下一阶段帧', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: [
          { ...workflow.profile.steps[0], seconds: 0, volume: 12, flow: 2 },
          workflow.profile.steps[1],
        ],
      },
    })
    const { update } = await renderPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
      flow: 2,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:05.800Z', flow: 2 })
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z', flow: 5 })

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe(
      '数据推测：估算注水容量达到 12 ml，约 11.6 ml',
    )
  })

  it('shotState 缺失时也根据真实快照显示有数据依据的阶段结束原因', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: [
          { ...workflow.profile.steps[0], seconds: 6 },
          workflow.profile.steps[1],
        ],
      },
    })
    const { update } = await renderPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:05.800Z' })
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe(
      '数据推测：达到阶段时长 6 秒，实际 6 秒',
    )
  })

  it('快照只能证明阶段切换时明确标为数据推测且不猜触发条件', async () => {
    const { update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe(
      '数据推测：机器快照已进入下一阶段，具体触发条件未知',
    )
  })

  it('shotState 缺失时 pouringDone 也关闭最后阶段并保留未知原因', async () => {
    const { update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })
    update({
      ...pouring,
      profileFrame: 1,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:10.000Z',
    })

    const reasons = [...document.querySelectorAll('.phase-end-reason')]
    expect(reasons.map((element) => element.textContent)).toEqual([
      '数据推测：机器快照已进入下一阶段，具体触发条件未知',
      '阶段已结束，未收到结束原因',
    ])
    expect(screen.getByText('萃取已结束，未收到结束原因')).toBeTruthy()
  })

  it('迟到的真实阶段推进决策覆盖快照推测', async () => {
    const { client, update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })
    expect(document.querySelector('.phase-end-reason')?.textContent).toContain('数据推测')

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe(
      '机器推进到下一阶段，未上报具体触发条件',
    )
  })

  it('迟到的 profileSkip 也覆盖快照推测而不改成普通推进', async () => {
    const { client, update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileSkip',
        details: null,
        data: { frame: 0, stepExitWeight: 12, projectedWeight: 12.4 },
      },
    })))

    expect(document.querySelector('.phase-end-reason')?.textContent).toBe('达到阶段液重，已跳过本阶段')
  })

  it('pouringDone 后迟到的真实停止决策补齐最后阶段原因', async () => {
    const { client, update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })
    update({
      ...pouring,
      profileFrame: 1,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:10.000Z',
    })
    expect(document.querySelectorAll('.phase-end-reason')[1].textContent).toBe('阶段已结束，未收到结束原因')

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:10.000Z',
      state: 'stopping',
      profileFrame: 1,
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))

    expect(document.querySelectorAll('.phase-end-reason')[1].textContent).toBe('达到目标液重，萃取已停止')
    expect(document.querySelector('.completion-title')?.textContent).toContain('达到目标液重，萃取已停止')
  })

  it('预热携带上一杯末帧时不污染新一杯，完成后各实际阶段均显示结束原因', async () => {
    const { client, update } = await renderPage(fakeClient(), {
      state: 'preheating',
      substate: 'preparingForShot',
      timestamp: '2026-11-14T07:59:59.900Z',
      pressure: null,
      flow: null,
      profileFrame: 1,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitShotState(shotEvent({
      timestamp: '2026-11-14T07:59:59.900Z',
      state: 'preheating',
      machineSubstate: 'preparingForShot',
      profileFrame: 1,
    })))
    act(() => client.emitShotState(shotEvent({
      timestamp: '2026-11-14T08:00:00.000Z',
      profileFrame: 0,
    })))
    update({
      ...pouring,
      timestamp: '2026-11-14T08:00:00.000Z',
      profileFrame: 0,
    })
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({
      ...pouring,
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
    })
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:10.000Z',
      state: 'stopping',
      profileFrame: 1,
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:10.000Z',
      profileFrame: 1,
    })

    await waitFor(() => expect(document.querySelectorAll('.phase-end-reason')).toHaveLength(2))
    expect([...document.querySelectorAll('.phase-end-reason')].map((element) => element.textContent)).toEqual([
      '机器推进到下一阶段，未上报具体触发条件',
      '达到目标液重，萃取已停止',
    ])
    expect([...document.querySelectorAll('.phase-card-heading b')].map((element) => element.textContent)).toEqual([
      '00:06', '00:04',
    ])
    expect(screen.queryByText('尚未开始 · 显示设定参数')).toBeNull()
  })

  it('首帧和跳帧只记录真实到达的阶段，不按帧号补齐缺失阶段', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: [
          workflow.profile.steps[0],
          workflow.profile.steps[1],
          { ...workflow.profile.steps[1], name: 'Final custom' },
        ],
      },
    })
    const { update } = await renderPage(client, {
      ...pouring,
      profileFrame: 1,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    let track = [...document.querySelectorAll('.extraction-phase-track > span')]
    expect(track.map((element) => element.textContent)).toEqual(['2萃取'])

    update({ ...pouring, profileFrame: 2, timestamp: '2026-11-14T08:00:06.000Z' })
    track = [...document.querySelectorAll('.extraction-phase-track > span')]
    expect(track.map((element) => element.textContent)).toEqual(['2萃取', '3Final custom'])
    expect([...document.querySelectorAll('.stage-boundary')].map((element) => element.getAttribute('data-frame'))).toEqual(['1', '2'])
  })

  it('阶段使用真实计时和结束原因，较长原因可点击展开', async () => {
    const { client, update } = await renderPage(fakeClient(), { ...pouring, profileFrame: 0 })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z' })

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:06.000Z' })

    let cards = document.querySelectorAll('.phase-card')
    expect(cards[0].querySelector('.phase-card-heading b')?.textContent).toBe('00:06')
    const reason = cards[0].querySelector('.phase-end-reason')
    expect(reason?.textContent).toBe('机器推进到下一阶段，未上报具体触发条件')
    expect(reason?.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(reason as Element)
    expect(reason?.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('tooltip').textContent).toBe('机器推进到下一阶段，未上报具体触发条件')

    update({ ...pouring, profileFrame: 1, timestamp: '2026-11-14T08:00:14.000Z' })
    cards = document.querySelectorAll('.phase-card')
    expect(cards[1].querySelector('.phase-card-heading b')?.textContent).toBe('00:08')

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:16.000Z',
      state: 'stopping',
      profileFrame: 1,
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({ ...pouring, profileFrame: 1, substate: 'pouringDone', timestamp: '2026-11-14T08:00:18.000Z' })

    cards = document.querySelectorAll('.phase-card')
    expect(cards[0].querySelector('.phase-card-heading b')?.textContent).toBe('00:06')
    expect(cards[1].querySelector('.phase-card-heading b')?.textContent).toBe('00:10')
    expect(cards[1].querySelector('.phase-end-reason')?.textContent).toBe('达到目标液重，萃取已停止')
  })

  it('无秤数据时使用并明确标记人工液重，缺失遥测不补零', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({ ...workflow, actualYield: 35.5 })
    await renderPage(client, { ...pouring, pressure: null, flow: null })

    expect(await screen.findByText('35.5')).toBeTruthy()
    expect(screen.getByText('手动记录')).toBeTruthy()
    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    expect(metrics[1].textContent).toBe('压力--')
    expect(metrics[2].textContent).toBe('流速--')
  })

  it('缺少秤与人工液重时明确说明缺失原因', async () => {
    await renderPage()

    expect(await screen.findByText('暂无秤数据')).toBeTruthy()
    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    expect(metrics[4].textContent).toContain('出杯液重--暂无秤数据')
  })

  it('首个萃取帧前未取得 Workflow 时，本杯不迟到补出计划', async () => {
    const client = fakeClient()
    const pending = deferred<WorkflowSnapshot>()
    client.getWorkflow.mockReturnValue(pending.promise)
    await renderPage(client, pouring)
    expect(document.querySelector('.target-flow-path')?.getAttribute('d')).toBe('')

    pending.resolve(workflow)
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    await waitFor(() => {
      expect(document.querySelector('.target-flow-path')?.getAttribute('d')).toBe('')
      expect(document.querySelector('.target-pressure-path')?.getAttribute('d')).toBe('')
    })
    expect(document.querySelector('.live-pressure-path')?.getAttribute('d')).not.toBe('')
  })

  it('首个萃取帧冻结计划，后续 Profile 内容变化不改写本杯曲线', async () => {
    const client = fakeClient()
    const editableWorkflow = structuredClone(workflow)
    client.getWorkflow.mockResolvedValue(editableWorkflow)
    const { update } = await renderReadyPage(client, { ...pouring, profileFrame: 0 })
    const chart = await screen.findByRole('img', { name: '实时萃取曲线' })
    await waitFor(() => expect(chart.querySelector('.target-flow-path')?.getAttribute('d')).not.toBe(''))
    const frozenPath = chart.querySelector('.target-flow-path')?.getAttribute('d')

    editableWorkflow.profile.steps[0] = { ...editableWorkflow.profile.steps[0], flow: 4 }
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:02.000Z' })

    expect(chart.querySelector('.target-flow-path')?.getAttribute('d')).toBe(frozenPath)
  })

  it('新一杯重新允许冻结当前 Workflow，不复用上一杯计划状态', async () => {
    const client = fakeClient()
    const pending = deferred<WorkflowSnapshot>()
    client.getWorkflow.mockReturnValue(pending.promise)
    const { update } = await renderPage(client, pouring)
    pending.resolve(workflow)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    expect(document.querySelector('.target-flow-path')?.getAttribute('d')).toBe('')

    update({ ...pouring, substate: 'preparingForShot', timestamp: '2026-11-14T08:10:00.000Z' })
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:10:01.000Z' })

    await waitFor(() => expect(document.querySelector('.target-flow-path')?.getAttribute('d')).not.toBe(''))
  })

  it('运行中使用实际范围，完成后用右缘箭头切换且新一杯恢复默认', async () => {
    const client = fakeClient()
    const { update } = await renderReadyPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z' })
    const lastTimeLabel = () => {
      const labels = [...document.querySelectorAll('.time-tick-label')]
      return labels[labels.length - 1]?.textContent
    }

    expect(lastTimeLabel()).toBe('4s')
    expect(screen.queryByRole('button', { name: '显示完整计划' })).toBeNull()
    expect(screen.getByText('实际')).toBeTruthy()
    expect(screen.getByText('计划目标')).toBeTruthy()
    expect(screen.getByText('机器目标')).toBeTruthy()

    act(() => client.emitShotState(shotEvent({
      event: 'decision', timestamp: '2026-11-14T08:00:04.000Z', state: 'stopping',
      decision: { kind: 'stop', reason: 'machineEnded', details: null, data: null },
    })))
    update({ ...pouring, profileFrame: 0, substate: 'pouringDone', timestamp: '2026-11-14T08:00:04.000Z' })

    screen.getByRole('slider', { name: '查看历史萃取曲线' })
    expect(lastTimeLabel()).toBe('4s')
    const showFullPlan = screen.getByRole('button', { name: '显示完整计划' })
    expect(showFullPlan.querySelector('svg path')?.getAttribute('d')).toBe('m15 18-6-6 6-6')
    fireEvent.click(showFullPlan)
    expect(lastTimeLabel()).toBe('30s')
    const showActual = screen.getByRole('button', { name: '返回实际范围' })
    expect(showActual.querySelector('svg path')?.getAttribute('d')).toBe('m9 18 6-6-6-6')
    fireEvent.click(showActual)
    expect(lastTimeLabel()).toBe('4s')
    fireEvent.click(screen.getByRole('button', { name: '显示完整计划' }))

    update({ ...pouring, substate: 'preparingForShot', timestamp: '2026-11-14T08:10:00.000Z' })
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:10:01.000Z' })
    expect(screen.queryByRole('button', { name: '显示完整计划' })).toBeNull()
    expect(screen.queryByRole('button', { name: '返回实际范围' })).toBeNull()
    expect(lastTimeLabel()).toBe('1s')
  })

  it('完整计划整图从右滑入并向右退出，动画锁定箭头且新一杯取消旧图表层', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    const client = fakeClient()
    const { update } = await renderReadyPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z' })
    act(() => client.emitShotState(shotEvent({
      event: 'decision', timestamp: '2026-11-14T08:00:04.000Z', state: 'stopping',
      decision: { kind: 'stop', reason: 'machineEnded', details: null, data: null },
    })))
    update({ ...pouring, profileFrame: 0, substate: 'pouringDone', timestamp: '2026-11-14T08:00:04.000Z' })

    fireEvent.click(screen.getByRole('button', { name: '显示完整计划' }))
    const entering = document.querySelector('.chart-range-layer-full-plan')
    expect(entering?.classList.contains('is-entering')).toBe(true)
    expect(entering?.getAttribute('aria-hidden')).toBeNull()
    expect(document.querySelector('.chart-range-layer-actual')?.getAttribute('aria-hidden')).toBe('true')
    const showActual = screen.getByRole('button', { name: '返回实际范围' }) as HTMLButtonElement
    expect(showActual.disabled).toBe(true)
    fireEvent.click(showActual)
    expect(document.querySelectorAll('.chart-range-layer-full-plan')).toHaveLength(1)

    fireRangeAnimationEnd(entering!, 'chart-range-full-enter')
    expect(document.querySelector('.chart-range-layer-full-plan')?.classList.contains('is-entering')).toBe(false)
    expect(document.querySelector('.chart-range-layer-actual')).toBeNull()
    expect((screen.getByRole('button', { name: '返回实际范围' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: '返回实际范围' }))
    const exiting = document.querySelector('.chart-range-layer-full-plan')
    expect(exiting?.classList.contains('is-exiting')).toBe(true)
    expect(exiting?.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('.chart-range-layer-actual')?.getAttribute('aria-hidden')).toBeNull()
    fireRangeAnimationEnd(exiting!, 'chart-range-full-exit')
    expect(document.querySelector('.chart-range-layer-full-plan')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '显示完整计划' }))
    expect(document.querySelector('.chart-range-layer-full-plan')?.classList.contains('is-entering')).toBe(true)
    update({ ...pouring, substate: 'preparingForShot', timestamp: '2026-11-14T08:10:00.000Z' })
    expect(document.querySelectorAll('.extraction-chart-svg')).toHaveLength(1)
    expect(document.querySelector('.is-entering')).toBeNull()
  })

  it('减少动态效果时范围直接切换，不创建滑动中间层', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    const client = fakeClient()
    const { update } = await renderReadyPage(client, { ...pouring, timestamp: '2026-11-14T08:00:00.000Z' })
    act(() => client.emitShotState(shotEvent({
      event: 'decision', timestamp: '2026-11-14T08:00:02.000Z', state: 'stopping',
      decision: { kind: 'stop', reason: 'machineEnded', details: null, data: null },
    })))
    update({ ...pouring, substate: 'pouringDone', timestamp: '2026-11-14T08:00:02.000Z' })

    fireEvent.click(screen.getByRole('button', { name: '显示完整计划' }))
    expect(document.querySelectorAll('.extraction-chart-svg')).toHaveLength(1)
    expect(document.querySelector('.is-entering')).toBeNull()
    expect(screen.getByRole('slider', { name: '查看历史萃取曲线' }).getAttribute('aria-valuemax')).toBe('30')

    fireEvent.click(screen.getByRole('button', { name: '返回实际范围' }))
    expect(document.querySelectorAll('.extraction-chart-svg')).toHaveLength(1)
    expect(document.querySelector('.is-exiting')).toBeNull()
    expect(screen.getByRole('slider', { name: '查看历史萃取曲线' }).getAttribute('aria-valuemax')).toBe('2')
  })

  it('实时时间轴按真实秒数扩展，并在停止后锁定实际结束时间', async () => {
    const { client, update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    const labels = () => [...document.querySelectorAll('.time-tick-label')].map((element) => element.textContent)

    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.000Z' })
    expect(labels()).toEqual(['0s', '1s', '2s', '3s', '4s'])
    expect(document.querySelector('.live-time-cursor')?.getAttribute('x1')).toBe('960')

    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:12.000Z' })
    expect(labels()).toEqual(['0s', '2s', '4s', '6s', '8s', '10s', '12s'])

    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:40.000Z',
      state: 'stopping',
      profileFrame: 0,
      decision: { kind: 'stop', reason: 'machineEnded', details: null, data: null },
    })))
    update({
      ...pouring,
      profileFrame: 0,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:40.000Z',
    })

    expect(labels()).toEqual(['0s', '5s', '10s', '15s', '20s', '25s', '30s', '35s', '40s'])
    expect(labels().every((label) => /^\d+s$/.test(label ?? ''))).toBe(true)
    expect(document.querySelector('.extraction-chart-svg')?.getAttribute('aria-valuemax')).toBe('40')
  })

  it('实时时间轴按小数秒连续扩展，不向整秒取整跳跃', async () => {
    const { update } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    const tick = (label: string) => [...document.querySelectorAll('.time-tick-label')]
      .find((element) => element.textContent === label)

    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.100Z' })
    expect([...document.querySelectorAll('.time-tick-label')].map((element) => element.textContent)).toEqual([
      '0s', '1s', '2s', '3s', '4s',
    ])
    expect(tick('4s')?.getAttribute('x')).toBe('937.56')
    expect(document.querySelector('.live-time-cursor')?.getAttribute('x1')).toBe('960')

    update({ ...pouring, profileFrame: 0, timestamp: '2026-11-14T08:00:04.200Z' })
    expect([...document.querySelectorAll('.time-tick-label')].map((element) => element.textContent)).toEqual([
      '0s', '1s', '2s', '3s', '4s',
    ])
    expect(tick('4s')?.getAttribute('x')).toBe('916.19')
    expect(document.querySelector('.live-time-cursor')?.getAttribute('x1')).toBe('960')
  })

  it('实时与完成页实际温度曲线使用 groupTemperature 和 °C 图例，目标与完成页回读保持原口径', async () => {
    const { client, update } = await renderReadyPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
      mixTemperature: 90,
      groupTemperature: 96,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))

    const liveChart = screen.getByRole('img', { name: '实时萃取曲线' })
    expect(liveChart.querySelector('.live-temperature-path')?.getAttribute('d')).toBe('M40 85.64')
    expect(liveChart.querySelector('.target-temperature-path')?.getAttribute('d')?.startsWith('M40 93.27')).toBe(true)
    expect(document.querySelector('.extraction-chart-panel .legend-temperature')?.textContent).toBe('°C')

    update({
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:04.000Z',
      mixTemperature: 94,
      groupTemperature: 98,
    })
    await waitFor(() => {
      expect(liveChart.querySelector('.live-temperature-path')?.getAttribute('d')).toBe('M40 85.64 L960 80.55')
    })

    act(() => client.emitShotState(shotEvent({
      event: 'decision', timestamp: '2026-11-14T08:00:06.000Z', state: 'stopping',
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({
      ...pouring,
      profileFrame: 0,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:07.000Z',
      mixTemperature: 96,
      groupTemperature: 100,
    })

    const completedChart = await screen.findByRole('slider', { name: '查看历史萃取曲线' })
    expect(completedChart.querySelector('.live-temperature-path')?.getAttribute('d')?.startsWith('M40 85.64')).toBe(true)
    expect(document.querySelector('.extraction-chart-panel .legend-temperature')?.textContent).toBe('°C')
    fireEvent.keyDown(completedChart, { key: 'End' })
    expect(screen.getByRole('region', { name: '历史时刻数据' }).textContent).toContain('水温94.0°C')
  })

  it('实时 groupTemperature 缺失时不回退 mixTemperature，其他曲线仍正常绘制', async () => {
    await renderPage(fakeClient(), { ...pouring, mixTemperature: 90, groupTemperature: null })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const chart = screen.getByRole('img', { name: '实时萃取曲线' })
    expect(chart.querySelector('.live-temperature-path')?.getAttribute('d')).toBe('')
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).not.toBe('')
  })

  it('按真实快照绘制压力与流速曲线，而不是原型模拟轨迹', async () => {
    const { update } = await renderReadyPage(fakeClient(), {
      ...pouring,
      pressure: 4,
      flow: 1,
      mixTemperature: 90,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({
      ...pouring,
      timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 8,
      flow: 3,
      mixTemperature: 94,
    })

    const chart = await screen.findByRole('img', { name: '实时萃取曲线' })
    await waitFor(() => {
      expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).toBe('M40 236.67 L960 143.33')
    })
    expect(chart.querySelector('.live-flow-path')?.getAttribute('d')).toBe('M40 274 L960 162')
    expect(chart.querySelector('.target-pressure-path')?.getAttribute('d')).toBe('M2340 330 L6940 120')
    expect(chart.querySelector('.target-flow-path')?.getAttribute('d')).toBe('M40 330 L2340 190 L2340 190 L6940 330')
    expect(chart.getAttribute('viewBox')).toBe('0 0 1000 360')
    expect([...chart.querySelectorAll('.pressure-tick-label')].map((element) => element.textContent)).toEqual(['12', '9', '6', '3', '0'])
    expect([...chart.querySelectorAll('.time-tick-label')].map((element) => element.textContent)).toEqual(['0s', '1s', '2s', '3s', '4s'])
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('stroke-width')).toBe('2.6')
    expect(chart.querySelector('.live-flow-path')?.getAttribute('stroke-width')).toBe('2.8')
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('vector-effect')).toBe('non-scaling-stroke')
  })

  it('长时间萃取按可用宽度自动选择不重叠的秒级时间刻度', async () => {
    const client = fakeClient()
    const steps = [
      { ...workflow.profile.steps[0], seconds: 15 },
      { ...workflow.profile.steps[1], seconds: 4 },
      ...Array.from({ length: 18 }, () => ({ ...workflow.profile.steps[1], seconds: 127 })),
    ]
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      name: '美式',
      profile: { ...workflow.profile, title: 'Adaptive allongé', steps },
    })
    const { update } = await renderPage(client)
    await screen.findByRole('heading', { name: '美式', level: 1 })
    update({ ...pouring, timestamp: '2026-11-14T08:40:02.000Z' })

    const labels = [...document.querySelectorAll('.time-tick-label')]
    expect(labels.map((label) => label.textContent)).toEqual([
      '0s', '300s', '600s', '900s', '1200s', '1500s', '1800s', '2100s', '2400s',
    ])
    const positions = labels.map((label) => Number(label.getAttribute('x')))
    expect(Math.min(...positions.slice(1).map((x, index) => x - positions[index]))).toBeGreaterThanOrEqual(100)
  })

  it('实测与目标曲线使用共享色板', async () => {
    await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const chart = screen.getByRole('img', { name: '实时萃取曲线' })
    const expectedColors = [
      ['.live-pressure-path', 'var(--chart-pressure)'],
      ['.live-flow-path', 'var(--chart-flow)'],
      ['.live-temperature-path', 'var(--chart-temperature)'],
      ['.live-output-path', 'var(--chart-output)'],
      ['.target-pressure-path', 'var(--chart-pressure)'],
      ['.target-flow-path', 'var(--chart-flow)'],
      ['.target-temperature-path', 'var(--chart-temperature)'],
      ['.machine-target-pressure-path', 'var(--chart-pressure)'],
      ['.machine-target-flow-path', 'var(--chart-flow)'],
    ]
    expectedColors.forEach(([selector, color]) => {
      expect(chart.querySelector(selector)?.getAttribute('stroke')).toBe(color)
    })
  })

  it('实测曲线经过真实采样点并用无过冲三次曲线平滑转折', async () => {
    const { update } = await renderReadyPage(fakeClient(), {
      ...pouring,
      pressure: 4,
      flow: 1,
      mixTemperature: 90,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({
      ...pouring,
      timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 8,
      flow: 3,
      mixTemperature: 94,
    })
    update({
      ...pouring,
      timestamp: '2026-11-14T08:00:10.000Z',
      pressure: 6,
      flow: 2,
      mixTemperature: 93,
    })

    const chart = await screen.findByRole('img', { name: '实时萃取曲线' })
    await waitFor(() => {
      expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).toBe(
        'M40 236.67 C193.33 205.56 346.67 143.33 500 143.33 C653.33 143.33 806.67 174.44 960 190',
      )
    })
  })

  it('标题复用设置页结构，左上角依次为返回、标题和真实设备状态', async () => {
    const { client, update, onReturn } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const titleHeader = document.querySelector('.extraction-title > .page-header') as HTMLElement
    expect(titleHeader).not.toBeNull()
    const back = within(titleHeader).getByRole('button', { name: '返回主页' })
    expect(titleHeader.children[0]).toBe(back)
    const titleCopy = titleHeader.children[1] as HTMLElement
    expect(titleCopy.querySelector('h1')?.textContent).toBe('浓缩')
    const subtitle = document.querySelector('.extraction-title > span')
    expect(subtitle).not.toBeNull()
    expect(subtitle?.parentElement).toBe(document.querySelector('.extraction-title'))
    const deviceStatuses = within(titleHeader.children[2] as HTMLElement).getAllByRole('status')
    expect(deviceStatuses.map((element) => element.textContent)).toEqual(['蓝牙秤状态未知', 'DE1 已连接'])
    expect(document.querySelector('.extraction-shell > .status-bar')).toBeNull()
    expect(document.querySelector('.extraction-shell .brand-icon')).toBeNull()
    const summary = document.querySelector('.extraction-summary') as HTMLElement
    expect(summary.children[2].className).toBe('live-state')
    expect(summary.children[2].getAttribute('aria-label')).toBe('正在萃取')
    expect(document.querySelector('.extraction-shell .status-actions')).toBeNull()

    fireEvent.click(back)
    expect(onReturn).toHaveBeenCalledTimes(1)
    act(() => client.emitScaleStatus({ connected: false }))
    expect(deviceStatuses[0].textContent).toBe('蓝牙秤未连接')
    act(() => client.emitScaleStatus({ connected: true }))
    expect(deviceStatuses[0].textContent).toBe('蓝牙秤已连接')
    update(pouring, { phase: 'reconnecting', attempt: 2 })
    expect(deviceStatuses[1].textContent).toBe('DE1 重连中')
  })

  it('中文界面翻译内置阶段名，自定义阶段名保留原文', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: [
          { ...workflow.profile.steps[0], name: 'Bloom' },
          { ...workflow.profile.steps[1], name: 'Extraction' },
          { ...workflow.profile.steps[1], name: 'My custom phase' },
        ],
      },
    })
    await renderPage(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    expect([...document.querySelectorAll('.phase-card strong')].map((element) => element.textContent)).toEqual([
      '闷蒸', '萃取', 'My custom phase',
    ])
    expect([...document.querySelectorAll('.phase-card-heading small')].map((element) => element.textContent)).toEqual([
      'Bloom', 'Extraction', 'My custom phase',
    ])
    expect([...document.querySelectorAll('.phase-card-heading i')].map((element) => element.textContent)).toEqual([
      '1', '2', '3',
    ])
  })

  it('三款内置 Profile 的已知阶段都有中文名称', async () => {
    const client = fakeClient()
    const names = [
      'Prefill', 'Fill', 'Compressing', 'Dripping', 'Pressurize', 'Extraction start', 'Extraction',
      'preinfusion', 'rise and hold', 'Scan 6.0 mL.s', 'last resort',
      'Prewet', 'Bloom', 'Wet 1a', 'Wet 1b', 'Wet 2', 'Wet 3', 'Drawdown',
    ]
    client.getWorkflow.mockResolvedValue({
      ...workflow,
      profile: {
        ...workflow.profile,
        steps: names.map((name) => ({ ...workflow.profile.steps[0], name })),
      },
    })
    await renderPage(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    expect([...document.querySelectorAll('.phase-card strong')].map((element) => element.textContent)).toEqual([
      '预浸润', '注水', '压缩', '滴落', '加压', '萃取开始', '萃取',
      '预浸泡', '升压并保持', '流量 6.0 ml/s', '最后阶段',
      '预润湿', '闷蒸', '注水 1a', '注水 1b', '注水 2', '注水 3', '滴滤',
    ])
  })

  it('重连与快照陈旧时明确提示实时数据可能已过期', async () => {
    const { update } = await renderPage(fakeClient(), pouring, { phase: 'reconnecting', attempt: 2 })

    expect(await screen.findByText('机器连接已断开，正在重连（第 2 次）；实时数据可能不是最新。')).toBeTruthy()
    update(
      { ...pouring, timestamp: '2026-11-14T08:00:02.100Z' },
      { phase: 'stale', attempt: 2 },
    )
    expect(await screen.findByText('实时数据已超过 5 秒未更新，请检查机器连接。')).toBeTruthy()
    expect(screen.queryByText('机器连接已断开，正在重连（第 2 次）；实时数据可能不是最新。')).toBeNull()
  })

  it('预热时显示等待提示，未知压力与流速保持缺失而不补零', async () => {
    await renderPage(fakeClient(), {
      state: 'preheating',
      substate: 'preparingForShot',
      timestamp: '2026-11-14T08:00:00.000Z',
      pressure: null,
      flow: null,
    })

    expect(await screen.findByText('正在预热，请稍候；机器准备好后会继续萃取。')).toBeTruthy()
    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    expect(metrics[1].textContent).toBe('压力--')
    expect(metrics[2].textContent).toBe('流速--')
    expect(screen.getByRole('button', { name: '停止' })).toBeTruthy()
  })

  it('新一杯准备开始时清空上一杯的曲线与计时', async () => {
    const { update } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    update({ ...pouring, timestamp: '2026-11-14T08:00:06.000Z', pressure: 9 })
    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    await waitFor(() => expect(metrics[3].textContent).toBe('时长00:04'))

    update({
      state: 'preheating', substate: 'preparingForShot', timestamp: '2026-11-14T08:01:00.000Z',
      pressure: null, flow: null, profileFrame: 0,
    })
    update({ ...pouring, timestamp: '2026-11-14T08:01:02.000Z', pressure: 7 })
    update({ ...pouring, timestamp: '2026-11-14T08:01:06.000Z', pressure: 8 })

    await waitFor(() => expect(metrics[3].textContent).toBe('时长00:04'))
    expect(screen.queryByText('01:04')).toBeNull()
    const chart = screen.getByRole('img', { name: '实时萃取曲线' })
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).toBe('M40 166.67 L960 143.33')
  })

  it('新一杯准备开始时不再显示上一杯的秤重', async () => {
    const { client, update } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:30.000Z', weight: 36, weightFlow: 0 }))
    expect(await screen.findByText('36.0')).toBeTruthy()

    update({
      state: 'preheating', substate: 'preparingForShot', timestamp: '2026-11-14T08:01:00.000Z',
      pressure: null, flow: null, profileFrame: 0,
    })

    expect(await screen.findByText('暂无秤数据')).toBeTruthy()
    expect(screen.queryByText('36.0')).toBeNull()
  })

  it('用真实秤帧绘制平滑出杯流速，断连时保留历史但不伪造新点', async () => {
    const { client } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:03.000Z', weight: 4, weightFlow: 1 }))
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:05.000Z', weight: 12, weightFlow: 3 }))
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:07.000Z', weight: 20, weightFlow: 2 }))

    const chart = screen.getByRole('img', { name: '实时萃取曲线' })
    const expectedPath = 'M224 302 C346.67 283.33 469.33 246 592 246 C714.67 246 837.33 264.67 960 274'
    expect(chart.querySelector('.live-output-path')?.getAttribute('d')).toBe(expectedPath)
    expect(document.querySelector('.legend-output')?.textContent).toBe('出杯流速')
    act(() => client.emitScaleStatus({ connected: false }))
    expect(chart.querySelector('.live-output-path')?.getAttribute('d')).toBe(expectedPath)
  })

  it('本杯缺主机时间戳时，秤曲线使用同一本地单调时钟而不混算墙钟', async () => {
    let now = 1000
    const monotonic = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const client = fakeClient()
    const { update } = await renderReadyPage(client, {
      ...pouring,
      profileFrame: 0,
      timestamp: undefined,
    })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:03.000Z', weight: 4, weightFlow: 1 }))
    let output = document.querySelector('.live-output-path')?.getAttribute('d') ?? ''
    expect(output).toMatch(/^M40 /)
    expect(output).not.toContain('NaN')

    now = 2000
    update({ ...pouring, profileFrame: 0, timestamp: undefined })
    now = 2500
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:05.000Z', weight: 12, weightFlow: 3 }))
    output = document.querySelector('.live-output-path')?.getAttribute('d') ?? ''
    expect(output).toMatch(/L960 [0-9.]+$/)
    expect(output).not.toContain('NaN')
    monotonic.mockRestore()
  })

  it('停止后冻结遥测、液重和出杯流速曲线，后续滴液与完成帧不再推动结果', async () => {
    const { client, update } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:03.000Z', weight: 4, weightFlow: 1 }))
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:05.000Z', weight: 12, weightFlow: 3 }))
    const chart = screen.getByRole('img', { name: '实时萃取曲线' })
    const stoppedOutputPath = chart.querySelector('.live-output-path')?.getAttribute('d')
    expect(stoppedOutputPath).not.toBe('')

    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:07.000Z',
      pressure: 0,
      flow: 0,
    })
    update({
      ...pouring,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:08.000Z',
      pressure: 5,
      flow: 6,
    })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:09.000Z', weight: 30, weightFlow: 9 }))

    const metrics = document.querySelectorAll('.extraction-summary-metrics > div')
    expect(metrics[1].textContent).toBe('压力0.0bar')
    expect(metrics[2].textContent).toBe('流速0.0ml/s')
    expect(metrics[4].textContent).toContain('12.0')
    expect(metrics[4].textContent).not.toContain('30.0')
    expect(chart.querySelector('.live-output-path')?.getAttribute('d')).toBe(stoppedOutputPath)
  })

  it('结束后可点击或用键盘选择任意历史时刻，读取当时真实遥测与液重', async () => {
    const { client, update } = await renderPage(fakeClient(), { ...pouring, profileFrame: 0 })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:04.000Z',
      pressure: 8,
      flow: 3,
      mixTemperature: 94,
    })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:03.000Z', weight: 12, weightFlow: 2 }))
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:05.000Z', weight: 20, weightFlow: 1 }))
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      state: 'stopping',
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({ ...pouring, profileFrame: 0, substate: 'pouringDone', timestamp: '2026-11-14T08:00:07.000Z' })

    const chart = screen.getByRole('slider', { name: '查看历史萃取曲线' })
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue({
      left: 0, width: 1000, right: 1000, top: 0, bottom: 360, height: 360, x: 0, y: 0, toJSON: () => ({}),
    })
    fireEvent.click(chart, { clientX: 500 })

    let readout = screen.getByRole('region', { name: '历史时刻数据' })
    expect(readout.textContent).toContain('00:02')
    expect(readout.textContent).toContain('压力8.0 bar')
    expect(readout.textContent).toContain('流速3.0 ml/s')
    expect(readout.textContent).toContain('水温94.0°C')
    expect(readout.textContent).toContain('出杯液重12.0 g')
    expect(readout.textContent).not.toContain('20.0 g')
    expect(chart.querySelector('.history-time-cursor')?.getAttribute('x1')).toBe('500')

    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    readout = screen.getByRole('region', { name: '历史时刻数据' })
    expect(readout.textContent).toContain('00:03')
    expect(readout.textContent).toContain('出杯液重20.0 g')

    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(screen.getByRole('region', { name: '历史时刻数据' }).textContent).toContain('出杯液重12.0 g')
    fireEvent.keyDown(chart, { key: 'Home' })
    readout = screen.getByRole('region', { name: '历史时刻数据' })
    expect(readout.textContent).toContain('00:00')
    expect(readout.textContent).toContain('压力9.1 bar')
    expect(readout.textContent).toContain('出杯液重--')
    fireEvent.keyDown(chart, { key: 'End' })
    readout = screen.getByRole('region', { name: '历史时刻数据' })
    expect(readout.textContent).toContain('00:04')
    expect(readout.textContent).toContain('压力8.0 bar')
    expect(readout.textContent).toContain('出杯液重20.0 g')
  })

  it('历史曲线支持按下后连续拖动，竖线柔和且带抓手，松开后停止选取', async () => {
    const { client, update } = await renderPage(fakeClient(), { ...pouring, profileFrame: 0 })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:04.000Z',
      pressure: 8,
      flow: 3,
      mixTemperature: 94,
    })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:03.000Z', weight: 12, weightFlow: 2 }))
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      state: 'stopping',
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    update({ ...pouring, profileFrame: 0, substate: 'pouringDone', timestamp: '2026-11-14T08:00:07.000Z' })

    const chart = screen.getByRole('slider', { name: '查看历史萃取曲线' })
    vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue({
      left: 0, width: 1000, right: 1000, top: 0, bottom: 360, height: 360, x: 0, y: 0, toJSON: () => ({}),
    })
    fireEvent.pointerDown(chart, { clientX: 40, pointerId: 7, button: 0 })
    expect(screen.getByRole('region', { name: '历史时刻数据' }).textContent).toContain('00:00')
    fireEvent.pointerMove(chart, { clientX: 500, pointerId: 7 })
    expect(screen.getByRole('region', { name: '历史时刻数据' }).textContent).toContain('00:02')
    fireEvent.pointerMove(chart, { clientX: 730, pointerId: 7 })
    expect(screen.getByRole('region', { name: '历史时刻数据' }).textContent).toContain('00:03')

    const cursor = chart.querySelector('.history-time-cursor')
    expect(cursor?.getAttribute('x1')).toBe('730')
    expect(cursor?.getAttribute('stroke-width')).toBe('1')
    expect(cursor?.getAttribute('stroke-opacity')).toBe('.35')
    expect(chart.querySelector('.history-time-handle')?.getAttribute('cx')).toBe('730')
    fireEvent.pointerUp(chart, { clientX: 730, pointerId: 7 })
    fireEvent.pointerMove(chart, { clientX: 960, pointerId: 7 })
    expect(screen.getByRole('region', { name: '历史时刻数据' }).textContent).toContain('00:03')
  })

  it('秤断开后清除旧液重，收到新测量帧后恢复显示', async () => {
    const { client } = await renderPage()
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:03.000Z', weight: 36, weightFlow: 0 }))
    expect(await screen.findByText('36.0')).toBeTruthy()

    act(() => client.emitScaleStatus({ connected: false }))
    expect(await screen.findByText('秤已断开')).toBeTruthy()
    expect(screen.queryByText('36.0')).toBeNull()

    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:05.000Z', weight: 12.3, weightFlow: 1.1 }))
    expect(await screen.findByText('12.3')).toBeTruthy()
    expect(screen.queryByText('秤已断开')).toBeNull()
  })

  it('实测值超过默认刻度时，目标曲线与实测曲线仍使用同一刻度', async () => {
    await renderReadyPage(fakeClient(), { ...pouring, pressure: 16 })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const chart = await screen.findByRole('img', { name: '实时萃取曲线' })
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).toBe('M40 50')
    expect(chart.querySelector('.target-pressure-path')?.getAttribute('d')).toBe('M9240 330 L27640 172.5')
  })

  it('缺水与机器错误显示新手恢复提示，并允许手动返回', async () => {
    const { onReturn, update } = await renderPage(fakeClient(), {
      ...pouring,
      state: 'needsWater',
      substate: 'needsWater',
      pressure: null,
      flow: null,
    })

    expect(await screen.findByRole('heading', { name: '水箱需要加水' })).toBeTruthy()
    expect(screen.getByText('取出水箱，加到水位线后放回去，再按一次萃取按钮。')).toBeTruthy()
    expect(document.querySelector('.exception-symbol svg')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(onReturn).toHaveBeenCalledTimes(1)

    update({ ...pouring, state: 'error', substate: 'error', pressure: null, flow: null })
    expect(await screen.findByRole('heading', { name: '咖啡机需要检查一下' })).toBeTruthy()
    expect(screen.getByText('机器暂时没有准备好。请检查冲煮头和水箱是否安装妥当。')).toBeTruthy()
    expect(document.querySelector('.exception-symbol circle')?.getAttribute('stroke-width')).toBe('1.8')
    expect(document.querySelector('.exception-symbol path')?.getAttribute('d')).toBe('M12 7v6m0 3v.1')
  })

  it('pouringDone 将底部返回改为本杯阶段报告，并在标题左侧保留手动返回', async () => {
    const { client, update, onReturn } = await renderPage(fakeClient(), {
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:00.000Z',
      pressure: 4,
      flow: 2,
      mixTemperature: 90,
      groupTemperature: 100,
    })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({
      ...pouring,
      profileFrame: 0,
      timestamp: '2026-11-14T08:00:04.000Z',
      pressure: 6,
      flow: 3,
      mixTemperature: 92,
      groupTemperature: 102,
    })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:04.000Z', weight: 10, weightFlow: 1 }))
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:06.000Z',
      profileFrame: 1,
      decision: {
        kind: 'advance',
        reason: 'profileAdvance',
        details: null,
        data: { fromFrame: 0, toFrame: 1 },
      },
    })))
    update({
      ...pouring,
      profileFrame: 1,
      timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 9,
      flow: 2.5,
      mixTemperature: 94,
      groupTemperature: 104,
    })
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:06.000Z', weight: 20, weightFlow: 1 }))
    act(() => client.emitShotState(shotEvent({
      event: 'decision',
      timestamp: '2026-11-14T08:00:10.000Z',
      state: 'stopping',
      profileFrame: 1,
      decision: { kind: 'stop', reason: 'targetWeight', details: null, data: { targetYield: 36 } },
    })))
    act(() => client.emitScale({ timestamp: '2026-11-14T08:00:10.000Z', weight: 36, weightFlow: 0 }))
    update({
      ...pouring,
      profileFrame: 1,
      substate: 'pouringDone',
      timestamp: '2026-11-14T08:00:10.000Z',
      pressure: 0,
      flow: 0,
      mixTemperature: 94,
      groupTemperature: 104,
    })

    const complete = document.querySelector('.extraction-complete') as HTMLElement
    expect(within(complete).queryByRole('button', { name: '返回主页' })).toBeNull()
    expect(document.querySelector('.extraction-complete .extraction-return')).toBeNull()
    expect(document.querySelector('.extraction-complete > small')?.textContent).toBe('由你决定何时返回')
    expect(document.querySelector('.live-state')?.getAttribute('aria-label')).toBe('已完成')
    expect(document.querySelector('.completion-title svg circle')?.getAttribute('stroke-width')).toBe('1.8')
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    expect(document.querySelector('.extraction-title-header .connection-label.connected:last-child')?.textContent).toBe('DE1 已连接')

    const trigger = within(complete).getByRole('button', { name: '查看阶段报告' })
    expect(trigger.classList.contains('history-report-trigger')).toBe(true)
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: '阶段报告' })
    expect(dialog.textContent).not.toContain('Two stage')
    expect(dialog.querySelector('.stage-report-header > span')?.textContent).toBe('开始与结束为真实样本；括号内为目标值。')
    const stages = [...dialog.querySelectorAll('.stage-report-stage')]
    expect(stages).toHaveLength(2)
    expect(stages.map((stage) => [...stage.querySelectorAll('tr')].map((row) => row.textContent))).toEqual([
      [
        '数据开始平均结束',
        '时间 (秒)0-4',
        '水温 (°C)90(93)91(93)92(93)',
        '压力 (bar)4.00(9.00)5.00(9.00)6.00(9.00)',
        '流速 (ml/s)2.00(2.50)2.50(2.50)3.00(2.50)',
        '液重 (g)-10.010.0',
      ],
      [
        '数据开始平均结束',
        '时间 (秒)6-10',
        '水温 (°C)94(93)94(93)94(93)',
        '压力 (bar)9.00(9.00)4.50(9.00)0.00(9.00)',
        '流速 (ml/s)2.50(2.50)1.25(2.50)0.00(2.50)',
        '液重 (g)20.028.036.0',
      ],
    ])
    expect(stages[0].textContent).toContain('机器推进到下一阶段，未上报具体触发条件')
    expect(stages[1].textContent).toContain('达到目标液重，萃取已停止')

    fireEvent.click(within(dialog).getByRole('button', { name: '关闭报告窗口' }))
    expect(screen.queryByRole('dialog', { name: '阶段报告' })).toBeNull()
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(onReturn).toHaveBeenCalledTimes(1)
  })

  it('完成页分享按钮复用历史分享样式，而不是阶段报告样式', async () => {
    const { client, update } = await renderPage()
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, substate: 'pouringDone', pressure: 0, flow: 0 })

    const share = screen.getByRole('button', { name: '分享萃取记录' })
    const report = screen.getByRole('button', { name: '查看阶段报告' })
    expect(share.classList.contains('wizard-action')).toBe(true)
    expect(share.classList.contains('history-share-trigger')).toBe(true)
    expect(share.classList.contains('history-report-trigger')).toBe(false)
    expect(share.classList.contains('extraction-report-trigger')).toBe(false)
    expect(share.querySelector('svg')).not.toBeNull()
    expect(report.classList.contains('history-report-trigger')).toBe(true)
  })

  it('完成页分享读取真实 Shot 后复用分享面板，并在同一杯保留结果', async () => {
    const { client, update } = await renderPage()
    client.getShot.mockResolvedValue(persistedShot())
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, substate: 'pouringDone', timestamp: '2026-11-14T08:00:10.000Z', pressure: 0, flow: 0 })

    const complete = document.querySelector('.extraction-complete') as HTMLElement
    const share = within(complete).getByRole('button', { name: '分享萃取记录' })
    const report = within(complete).getByRole('button', { name: '查看阶段报告' })
    expect(share.compareDocumentPosition(report) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    fireEvent.click(share)

    expect(client.getShot).toHaveBeenCalledWith('shot-1')
    const dialog = await screen.findByRole('dialog', { name: '分享萃取记录' })
    expect(await within(dialog).findByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭分享' }))
    expect(document.activeElement).toBe(share)

    fireEvent.click(share)
    expect(await screen.findByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(client.getShot).toHaveBeenCalledTimes(1)
  })

  it('完成页分享读取失败时不生成文件或二维码，并可重试', async () => {
    const { client, update } = await renderPage()
    client.getShot.mockRejectedValueOnce(new Error('not persisted')).mockResolvedValueOnce(persistedShot())
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, substate: 'pouringDone', pressure: 0, flow: 0 })
    fireEvent.click(screen.getByRole('button', { name: '分享萃取记录' }))

    const dialog = await screen.findByRole('dialog', { name: '分享萃取记录' })
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '读取分享失败，请检查网络后重试。')
    expect(within(dialog).queryByRole('button', { name: /保存分享文件到本地/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /手机扫码下载/ })).toBeNull()
    expect(client.setStore).not.toHaveBeenCalled()

    const retry = within(dialog).getByRole('button', { name: '重试' })
    retry.focus()
    fireEvent.click(retry)
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '关闭分享' }))
    expect(await within(dialog).findByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(client.getShot).toHaveBeenCalledTimes(2)
  })

  it('完成页缺少 shotId 时明确提示且保持重试入口，不请求或伪造 Shot', async () => {
    const { client, update } = await renderPage()
    update({ ...pouring, substate: 'pouringDone', pressure: 0, flow: 0 })
    fireEvent.click(screen.getByRole('button', { name: '分享萃取记录' }))

    const dialog = await screen.findByRole('dialog', { name: '分享萃取记录' })
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '本杯尚未生成可分享的萃取记录，请稍后重试。')
    expect(within(dialog).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(client.getShot).not.toHaveBeenCalled()
    expect(client.setStore).not.toHaveBeenCalled()
  })

  it('新一杯使完成页旧分享请求失效，晚到响应不得开放旧 Shot 分享', async () => {
    const oldShot = deferred<ReturnType<typeof persistedShot>>()
    const newShot = deferred<ReturnType<typeof persistedShot>>()
    const { client, update } = await renderPage()
    client.getShot.mockImplementation((id: string) => id === 'shot-1' ? oldShot.promise : newShot.promise)
    act(() => client.emitShotState(shotEvent()))
    update({ ...pouring, substate: 'pouringDone', pressure: 0, flow: 0 })
    fireEvent.click(screen.getByRole('button', { name: '分享萃取记录' }))
    expect(await screen.findByText('正在读取分享…')).toBeTruthy()

    update({ ...pouring, substate: 'preparingForShot', timestamp: '2026-11-14T08:01:00.000Z' })
    act(() => client.emitShotState(shotEvent({ shotId: 'shot-2', timestamp: '2026-11-14T08:01:00.000Z' })))
    update({ ...pouring, substate: 'pouringDone', timestamp: '2026-11-14T08:01:10.000Z', pressure: 0, flow: 0 })
    fireEvent.click(screen.getByRole('button', { name: '分享萃取记录' }))
    const newDialog = await screen.findByRole('dialog', { name: '分享萃取记录' })
    expect(client.getShot).toHaveBeenNthCalledWith(2, 'shot-2')

    await act(async () => {
      oldShot.resolve(persistedShot('shot-1'))
      await oldShot.promise
    })
    expect(within(newDialog).getByText('正在读取分享…')).toBeTruthy()
    expect(within(newDialog).queryByRole('button', { name: /保存分享文件到本地/ })).toBeNull()

    await act(async () => {
      newShot.resolve(persistedShot('shot-2'))
      await newShot.promise
    })
    expect(await within(newDialog).findByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
  })
})
