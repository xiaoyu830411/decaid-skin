import { describe, it, expect, afterEach, vi } from 'vitest'
import { act, render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { Home } from './Home'
import { initI18n } from '../i18n'
import { DeviceOperationError } from '../decaid/client'
import type { DeviceConnectResult, DeviceInfo, DeviceManagementSnapshot, MachineStateSnapshot, ProfileRecord } from '../decaid/client'
import { DEFAULT_DRINK_STORE } from '../drinks/model'

function profileFixture(id: string, title: string, filename: string, beverageType: ProfileRecord['profile']['beverage_type'] = 'espresso'): ProfileRecord {
  return {
    id,
    visibility: 'visible',
    metadata: { source: 'bundled', filename },
    profile: {
      version: '2',
      title,
      author: 'Decent',
      notes: '',
      beverage_type: beverageType,
      steps: [{
        name: 'Extraction',
        pump: 'flow',
        transition: 'smooth',
        sensor: beverageType === 'pourover' ? 'water' : 'coffee',
        temperature: 93,
        seconds: 30,
        volume: 100,
        weight: 0,
        flow: 1.5,
        pressure: 3,
      }],
      tank_temperature: 0,
      target_weight: 36,
      target_volume: 36,
      target_volume_count_start: 0,
    },
  }
}

const profileFixtures = [
  profileFixture('profile:00000000000000000001', 'Default', 'Default1.json'),
  profileFixture('profile:00000000000000000002', 'Filter3', 'filter3.json', 'pourover'),
  profileFixture('profile:00000000000000000003', 'Tea portafilter/Pressurized tea', 'tea_portafilter_pressurized.json', 'pourover'),
]

function devicesFixture(
  devices: DeviceInfo[],
  error: DeviceManagementSnapshot['error'] = null,
): DeviceManagementSnapshot {
  return { devices, scanning: false, phase: 'ready', pendingAmbiguity: null, error }
}

const machineFixture: DeviceInfo = { name: 'DE1-XYZ', id: 'de1-1', state: 'connected', type: 'machine', available: true }
const scaleFixture: DeviceInfo = { name: 'Decent Scale', id: 'scale-1', state: 'connected', type: 'scale', available: true, connectionRole: 'primary' }

function connectResult(deviceId: string): DeviceConnectResult {
  return { deviceId, operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function fakeClient(snapshot: Promise<MachineStateSnapshot>) {
  return {
    getMachineState: vi.fn(() => snapshot),
    getStore: vi.fn().mockResolvedValue(null),
    setStore: vi.fn().mockResolvedValue(undefined),
    getProfiles: vi.fn().mockResolvedValue(profileFixtures),
    getWorkflowUtilities: vi.fn().mockResolvedValue({
      hotWaterData: { targetTemperature: 75, duration: 30, volume: 50, flow: 10 },
      steamSettings: { targetTemperature: 150, duration: 50, flow: 0.8, stopAtTemperature: 65 },
      rinseData: { targetTemperature: 90, duration: 10, flow: 6 },
    }),
    putWorkflow: vi.fn().mockResolvedValue(undefined),
    subscribeDeviceSnapshots: vi.fn().mockReturnValue(vi.fn()),
    subscribeDeviceManagementSnapshots: vi.fn().mockReturnValue(vi.fn()),
    subscribeMachineWaterLevels: vi.fn().mockReturnValue(vi.fn()),
    getDevices: vi.fn().mockResolvedValue([]),
    connectDevice: vi.fn(async (deviceId: string) => connectResult(deviceId)),
    scanAndConnectDevice: vi.fn(async (deviceId: string) => connectResult(deviceId)),
  }
}

async function renderHome(
  client: ReturnType<typeof fakeClient>,
  props: Partial<Parameters<typeof Home>[0]> = {},
  language: 'zh' | 'zh-Hant' | 'en' = 'zh',
) {
  const i18n = await initI18n(language)
  return render(
    <I18nextProvider i18n={i18n}>
      <Home client={client} onNavigate={() => {}} {...props} />
    </I18nextProvider>,
  )
}

describe('Home 封面流', () => {
  it.each([
    ['zh', '“万金油”曲线'],
    ['en', 'I got your back'],
  ] as const)('主页官方曲线在 %s 界面复用译名', async (language, expectedTitle) => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const official: ProfileRecord = {
      ...profileFixture('profile:00000000000000000001', 'I got your back', 'I_got_your_back.json'),
      isDefault: true,
    }
    client.getProfiles.mockResolvedValue([official, ...profileFixtures.slice(1)])
    client.getStore.mockImplementation((_namespace, key) => Promise.resolve(key === 'drinks' ? {
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{ ...DEFAULT_DRINK_STORE.coverFlow[0], profileId: official.id }, ...DEFAULT_DRINK_STORE.coverFlow.slice(1)],
    } : null))
    await renderHome(client, {}, language)

    expect(await screen.findByText(expectedTitle)).toBeTruthy()
  })

  it('停稳防抖后才同步真实 Profile 与饮品身份，成功后提示按实体萃取按钮', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByText('与咖啡机同步中，请稍等')).toBeTruthy()
    expect(client.putWorkflow).not.toHaveBeenCalled()

    await act(async () => {
      vi.advanceTimersByTime(349)
      await Promise.resolve()
    })
    expect(client.putWorkflow).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(1)
      await Promise.resolve()
    })

    expect(client.putWorkflow).toHaveBeenCalledWith({
      name: '浓缩',
      profile: profileFixtures[0].profile,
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
            profileId: 'profile:00000000000000000001',
          },
        },
      },
    })
    expect(screen.getByText('咖啡机已同步')).toBeTruthy()
    expect(screen.getByText('准备好了，就按冲煮头的「萃取」按钮')).toBeTruthy()
    expect(screen.queryByText('EasyMode')).toBeNull()
    expect(screen.getByRole('img', { name: '冲煮头：按下方萃取按钮' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '开始萃取' })).toBeNull()
  })

  it('主页粉量与液重草稿通过既有防抖同步到 Workflow 真实字段', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    client.putWorkflow.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '调整粉量' }))
    fireEvent.change(screen.getByRole('slider', { name: '粉量' }), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '返回配方' }))
    fireEvent.click(screen.getByRole('button', { name: '调整液量' }))
    fireEvent.change(screen.getByRole('slider', { name: '液量' }), { target: { value: '40' } })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })

    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    expect(client.putWorkflow).toHaveBeenCalledWith({
      name: '浓缩',
      profile: profileFixtures[0].profile,
      context: {
        targetDoseWeight: 20,
        targetYield: 40,
        targetWaterVolume: 36,
        finalBeverageType: 'espresso',
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'drink',
            drinkId: 'espresso',
            drinkName: '浓缩',
            profileId: 'profile:00000000000000000001',
          },
        },
      },
    })
  })

  it('饮品目标与实时水温相差超过 2°C 时显示灰色及加热降温提示，边界与断流不报警', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('zh')
    const view = render(<I18nextProvider i18n={i18n}><Home
      client={client}
      onNavigate={() => {}}
      machineSnapshot={{ state: 'idle', substate: 'idle', mixTemperature: 90 }}
      machineConnection={{ phase: 'connected', attempt: 0 }}
    /></I18nextProvider>)
    await screen.findByText('咖啡机已同步')

    const target = () => screen.getByRole('button', { name: '调整水温' })
    expect(target().textContent).toContain('93°C')
    expect(target().classList.contains('temperature-adjusting')).toBe(true)
    expect(within(target()).getByText('正在加热')).toBeTruthy()
    expect(screen.getByText('准备好了，就按冲煮头的「萃取」按钮')).toBeTruthy()

    view.rerender(<I18nextProvider i18n={i18n}><Home
      client={client}
      onNavigate={() => {}}
      machineSnapshot={{ state: 'idle', substate: 'idle', mixTemperature: 96 }}
      machineConnection={{ phase: 'connected', attempt: 0 }}
    /></I18nextProvider>)
    expect(target().classList.contains('temperature-adjusting')).toBe(true)
    expect(within(target()).getByText('正在降温')).toBeTruthy()
    expect(screen.queryByText('正在加热')).toBeNull()

    view.rerender(<I18nextProvider i18n={i18n}><Home
      client={client}
      onNavigate={() => {}}
      machineSnapshot={{ state: 'idle', substate: 'idle', mixTemperature: 91 }}
      machineConnection={{ phase: 'connected', attempt: 0 }}
    /></I18nextProvider>)
    expect(target().classList.contains('temperature-adjusting')).toBe(false)
    expect(screen.getByText('准备好了，就按冲煮头的「萃取」按钮')).toBeTruthy()
    expect(screen.queryByText('正在加热')).toBeNull()
    expect(screen.queryByText('正在降温')).toBeNull()

    view.rerender(<I18nextProvider i18n={i18n}><Home
      client={client}
      onNavigate={() => {}}
      machineSnapshot={{ state: 'idle', substate: 'idle', mixTemperature: 90 }}
      machineConnection={{ phase: 'reconnecting', attempt: 1 }}
    /></I18nextProvider>)
    expect(target().classList.contains('temperature-adjusting')).toBe(false)
    expect(screen.queryByText('正在加热')).toBeNull()
    expect(screen.getByText('准备好了，就按冲煮头的「萃取」按钮')).toBeTruthy()
  })

  it('主页温度修改后复制完整 Profile 并覆盖所有阶段，原曲线与 KV 不被修改', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const original = profileFixtures[0]
    const multiStep: ProfileRecord = {
      ...original,
      profile: {
        ...original.profile,
        steps: [
          { ...original.profile.steps[0], name: 'Prefill', temperature: 90 },
          { ...original.profile.steps[0], name: 'Extraction', temperature: 94 },
        ],
      },
    }
    client.getProfiles.mockResolvedValue([multiStep])
    await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    expect(client.putWorkflow.mock.calls[0][0].profile).toBe(multiStep.profile)
    client.putWorkflow.mockClear()
    client.setStore.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '调整水温' }))
    const slider = screen.getByRole('slider', { name: '水温' })
    expect(slider).toHaveProperty('min', '0')
    expect(slider).toHaveProperty('max', '105')
    expect(slider).toHaveProperty('step', '0.5')
    fireEvent.change(slider, { target: { value: '96' } })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })

    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    const patch = client.putWorkflow.mock.calls[0][0]
    expect(patch.profile).not.toBe(multiStep.profile)
    expect(patch.profile.steps.map((step: { temperature: number }) => step.temperature)).toEqual([96, 96])
    expect(patch.profile).toMatchObject({ title: 'Default', target_volume: 36 })
    expect(multiStep.profile.steps.map((step) => step.temperature)).toEqual([90, 94])
    expect(client.setStore).not.toHaveBeenCalled()
  })

  it('切换饮品立即收起编辑器并丢弃旧草稿，切回后恢复且同步默认值', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    client.putWorkflow.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '调整粉量' }))
    fireEvent.change(screen.getByRole('slider', { name: '粉量' }), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))

    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('button', { name: '调整粉量' }).textContent).toContain('22g')
    expect(screen.getByRole('button', { name: '调整液量' }).textContent).toContain('280g')
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    expect(client.putWorkflow.mock.calls[0][0]).toMatchObject({
      context: {
        targetDoseWeight: 22,
        targetYield: 280,
        extras: { 'easy-mode': { drinkId: 'filter' } },
      },
    })
    client.putWorkflow.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '上一款饮品' }))
    expect(screen.getByRole('button', { name: '调整粉量' }).textContent).toContain('18g')
    expect(screen.getByRole('button', { name: '调整液量' }).textContent).toContain('36g')
    expect(screen.getByRole('button', { name: '调整水温' }).textContent).toContain('93°C')
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    expect(client.putWorkflow.mock.calls[0][0]).toMatchObject({
      context: {
        targetDoseWeight: 18,
        targetYield: 36,
        extras: { 'easy-mode': { drinkId: 'espresso' } },
      },
    })
    expect(client.putWorkflow.mock.calls[0][0].profile).toBe(profileFixtures[0].profile)
  })

  it('饮品异常引用工具曲线时阻止同步，不回退为 Espresso', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const cleaning = profileFixture('profile:00000000000000000001', 'Cleaning flush', 'best_practice.json', 'cleaning')
    client.getProfiles.mockResolvedValue([cleaning])
    await renderHome(client)

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(client.putWorkflow).not.toHaveBeenCalled()
    expect(screen.getByText('机器可能还没收到这个配方')).toBeTruthy()
  })

  it('KV 缺失时初始化默认浓缩、手冲、泡茶，并展示当前饮品配方', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '手冲', level: 2 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '泡茶', level: 2 })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '美式' })).toBeNull()
    expect(screen.getByRole('region', { name: '当前饮品配方' }).textContent).toContain('18')
    expect(screen.getByRole('region', { name: '当前饮品配方' }).textContent).toContain('36')
    expect(screen.getByRole('region', { name: '当前饮品配方' }).textContent).toContain('93°C')
    expect(screen.getByRole('region', { name: '当前饮品配方' }).textContent).not.toContain('92–94')
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', DEFAULT_DRINK_STORE)
  })

  it('已有饮品库保持原样，不回灌泡茶或复活已删除的默认美式', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const existingStore = {
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{
        ...DEFAULT_DRINK_STORE.coverFlow[0],
        id: 'my-drink',
        profileId: profileFixtures[0].id,
        translations: { zh: { name: '我的饮品', description: '已有个人配方。', tags: ['保留'] } },
      }],
    }
    client.getStore.mockImplementation((_namespace, key) => Promise.resolve(key === 'drinks' ? existingStore : null))
    await renderHome(client)

    expect(await screen.findByRole('heading', { name: '我的饮品', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '泡茶' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '美式' })).toBeNull()
    expect(client.setStore).not.toHaveBeenCalled()
  })

  it('点击粉量打开单项调节，返回后恢复完整配方与触发按钮焦点', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const trigger = await screen.findByRole('button', { name: '调整粉量' })
    trigger.focus()
    fireEvent.click(trigger)

    expect(screen.getByRole('slider', { name: '粉量' })).toHaveProperty('value', '18')
    expect(document.activeElement).toBe(screen.getByRole('slider', { name: '粉量' }))
    expect(screen.queryByText('粉碗')).toBeNull()
    expect(screen.queryByText('萃取曲线')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '返回配方' }))
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByText('粉碗')).toBeTruthy()
    expect(screen.getByText('萃取曲线')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '调整粉量' }))
  })

  it('主页粉量、液量和水温复用配方滑杆样式并保留两侧加减号', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await screen.findByRole('button', { name: '调整粉量' })

    for (const label of ['粉量', '液量', '水温']) {
      fireEvent.click(screen.getByRole('button', { name: `调整${label}` }))
      const slider = screen.getByRole('slider', { name: label })
      expect(slider.closest('.recipe-slider.recipe-slider-only')).not.toBeNull()
      expect(screen.getByRole('button', { name: `减少${label}` })).toBeTruthy()
      expect(screen.getByRole('button', { name: `增加${label}` })).toBeTruthy()
      expect(slider.closest('.home-temporary-slider')?.textContent).not.toBe('')
      fireEvent.click(screen.getByRole('button', { name: '返回配方' }))
    }
  })

  it('主页粉量使用默认值两倍量程，编辑只在当前饮品内保留', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    fireEvent.click(await screen.findByRole('button', { name: '调整粉量' }))
    const slider = screen.getByRole('slider', { name: '粉量' })
    expect(slider).toHaveProperty('min', '0.1')
    expect(slider).toHaveProperty('max', '36')

    fireEvent.click(screen.getByRole('button', { name: '增加粉量' }))
    expect(slider).toHaveProperty('value', '18.1')
    fireEvent.change(slider, { target: { value: '36' } })
    expect(screen.getByRole('button', { name: '增加粉量' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: '返回配方' }))
    expect(screen.getByRole('button', { name: '调整粉量' }).textContent).toContain('36g')
  })

  it('主页液重使用默认值两倍量程，并保留当前草稿', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    fireEvent.click(await screen.findByRole('button', { name: '调整液量' }))
    const slider = screen.getByRole('slider', { name: '液量' })
    expect(slider).toHaveProperty('max', '72')
    fireEvent.change(slider, { target: { value: '72' } })

    expect(screen.getByRole('button', { name: '增加液量' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: '返回配方' }))
    expect(screen.getByRole('button', { name: '调整液量' }).textContent).toContain('72g')
  })

  it('饮品默认液重超过 500g 时两倍量程仍受 1000g 安全上限约束', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getStore.mockResolvedValue({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{ ...DEFAULT_DRINK_STORE.coverFlow[0], yieldGrams: 600 }],
    })
    await renderHome(client)
    fireEvent.click(await screen.findByRole('button', { name: '调整液量' }))

    expect(screen.getByRole('slider', { name: '液量' })).toHaveProperty('max', '1000')
  })

  it('主页单项调节点击外部收起，且不抢占外部操作焦点', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    fireEvent.click(await screen.findByRole('button', { name: '调整液量' }))
    expect(screen.getByRole('slider', { name: '液量' })).toBeTruthy()

    const outside = screen.getByRole('button', { name: '自由创作' })
    outside.focus()
    fireEvent.pointerDown(outside)

    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('button', { name: '调整液量' })).toBeTruthy()
    expect(document.activeElement).toBe(outside)
  })

  it('只有真实主秤连接才解除液量灰色状态，辅助秤不算且不再显示文字提示', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    expect(screen.queryByText('电子秤未连接，液重仅供参考')).toBeNull()

    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([
      machineFixture,
      { ...scaleFixture, connectionRole: 'auxiliary' },
    ])))

    expect(screen.queryByText('电子秤未连接，液重仅供参考')).toBeNull()
    expect(screen.getByText('液量').parentElement?.classList.contains('scale-disconnected')).toBe(true)

    act(() => onDevices(devicesFixture([machineFixture, scaleFixture])))
    expect(screen.queryByText('电子秤未连接，液重仅供参考')).toBeNull()
    expect(screen.getByText('液量').parentElement?.classList.contains('scale-disconnected')).toBe(false)
  })

  it('非标准粉碗在配方指标中使用警示状态', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getStore.mockResolvedValue({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{ ...DEFAULT_DRINK_STORE.coverFlow[0], basket: 'filter3' }],
    })
    await renderHome(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    expect(screen.getByText('粉碗').parentElement?.classList.contains('nonstandard-basket')).toBe(true)
    expect(screen.getByText('filter3')).toBeTruthy()
  })

  it('主页按当前界面语言显示名称、介绍和标签，缺失时回退到默认语言', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const store = {
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{
        ...DEFAULT_DRINK_STORE.coverFlow[0],
        translations: {
          zh: { name: '浓缩', description: '默认中文介绍', tags: ['默认中文标签'] },
          en: { name: 'Espresso', description: 'English introduction', tags: ['English tag'] },
        },
        defaultLanguage: 'zh' as const,
      }],
    }
    client.getStore.mockImplementation((_namespace, key) => Promise.resolve(key === 'drinks' ? store : null))
    const i18n = await initI18n('en')
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={() => {}} /></I18nextProvider>)

    expect(await screen.findByText('English introduction')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Espresso', level: 1 })).toBeTruthy()
    expect(screen.getByText('Eng...')).toBeTruthy()
    expect(screen.getByText('Eng...').getAttribute('title')).toBe('English tag')
    await act(async () => { await i18n.changeLanguage('zh-Hant') })
    expect(await screen.findByText('默认中文介绍')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByText('默认中...')).toBeTruthy()
    expect(screen.getByText('默认中...').getAttribute('title')).toBe('默认中文标签')
    expect(screen.queryByText('English introduction')).toBeNull()
  })

  it('默认三款饮品显示三语名称、介绍和标签，不显示旧英文类别，并同步当前语言名称', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('en')
    await act(async () => { await i18n.changeLanguage('en') })
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={() => {}} /></I18nextProvider>)

    expect(await screen.findByRole('heading', { name: 'Espresso', level: 1 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Pour-over', level: 2 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Tea', level: 2 })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Allongé' })).toBeNull()
    expect(screen.getByText('A small, rich cup with layered flavours.')).toBeTruthy()
    expect(screen.getByText('Cla...')).toBeTruthy()
    expect(screen.getByText('Cla...').getAttribute('title')).toBe('Classic')
    expect(screen.queryByText('ESPRESSO')).toBeNull()
    expect(screen.queryByText('ALLONGÉ')).toBeNull()
    expect(screen.queryByText('FILTER')).toBeNull()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Espresso' })))

    await act(async () => { await i18n.changeLanguage('zh-Hant') })
    expect(await screen.findByRole('heading', { name: '濃縮', level: 1 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '手沖', level: 2 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '泡茶', level: 2 })).toBeTruthy()
    expect(screen.getByText('短短一杯，濃郁而有層次。')).toBeTruthy()
    expect(screen.getByText('經典')).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenLastCalledWith(expect.objectContaining({ name: '濃縮' })))
  })

  it('英文顶栏和底部导航使用确认的短文案', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('en')
    await act(async () => { await i18n.changeLanguage('en') })
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={vi.fn()} /></I18nextProvider>)

    const summary = await screen.findByRole('group', { name: 'Live machine readings' })
    expect(within(summary).getByText('Temp').parentElement?.classList.contains('machine-current-temperature')).toBe(true)
    expect(within(summary).queryByText('Current water temp')).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Drink actions' })).getByRole('button', { name: 'Group Head & Water Level' })).toBeTruthy()
    expect(within(screen.getByRole('navigation', { name: 'Drink actions' })).getByRole('button', { name: 'Settings' })).toBeTruthy()
    expect(within(screen.getByRole('navigation', { name: 'More actions' })).getByRole('button', { name: 'Histories' })).toBeTruthy()
  })

  it.each([
    { narrow: false, slots: 3, expected: ['Alp...', 'Bra...', '+3'] },
    { narrow: true, slots: 2, expected: ['Alp...', '+4'] },
  ])('饮品标签在 $slots 个槽位内显示前三个字符与剩余数量', async ({ narrow, slots, expected }) => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((media: string) => ({
      matches: narrow,
      media,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })))
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getStore.mockResolvedValue({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{
        ...DEFAULT_DRINK_STORE.coverFlow[0],
        translations: {
          en: { name: 'Tagged drink', description: 'Tag layout', tags: ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'] },
        },
        defaultLanguage: 'en' as const,
      }],
    })
    const i18n = await initI18n('en')
    const { container } = render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={vi.fn()} /></I18nextProvider>)

    expect(await screen.findByRole('heading', { name: 'Tagged drink', level: 1 })).toBeTruthy()
    const tags = container.querySelector('.drink-card.active .drink-tags') as HTMLElement
    expect(tags.classList.contains(`slots-${slots}`)).toBe(true)
    expect([...tags.children].map((child) => child.textContent)).toEqual(expected)
    expect(tags.children[0]?.getAttribute('title')).toBe('Alpha')
  })

  it('当前饮品紧凑预览仅画计划压力与流量：通道色、10 6 长虚线、.32 透明度且无坐标轴', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const firstStep = profileFixtures[0].profile.steps[0]
    client.getProfiles.mockResolvedValue([{
      ...profileFixtures[0],
      profile: {
        ...profileFixtures[0].profile,
        steps: [
          { ...firstStep, name: 'Flow', pump: 'flow', transition: 'fast', seconds: 10, flow: 4, pressure: undefined },
          { ...firstStep, name: 'Pressure', pump: 'pressure', transition: 'fast', seconds: 20, pressure: 9, flow: undefined },
        ],
      },
    }])
    await renderHome(client)

    const curve = await screen.findByRole('img', { name: 'Default 曲线预览：2 个阶段，设定 30 秒' })
    expect(curve.querySelectorAll('path')).toHaveLength(2)
    const pressure = curve.querySelector('.pressure-path') as SVGPathElement
    const flow = curve.querySelector('.flow-path') as SVGPathElement
    expect(pressure.getAttribute('stroke')).toBe('var(--chart-pressure)')
    expect(pressure.getAttribute('stroke-dasharray')).toBe('10 6')
    expect(Number(pressure.getAttribute('stroke-opacity'))).toBe(0.32)
    expect(flow.getAttribute('stroke')).toBe('var(--chart-flow)')
    expect(flow.getAttribute('stroke-dasharray')).toBe('10 6')
    expect(Number(flow.getAttribute('stroke-opacity'))).toBe(0.32)
  })

  it('配方区展示真实曲线名称，并按 steps 的阶段时长与压力绘制预览', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const firstStep = profileFixtures[0].profile.steps[0]
    const twoStepProfile: ProfileRecord = {
      ...profileFixtures[0],
      profile: {
        ...profileFixtures[0].profile,
        title: 'Two stage',
        steps: [
          { ...firstStep, name: 'Bloom', pump: 'pressure', seconds: 10, pressure: 9 },
          { ...firstStep, name: 'Decline', pump: 'pressure', seconds: 20, pressure: 3 },
        ],
      },
    }
    client.getProfiles.mockResolvedValue([twoStepProfile, ...profileFixtures.slice(1)])
    await renderHome(client)

    expect(await screen.findByText('Two stage')).toBeTruthy()
    const curve = screen.getByRole('img', { name: 'Two stage 曲线预览：2 个阶段，设定 30 秒' })
    expect(curve.querySelector('.pressure-path')?.getAttribute('d')).toBe('M0 244 L240 79 L240 79 L720 189')
    expect(curve.querySelector('.flow-path')?.getAttribute('d')).toBe('')
    expect(screen.getByText('2 个阶段 · 设定 30 秒')).toBeTruthy()
  })

  it('真实 steps 交替省略 pressure 或 flow 时仍绘制各自已知阶段', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const firstStep = profileFixtures[0].profile.steps[0]
    const mixedProfile: ProfileRecord = {
      ...profileFixtures[0],
      profile: {
        ...profileFixtures[0].profile,
        title: 'Mixed pumps',
        steps: [
          { ...firstStep, pump: 'flow', seconds: 10, pressure: undefined, flow: 4 },
          { ...firstStep, pump: 'pressure', seconds: 20, pressure: 9, flow: undefined },
        ],
      },
    }
    client.getProfiles.mockResolvedValue([mixedProfile, ...profileFixtures.slice(1)])
    await renderHome(client)

    const curve = await screen.findByRole('img', { name: 'Mixed pumps 曲线预览：2 个阶段，设定 30 秒' })
    expect(curve.querySelector('.pressure-path')?.getAttribute('d')).toBe('M240 244 L720 79')
    expect(curve.querySelector('.flow-path')?.getAttribute('d')).toBe('M0 244 L240 68 L240 68 L720 244')
  })

  it('真实目标值超出默认刻度时扩展预览范围，不裁剪曲线', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const firstStep = profileFixtures[0].profile.steps[0]
    const highTargetProfile: ProfileRecord = {
      ...profileFixtures[0],
      profile: {
        ...profileFixtures[0].profile,
        title: 'High targets',
        steps: [
          { ...firstStep, pump: 'flow', transition: 'fast', seconds: 10, pressure: undefined, flow: 8 },
          { ...firstStep, pump: 'pressure', transition: 'fast', seconds: 20, pressure: 12, flow: undefined },
        ],
      },
    }
    client.getProfiles.mockResolvedValue([highTargetProfile, ...profileFixtures.slice(1)])
    await renderHome(client)

    const curve = await screen.findByRole('img', { name: 'High targets 曲线预览：2 个阶段，设定 30 秒' })
    expect(curve.querySelector('.pressure-path')?.getAttribute('d')).toBe('M240 244 L240 24 L720 24')
    expect(curve.querySelector('.flow-path')?.getAttribute('d')).toBe('M0 24 L240 24 L240 244 L720 244')
  })

  it('左右箭头切换当前饮品、单行配方与主题色', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const { container } = await renderHome(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const next = screen.getByRole('button', { name: '下一款饮品' })
    expect((screen.getByRole('button', { name: '上一款饮品' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(next)

    expect(await screen.findByRole('heading', { name: '手冲', level: 1 })).toBeTruthy()
    expect(screen.getByRole('region', { name: '当前饮品配方' }).textContent).toContain('280')
    expect((container.querySelector('.home') as HTMLElement).style.getPropertyValue('--page-bg')).toBe('#edd9d2')
    fireEvent.click(next)
    expect(await screen.findByRole('heading', { name: '泡茶', level: 1 })).toBeTruthy()
    expect((next as HTMLButtonElement).disabled).toBe(true)
  })

  it('上一笔写入在飞时连续滑动，串行写入且只保留最后停稳的饮品', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    let finishFirst: (() => void) | undefined
    client.putWorkflow.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishFirst = () => resolve()
    }))
    await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)

    await act(async () => {
      finishFirst?.()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(client.putWorkflow).toHaveBeenCalledTimes(2)
    expect(client.putWorkflow.mock.calls[1][0]).toMatchObject({
      name: '泡茶',
      context: {
        targetYield: 230,
        finalBeverageType: 'filter',
        extras: {
          'easy-mode': {
            drinkId: 'tea',
            profileId: 'profile:00000000000000000003',
          },
        },
      },
    })
  })

  it('滑动提示位于卡片下方居中，而不是底部菜单', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    const hint = screen.getByText('左右滑动选择饮品')
    expect(hint.closest('.home-navigation')).toBeNull()
    expect(hint.closest('.home-main')).not.toBeNull()
    expect(hint.previousElementSibling?.classList.contains('home-stage')).toBe(true)
    expect(hint.nextElementSibling?.classList.contains('drink-info-panel')).toBe(true)
  })

  it('底部主菜单保留四个入口，长按休眠位于萃取历史右边', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const onNavigate = vi.fn()
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={onNavigate} /></I18nextProvider>)

    const primary = screen.getByRole('navigation', { name: '饮品操作' })
    const secondary = screen.getByRole('navigation', { name: '其他操作' })
    const history = within(secondary).getByRole('button', { name: '萃取历史' })
    const menuButtons = [...within(primary).getAllByRole('button'), history]
    expect(within(primary).getAllByRole('button').map((button) => button.textContent)).toEqual([
      '整理饮品', '自由创作', '冲煮头和水位设置', '系统设置',
    ])
    expect(within(secondary).getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([
      '萃取历史', '长按休眠',
    ])
    for (const button of menuButtons) {
      const icons = button.querySelectorAll(':scope > svg')
      expect(icons).toHaveLength(1)
      expect(icons[0].getAttribute('aria-hidden')).toBe('true')
      expect(icons[0].getAttribute('viewBox')).toBe('0 0 24 24')
      expect(button.children).toHaveLength(2)
      expect(button.firstElementChild?.tagName).toBe('svg')
      expect(button.lastElementChild?.tagName).toBe('SPAN')
    }
    fireEvent.click(history)
    fireEvent.click(within(primary).getByRole('button', { name: '冲煮头和水位设置' }))
    fireEvent.click(within(primary).getByRole('button', { name: '系统设置' }))
    expect(onNavigate.mock.calls.map(([page]) => page)).toEqual(['history', 'machineSettings', 'systemSettings'])
  })

  it('冲煮头和水位设置菜单使用两个同心圆图标', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={vi.fn()} /></I18nextProvider>)

    const icon = screen.getByRole('button', { name: '冲煮头和水位设置' }).querySelector('svg')
    const circles = [...(icon?.querySelectorAll('circle') ?? [])]
    expect(circles).toHaveLength(2)
    expect(circles.map((circle) => [circle.getAttribute('cx'), circle.getAttribute('cy')])).toEqual([['12', '12'], ['12', '12']])
    expect(Number(circles[0].getAttribute('r'))).toBeGreaterThan(Number(circles[1].getAttribute('r')))
    expect(icon?.querySelector('path')).toBeNull()
  })

  it('自由创作菜单使用一条不带上下横线的曲线图标', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={vi.fn()} /></I18nextProvider>)

    const icon = screen.getByRole('button', { name: '自由创作' }).querySelector('svg')
    const paths = icon?.querySelectorAll('path') ?? []
    expect(paths).toHaveLength(1)
    expect(paths[0].getAttribute('d')).toMatch(/[Cc]/)
    expect(paths[0].getAttribute('d')?.match(/[Mm]/g)).toHaveLength(1)
  })

  it('休眠持续按住两秒并依次显示 3、2、1，普通点击或提前释放都不会触发', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const onNavigate = vi.fn()
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={onNavigate} /></I18nextProvider>)
    const sleep = screen.getByRole('button', { name: '长按休眠' })
    expect(sleep.getAttribute('title')).toContain('2 秒')

    fireEvent.click(sleep)
    expect(onNavigate).not.toHaveBeenCalled()
    fireEvent.pointerDown(sleep, { button: 0, pointerId: 1, isPrimary: true })
    expect(within(sleep).getByRole('status').textContent).toBe('3')
    act(() => vi.advanceTimersByTime(666))
    expect(onNavigate).not.toHaveBeenCalled()
    fireEvent.pointerUp(sleep, { button: 0, pointerId: 1, isPrimary: true })
    expect(within(sleep).queryByRole('status')).toBeNull()
    act(() => vi.advanceTimersByTime(5000))
    expect(onNavigate).not.toHaveBeenCalled()

    fireEvent.pointerDown(sleep, { button: 0, pointerId: 1, isPrimary: true })
    expect(within(sleep).getByRole('status').textContent).toBe('3')
    act(() => vi.advanceTimersByTime(667))
    expect(within(sleep).getByRole('status').textContent).toBe('2')
    act(() => vi.advanceTimersByTime(667))
    expect(within(sleep).getByRole('status').textContent).toBe('1')
    act(() => vi.advanceTimersByTime(665))
    expect(onNavigate).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(onNavigate).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith('sleep')
    expect(within(sleep).queryByRole('status')).toBeNull()

    fireEvent.pointerUp(sleep, { button: 0, pointerId: 1, isPrimary: true })
    act(() => vi.advanceTimersByTime(5000))
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })

  it('指针捕获期间轻微移出按钮不会中断两秒长按', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const onNavigate = vi.fn()
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home client={client} onNavigate={onNavigate} /></I18nextProvider>)
    const sleep = screen.getByRole('button', { name: '长按休眠' })
    const setPointerCapture = vi.fn()
    const hasPointerCapture = vi.fn(() => true)
    sleep.setPointerCapture = setPointerCapture
    sleep.hasPointerCapture = hasPointerCapture

    fireEvent.pointerDown(sleep, { button: 0, pointerId: 1, isPrimary: true })
    expect(setPointerCapture).toHaveBeenCalledWith(1)
    fireEvent.pointerLeave(sleep, { button: 0, pointerId: 1, isPrimary: true })
    expect(within(sleep).getByRole('status').textContent).toBe('3')
    act(() => vi.advanceTimersByTime(2000))

    expect(onNavigate).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith('sleep')
  })

  it('当前水温为整数时仍固定显示一位小数，避免数字位置跳动', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home
      client={client}
      onNavigate={vi.fn()}
      machineSnapshot={{ state: 'idle', substate: 'idle', mixTemperature: 92 }}
      machineConnection={{ phase: 'connected', attempt: 0 }}
    /></I18nextProvider>)

    const summary = await screen.findByRole('group', { name: '咖啡机实时参数' })
    const current = within(summary).getByText('当前水温').parentElement
    expect(current?.querySelector('strong')?.textContent).toBe('92.0°C')
  })

  it('右上用不可点击的文字显示当前水温、热水、蒸气与水位，不提供图标或系统设置入口', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const onNavigate = vi.fn()
    const i18n = await initI18n('zh')
    render(<I18nextProvider i18n={i18n}><Home
      client={client}
      onNavigate={onNavigate}
      machineSnapshot={{ state: 'idle', substate: 'idle', mixTemperature: 92.4 }}
      machineConnection={{ phase: 'connected', attempt: 0 }}
    /></I18nextProvider>)

    const summary = await screen.findByRole('group', { name: '咖啡机实时参数' })
    expect(summary.tagName).not.toBe('BUTTON')
    expect(within(summary).getByText('当前水温').parentElement?.textContent).toContain('92.4°C')
    expect(within(summary).getByText('热水').parentElement?.textContent).toContain('75°C')
    expect(within(summary).getByText('蒸气').parentElement?.textContent).toContain('150°C')
    expect(within(summary).getByText('蒸气').parentElement?.textContent).toContain('0.8 ml/s')
    expect(within(summary).getByText('水位').parentElement?.textContent).toContain('--')
    expect(summary.textContent).not.toContain('10 秒')
    expect(summary.querySelector('svg')).toBeNull()
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: '系统设置' })).toBeNull()

    fireEvent.click(summary)
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('顶栏文字摘要显示真实毫米水位，无数据时显示占位', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await screen.findByRole('group', { name: '咖啡机实时参数' })

    expect(screen.getByText('水位').parentElement?.textContent).toContain('--')
    const onWaterLevels = client.subscribeMachineWaterLevels.mock.calls[0][0]
    act(() => onWaterLevels({ currentLevel: 45.25, refillLevel: 10 }))

    expect(screen.getByText('45.3 mm')).toBeTruthy()
  })

  it('当前水位达到缺水阈值时显示低水位警示', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const onWaterLevels = client.subscribeMachineWaterLevels.mock.calls[0][0]
    act(() => onWaterLevels({ currentLevel: 10, refillLevel: 10 }))

    expect(screen.getByText('10 mm')).toBeTruthy()
    expect(screen.getByText('水位偏低，请加水')).toBeTruthy()
  })

  it('水位数据流断开时清空旧值，不保留陈旧实时水位或警示', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const [onWaterLevels, onWaterStatus] = client.subscribeMachineWaterLevels.mock.calls[0]
    act(() => onWaterLevels({ currentLevel: 8, refillLevel: 10 }))
    expect(screen.getByText('水位偏低，请加水')).toBeTruthy()

    act(() => onWaterStatus({ connected: false }))

    expect(screen.queryByText('8 mm')).toBeNull()
    expect(screen.queryByText('水位偏低，请加水')).toBeNull()
    expect(screen.getByText('水位').parentElement?.textContent).toContain('--')
  })

  it('点击未连接设备只连接该 id，并以真实设备清单回读更新状态', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture])
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    const disconnectedScale = { ...scaleFixture, state: 'disconnected' as const }
    act(() => onDevices(devicesFixture([machineFixture, disconnectedScale])))

    fireEvent.click(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' }))

    expect(client.connectDevice).toHaveBeenCalledTimes(1)
    expect(client.connectDevice).toHaveBeenCalledWith('scale-1')
    expect(screen.queryByText('Decent Scale 已连接')).toBeNull()
    expect(screen.getByRole('button', { name: 'Decent Scale 连接中' })).toHaveProperty('disabled', true)
    await waitFor(() => expect(client.getDevices).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Decent Scale 已连接')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Decent Scale 未连接，点击重连' })).toBeNull()
  })

  it('已记住但不在实时清单的秤直接扫描并连接，不发送必然失败的裸连接', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture])
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected', available: false }])))

    fireEvent.click(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' }))

    await waitFor(() => expect(client.scanAndConnectDevice).toHaveBeenCalledWith('scale-1'))
    expect(client.connectDevice).not.toHaveBeenCalled()
    expect(await screen.findByText('Decent Scale 已连接')).toBeTruthy()
  })

  it('实时清单竞态导致裸连接 404 时自动改为扫描并连接', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.connectDevice.mockRejectedValueOnce(new DeviceOperationError('device connect failed: HTTP 404: Device not found', 404))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture])
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' }])))

    fireEvent.click(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' }))

    await waitFor(() => expect(client.scanAndConnectDevice).toHaveBeenCalledWith('scale-1'))
    expect(client.connectDevice).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Decent Scale 已连接')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('设备连接期间互斥并显示连接中，禁止重复或其他设备并发请求', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    let finishConnect: (() => void) | undefined
    client.connectDevice.mockReturnValue(new Promise((resolve) => { finishConnect = () => resolve(connectResult('scale-1')) }))
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    const grinder = { name: 'Decent Grinder', id: 'grinder-1', state: 'disconnected' as const, type: 'grinder' as const, available: true }
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' }, grinder])))

    fireEvent.click(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' }))
    const connecting = screen.getByRole('button', { name: 'Decent Scale 连接中' })
    const other = screen.getByRole('button', { name: 'Decent Grinder 未连接，点击连接' })
    expect(connecting).toHaveProperty('disabled', true)
    expect(other).toHaveProperty('disabled', true)
    fireEvent.click(connecting)
    fireEvent.click(other)
    expect(client.connectDevice).toHaveBeenCalledTimes(1)
    expect(client.connectDevice).toHaveBeenCalledWith('scale-1')

    await act(async () => { finishConnect?.() })
    await waitFor(() => expect(client.getDevices).toHaveBeenCalledTimes(1))
  })

  it('设备 WebSocket 重连时显示中性未知状态，不沿用已连接或误报断连', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const [onDevices, onStatus] = client.subscribeDeviceManagementSnapshots.mock.calls[0]
    act(() => onDevices(devicesFixture([machineFixture, scaleFixture])))
    expect(screen.getByText('DE1-XYZ 已连接')).toBeTruthy()

    act(() => onStatus({ phase: 'reconnecting', attempt: 1 }))
    expect(screen.queryByText('DE1-XYZ 已连接')).toBeNull()
    expect(screen.queryByRole('button', { name: /未连接，点击连接/ })).toBeNull()
    expect(screen.getByText('咖啡机状态未知')).toBeTruthy()

    act(() => onStatus({ phase: 'connected', attempt: 1 }))
    expect(screen.getByText('咖啡机状态未知')).toBeTruthy()
    act(() => onDevices(devicesFixture([machineFixture, scaleFixture])))
    expect(screen.getByText('DE1-XYZ 已连接')).toBeTruthy()
  })

  it('多台咖啡机同时连接时保持未确认保护，不任意选择一台', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([
      machineFixture,
      { ...machineFixture, id: 'de1-2', name: 'DE1-OTHER' },
      scaleFixture,
    ])))

    expect(screen.getByText('咖啡机连接未确认')).toBeTruthy()
    expect(screen.queryByText('DE1-XYZ 已连接')).toBeNull()
    expect(screen.queryByText('DE1-OTHER 已连接')).toBeNull()
    expect(screen.getByText('Decent Scale 已连接')).toBeTruthy()
  })

  it('连接回读晚于更新的设备 WebSocket 快照时忽略陈旧清单', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    let finishReadback: ((devices: DeviceInfo[]) => void) | undefined
    client.getDevices.mockReturnValue(new Promise((resolve) => { finishReadback = resolve }))
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' }])))
    fireEvent.click(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' }))
    await waitFor(() => expect(client.getDevices).toHaveBeenCalledTimes(1))

    act(() => onDevices(devicesFixture([machineFixture, scaleFixture])))
    expect(screen.getByText('Decent Scale 已连接')).toBeTruthy()
    await act(async () => { finishReadback?.([machineFixture, { ...scaleFixture, state: 'disconnected' }]) })

    expect(screen.getByText('Decent Scale 已连接')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Decent Scale 未连接，点击重连' })).toBeNull()
  })

  it('宿主上报设备连接中时显示进行中状态，不提供重复点击', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'connecting' }])))

    expect(screen.getByText('Decent Scale 连接中')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Decent Scale/ })).toBeNull()
  })

  it('设备连接 409 冲突时保留真实旧状态并显示可重试警示', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.connectDevice.mockRejectedValue(new DeviceOperationError('device connect failed: HTTP 409', 409, 'conflict'))
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' }])))

    fireEvent.click(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' }))

    expect((await screen.findByRole('alert')).textContent).toContain('连接冲突')
    expect(client.getDevices).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Decent Scale 未连接，点击重连' })).toHaveProperty('disabled', false)
  })

  it('收到 profileUploadFailed 后显著警示，可手动重新同步当前饮品', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(screen.getByText('咖啡机已同步')).toBeTruthy()
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]

    act(() => onDevices(devicesFixture(
      [machineFixture],
      { kind: 'profileUploadFailed', message: 'upload failed' },
    )))
    expect(screen.getByText('机器可能还没收到这个配方')).toBeTruthy()
    expect(screen.getByText('先重新同步；现在按萃取，可能还是上一款饮品。')).toBeTruthy()

    act(() => onDevices(devicesFixture([machineFixture])))
    expect(screen.queryByText('咖啡机已同步')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重新同步' }))
    await act(async () => {
      vi.advanceTimersByTime(349)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    await act(async () => {
      vi.advanceTimersByTime(1)
      await Promise.resolve()
    })

    expect(client.putWorkflow).toHaveBeenCalledTimes(2)
    expect(screen.getByText('咖啡机已同步')).toBeTruthy()
  })

  it('滑动到缺曲线饮品时重新核实并提示，暂不后离开再回来会重新提示', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const missingId = 'profile:00000000000000000099'
    const store = {
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        DEFAULT_DRINK_STORE.coverFlow[0],
        { ...DEFAULT_DRINK_STORE.coverFlow[1], profileId: missingId },
        DEFAULT_DRINK_STORE.coverFlow[2],
      ],
    }
    client.getStore.mockImplementation((_namespace: string, key: string) => Promise.resolve(key === 'drinks' ? store : null))
    await renderHome(client, { onEditDrink: vi.fn() })
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    expect(client.getProfiles).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    const dialog = await screen.findByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })
    expect(within(dialog).getByText('点击萃取按钮时，可能是上一款曲线')).toBeTruthy()
    await waitFor(() => expect(client.getProfiles).toHaveBeenCalledTimes(2))
    fireEvent.click(within(dialog).getByRole('button', { name: '暂不' }))
    expect(screen.queryByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '上一款饮品' }))
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    expect(await screen.findByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })).toBeTruthy()
    expect(store.coverFlow[1]?.profileId).toBe(missingId)
  })
  it('原生横滑停稳后才切换当前饮品并同步', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const { container } = await renderHome(client)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
    const scroller = container.querySelector('.cover-flow') as HTMLElement
    Object.defineProperty(scroller, 'clientWidth', { value: 800, configurable: true })

    scroller.scrollLeft = 800
    fireEvent.scroll(scroller)
    await act(async () => {
      vi.advanceTimersByTime(159)
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    await act(async () => {
      vi.advanceTimersByTime(1)
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { name: '手冲', level: 1 })).toBeTruthy()
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
    })
    expect(client.putWorkflow).toHaveBeenCalledTimes(2)
    expect(client.putWorkflow.mock.calls[1][0].name).toBe('手冲')
  })

  it('饮品 KV 非法时不覆盖原数据，并可由用户主动重新读取', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getStore
      .mockResolvedValueOnce({ schemaVersion: 999, coverFlow: [], library: [] })
      .mockResolvedValueOnce(null)
    await renderHome(client)

    expect((await screen.findByRole('alert')).textContent).toContain('饮品数据读取失败')
    expect(client.setStore).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(client.getStore).toHaveBeenCalledTimes(2)
    expect(client.setStore).toHaveBeenCalledTimes(1)
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', DEFAULT_DRINK_STORE)
  })

  it('曲线列表读取失败后可重新同步，重新拉取曲线并完成提交', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getProfiles
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(profileFixtures)
    await renderHome(client)

    fireEvent.click(await screen.findByRole('button', { name: '重新同步' }))
    await waitFor(() => expect(client.getProfiles).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('咖啡机已同步', {}, { timeout: 1500 })).toBeTruthy()
    expect(client.putWorkflow).toHaveBeenCalledTimes(1)
  })

  it('Workflow 写入失败后显示警示，重试成功只声明咖啡机已同步', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.putWorkflow
      .mockRejectedValueOnce(new Error('HTTP 503'))
      .mockResolvedValueOnce(undefined)
    await renderHome(client)

    expect(await screen.findByText('机器可能还没收到这个配方', {}, { timeout: 1500 })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重新同步' }))
    expect(await screen.findByText('咖啡机已同步', {}, { timeout: 1500 })).toBeTruthy()
    expect(client.putWorkflow).toHaveBeenCalledTimes(2)
  })

  it.each([
    { snapshot: { state: 'idle', substate: 'idle' } as MachineStateSnapshot, oldLabel: '空闲' },
    { snapshot: { state: 'sleeping', substate: 'idle' } as MachineStateSnapshot, oldLabel: '休眠中' },
  ])('顶栏不用 $oldLabel 冒充已连接设备名', async ({ snapshot, oldLabel }) => {
    await renderHome(fakeClient(Promise.resolve(snapshot)))
    expect(await screen.findByText('咖啡机状态未知')).toBeTruthy()
    expect(screen.queryByText(oldLabel)).toBeNull()
  })

  it('尚无设备快照时保持中性未知状态，不显示伪造的断连操作', async () => {
    await renderHome(fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' })))
    expect(await screen.findByText('咖啡机状态未知')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /未连接，点击连接/ })).toBeNull()
  })
})

describe('Home 唤醒秤提醒', () => {
  it('唤醒后存在未连接的已记住秤时显示阻塞提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('检查蓝牙秤连接')).toBeTruthy()
    expect(within(dialog).getByText('已连接 0 / 1')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '全部重连' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '本次忽略' })).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒边界', () => {
  it('系统设置关闭提醒时不显示弹窗', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getStore.mockImplementation((_namespace, key) => Promise.resolve(key === 'scaleReminder' ? { schemaVersion: 1, enabled: false } : null))
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))

    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'scaleReminder'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('Home 唤醒秤提醒批量重连', () => {
  const auxiliaryScale: DeviceInfo = { name: 'Aux Scale', id: 'scale-2', state: 'disconnected', type: 'scale', available: true, connectionRole: 'auxiliary' }

  it('全部重连按顺序逐台连接所有未连接秤，宿主回读后显示成功', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture, { ...auxiliaryScale, state: 'connected' as const }])
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }, auxiliaryScale])))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('已连接 0 / 2')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '全部重连' }))

    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledTimes(2))
    expect(client.connectDevice.mock.calls.map((call) => call[0])).toEqual(['scale-1', 'scale-2'])
    expect(await screen.findByText('全部蓝牙秤已连接')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒成功关闭', () => {
  it('全部连接成功 1.5 秒后自动关闭提醒', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture])
    await renderHome(client, { wakeNonce: 1 })
    await act(async () => { await Promise.resolve() })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))

    const dialog = screen.getByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: '全部重连' }))
    await act(async () => { await Promise.resolve() })
    await act(async () => { await Promise.resolve() })
    await act(async () => { await Promise.resolve() })

    expect(screen.getByText('全部蓝牙秤已连接')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(1499) })
    expect(screen.queryByRole('alertdialog')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('Home 唤醒秤提醒失败与重试', () => {
  const auxiliaryScale: DeviceInfo = { name: 'Aux Scale', id: 'scale-2', state: 'disconnected', type: 'scale', available: true, connectionRole: 'auxiliary' }

  it('单台失败继续下一台，显示失败并可只重试未连接设备', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.connectDevice
      .mockRejectedValueOnce(new DeviceOperationError('device connect failed: HTTP 409: conflict', 409, 'conflict'))
    client.getDevices
      .mockResolvedValueOnce([machineFixture, { ...scaleFixture, state: 'disconnected' as const }, { ...auxiliaryScale, state: 'connected' as const }])
      .mockResolvedValue([machineFixture, scaleFixture, { ...auxiliaryScale, state: 'connected' as const }])
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }, auxiliaryScale])))

    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: '全部重连' }))

    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledTimes(2))
    expect(client.connectDevice.mock.calls.map((call) => call[0])).toEqual(['scale-1', 'scale-2'])
    expect(await screen.findByText('部分设备重连失败，请重试')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledTimes(3))
    expect(client.connectDevice.mock.calls.map((call) => call[0])).toEqual(['scale-1', 'scale-2', 'scale-1'])
    expect(await screen.findByText('全部蓝牙秤已连接')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒扫描回退', () => {
  it('批量重连中不在实时清单的秤走扫描并连接', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture])
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const, available: false }])))

    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: '全部重连' }))

    await waitFor(() => expect(client.scanAndConnectDevice).toHaveBeenCalledWith('scale-1'))
    expect(client.connectDevice).not.toHaveBeenCalled()
    expect(await screen.findByText('全部蓝牙秤已连接')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒忽略', () => {
  it('本次忽略关闭当前唤醒提醒，晚到的连接结果不补弹成功窗口', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    let finishConnect: (() => void) | undefined
    client.connectDevice.mockReturnValue(new Promise((resolve) => { finishConnect = () => resolve(connectResult('scale-1')) }))
    client.getDevices.mockResolvedValue([machineFixture, scaleFixture])
    const onIgnore = vi.fn()
    await renderHome(client, { wakeNonce: 1, onScaleReminderIgnore: onIgnore })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))

    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: '全部重连' }))
    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledWith('scale-1'))

    fireEvent.click(screen.getByRole('button', { name: '本次忽略' }))
    expect(onIgnore).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()

    await act(async () => { finishConnect?.() })
    await act(async () => { await Promise.resolve() })
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('Home 唤醒秤提醒宿主自动重连', () => {
  it('宿主自动重连成功后显示成功并自动关闭', async () => {
    vi.useFakeTimers()
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client, { wakeNonce: 1 })
    await act(async () => { await Promise.resolve() })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))
    expect(screen.getByRole('alertdialog')).toBeTruthy()

    act(() => onDevices(devicesFixture([machineFixture, scaleFixture])))
    expect(screen.getByText('全部蓝牙秤已连接')).toBeTruthy()
    expect(client.connectDevice).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(1500) })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('Home 唤醒秤提醒出现条件', () => {
  it('未发生唤醒（wakeNonce 为 0）时不出现提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client)
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))

    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(client.getStore).not.toHaveBeenCalledWith('easy-mode', 'scaleReminder')
  })

  it('没有已记住的蓝牙秤时不出现提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture])))

    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'scaleReminder'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('所有已记住秤在激活前已连接时不出现提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, scaleFixture])))

    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'scaleReminder'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('仅有未配对的 discovered 秤时不出现提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    const discovered = { ...scaleFixture, id: 'scale-nearby', state: 'discovered' as const }
    act(() => onDevices(devicesFixture([machineFixture, discovered])))

    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'scaleReminder'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('提醒设置数据非法时按默认开启处理并出现提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    client.getStore.mockImplementation((_namespace, key) => Promise.resolve(key === 'scaleReminder' ? { schemaVersion: 99, enabled: 'yes' } : null))
    await renderHome(client, { wakeNonce: 1 })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('已连接 0 / 1')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒设备流断开', () => {
  it('激活后设备流暂时断开时显示正在确认，不误报未连接', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    await renderHome(client, { wakeNonce: 1 })
    const [onDevices, onStatus] = client.subscribeDeviceManagementSnapshots.mock.calls[0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))
    await screen.findByRole('alertdialog')

    act(() => onStatus({ phase: 'reconnecting', attempt: 1 }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('正在确认设备状态…')).toBeTruthy()
    expect(within(dialog).queryByText('有蓝牙秤未连接')).toBeNull()

    act(() => onStatus({ phase: 'connected', attempt: 1 }))
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))
    expect(within(screen.getByRole('alertdialog')).getByText('有蓝牙秤未连接')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒萃取接管', () => {
  it('萃取接管时卸载提醒，回到主页后仍未连接则恢复提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('zh')
    const renderWith = (extractionVisible: boolean) => (
      <I18nextProvider i18n={i18n}>
        <Home client={client} onNavigate={() => {}} wakeNonce={1} extractionVisible={extractionVisible} />
      </I18nextProvider>
    )
    const view = render(renderWith(false))
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))
    await screen.findByRole('alertdialog')

    view.rerender(renderWith(true))
    expect(screen.queryByRole('alertdialog')).toBeNull()

    view.rerender(renderWith(false))
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒再次唤醒', () => {
  it('本次忽略后第二次唤醒重新出现提醒', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const i18n = await initI18n('zh')
    const renderWith = (wakeNonce: number, ignored: boolean) => (
      <I18nextProvider i18n={i18n}>
        <Home client={client} onNavigate={() => {}} wakeNonce={wakeNonce} scaleReminderIgnored={ignored} />
      </I18nextProvider>
    )
    const view = render(renderWith(1, false))
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))
    await screen.findByRole('alertdialog')

    fireEvent.click(screen.getByRole('button', { name: '本次忽略' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()

    view.rerender(renderWith(2, false))
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
  })
})

describe('Home 唤醒秤提醒阻塞行为', () => {
  it('Escape 与点击背景不关闭提醒，避免误忽略', async () => {
    const client = fakeClient(Promise.resolve({ state: 'idle', substate: 'idle' }))
    const onIgnore = vi.fn()
    await renderHome(client, { wakeNonce: 1, onScaleReminderIgnore: onIgnore })
    const onDevices = client.subscribeDeviceManagementSnapshots.mock.calls[0][0]
    act(() => onDevices(devicesFixture([machineFixture, { ...scaleFixture, state: 'disconnected' as const }])))
    await screen.findByRole('alertdialog')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()

    const backdrop = document.querySelector('.library-backdrop')
    expect(backdrop).toBeTruthy()
    fireEvent.mouseDown(backdrop!)
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(onIgnore).not.toHaveBeenCalled()
  })
})
