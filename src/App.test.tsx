import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { App } from './App'
import { initI18n } from './i18n'
import { DeviceOperationError } from './decaid/client'
import type { DeviceManagementSnapshot, DeviceManagementStatus, MachineStateSnapshot, ProfileData, ProfileMetadata, ProfileRecord, ScaleConnectionStatus, ScaleSnapshot, ShotDetail, ShotStateEvent, ShotSummary } from './decaid/client'
import { parseShotRecord } from './decaid/shots'
import { DEFAULT_DRINK_STORE, type DrinkStore } from './drinks/model'
import { parsePhoneEntrySession, parseShareSnapshot } from './drinks/shareSession'
import { automaticDrinkTheme } from './ui/drinkTheme'

const appProfileFixture: ProfileRecord = {
  id: 'profile:00000000000000000001',
  visibility: 'visible',
  metadata: { source: 'bundled', filename: 'best_practice.json' },
  profile: {
    version: '2',
    title: 'Adaptive v2',
    author: 'Decent',
    notes: '',
    beverage_type: 'espresso',
    steps: [{
      name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee',
      temperature: 93, seconds: 30, volume: 100, weight: 0, flow: 1.5, pressure: 3,
    }],
    tank_temperature: 0,
    target_weight: 36,
    target_volume: 36,
    target_volume_count_start: 0,
  },
}

const defaultHomeProfileFixture: ProfileRecord = {
  ...appProfileFixture,
  id: 'profile:00000000000000000010',
  metadata: { source: 'bundled', filename: 'Default1.json' },
  profile: { ...appProfileFixture.profile, title: 'Default' },
}

const defaultFilterProfileFixture: ProfileRecord = {
  ...appProfileFixture,
  id: 'profile:00000000000000000011',
  metadata: { source: 'bundled', filename: 'filter3.json' },
  profile: { ...appProfileFixture.profile, title: 'Filter3', beverage_type: 'pourover' },
}

const appWorkflowUtilities = {
  steamSettings: { targetTemperature: 150, duration: 50, flow: 0.8, stopAtTemperature: 65 },
  hotWaterData: { targetTemperature: 75, duration: 30, volume: 50, flow: 10 },
  rinseData: { targetTemperature: 90, duration: 10, flow: 6 },
}

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key) },
    setItem: (key, value) => { values.set(key, value) },
  } as Storage
}

async function openNewWizardAtStep3(client: ReturnType<typeof fakeClient>) {
  client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
  client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
  await renderApp(client)
  await screen.findByRole('heading', { name: '浓缩', level: 1 })
  fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
  await screen.findByRole('article', { name: '浓缩，当前位置 1' })
  fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
  await screen.findByRole('heading', { name: '新建饮品', level: 1 })
  fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '临时饮品' } })
  fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '临时介绍。' } })
  fireEvent.click(screen.getByRole('button', { name: '下一步' }))
  fireEvent.click(screen.getByRole('button', { name: '下一步' }))
  await screen.findByRole('button', { name: /Adaptive v2/ })
}

function fakeClient() {
  let onSnapshot: ((snapshot: MachineStateSnapshot) => void) | undefined
  let onScaleSnapshot: ((snapshot: ScaleSnapshot) => void) | undefined
  let onScaleStatus: ((status: ScaleConnectionStatus) => void) | undefined
  let onShotState: ((event: ShotStateEvent) => void) | undefined
  let onDeviceManagement: ((snapshot: DeviceManagementSnapshot) => void) | undefined
  let onDeviceManagementStatus: ((status: DeviceManagementStatus) => void) | undefined
  let onboarding: unknown = null
  let drinks: unknown = DEFAULT_DRINK_STORE
  let scaleReminder: unknown = null
  let shareDownload: unknown = null
  let phoneEntry: unknown = null
  let historyShare: unknown = null
  let profileFavorites: unknown = null
  return {
    getAccountStatus: vi.fn().mockResolvedValue({ loggedIn: false }),
    canOpenDashboard: vi.fn().mockReturnValue(false),
    openDashboard: vi.fn(),
    getSkins: vi.fn().mockResolvedValue([
      { id: 'easy-mode', name: 'EasyMode', description: null, version: '0.1.0', isBundled: false },
      { id: 'streamline.js', name: 'Streamline', description: null, version: '0.2.25', isBundled: true },
    ]),
    getDefaultSkin: vi.fn().mockResolvedValue({ id: 'easy-mode', name: 'EasyMode', description: null, version: '0.1.0', isBundled: false }),
    canSwitchSkin: vi.fn().mockReturnValue(false),
    requestSkinSwitch: vi.fn().mockReturnValue(false),
    getSkinServerStatus: vi.fn().mockResolvedValue({ serving: false, port: null }),
    openExternal: vi.fn(),
    getPlugins: vi.fn().mockResolvedValue([
      { id: 'dye2', name: 'DYE2', author: 'Decent', description: 'Scale driver', version: '1.2.3', loaded: true, autoLoad: true, pendingUpdate: false },
    ]),
    getDisplayState: vi.fn().mockResolvedValue({
      wakeLockEnabled: true, wakeLockOverride: false, brightness: 60, requestedBrightness: 60,
      lowBatteryBrightnessActive: false, platformSupported: { brightness: true, wakeLock: true },
    }),
    setDisplayBrightness: vi.fn(),
    setDisplayWakeLock: vi.fn(),
    getSystemSettings: vi.fn().mockResolvedValue({
      chargingMode: 'balanced', nightModeEnabled: false, nightModeSleepTime: 1320,
      nightModeMorningTime: 420, lowBatteryBrightnessLimit: true,
      chargingState: { mode: 'balanced', nightModeEnabled: false, currentPhase: 'normal', batteryPercent: 78, usbChargerOn: true, isEmergency: false },
      gatewayMode: 'disabled', logLevel: 'INFO', themeMode: 'system',
    }),
    updateSystemSettings: vi.fn().mockResolvedValue(undefined),
    getMachineInfo: vi.fn().mockResolvedValue({ version: '1.45', model: 'DE1PRO', serialNumber: '12345', groupHeadControllerPresent: true }),
    getSystemInfo: vi.fn().mockResolvedValue({ version: '0.7.7', buildNumber: '123', commitShort: 'abc1234', branch: 'main', fullVersion: '0.7.7+123', localIp: '192.168.1.10' }),
    submitFeedback: vi.fn().mockResolvedValue({ issueUrl: 'https://github.com/decentespresso/decaid/issues/42', issueNumber: 42 }),
    getDevices: vi.fn().mockResolvedValue([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'connected', type: 'machine', available: true },
      { name: 'Decent Scale', id: 'scale-1', state: 'disconnected', type: 'scale', available: true },
    ]),
    scanDevices: vi.fn().mockResolvedValue([]),
    connectDevice: vi.fn().mockImplementation((deviceId: string) => Promise.resolve({ deviceId, operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null })),
    scanAndConnectDevice: vi.fn().mockImplementation((deviceId: string) => Promise.resolve({ deviceId, operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null })),
    disconnectDevice: vi.fn().mockResolvedValue(undefined),
    forgetDevice: vi.fn().mockResolvedValue(undefined),
    subscribeDeviceManagementSnapshots: vi.fn((listener: (snapshot: DeviceManagementSnapshot) => void, status?: (status: DeviceManagementStatus) => void) => {
      onDeviceManagement = listener
      onDeviceManagementStatus = status
      return vi.fn()
    }),
    getMachineState: vi.fn().mockResolvedValue({ state: 'idle', substate: 'idle' }),
    getStore: vi.fn().mockImplementation(<T,>(_namespace: string, key: string): Promise<T | null> => Promise.resolve((key === 'onboarding' ? onboarding : key === 'scaleReminder' ? scaleReminder : key === 'shareDownload' ? shareDownload : key === 'phoneEntry' ? phoneEntry : key === 'historyShare' ? historyShare : key === 'profileFavorites' ? profileFavorites : drinks) as T | null)),
    setStore: vi.fn().mockImplementation((_namespace: string, key: string, value: unknown) => {
      if (key === 'drinks') drinks = value
      if (key === 'scaleReminder') scaleReminder = value
      if (key === 'shareDownload') shareDownload = value
      if (key === 'phoneEntry') phoneEntry = value
      if (key === 'historyShare') historyShare = value
      if (key === 'profileFavorites') profileFavorites = value
      return Promise.resolve()
    }),
    deleteStore: vi.fn().mockImplementation((_namespace: string, key: string) => {
      if (key === 'shareDownload') shareDownload = null
      if (key === 'phoneEntry') phoneEntry = null
      if (key === 'historyShare') historyShare = null
      return Promise.resolve()
    }),
    getProfiles: vi.fn().mockResolvedValue([defaultHomeProfileFixture]),
    createProfile: vi.fn(),
    updateProfile: vi.fn(),
    setProfileVisibility: vi.fn(),
    deleteProfile: vi.fn(),
    restoreDefaultProfile: vi.fn(),
    getShots: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 }),
    getShot: vi.fn(),
    deleteShot: vi.fn().mockResolvedValue(undefined),
    getWorkflow: vi.fn().mockResolvedValue({
      id: 'workflow-1',
      name: '浓缩',
      targetYield: 36,
      actualYield: null,
      profile: appProfileFixture.profile,
    }),
    getWorkflowUtilities: vi.fn().mockResolvedValue(appWorkflowUtilities),
    getMachineWaterLevels: vi.fn().mockResolvedValue({ currentLevel: 45, refillLevel: 10 }),
    putMachineWaterRefillLevel: vi.fn().mockResolvedValue(undefined),
    putWorkflowUtilities: vi.fn().mockResolvedValue(undefined),
    putWorkflow: vi.fn().mockResolvedValue(undefined),
    setMachineState: vi.fn().mockResolvedValue(undefined),
    subscribeDeviceSnapshots: vi.fn().mockReturnValue(vi.fn()),
    subscribeScaleSnapshots: vi.fn((listener: (snapshot: ScaleSnapshot) => void, status?: (status: ScaleConnectionStatus) => void) => {
      onScaleSnapshot = listener
      onScaleStatus = status
      return vi.fn()
    }),
    subscribeShotState: vi.fn((listener: (event: ShotStateEvent) => void) => {
      onShotState = listener
      return vi.fn()
    }),
    subscribeMachineSnapshots: vi.fn((listener: (snapshot: MachineStateSnapshot) => void) => {
      onSnapshot = listener
      return vi.fn()
    }),
    subscribeMachineWaterLevels: vi.fn().mockReturnValue(vi.fn()),
    setOnboarding(value: unknown) {
      onboarding = value
    },
    setScaleReminder(value: unknown) {
      scaleReminder = value
    },
    setDrinks(value: unknown) {
      drinks = value
    },
    readDrinks() {
      return drinks
    },
    readShareDownload() {
      return shareDownload
    },
    setShareDownload(value: unknown) {
      shareDownload = value
    },
    setPhoneEntry(value: unknown) {
      phoneEntry = value
    },
    readPhoneEntry() {
      return phoneEntry
    },
    setProfileFavorites(value: unknown) {
      profileFavorites = value
    },
    readProfileFavorites() {
      return profileFavorites
    },
    emitSnapshot(snapshot: MachineStateSnapshot) {
      onSnapshot?.(snapshot)
    },
    emitShotState(event: ShotStateEvent) {
      onShotState?.(event)
    },
    emitScaleSnapshot(snapshot: ScaleSnapshot) {
      onScaleSnapshot?.(snapshot)
    },
    emitScaleStatus(status: ScaleConnectionStatus) {
      onScaleStatus?.(status)
    },
    emitDeviceSnapshot(snapshot: DeviceManagementSnapshot) {
      onDeviceManagement?.(snapshot)
    },
    emitDeviceStatus(status: DeviceManagementStatus) {
      onDeviceManagementStatus?.(status)
    },
  }
}

async function renderApp(client = fakeClient(), storage = memoryStorage()) {
  const i18n = await initI18n('zh')
  await i18n.changeLanguage('zh')
  const view = render(
    <I18nextProvider i18n={i18n}>
      <App client={client} storage={storage} />
    </I18nextProvider>,
  )
  return { client, storage, container: view.container }
}

async function holdSleep(navigation = '长按休眠') {
  const button = await screen.findByRole('button', { name: navigation })
  vi.useFakeTimers()
  fireEvent.pointerDown(button, { button: 0, pointerId: 1, isPrimary: true })
  act(() => vi.advanceTimersByTime(2000))
  vi.useRealTimers()
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('英文饮品向导底栏', () => {
  async function openEnglishNewWizardAtStep3(client: ReturnType<typeof fakeClient>) {
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'en', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: 'Organize drinks' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add drink' }))
    await screen.findByRole('heading', { name: 'New drink', level: 1 })
    fireEvent.change(screen.getByLabelText('Drink name'), { target: { value: 'Morning espresso' } })
    fireEvent.change(screen.getByLabelText('Short introduction'), { target: { value: 'A soft everyday coffee.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
  }

  it('新建页使用短按钮文案，Import 与 Share 弹窗标题同步缩短', async () => {
    const client = fakeClient()
    await openEnglishNewWizardAtStep3(client)
    const footer = document.querySelector('.wizard-footer') as HTMLElement

    expect(within(footer).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Back', 'Import', 'Enter on phone', 'Share', 'Save',
    ])
    expect(within(footer).queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(within(footer).queryByRole('button', { name: 'Copy as' })).toBeNull()

    fireEvent.click(within(footer).getByRole('button', { name: 'Import' }))
    const importDialog = await screen.findByRole('dialog', { name: 'Import' })
    fireEvent.click(within(importDialog).getByRole('button', { name: 'Close import' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Import' })).toBeNull())

    fireEvent.click(within(footer).getByRole('button', { name: 'Share' }))
    const shareDialog = await screen.findByRole('dialog', { name: 'Share' })
    expect(within(shareDialog).getByRole('heading', { name: 'Share' })).toBeTruthy()
  })

  it('编辑页使用 Delete、Copy as 与 Save，副本流程继续明确显示 Save copy', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'en', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Espresso' }))
    await screen.findByRole('heading', { name: 'Edit drink', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    const footer = document.querySelector('.wizard-footer') as HTMLElement

    expect(within(footer).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Delete', 'Back', 'Import', 'Enter on phone', 'Share', 'Copy as', 'Save',
    ])

    fireEvent.click(within(footer).getByRole('button', { name: 'Copy as' }))
    expect(await screen.findByText('Saving as a copy. The original drink will not be changed.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('button', { name: 'Save copy' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})

describe('P04 整理全部饮品', () => {
  async function openOrganize(client: ReturnType<typeof fakeClient>) {
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const view = await renderApp(client)
    await screen.findByText('自由创作')
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('heading', { name: '整理饮品', level: 1 })
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    return view
  }

  it('非法 KV 只显示错误且不覆盖原数据，重试后恢复真实内容', async () => {
    const client = fakeClient()
    const invalid = { schemaVersion: 1, coverFlow: [], library: [] }
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.setDrinks(invalid)
    await renderApp(client)
    await screen.findByText('自由创作')
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))

    expect((await screen.findByRole('alert')).textContent).toContain('饮品数据读取失败，原数据未被覆盖。')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
    expect(client.readDrinks()).toEqual(invalid)

    client.setDrinks(DEFAULT_DRINK_STORE)
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(await screen.findByRole('article', { name: '浓缩，当前位置 1' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('从主页进入四列整理页，显示稳定位置编号与每款饮品的操作', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByText('自由创作')

    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))

    expect(await screen.findByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    expect(screen.getByText('3 款饮品')).toBeTruthy()
    const first = screen.getByRole('article', { name: '浓缩，当前位置 1' })
    expect(first.textContent).toContain('01')
    expect((screen.getByRole('button', { name: '前移浓缩' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('button', { name: '后移浓缩' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '删除浓缩' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '添加饮品' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '完成' })).toBeTruthy()
  })

  it('长名称与长描述只截断视觉显示，保留完整文本与无障碍名称', async () => {
    const client = fakeClient()
    const longName = '超'.repeat(40)
    const longDescription = '描'.repeat(240)
    const source = DEFAULT_DRINK_STORE.coverFlow[1]
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        DEFAULT_DRINK_STORE.coverFlow[0],
        {
          ...source,
          translations: {
            ...source.translations,
            zh: { ...source.translations.zh, name: longName, description: longDescription },
          },
        },
        DEFAULT_DRINK_STORE.coverFlow[2],
      ],
    })
    await openOrganize(client)

    const card = await screen.findByRole('article', { name: `${longName}，当前位置 2` })
    const heading = within(card).getByRole('heading', { name: longName, level: 2 })
    expect(heading.textContent).toBe(longName)
    expect(within(card).getByText(longDescription)).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[1]?.translations.zh?.name).toBe(longName)
    expect(heading.getAttribute('title')).toBe(longName)
  })

  it('整理页可编辑非当前饮品，返回时留在整理页', async () => {
    const client = fakeClient()
    await openOrganize(client)

    fireEvent.click(screen.getByRole('button', { name: '编辑手冲' }))

    expect(await screen.findByRole('heading', { name: '编辑饮品', level: 1 })).toBeTruthy()
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('手冲')
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))

    expect(await screen.findByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    expect(await screen.findByRole('article', { name: '手冲，当前位置 2' })).toBeTruthy()
  })

  it('从整理页保存饮品后回到整理页并显示新名称', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, defaultFilterProfileFixture, appProfileFixture])
    await openOrganize(client)
    fireEvent.click(screen.getByRole('button', { name: '编辑手冲' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '午后手冲' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    expect(await screen.findByRole('article', { name: '午后手冲，当前位置 2' })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[1]?.translations.zh?.name).toBe('午后手冲')
  })

  it('从整理页删除饮品后回到整理页且不影响其他当前饮品', async () => {
    const client = fakeClient()
    await openOrganize(client)
    fireEvent.click(screen.getByRole('button', { name: '编辑手冲' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '删除饮品' }))
    const confirmation = await screen.findByRole('alertdialog', { name: '删除「手冲」？' })

    fireEvent.click(within(confirmation).getByRole('button', { name: '确认删除' }))

    expect(await screen.findByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('article', { name: '手冲，当前位置 2' })).toBeNull()
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['espresso', 'tea'])
    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
  })

  it('整理页沿用进入前当前饮品的主题背景色', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByText('自由创作')
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    await screen.findByRole('heading', { name: '手冲', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))

    await screen.findByRole('heading', { name: '整理饮品', level: 1 })
    expect((document.querySelector('.organize-shell') as HTMLElement).style.backgroundColor).toBe('rgb(237, 217, 210)')
  })

  it('后移饮品立即持久化稳定 id 顺序，返回主页后按新顺序显示', async () => {
    const client = fakeClient()
    await openOrganize(client)

    fireEvent.click(screen.getByRole('button', { name: '后移浓缩' }))

    await screen.findByRole('article', { name: '浓缩，当前位置 2' })
    const saved = client.readDrinks() as DrinkStore
    expect(saved.coverFlow.map((drink) => drink.id)).toEqual(['filter', 'espresso', 'tea'])
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', saved)
    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    await screen.findByText('自由创作')
    await waitFor(() => expect(document.querySelector('.drink-card.active h1')?.textContent).toBe('手冲'))
  })

  it('排序写入期间锁定相关操作，重复点击不会并发覆盖 Store', async () => {
    const client = fakeClient()
    await openOrganize(client)
    let finishSave: (() => void) | undefined
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => { finishSave = () => resolve() }))

    fireEvent.click(screen.getByRole('button', { name: '后移浓缩' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledTimes(1))
    expect((screen.getByRole('button', { name: '后移手冲' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '完成' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '后移手冲' }))
    fireEvent.click(screen.getByRole('button', { name: '后移浓缩' }))
    expect(client.setStore).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('article', { name: '浓缩，当前位置 1' })).toBeTruthy()

    await act(async () => finishSave?.())
    await screen.findByRole('article', { name: '浓缩，当前位置 2' })
  })

  it('卡片方向键按四列布局移动，越界时钳制位置', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const first = screen.getByRole('article', { name: '浓缩，当前位置 1' })

    fireEvent.keyDown(first, { key: 'ArrowDown' })

    await screen.findByRole('article', { name: '浓缩，当前位置 3' })
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['filter', 'tea', 'espresso'])
    const writes = client.setStore.mock.calls.length

    fireEvent.keyDown(screen.getByRole('button', { name: '前移浓缩' }), { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getByRole('article', { name: '浓缩，当前位置 3' }), { key: 'ArrowDown' })
    fireEvent.keyDown(screen.getByRole('article', { name: '浓缩，当前位置 3' }), { key: 'ArrowRight' })

    expect(client.setStore).toHaveBeenCalledTimes(writes)
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['filter', 'tea', 'espresso'])
  })

  it('静止长按 650ms 后所有卡片进入抖动状态，松手保持抖动并可直接拖动', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const cards = screen.getAllByRole('article')
    cards.forEach((card, index) => {
      const left = index * 250
      card.getBoundingClientRect = () => ({
        x: left, y: 0, left, top: 0, right: left + 200, bottom: 200,
        width: 200, height: 200, toJSON: () => ({}),
      }) as DOMRect
    })

    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(cards[0], { pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: 100, clientY: 100 })
      act(() => { vi.advanceTimersByTime(649) })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(0)
      act(() => { vi.advanceTimersByTime(1) })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)
      fireEvent.pointerUp(document, { pointerId: 1, isPrimary: true, button: 0, buttons: 0, clientX: 100, clientY: 100 })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }

    client.setStore.mockClear()
    fireEvent.pointerDown(cards[0], { pointerId: 2, isPrimary: true, button: 0, buttons: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(document, { pointerId: 2, isPrimary: true, buttons: 1, clientX: 600, clientY: 100 })

    expect(cards[1].style.transform).toBe('translate3d(-250px, 0px, 0)')
    expect(cards[2].style.transform).toBe('translate3d(-250px, 0px, 0)')
    expect(cards[0].getAttribute('aria-label')).toBe('浓缩，当前位置 3')
    expect(cards[1].getAttribute('aria-label')).toBe('手冲，当前位置 1')
    expect(cards[2].getAttribute('aria-label')).toBe('泡茶，当前位置 2')
    expect(client.setStore).not.toHaveBeenCalled()
    fireEvent.pointerUp(document, { pointerId: 2, isPrimary: true, button: 0, buttons: 0, clientX: 600, clientY: 100 })

    await screen.findByRole('article', { name: '浓缩，当前位置 3' })
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['filter', 'tea', 'espresso'])
    expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)
  })

  it('抖动后仅点击真正空白区域退出，卡片与按钮操作保持抖动', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const card = screen.getByRole('article', { name: '浓缩，当前位置 1' })
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(card, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      act(() => { vi.advanceTimersByTime(650) })
      fireEvent.pointerUp(document, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)

      fireEvent.pointerDown(screen.getByRole('button', { name: '添加饮品' }), { pointerId: 2, isPrimary: true, button: 0 })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)
      fireEvent.pointerDown(screen.getByRole('button', { name: '后移浓缩' }), { pointerId: 3, isPrimary: true, button: 0 })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)
      fireEvent.pointerDown(card, { pointerId: 4, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      fireEvent.pointerUp(document, { pointerId: 4, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(3)

      fireEvent.pointerDown(document.querySelector('.organize-content') as HTMLElement, { pointerId: 5, isPrimary: true, button: 0 })
      expect(document.querySelectorAll('.organize-card.is-wiggling')).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('向前拖动时，被跨过的卡片实时向后挤位且松手前不写 KV', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const cards = screen.getAllByRole('article')
    cards.forEach((card, index) => {
      const left = index * 250
      card.getBoundingClientRect = () => ({ x: left, y: 0, left, top: 0, right: left + 200, bottom: 200, width: 200, height: 200, toJSON: () => ({}) }) as DOMRect
    })

    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(cards[0], { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      act(() => { vi.advanceTimersByTime(650) })
      fireEvent.pointerUp(document, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
    } finally {
      vi.useRealTimers()
    }
    client.setStore.mockClear()

    fireEvent.pointerDown(cards[2], { pointerId: 2, isPrimary: true, button: 0, buttons: 1, clientX: 600, clientY: 100 })
    fireEvent.pointerMove(document, { pointerId: 2, isPrimary: true, buttons: 1, clientX: 100, clientY: 100 })

    expect(cards[0].style.transform).toBe('translate3d(250px, 0px, 0)')
    expect(cards[1].style.transform).toBe('translate3d(250px, 0px, 0)')
    expect(client.setStore).not.toHaveBeenCalled()
    fireEvent.pointerUp(document, { pointerId: 2, isPrimary: true, button: 0, buttons: 0, clientX: 100, clientY: 100 })

    await screen.findByRole('article', { name: '泡茶，当前位置 1' })
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['tea', 'espresso', 'filter'])
  })

  it('拖动松手但 KV 尚未写完时保持目标位置，不回弹到原顺序', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const cards = screen.getAllByRole('article')
    cards.forEach((card, index) => {
      const left = index * 250
      card.getBoundingClientRect = () => ({ x: left, y: 0, left, top: 0, right: left + 200, bottom: 200, width: 200, height: 200, toJSON: () => ({}) }) as DOMRect
    })
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(cards[0], { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      act(() => { vi.advanceTimersByTime(650) })
      fireEvent.pointerUp(document, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
    } finally {
      vi.useRealTimers()
    }
    let finishSave: (() => void) | undefined
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => { finishSave = () => resolve() }))

    fireEvent.pointerDown(cards[0], { pointerId: 2, isPrimary: true, button: 0, buttons: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(document, { pointerId: 2, isPrimary: true, buttons: 1, clientX: 600, clientY: 100 })
    fireEvent.pointerUp(document, { pointerId: 2, isPrimary: true, button: 0, buttons: 0, clientX: 600, clientY: 100 })

    expect(screen.getByRole('article', { name: '浓缩，当前位置 3' })).toBeTruthy()
    await act(async () => { await Promise.resolve() })
    expect(screen.getByRole('article', { name: '浓缩，当前位置 3' })).toBeTruthy()
    await act(async () => finishSave?.())
    expect(screen.getByRole('article', { name: '浓缩，当前位置 3' })).toBeTruthy()
  })

  it('按住前移动超过 8px 或从操作按钮起始不会触发拖动排序', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const cards = screen.getAllByRole('article')
    cards.forEach((card, index) => {
      const left = index * 250
      card.getBoundingClientRect = () => ({ x: left, y: 0, left, top: 0, right: left + 200, bottom: 200, width: 200, height: 200, toJSON: () => ({}) }) as DOMRect
    })
    client.setStore.mockClear()
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(cards[0], { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(document, { pointerId: 1, isPrimary: true, clientX: 120, clientY: 100 })
      act(() => { vi.advanceTimersByTime(200) })
      fireEvent.pointerUp(document, { pointerId: 1, isPrimary: true, button: 0, clientX: 600, clientY: 100 })

      const action = screen.getByRole('button', { name: '后移浓缩' })
      fireEvent.pointerDown(action, { pointerId: 2, isPrimary: true, button: 0, clientX: 100, clientY: 100 })
      act(() => { vi.advanceTimersByTime(200) })
      fireEvent.pointerMove(document, { pointerId: 2, isPrimary: true, clientX: 600, clientY: 100 })
      fireEvent.pointerUp(document, { pointerId: 2, isPrimary: true, button: 0, clientX: 600, clientY: 100 })
    } finally {
      vi.useRealTimers()
    }

    expect(client.setStore).not.toHaveBeenCalled()
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['espresso', 'filter', 'tea'])
  })

  it('主页封面持续长按 650ms 进入整理，移动或提前抬起会取消', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    const cover = await screen.findByRole('article', { name: '浓缩饮品封面' })
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(cover, { pointerId: 1, isPrimary: true, button: 0 })
      fireEvent.pointerMove(cover, { pointerId: 1, isPrimary: true, clientX: 2 })
      act(() => { vi.advanceTimersByTime(680) })
      expect(screen.queryByRole('heading', { name: '整理饮品', level: 1 })).toBeNull()

      fireEvent.pointerDown(cover, { pointerId: 2, isPrimary: true, button: 0 })
      fireEvent.pointerUp(cover, { pointerId: 2, isPrimary: true, button: 0 })
      act(() => { vi.advanceTimersByTime(680) })
      expect(screen.queryByRole('heading', { name: '整理饮品', level: 1 })).toBeNull()

      fireEvent.pointerDown(cover, { pointerId: 3, isPrimary: true, button: 0 })
      act(() => { vi.advanceTimersByTime(650) })
      expect(screen.getByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('删除前必须二次确认，取消不改 Store，确认后物理删除且不保留副本', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const remove = screen.getByRole('button', { name: '删除浓缩' }) as HTMLButtonElement
    remove.focus()
    client.setStore.mockClear()

    fireEvent.click(remove)
    let confirmation = await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })
    expect(within(confirmation).getByText('此操作会永久删除这款饮品及其配方设置，无法撤销。')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalled()
    expect(screen.getByRole('article', { name: '浓缩，当前位置 1' })).toBeTruthy()
    const keep = within(confirmation).getByRole('button', { name: '保留饮品' })
    expect(document.activeElement).toBe(keep)
    fireEvent.click(keep)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(remove)
    expect(client.setStore).not.toHaveBeenCalled()

    fireEvent.click(remove)
    confirmation = await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认删除' }))

    await waitFor(() => expect(screen.queryByRole('article', { name: '浓缩，当前位置 1' })).toBeNull())
    expect(screen.queryByRole('alertdialog')).toBeNull()
    const saved = client.readDrinks() as DrinkStore
    expect(saved.coverFlow.map((drink) => drink.id)).toEqual(['filter', 'tea'])
    expect(saved.library).toEqual([])
    expect(screen.getByText('「浓缩」已永久删除。')).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: '添加饮品' })).toBeNull()
  })

  it('线性图标饮品的删除确认弹窗保留图标，不显示空图片', async () => {
    const client = fakeClient()
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{ ...DEFAULT_DRINK_STORE.coverFlow[0], image: '', icon: 'leaf' }, DEFAULT_DRINK_STORE.coverFlow[1]],
    })
    await openOrganize(client)
    fireEvent.click(screen.getByRole('button', { name: '删除浓缩' }))

    const confirmation = await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })
    expect(confirmation.querySelector('.confirm-drink .drink-icon-art')?.getAttribute('data-icon')).toBe('leaf')
    expect(confirmation.querySelector('.confirm-drink img')).toBeNull()
  })
  it('最后一款饮品的删除按钮与领域守卫均阻止删除', async () => {
    const client = fakeClient()
    client.setDrinks({ ...DEFAULT_DRINK_STORE, coverFlow: [DEFAULT_DRINK_STORE.coverFlow[0]] })
    await openOrganize(client)
    const remove = screen.getByRole('button', { name: '删除浓缩' }) as HTMLButtonElement
    client.setStore.mockClear()

    expect(remove.disabled).toBe(true)
    fireEvent.click(remove)

    expect(client.setStore).not.toHaveBeenCalled()
    expect(screen.getByRole('article', { name: '浓缩，当前位置 1' })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).library).toEqual([])
  })

  it('旧版独立库中的饮品按原顺序显示在全部饮品末尾，不再出现饮品库入口', async () => {
    const client = fakeClient()
    const drink = {
      ...DEFAULT_DRINK_STORE.coverFlow[0],
      id: 'legacy-latte',
      translations: { zh: { name: 'Legacy Latte', description: 'A mellow latte.', tags: ['Mellow'] } },
    }
    client.setDrinks({ ...DEFAULT_DRINK_STORE, library: [drink] })
    await openOrganize(client)

    expect(await screen.findByRole('article', { name: 'Legacy Latte，当前位置 4' })).toBeTruthy()
    expect(screen.getByText('4 款饮品')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('button', { name: '加到封面流' })).toBeNull()
    const grid = document.querySelector('.organize-grid') as HTMLElement
    expect(within(grid).getByRole('button', { name: '添加饮品' })).toBe(grid.lastElementChild)
  })
  it('全部饮品末尾的大加号卡片直接进入三步向导，页脚不再提供添加入口', async () => {
    const client = fakeClient()
    await openOrganize(client)
    const grid = document.querySelector('.organize-grid') as HTMLElement
    const add = within(grid).getByRole('button', { name: '添加饮品' })
    expect(add).toBe(grid.lastElementChild)
    expect(within(document.querySelector('.organize-footer') as HTMLElement).queryByRole('button', { name: '添加饮品' })).toBeNull()

    fireEvent.click(add)

    expect(await screen.findByRole('heading', { name: '新建饮品', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('尚未实现')).toBeNull()
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(screen.getByRole('button', { name: '下一步' })).toBeTruthy()
    expect((document.querySelector('.drink-wizard') as HTMLElement).style.backgroundColor).toBe('rgb(234, 220, 201)')
    fireEvent.click(screen.getByRole('button', { name: '返回整理饮品' }))
    expect(await screen.findByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    expect(await screen.findByRole('article', { name: '浓缩，当前位置 1' })).toBeTruthy()
  })
  it('删除确认弹窗 Tab 在首尾控件间循环，焦点不会离开模态框', async () => {
    const client = fakeClient()
    await openOrganize(client)
    fireEvent.click(screen.getByRole('button', { name: '删除浓缩' }))
    const confirmation = await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })
    const close = within(confirmation).getByRole('button', { name: '取消删除' })
    const last = within(confirmation).getByRole('button', { name: '确认删除' })

    close.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(close)
  })
  it('机器接管隐藏整理页但保留删除确认弹窗，返回后继续同一状态', async () => {
    const client = fakeClient()
    await openOrganize(client)
    fireEvent.click(screen.getByRole('button', { name: '删除浓缩' }))
    await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })

    act(() => client.emitSnapshot({ state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z' }))
    expect(document.querySelector('.extraction-shell')).not.toBeNull()
    expect((document.querySelector('.app-view > div') as HTMLElement).hidden).toBe(true)
    expect(document.querySelector('.confirm-dialog')).not.toBeNull()
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['espresso', 'filter', 'tea'])

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:30.000Z' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回整理饮品' }))
    expect(await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '整理饮品', level: 1 })).toBeTruthy()
    expect(screen.getByRole('article', { name: '浓缩，当前位置 1' })).toBeTruthy()
  })
})

describe('P05 饮品三步向导', () => {
  async function openNewWizard(client: ReturnType<typeof fakeClient>) {
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })
  }

  it('新建默认使用单语言，可在名称输入框后开启多语言编辑', async () => {
    const client = fakeClient()
    await openNewWizard(client)

    const option = screen.getByRole('checkbox', { name: '支持多种语言展示' }) as HTMLInputElement
    const optionText = screen.getByText('支持多种语言展示')
    expect(option.compareDocumentPosition(optionText) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(option.checked).toBe(false)
    expect(screen.queryByRole('tablist', { name: '内容语言' })).toBeNull()
    expect(screen.queryByRole('button', { name: '默认语言' })).toBeNull()
    expect(screen.queryByRole('tabpanel')).toBeNull()

    fireEvent.click(option)

    expect(option.checked).toBe(true)
    expect(screen.getByRole('tablist', { name: '内容语言' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '中文内容' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '繁體中文内容' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '英文内容' })).toBeTruthy()
    expect(screen.getByRole('tabpanel')).toBeTruthy()

    fireEvent.click(option)
    expect(option.checked).toBe(false)
    expect(screen.queryByRole('tablist', { name: '内容语言' })).toBeNull()
  })

  it('新建与编辑的所有图标选项都使用本地精美照片，而不是线性图标', async () => {
    const client = fakeClient()
    await openNewWizard(client)

    expect(screen.queryByRole('button', { name: '默认照片' })).toBeNull()
    expect(screen.getByRole('button', { name: '咖啡杯' }).getAttribute('aria-pressed')).toBe('true')
    const options = [...document.querySelectorAll('.icon-picker > div > button')]
    expect(options.map((option) => option.querySelector('img')?.getAttribute('src'))).toEqual([
      './images/americano.webp',
      './images/cup.webp',
      './images/filter.webp',
      './images/leaf.webp',
      './images/tea.webp',
      './images/milk.webp',
    ])
    expect(document.querySelectorAll('.icon-picker > div > button > svg')).toHaveLength(0)
    expect(screen.getByRole('button', { name: '珍珠奶茶' }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: '茶' }))
    expect(screen.getByRole('button', { name: '茶' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '咖啡杯' }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: '返回整理饮品' }))
    fireEvent.click(await screen.findByRole('button', { name: '完成' }))
    fireEvent.click(await screen.findByRole('button', { name: '编辑浓缩' }))
    expect((await screen.findByRole('button', { name: '咖啡杯' })).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('button', { name: '默认照片' })).toBeNull()
    expect(document.querySelectorAll('.icon-picker > div > button > svg')).toHaveLength(0)
  })

  it('第一步校验名称，填写介绍、标签和图标后可前进并保留草稿', async () => {
    const client = fakeClient()
    await openNewWizard(client)

    expect(screen.getByRole('button', { name: '01饮品介绍' })).toBeTruthy()
    expect((screen.getByRole('button', { name: '03选择曲线' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    expect((await screen.findByRole('alert')).textContent).toBe('给这杯饮品起个名字吧。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '柔和一点，适合慢慢喝。' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '柔和、小杯' } })
    fireEvent.click(screen.getByRole('button', { name: '珍珠奶茶' }))
    expect(screen.getByRole('button', { name: '珍珠奶茶' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '奶饮' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    expect(await screen.findByRole('heading', { name: '这杯怎么做？' })).toBeTruthy()
    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect((screen.getByRole('button', { name: '03选择曲线' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '上一步' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('早安浓缩')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('柔和一点，适合慢慢喝。')
    expect((screen.getByLabelText('标签') as HTMLInputElement).value).toBe('柔和、小杯')
    expect(screen.getByRole('button', { name: '珍珠奶茶' }).getAttribute('aria-pressed')).toBe('true')
  })
  it('上传 10 MiB 以内的 PNG 后压缩重编码，按主导色相稳定生成主题并保存到主页', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    const decoded = { width: 64, height: 64, close: vi.fn() }
    const bitmap = vi.fn().mockResolvedValue(decoded)
    vi.stubGlobal('createImageBitmap', bitmap)
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn().mockReturnValue({ data: new Uint8ClampedArray([
        0, 180, 60, 255, 0, 180, 60, 255, 0, 180, 60, 255, 200, 20, 20, 255,
      ]) }),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    const uploadedIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(uploadedIcon)
    const pngBytes = Uint8Array.from(atob(uploadedIcon.split(',')[1]), (character) => character.charCodeAt(0))
    const png = new File([pngBytes, new Uint8Array(1024 * 1024)], 'leaf.png', { type: 'image/png' })
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '自定义封面' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '自己的图标。' } })

    fireEvent.change(screen.getByLabelText('上传自定义图标'), { target: { files: [png] } })

    await waitFor(() => expect(screen.getByLabelText('上传自定义图标')).toHaveProperty('disabled', false))
    expect(bitmap).toHaveBeenCalledTimes(1)
    expect(context.drawImage).toHaveBeenCalledWith(decoded, 0, 0, 256, 256)
    expect(decoded.close).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('img', { name: '自定义图标预览' }).getAttribute('src')).toBe(uploadedIcon)
    const customPreview = screen.getByRole('img', { name: '自定义图标预览' }).closest('.photo-icon-option')
    expect(customPreview).not.toBeNull()
    expect(customPreview?.parentElement).toBe(document.querySelector('.icon-picker > div'))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '自定义封面', level: 1 })).toBeTruthy()
    const saved = (client.readDrinks() as DrinkStore).coverFlow[3]
    expect(saved).toMatchObject({
      icon: 'custom', image: uploadedIcon, themeColor: '#D8E9DE', accentColor: '#377B4E',
      automaticThemeColor: '#D8E9DE', automaticAccentColor: '#377B4E',
    })
    expect(screen.getByRole('img', { name: '自定义封面饮品封面' }).getAttribute('src')).toBe(uploadedIcon)
  })
  it('自定义图标拒绝 SVG、超限文件和无法解码的图片，不改变当前选择', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    expect(screen.getByText('建议 1024×1024 或更高的方形图片，避免模糊、拉伸和留白；PNG、JPEG 或 WebP，最大 10 MB')).toBeTruthy()
    const input = screen.getByLabelText('上传自定义图标') as HTMLInputElement
    const selected = screen.getByRole('button', { name: '咖啡杯' })

    fireEvent.change(input, { target: { files: [new File(['<svg onload="alert(1)"/>'], 'bad.svg', { type: 'image/svg+xml' })] } })
    expect((await screen.findByRole('alert')).textContent).toBe('请选择有效的 PNG、JPEG 或 WebP 图片。')
    expect(selected.getAttribute('aria-pressed')).toBe('true')

    fireEvent.change(input, { target: { files: [new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })] } })
    expect((await screen.findByRole('alert')).textContent).toContain('10 MB')

    const encoded = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const damaged = new File([Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))], 'damaged.png', { type: 'image/png' })
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode failed')))
    fireEvent.change(input, { target: { files: [damaged] } })
    expect((await screen.findByRole('alert')).textContent).toBe('图片无法读取，请换一张有效的图片。')
    expect(selected.getAttribute('aria-pressed')).toBe('true')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('选择茶照片会生成相关主题色，保存后主页显示照片与对应背景', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '清茶' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '清香温和。' } })
    fireEvent.click(screen.getByRole('button', { name: '茶' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '清茶', level: 1 })).toBeTruthy()
    const saved = (client.readDrinks() as DrinkStore).coverFlow[3]
    expect(saved).toMatchObject({ icon: 'tea', image: './images/tea.webp', themeColor: '#E2EADB', accentColor: '#52704B' })
    expect((document.querySelector('.home') as HTMLElement).style.getPropertyValue('--page-bg')).toBe('#E2EADB')
    expect(screen.getByRole('img', { name: '清茶饮品封面' }).getAttribute('src')).toBe('./images/tea.webp')
  })
  it('饮品介绍末尾使用一个圆形选色控件、短文本和行内说明', async () => {
    const client = fakeClient()
    await openNewWizard(client)

    const colorField = screen.getByRole('group', { name: '背景颜色' })
    expect(within(colorField).queryByText('自动')).toBeNull()
    expect(within(colorField).queryByText('手动')).toBeNull()
    expect(within(colorField).queryByRole('button', { name: '恢复自动颜色' })).toBeNull()
    expect(colorField.querySelectorAll('input[type="color"]')).toHaveLength(1)
    expect(colorField.querySelector('.color-swatch')).toBeNull()
    const text = within(colorField).getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement
    const wheel = within(colorField).getByLabelText('色轮选择') as HTMLInputElement
    const hint = colorField.querySelector('#background-color-hint') as HTMLElement
    expect(text.value).toBe('#EADCC9')
    expect(wheel.type).toBe('color')
    expect(wheel.value).toBe('#eadcc9')
    expect(text.getAttribute('aria-describedby')).toBe('background-color-hint')
    expect(text.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('背景颜色提供一排八个固定推荐色，选择、手动匹配和非法草稿都同步选中态', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    const colorField = screen.getByRole('group', { name: '背景颜色' })
    const palette = within(colorField).getByRole('group', { name: '推荐颜色' })
    const colors = ['#F6E2C1', '#F2CDC4', '#E0BAA3', '#E4BEC7', '#E5E9DC', '#F2E3CD', '#EDD9D2', '#F8FADB']
    const scrollArea = palette.querySelector('.recommended-colors-scroll')
    const buttons = colors.map((color) => within(palette).getByRole('button', { name: `推荐颜色 ${color}` }))
    const input = within(colorField).getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement
    const wheel = within(colorField).getByLabelText('色轮选择') as HTMLInputElement

    expect(within(palette).getAllByRole('button')).toHaveLength(8)
    expect(scrollArea).not.toBeNull()
    expect(scrollArea?.querySelectorAll('.recommended-color')).toHaveLength(8)
    expect(palette.compareDocumentPosition(wheel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const button of buttons) {
      expect(button.textContent).toBe('')
      expect(button.getAttribute('aria-pressed')).toBe('false')
    }

    fireEvent.click(buttons[0])
    expect(input.value).toBe('#F6E2C1')
    expect(wheel.value).toBe('#f6e2c1')
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true')

    fireEvent.change(input, { target: { value: '#f2cdc4' } })
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false')
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(input, { target: { value: '#123456' } })
    expect(buttons.every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true)
    fireEvent.change(input, { target: { value: 'invalid' } })
    expect(buttons.every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(input.getAttribute('aria-invalid')).toBe('true')

    fireEvent.click(buttons[2])
    expect(input.value).toBe('#E0BAA3')
    expect(wheel.value).toBe('#e0baa3')
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(buttons[2].getAttribute('aria-pressed')).toBe('true')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('有效草稿主题在整个向导实时预览，保存前不写饮品且保存后沿用预览值', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    const wizard = document.querySelector('.drink-wizard') as HTMLElement
    const input = screen.getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement
    const wheel = screen.getByLabelText('色轮选择') as HTMLInputElement
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#eadcc9')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#765037')

    fireEvent.click(screen.getByRole('button', { name: '推荐颜色 #F6E2C1' }))
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#F6E2C1')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#7B6237')
    fireEvent.change(input, { target: { value: 'rgb(229, 233, 220)' } })
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#E5E9DC')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#667B37')
    fireEvent.change(wheel, { target: { value: '#f8fadb' } })
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#F8FADB')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#777B37')

    fireEvent.change(input, { target: { value: 'invalid' } })
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#F8FADB')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#777B37')
    fireEvent.click(screen.getByRole('button', { name: '茶' }))
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#e2eadb')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#52704b')
    fireEvent.click(screen.getByRole('button', { name: '推荐颜色 #F8FADB' }))
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '实时预览' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '先预览，再保存。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#F8FADB')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#777B37')
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#F8FADB')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await screen.findByRole('heading', { name: '实时预览', level: 1 })
    expect((client.readDrinks() as DrinkStore).coverFlow[3]).toMatchObject({
      themeColor: '#F8FADB', accentColor: '#777B37',
      automaticThemeColor: '#E2EADB', automaticAccentColor: '#52704B',
    })
    expect((document.querySelector('.home') as HTMLElement).style.getPropertyValue('--page-bg')).toBe('#F8FADB')
  })
  it('编辑非当前饮品从该草稿开始预览，未保存退出恢复原主题', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '编辑手冲' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    const wizard = document.querySelector('.drink-wizard') as HTMLElement

    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#edd9d2')
    expect(wizard.style.getPropertyValue('--drink-accent')).toBe('#a34f45')
    expect(screen.getByRole('button', { name: '推荐颜色 #EDD9D2' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '推荐颜色 #F2E3CD' }))
    expect(wizard.style.getPropertyValue('--page-bg')).toBe('#F2E3CD')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await screen.findByRole('heading', { name: '整理饮品', level: 1 })
    expect((document.querySelector('.organize-shell') as HTMLElement).style.getPropertyValue('--page-bg')).toBe('#f2e3cd')
    expect((client.readDrinks() as DrinkStore).coverFlow[1].themeColor).toBe('#edd9d2')
  })
  it('同一图标自动配色稳定，切换图标同步更新背景色草稿和自动副本', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    const client = fakeClient()
    await openNewWizard(client)
    const colorInput = screen.getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement

    fireEvent.click(screen.getByRole('button', { name: '茶' }))
    expect(colorInput.value).toBe('#E2EADB')
    expect(screen.getByLabelText('色轮选择')).toHaveProperty('value', '#e2eadb')
    fireEvent.click(screen.getByRole('button', { name: '奶饮' }))
    expect(colorInput.value).toBe('#ECE5DD')
    fireEvent.click(screen.getByRole('button', { name: '茶' }))
    expect(colorInput.value).toBe('#E2EADB')
  })
  it('手动 RGB 背景色规范化为大写 hex，派生强调色且保留自动副本', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '蓝色浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '手动配色。' } })
    const colorField = screen.getByRole('group', { name: '背景颜色' })
    const colorInput = within(colorField).getByRole('textbox', { name: '背景颜色值' })
    fireEvent.change(colorInput, { target: { value: 'rgb(18, 52, 86)' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((client.readDrinks() as DrinkStore).coverFlow[3]).toMatchObject({
      themeColor: '#123456',
      accentColor: '#37597B',
      automaticThemeColor: '#EADCC9',
      automaticAccentColor: '#765037',
    })
  })
  it('色轮与文本共用颜色状态，重新选择图标会更新为对应自动色', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    const colorField = screen.getByRole('group', { name: '背景颜色' })
    const text = within(colorField).getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement
    const wheel = within(colorField).getByLabelText('色轮选择') as HTMLInputElement

    fireEvent.change(wheel, { target: { value: '#a1b2c3' } })
    expect(text.value).toBe('#A1B2C3')
    expect(wheel.value).toBe('#a1b2c3')
    fireEvent.click(screen.getByRole('button', { name: '茶' }))
    expect(text.value).toBe('#E2EADB')
    expect(wheel.value).toBe('#e2eadb')
    expect(within(colorField).queryByRole('button', { name: '恢复自动颜色' })).toBeNull()
    expect(within(colorField).queryByText('自动')).toBeNull()
    expect(within(colorField).queryByText('手动')).toBeNull()
  })
  it('非法背景色保留草稿并阻止 KV 写入，改为合法 hex 后清除错误并保存', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '配色浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '手动配色。' } })
    const input = screen.getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'rgb(256, 0, 0)' } })

    expect(input.value).toBe('rgb(256, 0, 0)')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe('background-color-error')
    expect(screen.getByRole('alert').textContent).toBe('请输入 #RRGGBB 或 rgb(R, G, B)，RGB 通道须为 0–255 的整数。')
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    const correctedInput = screen.getByRole('textbox', { name: '背景颜色值' }) as HTMLInputElement
    fireEvent.change(correctedInput, { target: { value: '#aBcDeF' } })
    expect(correctedInput.getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((client.readDrinks() as DrinkStore).coverFlow[3].themeColor).toBe('#ABCDEF')
  })
  it('一句话介绍只保留两行输入高度', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).rows).toBe(2)
  })
  it('标签提示明确支持中英文逗号和顿号', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    const tags = screen.getByLabelText('标签')
    expect(tags.getAttribute('placeholder')).toContain('逗号')
    expect(tags.getAttribute('placeholder')).toContain('顿号')
    expect(screen.getByText('支持中英文逗号和顿号，仅用于饮品信息展示')).toBeTruthy()
  })
  it('名称、介绍和标签随右侧中繁EN tab 一起切换，完整语言可设为默认', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    fireEvent.click(screen.getByRole('checkbox', { name: '支持多种语言展示' }))
    const chinese = screen.getByRole('tab', { name: '中文内容' })
    const traditional = screen.getByRole('tab', { name: '繁體中文内容' })
    const english = screen.getByRole('tab', { name: '英文内容' })
    expect([chinese, traditional, english].map((button) => button.querySelector('.language-check') !== null)).toEqual([false, false, false])
    expect(screen.queryByLabelText('默认介绍语言')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect((screen.getByRole('button', { name: '默认语言' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '中文饮品' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '中文介绍内容' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '柔和、小杯' } })
    expect(chinese.querySelector('.language-check')).not.toBeNull()
    expect((screen.getByRole('button', { name: '默认语言' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(english)
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('')
    expect((screen.getByLabelText('标签') as HTMLInputElement).value).toBe('')
    expect(english.querySelector('.language-check')).toBeNull()
    expect((screen.getByRole('button', { name: '设为默认' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: 'English drink' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: 'English introduction' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: 'Smooth, Small' } })
    expect(english.querySelector('.language-check')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '设为默认' }))
    expect((screen.getByRole('button', { name: '默认语言' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(traditional)
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('')
    expect((screen.getByLabelText('标签') as HTMLInputElement).value).toBe('')
    expect(traditional.querySelector('.language-check')).toBeNull()
    fireEvent.click(chinese)
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('中文饮品')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('中文介绍内容')
    expect((screen.getByLabelText('标签') as HTMLInputElement).value).toBe('柔和、小杯')
    fireEvent.click(english)
    expect((screen.getByRole('button', { name: '默认语言' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('三个文字字段与竖排语言 tab 组成同一面板，图标位于面板之外', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    fireEvent.click(screen.getByRole('checkbox', { name: '支持多种语言展示' }))

    const panel = screen.getByRole('tabpanel')
    const languageGroup = screen.getByRole('tablist', { name: '内容语言' })
    const defaultLanguage = screen.getByRole('button', { name: '默认语言' })
    const iconPicker = screen.getByRole('group', { name: '饮品图标' })

    expect(panel.contains(screen.getByLabelText('饮品名称'))).toBe(true)
    expect(panel.contains(screen.getByLabelText('一句话介绍'))).toBe(true)
    expect(panel.contains(screen.getByLabelText('标签'))).toBe(true)
    expect(panel.contains(languageGroup)).toBe(false)
    expect(panel.contains(iconPicker)).toBe(false)
    expect(defaultLanguage.closest('.content-language-controls')?.contains(languageGroup)).toBe(true)
  })
  it('新建和多语言默认语言只要求名称，介绍与标签可为空', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '多语言饮品' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '支持多种语言展示' }))
    const english = screen.getByRole('tab', { name: '英文内容' })
    fireEvent.click(english)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: 'Gentle daily cup' } })

    expect(english.querySelector('.language-check')).not.toBeNull()
    const setDefault = screen.getByRole('button', { name: '设为默认' }) as HTMLButtonElement
    expect(setDefault.disabled).toBe(false)
    fireEvent.click(setDefault)
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '多语言饮品', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[3]).toMatchObject({
      translations: {
        zh: { name: '多语言饮品', tags: [] },
        en: { name: 'Gentle daily cup', tags: [] },
      },
      defaultLanguage: 'en',
    })
  })
  it('第二步使用有边界的配方滑杆和粉碗选择，往返不丢参数', async () => {
    const client = fakeClient()
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const dose = screen.getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement
    const yieldSlider = screen.getByRole('slider', { name: '液量（克）' }) as HTMLInputElement
    const temperature = screen.getByRole('slider', { name: '水温（°C）' }) as HTMLInputElement
    expect([dose.min, dose.max, dose.value]).toEqual(['0.1', '40', '18'])
    expect([yieldSlider.min, yieldSlider.max, yieldSlider.value]).toEqual(['0', '400', '36'])
    expect([temperature.min, temperature.max, temperature.value]).toEqual(['20', '100', '93'])
    expect(screen.queryByRole('slider', { name: '最低水温（°C）' })).toBeNull()
    expect(screen.queryByRole('slider', { name: '最高水温（°C）' })).toBeNull()

    fireEvent.change(dose, { target: { value: '20' } })
    fireEvent.change(yieldSlider, { target: { value: '48' } })
    fireEvent.change(temperature, { target: { value: '96' } })
    expect(temperature.value).toBe('96')
    fireEvent.change(dose, { target: { value: '1000' } })
    expect(dose.value).toBe('40')
    fireEvent.change(dose, { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'filter3 粉碗' }))
    expect(screen.getByRole('button', { name: 'filter3 粉碗' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '其他粉碗' }))
    const basketNote = screen.getByLabelText('其他粉碗名称') as HTMLInputElement
    fireEvent.change(basketNote, { target: { value: '20g 竞赛粉碗' } })
    expect(basketNote.value).toBe('20g 竞赛粉碗')
    const basketPicker = document.querySelector('.recipe-basket')
    const basketField = basketNote.closest('.basket-note')
    const recommendedTime = screen.getByRole('group', { name: '推荐萃取时间' })
    expect(basketPicker?.nextElementSibling).toBe(basketField)
    expect(basketField?.nextElementSibling).toBe(recommendedTime)
    expect(recommendedTime.nextElementSibling).toBe(screen.getByLabelText('配方备注').closest('.recipe-notes'))

    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    expect(await screen.findByRole('heading', { name: '选一条合适的曲线' })).toBeTruthy()
    expect(screen.getByText('3 / 3')).toBeTruthy()
    expect(screen.getByRole('button', { name: '保存饮品' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '另存为' })).toBeNull()
    expect(screen.queryByRole('button', { name: '应用到咖啡机' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '02配方信息' }))
    expect((screen.getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement).value).toBe('20')
    expect((screen.getByRole('slider', { name: '液量（克）' }) as HTMLInputElement).value).toBe('48')
    expect((screen.getByRole('slider', { name: '水温（°C）' }) as HTMLInputElement).value).toBe('96')
    expect(screen.getByRole('button', { name: '其他粉碗' }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByLabelText('其他粉碗名称') as HTMLInputElement).value).toBe('20g 竞赛粉碗')
  })
  it('配方滑杆提供独立加减按钮，粉量和液量可按 0.1g 精调、保存并回读', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '柔和一点，适合慢慢喝。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const recipePanel = screen.getByRole('heading', { name: '这杯怎么做？' }).closest('section') as HTMLElement
    const dose = within(recipePanel).getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement
    const yieldSlider = within(recipePanel).getByRole('slider', { name: '液量（克）' }) as HTMLInputElement
    expect([dose.type, dose.step]).toEqual(['range', '0.1'])
    expect([yieldSlider.type, yieldSlider.step]).toEqual(['range', '0.1'])
    fireEvent.click(within(recipePanel).getByRole('button', { name: '增加粉量（克）' }))
    fireEvent.click(within(recipePanel).getByRole('button', { name: '增加液量（克）' }))
    expect(dose.value).toBe('18.1')
    expect(yieldSlider.value).toBe('36.1')
    expect(within(recipePanel).getByRole('button', { name: '减少粉量（克）' })).toBeTruthy()
    expect(within(recipePanel).getByRole('button', { name: '增加水温（°C）' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((client.readDrinks() as DrinkStore).coverFlow[3]).toEqual(expect.objectContaining({ doseGrams: 18.1, yieldGrams: 36.1 }))

    fireEvent.click(await screen.findByRole('button', { name: '编辑早安浓缩' }))
    fireEvent.click(await screen.findByRole('button', { name: '02配方信息' }))
    expect((screen.getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement).value).toBe('18.1')
    expect((screen.getByRole('slider', { name: '液量（克）' }) as HTMLInputElement).value).toBe('36.1')
  })
  it('配方页不提供烘焙度配置，编辑保存保留旧饮品烘焙度', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => (
        index === 0 ? { ...drink, roastLevel: 'extra-dark' as const } : drink
      )),
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '02配方信息' }))

    expect(screen.queryByRole('slider', { name: '烘焙度' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((client.readDrinks() as DrinkStore).coverFlow[0].roastLevel).toBe('extra-dark')
  })
  it('旧配方超出滑杆范围时不预改值，保存返回配方步骤并在修正前阻止写入', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        { ...DEFAULT_DRINK_STORE.coverFlow[0], doseGrams: 45, yieldGrams: 500 },
        ...DEFAULT_DRINK_STORE.coverFlow.slice(1),
      ],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Default/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect((await screen.findByRole('alert')).textContent).toBe('粉量需为 0.1–40 克，液量需为 0–400 克，请修正后再保存。')
    expect(screen.getByText('2 / 3')).toBeTruthy()
    const dose = screen.getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement
    const yieldSlider = screen.getByRole('slider', { name: '液量（克）' }) as HTMLInputElement
    expect(document.querySelector('output[for="drink-dose"]')?.textContent).toBe('45g')
    expect(document.querySelector('output[for="drink-yield"]')?.textContent).toBe('500g')
    expect([dose.min, dose.max, yieldSlider.min, yieldSlider.max]).toEqual(['0.1', '40', '0', '400'])
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.change(dose, { target: { value: '0.1' } })
    fireEvent.change(yieldSlider, { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[0]).toMatchObject({ doseGrams: 0.1, yieldGrams: 0 })
  })
  it('编辑未触碰标签时保留原标签数组，明确编辑后才按分隔符重新解析', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    const original = {
      ...DEFAULT_DRINK_STORE.coverFlow[0],
      translations: {
        ...DEFAULT_DRINK_STORE.coverFlow[0].translations,
        zh: { ...DEFAULT_DRINK_STORE.coverFlow[0].translations.zh, tags: ['柑橘, 花香', '小杯'] },
      },
    }
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [original, ...DEFAULT_DRINK_STORE.coverFlow.slice(1)],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '晚间浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Default/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '晚间浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[0].translations.zh?.tags).toEqual(['柑橘, 花香', '小杯'])

    fireEvent.click(screen.getByRole('button', { name: '编辑晚间浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '明亮, 花香、小杯' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '晚间浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[0].translations.zh?.tags).toEqual(['明亮', '花香', '小杯'])
  })
  it('编辑时可清空介绍和全部标签，主页与整理页保留空内容布局区域', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '  \n  ' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[0].translations.zh).toEqual({ name: '浓缩', tags: [] })
    const activeCard = document.querySelector('.drink-card.active')
    const homeDescription = activeCard?.querySelector('.drink-title p')
    const homeTags = activeCard?.querySelector('.drink-tags')
    expect(homeDescription).not.toBeNull()
    expect(homeDescription?.textContent).toBe('')
    expect(homeTags).not.toBeNull()
    expect(homeTags?.children).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    const organizeCard = await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    const organizeDescription = organizeCard.querySelector('.organize-card-copy p')
    expect(organizeDescription).not.toBeNull()
    expect(organizeDescription?.textContent).toBe('')
  })
  it('无关编辑不会丢弃非自定义粉碗上已有的 basketNote', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        { ...DEFAULT_DRINK_STORE.coverFlow[0], basket: 'standard' as const, basketNote: '18g 精密粉碗（旧备注）' },
        ...DEFAULT_DRINK_STORE.coverFlow.slice(1),
      ],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '保留备注' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Default/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '保留备注', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[0]).toMatchObject({
      basket: 'standard',
      basketNote: '18g 精密粉碗（旧备注）',
    })
  })
  it('推荐萃取时间默认未设置，开启后可用双滑杆及加减按钮调整并保存', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '日常浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '适合每天饮用。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const range = screen.getByRole('group', { name: '推荐萃取时间' })
    const enabled = within(range).getByRole('checkbox', { name: '启用推荐萃取时间' }) as HTMLInputElement
    expect(enabled.checked).toBe(false)
    expect(within(range).queryByRole('slider', { name: '下限（秒）' })).toBeNull()
    expect(within(range).queryByRole('slider', { name: '上限（秒）' })).toBeNull()
    fireEvent.click(enabled)
    const increaseMin = within(range).getByRole('button', { name: '增加下限（秒）' })
    const decreaseMax = within(range).getByRole('button', { name: '减少上限（秒）' })
    const min = within(range).getByRole('slider', { name: '下限（秒）' }) as HTMLInputElement
    const max = within(range).getByRole('slider', { name: '上限（秒）' }) as HTMLInputElement
    expect([min.value, max.value]).toEqual(['20', '40'])
    expect(within(range).getAllByText('秒')).toHaveLength(2)
    expect(within(range).queryByText('wizard.secondsUnit')).toBeNull()
    for (let index = 0; index < 5; index += 1) {
      fireEvent.click(increaseMin)
      fireEvent.click(decreaseMax)
    }
    expect([min.value, max.value]).toEqual(['25', '35'])
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((client.readDrinks() as DrinkStore).coverFlow[3].recommendedExtractionSeconds).toEqual({ min: 25, max: 35 })
    fireEvent.click(await screen.findByRole('button', { name: '编辑日常浓缩' }))
    fireEvent.click(await screen.findByRole('button', { name: '02配方信息' }))
    const reopened = screen.getByRole('group', { name: '推荐萃取时间' })
    expect((within(reopened).getByRole('checkbox', { name: '启用推荐萃取时间' }) as HTMLInputElement).checked).toBe(true)
    expect((within(reopened).getByRole('slider', { name: '下限（秒）' }) as HTMLInputElement).value).toBe('25')
    expect((within(reopened).getByRole('slider', { name: '上限（秒）' }) as HTMLInputElement).value).toBe('35')
  })
  it('关闭推荐萃取时间会清除草稿，重新开启恢复 20–40 且不保存关闭前的范围', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '日常浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '适合每天饮用。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    const range = screen.getByRole('group', { name: '推荐萃取时间' })
    const enabled = within(range).getByRole('checkbox', { name: '启用推荐萃取时间' }) as HTMLInputElement

    fireEvent.click(enabled)
    fireEvent.change(within(range).getByRole('slider', { name: '下限（秒）' }), { target: { value: '33' } })
    fireEvent.click(enabled)
    expect(enabled.checked).toBe(false)
    expect(within(range).queryByRole('slider')).toBeNull()
    fireEvent.click(enabled)
    expect((within(range).getByRole('slider', { name: '下限（秒）' }) as HTMLInputElement).value).toBe('20')
    expect((within(range).getByRole('slider', { name: '上限（秒）' }) as HTMLInputElement).value).toBe('40')
    fireEvent.click(enabled)
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((client.readDrinks() as DrinkStore).coverFlow[3].recommendedExtractionSeconds).toBeUndefined()
  })
  it('推荐萃取时间允许暂时调成倒序草稿，但保存时拒绝且不写入 KV', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '日常浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '适合每天饮用。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const range = screen.getByRole('group', { name: '推荐萃取时间' })
    fireEvent.click(within(range).getByRole('checkbox', { name: '启用推荐萃取时间' }))
    fireEvent.change(within(range).getByRole('slider', { name: '下限（秒）' }), { target: { value: '35' } })
    fireEvent.change(within(range).getByRole('slider', { name: '上限（秒）' }), { target: { value: '25' } })
    expect((within(range).getByRole('slider', { name: '下限（秒）' }) as HTMLInputElement).value).toBe('35')
    expect((within(range).getByRole('slider', { name: '上限（秒）' }) as HTMLInputElement).value).toBe('25')
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect((await screen.findByRole('alert')).textContent).toBe('推荐萃取时间需为 1–600 秒的整数，且下限不得大于上限。')
    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect((within(screen.getByRole('group', { name: '推荐萃取时间' })).getByRole('slider', { name: '下限（秒）' }) as HTMLInputElement).value).toBe('35')
    expect((within(screen.getByRole('group', { name: '推荐萃取时间' })).getByRole('slider', { name: '上限（秒）' }) as HTMLInputElement).value).toBe('25')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('配方备注作为共享文本保存，主页不显示，重新编辑可回读', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '日常浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '适合每天饮用。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.change(screen.getByLabelText('配方备注'), { target: { value: '  布粉后不要敲打冲煮头。  ' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '日常浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[3].recipeNotes).toBe('布粉后不要敲打冲煮头。')
    expect(screen.queryByText('布粉后不要敲打冲煮头。')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '编辑日常浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '02配方信息' }))
    expect((screen.getByLabelText('配方备注') as HTMLTextAreaElement).value).toBe('布粉后不要敲打冲煮头。')
  })
  it('第三步只列出可用于饮品的真实可见 Profile，支持搜索与选择', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      metadata: { source: 'user' },
      profile: { ...appProfileFixture.profile, title: 'My Filter', beverage_type: 'pourover' },
    }
    const hidden: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      visibility: 'hidden',
      profile: { ...appProfileFixture.profile, title: 'Hidden profile' },
    }
    const cleaning: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000004',
      profile: { ...appProfileFixture.profile, title: 'Cleaning flush', beverage_type: 'cleaning' },
    }
    client.getProfiles.mockResolvedValue([appProfileFixture, custom, hidden, cleaning])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '我的滤泡' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const adaptive = await screen.findByRole('button', { name: /Adaptive v2/ })
    const customButton = screen.getByRole('button', { name: /My Filter/ })
    expect(adaptive.getAttribute('aria-pressed')).toBe('true')
    expect(customButton.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('Hidden profile')).toBeNull()
    expect(screen.queryByRole('button', { name: /Cleaning flush/ })).toBeNull()
    expect(within(adaptive).getByText('Espresso')).toBeTruthy()
    expect(within(customButton).getByText('手冲')).toBeTruthy()
    const shortcuts = screen.getByRole('group', { name: '按萃取类型搜索' })
    const all = within(shortcuts).getByRole('button', { name: '全部' })
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(within(shortcuts).getByRole('button', { name: 'Espresso' })).toBeTruthy()
    expect(within(shortcuts).getByRole('button', { name: '手冲' })).toBeTruthy()
    expect(within(shortcuts).getByRole('button', { name: '校准' })).toBeTruthy()
    expect(within(shortcuts).getByRole('button', { name: '清洁' })).toBeTruthy()
    expect(within(shortcuts).getByRole('button', { name: '手动' })).toBeTruthy()

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索曲线' }), { target: { value: 'my filter' } })
    expect(screen.queryByRole('button', { name: /Adaptive v2/ })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索曲线' }), { target: { value: '手冲' } })
    expect(screen.getByRole('button', { name: /My Filter/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Adaptive v2/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /My Filter/ }))
    expect(screen.getByRole('button', { name: /My Filter/ }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索曲线' }), { target: { value: '' } })
    expect(screen.getByRole('button', { name: /Adaptive v2/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /My Filter/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Espresso' }))
    expect((screen.getByRole('searchbox', { name: '搜索曲线' }) as HTMLInputElement).value).toBe('Espresso')
    expect(screen.getByRole('button', { name: /Adaptive v2/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /My Filter/ })).toBeNull()
    fireEvent.click(within(shortcuts).getByRole('button', { name: '清洁' }))
    expect((screen.getByRole('searchbox', { name: '搜索曲线' }) as HTMLInputElement).value).toBe('清洁')
    expect(screen.getByText('没有找到相关曲线')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Cleaning flush/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Adaptive v2/ })).toBeNull()
    fireEvent.click(all)
    expect((screen.getByRole('searchbox', { name: '搜索曲线' }) as HTMLInputElement).value).toBe('')
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /Adaptive v2/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /My Filter/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Cleaning flush/ })).toBeNull()
  })
  it('第三步复用自由创作的官方中文标题，并保留原始描述', async () => {
    const client = fakeClient()
    const official: ProfileRecord = {
      ...appProfileFixture,
      isDefault: true,
      metadata: { source: 'bundled', filename: 'Default1.json' },
      profile: { ...appProfileFixture.profile, title: 'Default', notes: 'Original notes remain untranslated.' },
    }
    client.getProfiles.mockResolvedValue([official])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '中文曲线' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const card = await screen.findByRole('button', { name: /基本/ })
    expect(within(card).getByText('基本', { exact: true })).toBeTruthy()
    expect(within(card).queryByText('Default', { exact: true })).toBeNull()
    expect(within(card).getByText('Original notes remain untranslated.')).toBeTruthy()
    expect(within(card).queryByText('30 s')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索曲线' }), { target: { value: '基本' } })
    expect(screen.getByRole('button', { name: /基本/ })).toBe(card)
  })
  it('第三步按收藏和本地化显示名排序，显示只读爱心与描述且搜索不改选', async () => {
    const client = fakeClient()
    const profile = (id: string, title: string, notes: string): ProfileRecord => ({
      ...appProfileFixture,
      id,
      metadata: { source: 'user' },
      profile: { ...appProfileFixture.profile, title, notes },
    })
    const zulu = profile('profile:00000000000000000001', 'Zulu', 'Zulu description')
    const alpha = profile('profile:00000000000000000002', 'Alpha', '   ')
    const beta = profile('profile:00000000000000000003', 'Beta', 'Beta description')
    const gamma = profile('profile:00000000000000000004', 'Gamma', 'Gamma description')
    client.getProfiles.mockResolvedValue([zulu, alpha, beta, gamma])
    client.setProfileFavorites({ schemaVersion: 1, ids: [zulu.id, beta.id] })
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '排序饮品' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    await screen.findByRole('button', { name: /Beta/ })
    const cards = () => Array.from(document.querySelectorAll('.wizard-profile')) as HTMLButtonElement[]
    const titles = () => cards().map((card) => card.querySelector('strong')?.textContent)
    await waitFor(() => expect(titles()).toEqual(['Beta', 'Zulu', 'Alpha', 'Gamma']))
    const betaCard = screen.getByRole('button', { name: /Beta/ })
    const zuluCard = screen.getByRole('button', { name: /Zulu/ })
    const alphaCard = screen.getByRole('button', { name: /Alpha/ })
    expect(betaCard.getAttribute('aria-pressed')).toBe('true')
    expect(within(betaCard).getByRole('img', { name: '已收藏' })).toBeTruthy()
    expect(within(zuluCard).getByRole('img', { name: '已收藏' })).toBeTruthy()
    expect(within(betaCard).queryByRole('button')).toBeNull()
    expect(within(alphaCard).queryByRole('img', { name: '已收藏' })).toBeNull()
    expect(within(betaCard).getByText('Beta description')).toBeTruthy()
    expect(within(alphaCard).getByText('暂无描述')).toBeTruthy()
    for (const card of cards()) expect(within(card).queryByText('30 s')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Gamma/ }))
    const search = screen.getByRole('searchbox', { name: '搜索曲线' })
    fireEvent.change(search, { target: { value: 'Alpha' } })
    expect(titles()).toEqual(['Alpha'])
    fireEvent.change(search, { target: { value: '' } })
    expect(titles()).toEqual(['Beta', 'Zulu', 'Alpha', 'Gamma'])
    expect(screen.getByRole('button', { name: /Gamma/ }).getAttribute('aria-pressed')).toBe('true')
  })
  it('第三步各曲线卡片按各自 Profile 绘制通道色长虚线计划预览，无坐标轴', async () => {
    const client = fakeClient()
    const baseStep = appProfileFixture.profile.steps[0]
    const flowProfile: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000021',
      profile: {
        ...appProfileFixture.profile,
        title: 'Flow plan',
        steps: [{ ...baseStep, name: 'Flow', pump: 'flow', transition: 'fast', seconds: 10, flow: 4, pressure: undefined }],
      },
    }
    const pressureProfile: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000022',
      profile: {
        ...appProfileFixture.profile,
        title: 'Pressure plan',
        steps: [{ ...baseStep, name: 'Pressure', pump: 'pressure', transition: 'fast', seconds: 20, pressure: 9, flow: undefined }],
      },
    }
    client.getProfiles.mockResolvedValue([flowProfile, pressureProfile])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '预览饮品' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    const flowCard = await screen.findByRole('button', { name: /Flow plan/ })
    const pressureCard = screen.getByRole('button', { name: /Pressure plan/ })

    for (const card of [flowCard, pressureCard]) {
      const sparkline = within(card).getByRole('img', { name: /曲线预览/ })
      expect(sparkline.querySelectorAll('path')).toHaveLength(2)
      const pressure = sparkline.querySelector('.pressure-path') as SVGPathElement
      const flow = sparkline.querySelector('.flow-path') as SVGPathElement
      expect(pressure.getAttribute('stroke')).toBe('var(--chart-pressure)')
      expect(pressure.getAttribute('stroke-dasharray')).toBe('10 6')
      expect(Number(pressure.getAttribute('stroke-opacity'))).toBe(0.32)
      expect(flow.getAttribute('stroke')).toBe('var(--chart-flow)')
      expect(flow.getAttribute('stroke-dasharray')).toBe('10 6')
      expect(Number(flow.getAttribute('stroke-opacity'))).toBe(0.32)
    }

    const flowSparkline = within(flowCard).getByRole('img', { name: /Flow plan 曲线预览/ })
    expect(flowSparkline.querySelector('.flow-path')?.getAttribute('d')).toBe('M0 68 L720 68')
    expect(flowSparkline.querySelector('.pressure-path')?.getAttribute('d')).toBe('')
    const pressureSparkline = within(pressureCard).getByRole('img', { name: /Pressure plan 曲线预览/ })
    expect(pressureSparkline.querySelector('.pressure-path')?.getAttribute('d')).toBe('M0 79 L720 79')
    expect(pressureSparkline.querySelector('.flow-path')?.getAttribute('d')).toBe('')
  })

  it('第三步 Profile 读取失败会保留向导，并可重新读取', async () => {
    const client = fakeClient()
    client.getProfiles
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    expect((await screen.findByRole('alert')).textContent).toContain('曲线读取失败，请重新读取。')
    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('heading', { name: '新建饮品', level: 1 })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(await screen.findByRole('button', { name: /Adaptive v2/ })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(false)
    expect(client.getProfiles).toHaveBeenCalledTimes(3)
  })
  it('新建保存完整 Drink 到真实 KV，返回主页选中它并由主页同步', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '  早安浓缩  ' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '  柔和一点，适合慢慢喝。  ' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '柔和、小杯, 日常， ' } })
    fireEvent.click(screen.getByRole('button', { name: '珍珠奶茶' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.change(screen.getByRole('slider', { name: '粉量（克）' }), { target: { value: '20' } })
    fireEvent.change(screen.getByRole('slider', { name: '液量（克）' }), { target: { value: '48' } })
    fireEvent.change(screen.getByRole('slider', { name: '水温（°C）' }), { target: { value: '91' } })
    fireEvent.click(screen.getByRole('button', { name: 'filter3 粉碗' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    const store = client.readDrinks() as DrinkStore
    expect(store.coverFlow).toHaveLength(4)
    expect(store.coverFlow.slice(0, 3)).toEqual(DEFAULT_DRINK_STORE.coverFlow)
    const saved = store.coverFlow[3]
    expect(saved).toEqual({
      id: expect.stringMatching(/^custom-/),
      translations: { zh: { name: '早安浓缩', description: '柔和一点，适合慢慢喝。', tags: ['柔和', '小杯', '日常'] } },
      defaultLanguage: 'zh',
      doseGrams: 20,
      yieldGrams: 48,
      temperatureC: 91,
      recipeNotes: '',
      roastLevel: 'medium',
      basket: 'filter3',
      profileId: appProfileFixture.id,
      image: './images/leaf.webp',
      themeColor: '#E0E8D8',
      accentColor: '#52704B',
      automaticThemeColor: '#E0E8D8',
      automaticAccentColor: '#52704B',
      icon: 'leaf',
    })
    expect(await screen.findByRole('heading', { name: '早安浓缩', level: 1 })).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      name: '早安浓缩',
      context: expect.objectContaining({
        targetDoseWeight: 20,
        targetYield: 48,
        extras: { 'easy-mode': expect.objectContaining({ drinkId: saved.id, profileId: appProfileFixture.id }) },
      }),
    })))
    fireEvent.click(screen.getByRole('button', { name: 'ZH' }))
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: '早安浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByText('柔和一点，适合慢慢喝。')).toBeTruthy()
  })
  it('新建名称与库内饮品重复时拒绝保存并返回第一步', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      library: [{
        ...DEFAULT_DRINK_STORE.coverFlow[0],
        id: 'library-copy',
        translations: { zh: { ...DEFAULT_DRINK_STORE.coverFlow[0].translations.zh, name: '早安浓缩' } },
      }],
    })
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '  早安浓缩  ' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '有效的介绍。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect((await screen.findByRole('alert')).textContent).toBe('饮品名称已存在，请换一个。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('已有多语言饮品编辑时自动开启，关闭后保存只保留默认语言内容', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })

    const option = screen.getByRole('checkbox', { name: '支持多种语言展示' }) as HTMLInputElement
    expect(option.checked).toBe(true)
    expect(screen.getByRole('tablist', { name: '内容语言' })).toBeTruthy()
    fireEvent.click(option)
    expect(option.checked).toBe(false)
    expect(screen.queryByRole('tablist', { name: '内容语言' })).toBeNull()
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩')
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    const saved = (client.readDrinks() as DrinkStore).coverFlow[0]
    expect(saved.translations).toEqual({ zh: DEFAULT_DRINK_STORE.coverFlow[0].translations.zh })
    expect(saved.defaultLanguage).toBe('zh')
  })

  it('进入编辑饮品页不自动聚焦名称输入框，用户主动聚焦后仍可编辑', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })

    const name = screen.getByRole('textbox', { name: '饮品名称' })
    expect(document.activeElement).not.toBe(name)
    name.focus()
    expect(document.activeElement).toBe(name)
  })

  it('编辑页左下角提供删除入口，二次确认后物理删除并返回剩余饮品主页', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })

    const footer = document.querySelector('.drink-wizard .wizard-footer') as HTMLElement
    const remove = within(footer).getByRole('button', { name: '删除饮品' })
    expect(footer.querySelector('button')).toBe(remove)
    fireEvent.click(remove)
    const confirmation = await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认删除' }))

    expect(await screen.findByRole('heading', { name: '手冲', level: 1 })).toBeTruthy()
    const saved = client.readDrinks() as DrinkStore
    expect(saved.coverFlow.map((drink) => drink.id)).toEqual(['filter', 'tea'])
    expect(saved.library).toEqual([])
    expect(screen.queryByRole('button', { name: '编辑浓缩' })).toBeNull()
  })
  it('编辑页删除写入失败时明确提示且保留饮品，可在确认框内重试', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '删除饮品' }))
    const confirmation = await screen.findByRole('alertdialog', { name: '删除「浓缩」？' })
    client.setStore.mockRejectedValueOnce(new Error('storage unavailable'))

    fireEvent.click(within(confirmation).getByRole('button', { name: '确认删除' }))

    expect((await screen.findByRole('alert')).textContent).toBe('删除失败，饮品仍保留，请重试。')
    expect(screen.getByRole('heading', { name: '编辑饮品', level: 1 })).toBeTruthy()
    expect(screen.getByRole('alertdialog', { name: '删除「浓缩」？' })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['espresso', 'filter', 'tea'])

    fireEvent.click(within(confirmation).getByRole('button', { name: '确认删除' }))
    expect(await screen.findByRole('heading', { name: '手冲', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow.map((drink) => drink.id)).toEqual(['filter', 'tea'])
  })
  it('编辑入口全量预填当前饮品，保存保留原 id、位置与未编辑元数据', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      profile: { ...appProfileFixture.profile, title: 'Night profile' },
    }
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture, custom])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))

    expect(await screen.findByRole('heading', { name: '编辑饮品', level: 1 })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    expect((screen.getByRole('button', { name: '02配方信息' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '03选择曲线' }) as HTMLButtonElement).disabled).toBe(false)
    expect(document.querySelectorAll('.wizard-steps button > svg')).toHaveLength(3)
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('短短一杯，浓郁而有层次。')
    expect((screen.getByLabelText('标签') as HTMLInputElement).value).toBe('经典、小杯、浓郁')
    expect(screen.queryByRole('button', { name: '默认照片' })).toBeNull()
    expect(screen.getByRole('button', { name: '咖啡杯' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '晚间浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    expect((screen.getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement).value).toBe('18')
    expect((screen.getByRole('slider', { name: '液量（克）' }) as HTMLInputElement).value).toBe('36')
    expect((screen.getByRole('slider', { name: '水温（°C）' }) as HTMLInputElement).value).toBe('93')
    expect(screen.getByRole('button', { name: '标准粉碗' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(screen.getByRole('slider', { name: '粉量（克）' }), { target: { value: '19' } })
    fireEvent.change(screen.getByRole('slider', { name: '液量（克）' }), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: '其他粉碗' }))
    fireEvent.change(screen.getByLabelText('其他粉碗名称'), { target: { value: '  18g 精密粉碗  ' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    expect((await screen.findByRole('button', { name: /Default/ })).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '另存为' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Night profile/ }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    const store = client.readDrinks() as DrinkStore
    expect(store.coverFlow.map((drink) => drink.id)).toEqual(['espresso', 'filter', 'tea'])
    expect(store.coverFlow[0]).toEqual({
      ...DEFAULT_DRINK_STORE.coverFlow[0],
      translations: {
        ...DEFAULT_DRINK_STORE.coverFlow[0].translations,
        zh: { ...DEFAULT_DRINK_STORE.coverFlow[0].translations.zh, name: '晚间浓缩' },
      },
      doseGrams: 19,
      yieldGrams: 40,
      basket: 'custom',
      basketNote: '18g 精密粉碗',
      themeColor: '#F2E3CD',
      accentColor: '#B65C2E',
      automaticThemeColor: '#F2E3CD',
      automaticAccentColor: '#B65C2E',
      profileId: custom.id,
    })
    expect(await screen.findByRole('heading', { name: '晚间浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByText('18g 精密粉碗')).toBeTruthy()
    expect(screen.queryByText('自定义')).toBeNull()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      name: '晚间浓缩',
      context: expect.objectContaining({ extras: { 'easy-mode': expect.objectContaining({ drinkId: 'espresso', profileId: custom.id }) } }),
    })))
  })
  it('编辑绑定非排序首条曲线的饮品时，不点曲线直接保存也保留原绑定', async () => {
    const client = fakeClient()
    const original: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      profile: { ...appProfileFixture.profile, title: 'Night profile' },
    }
    client.getProfiles.mockResolvedValue([appProfileFixture, original])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        { ...DEFAULT_DRINK_STORE.coverFlow[0], profileId: original.id },
        ...DEFAULT_DRINK_STORE.coverFlow.slice(1),
      ],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '晚间浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))

    expect((await screen.findByRole('button', { name: /Night profile/ })).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /Adaptive v2/ }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '晚间浓缩', level: 1 })).toBeTruthy()
    const saved = client.readDrinks() as DrinkStore
    expect(saved.coverFlow[0]?.profileId).toBe(original.id)
    expect(saved.coverFlow[0]?.translations.zh?.name).toBe('晚间浓缩')
  })
  it('主页发现饮品曲线失效时可直达第 3 步，必须显式绑定后才能保存', async () => {
    const client = fakeClient()
    const missingId = 'profile:00000000000000000099'
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        { ...DEFAULT_DRINK_STORE.coverFlow[0], profileId: missingId },
        ...DEFAULT_DRINK_STORE.coverFlow.slice(1),
      ],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)

    const dialog = await screen.findByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })
    expect(within(dialog).getByText('点击萃取按钮时，可能是上一款曲线')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '立即绑定' }))

    expect(await screen.findByRole('heading', { name: '编辑饮品', level: 1 })).toBeTruthy()
    expect(screen.getByText('3 / 3')).toBeTruthy()
    expect(screen.queryByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })).toBeNull()
    expect(screen.getByRole('button', { name: /Adaptive v2/ }).getAttribute('aria-pressed')).toBe('false')
    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(true)
    expect((client.readDrinks() as DrinkStore).coverFlow[0]?.profileId).toBe(missingId)

    fireEvent.click(screen.getByRole('button', { name: /Adaptive v2/ }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[0]?.profileId).toBe(appProfileFixture.id)
    expect(screen.queryByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })).toBeNull()
  })
  it('编辑页发现曲线失效时提示绑定，暂不改选也不能静默保存', async () => {
    const client = fakeClient()
    const missingId = 'profile:00000000000000000099'
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        { ...DEFAULT_DRINK_STORE.coverFlow[0], profileId: missingId },
        ...DEFAULT_DRINK_STORE.coverFlow.slice(1),
      ],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    const homeDialog = await screen.findByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })
    fireEvent.click(within(homeDialog).getByRole('button', { name: '暂不' }))
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))

    const editDialog = await screen.findByRole('alertdialog', { name: '当前饮品曲线无效，是否绑定新曲线？' })
    fireEvent.click(within(editDialog).getByRole('button', { name: '暂不' }))
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '尚未绑定曲线' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(true)
    expect((client.readDrinks() as DrinkStore).coverFlow[0]?.profileId).toBe(missingId)
    expect((client.readDrinks() as DrinkStore).coverFlow[0]?.translations.zh?.name).toBe('浓缩')
  })
  it('编辑当前饮品且未改名时，不被旧数据中的同名记录阻止保存', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      library: [{ ...DEFAULT_DRINK_STORE.coverFlow[0], id: 'legacy-duplicate' }],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.queryByText('饮品名称已存在，请换一个。')).toBeNull()
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.objectContaining({
      coverFlow: expect.arrayContaining([expect.objectContaining({ id: 'espresso', translations: expect.objectContaining({ zh: expect.objectContaining({ name: '浓缩' }) }) })]),
    }))
  })
  it('编辑当前饮品改成其他饮品的名称时仍拒绝保存', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '手冲' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect((await screen.findByRole('alert')).textContent).toBe('饮品名称已存在，请换一个。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('另存为进入副本草稿：不写 KV、回到第 1 步并给所有语言名称加本地化后缀', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '另存为' }))

    expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩（副本）')
    fireEvent.click(screen.getByRole('tab', { name: '繁體中文内容' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('濃縮（副本）')
    fireEvent.click(screen.getByRole('tab', { name: '英文内容' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('Espresso (Copy)')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('副本名与库内饮品冲突时自动编号，三语各自编号', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [
        ...DEFAULT_DRINK_STORE.coverFlow,
        {
          ...DEFAULT_DRINK_STORE.coverFlow[0],
          id: 'existing-copy',
          translations: {
            zh: { ...DEFAULT_DRINK_STORE.coverFlow[0].translations.zh, name: '浓缩（副本）' },
            'zh-Hant': { ...DEFAULT_DRINK_STORE.coverFlow[0].translations['zh-Hant'], name: '濃縮（副本）' },
            en: { ...DEFAULT_DRINK_STORE.coverFlow[0].translations.en, name: 'Espresso (Copy)' },
          },
        },
      ],
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '另存为' }))

    expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩（副本 2）')
    fireEvent.click(screen.getByRole('tab', { name: '繁體中文内容' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('濃縮（副本 2）')
    fireEvent.click(screen.getByRole('tab', { name: '英文内容' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('Espresso (Copy 2)')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('取消另存为回到原编辑草稿且不产生任何写入', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '浓缩改' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '另存为' }))
    expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩改（副本）')
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '完全不同的名字' } })

    fireEvent.click(screen.getByRole('button', { name: '取消另存为' }))

    expect(screen.queryByText('正在另存为副本，原饮品不会被修改。')).toBeNull()
    expect(screen.getByText('3 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '01饮品介绍' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩改')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('副本保存时重新读取饮品库并跨全部语言查重，冲突时明确提示不写 KV', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setDrinks(DEFAULT_DRINK_STORE)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '另存为' }))
    expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '手冲' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '保存副本' }))

    expect((await screen.findByRole('alert')).textContent).toBe('饮品名称已存在，请换一个。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(screen.getByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    expect(client.readDrinks()).toEqual(DEFAULT_DRINK_STORE)
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })
  it('保存副本写入新 id、保留原饮品，显示成功提示后回主页选中副本并同步 Workflow', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '另存为' }))
    expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '保存副本' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    const store = client.readDrinks() as DrinkStore
    expect(store.coverFlow).toHaveLength(4)
    expect(store.coverFlow[0]).toEqual(DEFAULT_DRINK_STORE.coverFlow[0])
    const copy = store.coverFlow[3]
    expect(copy.id).toMatch(/^custom-/)
    expect(copy.id).not.toBe('espresso')
    expect(copy).toEqual(expect.objectContaining({
      translations: expect.objectContaining({
        zh: expect.objectContaining({ name: '浓缩（副本）' }),
        'zh-Hant': expect.objectContaining({ name: '濃縮（副本）' }),
        en: expect.objectContaining({ name: 'Espresso (Copy)' }),
      }),
      image: './images/espresso.webp',
      profileId: defaultHomeProfileFixture.id,
    }))
    expect(await screen.findByText('已保存副本，原饮品未修改。')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '浓缩（副本）', level: 1 })).toBeNull()
    expect(await screen.findByRole('heading', { name: '浓缩（副本）', level: 1 }, { timeout: 4000 })).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      name: '浓缩（副本）',
      context: expect.objectContaining({ extras: { 'easy-mode': expect.objectContaining({ drinkId: copy.id }) } }),
    })))
  })
  it('保存副本在飞与成功提示期间禁止返回、步骤切换和重复提交', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '另存为' }))
    expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    let finishSave: (() => void) | null = null
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => { finishSave = () => resolve() }))
    fireEvent.click(screen.getByRole('button', { name: '保存副本' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))

    expect((screen.getByRole('button', { name: '返回主页' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '01饮品介绍' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '02配方信息' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '上一步' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '保存副本' }) as HTMLButtonElement).disabled).toBe(true)

    finishSave!()
    expect(await screen.findByText('已保存副本，原饮品未修改。')).toBeTruthy()
    expect((screen.getByRole('button', { name: '返回主页' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '01饮品介绍' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('删除饮品在飞期间同样禁止返回与步骤切换', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '删除饮品' }))
    const dialog = await screen.findByRole('alertdialog')
    let finishDelete: (() => void) | null = null
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => { finishDelete = () => resolve() }))
    fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))

    expect((screen.getByRole('button', { name: '返回主页' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '01饮品介绍' }) as HTMLButtonElement).disabled).toBe(true)

    finishDelete!()
    await waitFor(() => expect(screen.queryByRole('heading', { name: '编辑饮品', level: 1 })).toBeNull())
  })
  it('整理页来源保存副本后返回整理页、定位副本且不同步 Workflow', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const scrollIntoView = vi.fn()
    const originalScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      await renderApp(client)
      await screen.findByRole('heading', { name: '浓缩', level: 1 })
      fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
      await screen.findByRole('heading', { name: '整理饮品', level: 1 })
      fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
      await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
      fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
      await screen.findByRole('button', { name: /Adaptive v2/ })
      fireEvent.click(screen.getByRole('button', { name: '另存为' }))
      expect(await screen.findByText('正在另存为副本，原饮品不会被修改。')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
      await screen.findByRole('button', { name: /Adaptive v2/ })
      const workflowCallsBefore = client.putWorkflow.mock.calls.length
      fireEvent.click(screen.getByRole('button', { name: '保存副本' }))

      expect(await screen.findByText('已保存副本，原饮品未修改。')).toBeTruthy()
      expect(await screen.findByRole('heading', { name: '整理饮品', level: 1 }, { timeout: 4000 })).toBeTruthy()
      const store = client.readDrinks() as DrinkStore
      const copy = store.coverFlow[3]
      expect(copy.id).toMatch(/^custom-/)
      await waitFor(() => {
        const located = document.querySelector(`[data-drink-id="${copy.id}"]`)
        expect(located?.className).toContain('is-located')
      })
      expect(scrollIntoView).toHaveBeenCalled()
      expect(client.putWorkflow.mock.calls.length).toBe(workflowCallsBefore)
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView
    }
  })
  it('没有可见曲线或搜索无匹配时显示明确空状态', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))

    expect(await screen.findByText('暂无可用曲线')).toBeTruthy()
    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(true)

    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索曲线' }), { target: { value: '不存在' } })
    expect(screen.getByText('没有找到相关曲线')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Adaptive v2/ })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索曲线' }), { target: { value: '' } })
    expect(screen.getByRole('button', { name: /Adaptive v2/ })).toBeTruthy()
  })
  it('保存写 KV 失败时留在向导显示错误，重试成功才回主页', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '有效的介绍。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    client.setStore.mockRejectedValueOnce(new Error('storage unavailable'))

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect((await screen.findByRole('alert')).textContent).toBe('保存失败，当前更改未生效，请重试。')
    expect(screen.getByRole('heading', { name: '新建饮品', level: 1 })).toBeTruthy()
    expect(client.readDrinks()).toEqual(DEFAULT_DRINK_STORE)
    expect((screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    expect(await screen.findByRole('heading', { name: '早安浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow).toHaveLength(4)
  })
  it('保存期间禁用保存按钮，重复点击不会重复写 KV', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '有效的介绍。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    let finishSave: (() => void) | undefined
    client.setStore.mockImplementationOnce((_namespace: string, _key: string, value: unknown) => new Promise<void>((resolve) => {
      finishSave = () => { client.setDrinks(value); resolve() }
    }))

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    const save = screen.getByRole('button', { name: '保存饮品' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.click(save)
    await waitFor(() => expect(client.setStore).toHaveBeenCalledTimes(1))
    fireEvent.click(save)
    expect(client.setStore).toHaveBeenCalledTimes(1)

    await act(async () => finishSave?.())
    expect(await screen.findByRole('heading', { name: '早安浓缩', level: 1 })).toBeTruthy()
    expect(client.setStore).toHaveBeenCalledTimes(1)
  })
  it('机器接管时隐藏向导，返回后保留当前步骤和全部草稿', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '萃取时的草稿' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '不能丢失的介绍' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.change(screen.getByRole('slider', { name: '粉量（克）' }), { target: { value: '23' } })

    act(() => client.emitSnapshot({ state: 'espresso', substate: 'pouring', timestamp: '2026-11-15T08:00:00.000Z' }))
    expect(document.querySelector('.extraction-shell')).not.toBeNull()
    expect(document.querySelector('.drink-wizard')).not.toBeNull()
    expect((document.querySelector('.app-view > div') as HTMLElement).hidden).toBe(true)
    expect(screen.queryByRole('slider', { name: '粉量（克）' })).toBeNull()

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-15T08:00:30.000Z' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回新建饮品' }))
    expect((screen.getByRole('slider', { name: '粉量（克）' }) as HTMLInputElement).value).toBe('23')
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '01饮品介绍' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('萃取时的草稿')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('不能丢失的介绍')
  })
  it('保存前重新校验名称和标签边界，修正后才能写入', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '有效的介绍。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    fireEvent.click(screen.getByRole('button', { name: '01饮品介绍' }))
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect((await screen.findByRole('alert')).textContent).toBe('给这杯饮品起个名字吧。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: Array.from({ length: 13 }, (_, index) => `标签${index + 1}`).join('、') } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    expect((await screen.findByRole('alert')).textContent).toBe('最多 12 个标签，每个不超过 24 个字符。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '柔和、小杯' } })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    expect(await screen.findByRole('heading', { name: '早安浓缩', level: 1 })).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow[3].translations.zh?.tags).toEqual(['柔和', '小杯'])
  })
  it('离开向导后，晚到的保存读取不会继续写入或触发跳转', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await openNewWizard(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '不应晚到的保存' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '有效的介绍。' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    let finishRead: (() => void) | undefined
    client.getStore.mockImplementationOnce(() => new Promise((resolve) => {
      finishRead = () => resolve(DEFAULT_DRINK_STORE)
    }))

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    expect(await screen.findByRole('main', { name: '咖啡机已休眠' })).toBeTruthy()
    await act(async () => finishRead?.())

    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
    expect(screen.getByRole('main', { name: '咖啡机已休眠' })).toBeTruthy()
    expect(client.readDrinks()).toEqual(DEFAULT_DRINK_STORE)
  })
})

describe('P05 饮品分享', () => {
  async function openEditWizardAtStep3(client: ReturnType<typeof fakeClient>) {
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
  }

  async function openNewWizardForShare(client: ReturnType<typeof fakeClient>) {
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })
  }

  it('主页编辑按钮首次出现即可打开对应饮品，不依赖后续状态回传', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const { container } = await renderApp(client)
    let notifyClicked: (() => void) | undefined
    const clicked = new Promise<void>((resolve) => { notifyClicked = resolve })
    const observer = new MutationObserver(() => {
      const button = Array.from(container.querySelectorAll('button'))
        .find((candidate) => candidate.getAttribute('aria-label') === '编辑浓缩')
      if (!button) return
      observer.disconnect()
      fireEvent.click(button)
      notifyClicked?.()
    })
    try {
      observer.observe(container, { childList: true, subtree: true })
      await clicked
      expect(await screen.findByRole('heading', { name: '编辑饮品', level: 1 })).toBeTruthy()
      expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('浓缩')
    } finally {
      observer.disconnect()
    }
  })

  it('编辑向导第 3 步本机分享饮品：写入小快照并打开系统浏览器，不谎报已保存', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openEditWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    expect(within(dialog).getByText('浓缩')).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))

    await waitFor(() => expect(client.openExternal).toHaveBeenCalledTimes(1))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    expect(snapshot!.expiresAt - snapshot!.createdAt).toBe(10 * 60 * 1000)
    expect(snapshot!.fileName).toMatch(/^浓缩-\d{8}-\d{6}\.easymode-drink\.json$/)
    expect(snapshot!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    const url = new URL(client.openExternal.mock.calls[0][0] as string)
    expect(url.origin).toBe('http://127.0.0.1:24800')
    expect(url.searchParams.get('share')).toBe(snapshot!.token)
    const share = JSON.parse(snapshot!.payload) as Record<string, unknown>
    expect(share.format).toBe('easy-mode-drink')
    expect(share.schemaVersion).toBe(1)
    const drink = share.drink as Record<string, unknown>
    expect(drink.id).toBeUndefined()
    expect(drink.image).toBeUndefined()
    expect(drink.profileId).toBeUndefined()
    expect((drink.translations as Record<string, { name?: string }>).zh?.name).toBe('浓缩')
    expect(drink.doseGrams).toBe(18)
    expect((share.profile as Record<string, unknown>).title).toBe('Default')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    expect(await within(dialog).findByText('已打开系统浏览器，请在浏览器中完成下载。')).toBeTruthy()
    expect(within(dialog).queryByText('分享文件已保存。')).toBeNull()
    expect(screen.getByRole('dialog', { name: '分享饮品' })).toBeTruthy()
  })

  it('分享与手机录入对话框带矮视口滚动标记，二维码不会被裁剪', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openEditWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const shareDialog = await screen.findByRole('dialog', { name: '分享饮品' })
    expect(shareDialog.classList.contains('dialog-scrollable')).toBe(true)
    fireEvent.click(within(shareDialog).getByRole('button', { name: '关闭分享' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '分享饮品' })).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: '手机录入' }))
    const phoneDialog = await screen.findByRole('dialog', { name: '手机录入' })
    expect(phoneDialog.classList.contains('dialog-scrollable')).toBe(true)
  })

  it('本机分享时 Skin 服务不可用则报错，不写快照也不打开浏览器', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: false, port: null })
    await openEditWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe('分享失败，请重试。')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'shareDownload', expect.anything())
    expect(client.openExternal).not.toHaveBeenCalled()
    expect((within(dialog).getByRole('button', { name: /保存分享文件到本地/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('系统浏览器打开失败时显示错误并保留对话框，可重试', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    client.openExternal.mockImplementation(() => { throw new Error('denied') })
    await openEditWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe('分享失败，请重试。')
    expect(screen.getByRole('dialog', { name: '分享饮品' })).toBeTruthy()
    expect(within(dialog).queryByText('分享文件已保存。')).toBeNull()
    expect((within(dialog).getByRole('button', { name: /保存分享文件到本地/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('保存进行中禁用分享入口，分享草稿校验失败回到对应步骤', async () => {
    const client = fakeClient()
    await openEditWizardAtStep3(client)
    let finishWrite: (() => void) | undefined
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => { finishWrite = resolve }))

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect((screen.getByRole('button', { name: '分享饮品' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => finishWrite?.())
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
  })

  it('新建草稿无介绍和标签时仍可保存分享文件，空介绍不会写入分享内容', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openNewWizardForShare(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '  \n  ' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))

    await waitFor(() => expect(client.openExternal).toHaveBeenCalledTimes(1))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    const share = JSON.parse(snapshot!.payload) as { drink: { translations: { zh: { name: string; description?: string; tags: string[] } } } }
    expect(share.drink.translations.zh).toEqual({ name: '早安浓缩', tags: [] })
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('扫码下载同样接受只有名称的草稿并生成有效快照', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openNewWizardForShare(client)
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '早安浓缩' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码下载/ }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'shareDownload', expect.anything()))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    const share = JSON.parse(snapshot!.payload) as { drink: { translations: { zh: { name: string; description?: string; tags: string[] } } } }
    expect(share.drink.translations.zh).toEqual({ name: '早安浓缩', tags: [] })
    expect(within(dialog).queryByRole('alert')).toBeNull()
    expect(await within(dialog).findByRole('img', { name: '下载二维码' })).toBeTruthy()
  })

  it('手机扫码下载：写入 10 分钟固定快照并显示二维码，新分享使旧快照失效', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openEditWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码下载/ }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'shareDownload', expect.anything()))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    expect(snapshot!.expiresAt - snapshot!.createdAt).toBe(10 * 60 * 1000)
    expect(snapshot!.fileName).toMatch(/^浓缩-\d{8}-\d{6}\.easymode-drink\.json$/)
    expect(snapshot!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    const share = JSON.parse(snapshot!.payload) as { format: string; profile: { title: string }; drink: { translations: { zh: { name: string } } } }
    expect(share.format).toBe('easy-mode-drink')
    expect(share.profile.title).toBe('Default')
    expect(share.drink.translations.zh.name).toBe('浓缩')
    expect(client.openExternal).not.toHaveBeenCalled()

    const qr = await within(dialog).findByRole('img', { name: '下载二维码' })
    expect(qr.querySelector('svg')).not.toBeNull()
    expect(within(dialog).getByText(snapshot!.fileName)).toBeTruthy()
    expect(within(dialog).getByText(/10 分钟内可重复下载/)).toBeTruthy()

    const firstToken = snapshot!.token
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码下载/ }))
    await waitFor(() => {
      const next = parseShareSnapshot(client.readShareDownload())
      expect(next).not.toBeNull()
      expect(next!.token).not.toBe(firstToken)
    })
  })

  it('宿主未提供下载服务时扫码下载如实报错，不写快照也不显示二维码', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: false, port: null })
    await openEditWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '分享饮品' }))
    const dialog = await screen.findByRole('dialog', { name: '分享饮品' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码下载/ }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe('分享失败，请重试。')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'shareDownload', expect.anything())
    expect(within(dialog).queryByRole('img', { name: '下载二维码' })).toBeNull()
  })

  it('启动时删除残留的分享快照、录入会话与历史引用，落实重启清理', async () => {
    const client = fakeClient()
    client.setShareDownload({ schemaVersion: 1, token: 'stale-share', createdAt: 1, expiresAt: 2, fileName: 'a.easymode-drink.json', payload: '{}' })
    client.setPhoneEntry({ schemaVersion: 1, token: 'stale-entry', createdAt: 1, expiresAt: 2, status: 'open' })
    await client.setStore('easy-mode', 'historyShare', { schemaVersion: 1, token: 'stale-history', shotId: 'shot-1' })
    await renderApp(client)

    await waitFor(() => expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'shareDownload'))
    expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry')
    expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'historyShare')
  })

  it('无残留会话时启动读取后不发起删除', async () => {
    const client = fakeClient()
    await renderApp(client)

    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'shareDownload'))
    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry'))
    expect(client.deleteStore).not.toHaveBeenCalled()
  })
})

describe('P05 饮品导入', () => {
  function sharedDrinkFile(overrides: { title?: string; name?: string; schemaVersion?: number; format?: string } = {}): string {
    return JSON.stringify({
      format: overrides.format ?? 'easy-mode-drink',
      schemaVersion: overrides.schemaVersion ?? 1,
      drink: {
        translations: { zh: { name: overrides.name ?? '浓缩', description: '朋友分享的浓缩。', tags: ['分享'] } },
        defaultLanguage: 'zh',
        doseGrams: 19,
        yieldGrams: 40,
        temperatureC: 92,
        recipeNotes: '朋友建议 92 度。',
        roastLevel: 'light',
        recommendedExtractionSeconds: { min: 22, max: 35 },
        basket: 'standard',
        icon: 'cup',
        manualColors: { themeColor: '#112233', accentColor: '#445566' },
      },
      profile: {
        version: '2',
        title: overrides.title ?? 'Adaptive v2',
        author: 'Friend',
        notes: '',
        beverage_type: 'espresso',
        steps: [{ name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 92, seconds: 28, volume: 100, weight: 0, flow: 2, pressure: 3 }],
        tank_temperature: 0,
        target_weight: 40,
        target_volume: 40,
        target_volume_count_start: 0,
      },
    })
  }

  function pickShareFile(content: string) {
    const input = screen.getByLabelText('选择分享文件')
    fireEvent.change(input, { target: { files: [new File([content], 'friend.easymode-drink.json', { type: 'application/json' })] } })
  }

  function openLocalImport() {
    fireEvent.click(screen.getByRole('button', { name: '导入分享文件' }))
    fireEvent.click(screen.getByRole('button', { name: /从本机选择文件/ }))
  }

  async function openNewWizardForImport(client: ReturnType<typeof fakeClient>) {
    await openNewWizardAtStep3(client)
  }

  it('导入入口弹出本机与手机扫码两选项，本机选项触发文件选择', async () => {
    const client = fakeClient()
    await openNewWizardForImport(client)
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click')
    try {
      fireEvent.click(screen.getByRole('button', { name: '导入分享文件' }))
      const dialog = await screen.findByRole('dialog', { name: '导入分享文件' })
      expect(within(dialog).getByRole('button', { name: /从本机选择文件/ })).toBeTruthy()
      expect(within(dialog).getByRole('button', { name: /手机扫码导入/ })).toBeTruthy()

      fireEvent.click(within(dialog).getByRole('button', { name: /从本机选择文件/ }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: '导入分享文件' })).toBeNull())
      expect(clickSpy).toHaveBeenCalled()
      // 不创建任何手机会话
      expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything())
    } finally {
      clickSpy.mockRestore()
    }
  })

  it('手机扫码导入选项写入 import 会话并显示二维码，关闭使会话失效', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openNewWizardForImport(client)

    fireEvent.click(screen.getByRole('button', { name: '导入分享文件' }))
    const dialog = await screen.findByRole('dialog', { name: '导入分享文件' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码导入/ }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything()))
    const session = parsePhoneEntrySession(client.readPhoneEntry())
    expect(session).not.toBeNull()
    expect(session!.mode).toBe('import')
    expect(session!.status).toBe('open')
    expect(session!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    expect(session!.initial).toBeUndefined()
    expect(session!.expiresAt - session!.createdAt).toBe(2 * 60 * 60 * 1000)
    const qr = await within(dialog).findByRole('img', { name: '导入二维码' })
    expect(qr.querySelector('svg')).not.toBeNull()
    expect(within(dialog).getByText(/等待手机传回分享文件/)).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: '关闭导入' }))
    await waitFor(() => expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry'))
    expect(screen.queryByRole('dialog', { name: '导入分享文件' })).toBeNull()
    expect(client.readPhoneEntry()).toBeNull()
  })

  it('新建向导第一步导入分享文件后停留在当前步骤并解锁步骤直达', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })

    openLocalImport()
    pickShareFile(sharedDrinkFile({ name: '远方浓缩', title: 'Friend Curve' }))

    // 导入应用后留在第一步，但草稿已完整，步骤直达解锁
    expect((await screen.findByRole('status')).textContent).toContain('已导入饮品内容，保存时将新建曲线「Friend Curve」。')
    expect(screen.getByText('1 / 3')).toBeTruthy()
    const step3 = screen.getByRole('button', { name: '03选择曲线' }) as HTMLButtonElement
    expect(step3.disabled).toBe(false)
    fireEvent.click(step3)
    expect((await screen.findByRole('button', { name: /Adaptive v2/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('false')
  })

  it('手机扫码导入：手机传回分享文件后按本地导入同一路径应用并删除会话', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openNewWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '导入分享文件' }))
    const dialog = await screen.findByRole('dialog', { name: '导入分享文件' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码导入/ }))
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())?.mode).toBe('import'))
    const session = parsePhoneEntrySession(client.readPhoneEntry())!

    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', sharePayload: sharedDrinkFile() })
    })

    // 与本地导入完全相同：同名曲线复用提示 + 重名自动加后缀
    const notice = await screen.findByText(/已导入饮品内容，并使用本机同名曲线「Adaptive v2」/, {}, { timeout: 4500 })
    expect(notice.textContent).toContain('名称与本机饮品重复，已自动改名。')
    expect(screen.queryByRole('dialog', { name: '导入分享文件' })).toBeNull()
    expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry')

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    const store = client.readDrinks() as DrinkStore
    const added = store.coverFlow[store.coverFlow.length - 1]
    expect(added.translations.zh?.name).toBe('浓缩（分享）')
    expect(added.profileId).toBe(appProfileFixture.id)
  })

  it('手机传回损坏内容时按本地导入同一提示拒绝并删除会话', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openNewWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '导入分享文件' }))
    const dialog = await screen.findByRole('dialog', { name: '导入分享文件' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码导入/ }))
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())?.mode).toBe('import'))
    const session = parsePhoneEntrySession(client.readPhoneEntry())!

    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', sharePayload: '{not json' })
    })

    expect(await screen.findByText('分享文件已损坏，无法读取。', {}, { timeout: 4500 })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: '导入分享文件' })).toBeNull()
    expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())
  })

  it('导入有效文件：应用草稿、重名自动加后缀并使用本机同名曲线', async () => {
    const client = fakeClient()
    await openNewWizardForImport(client)

    openLocalImport()
    pickShareFile(sharedDrinkFile())

    const notice = await screen.findByRole('status')
    expect(notice.textContent).toContain('已导入饮品内容，并使用本机同名曲线「Adaptive v2」，文件中的曲线未导入。')
    expect(notice.textContent).toContain('名称与本机饮品重复，已自动改名。')
    expect((screen.getByRole('button', { name: /Adaptive v2/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    const store = client.readDrinks() as DrinkStore
    const added = store.coverFlow[store.coverFlow.length - 1]
    expect(added.translations.zh?.name).toBe('浓缩（分享）')
    expect(added.translations.zh?.description).toBe('朋友分享的浓缩。')
    expect(added.doseGrams).toBe(19)
    expect(added.yieldGrams).toBe(40)
    expect(added.temperatureC).toBe(92)
    expect(added.recipeNotes).toBe('朋友建议 92 度。')
    expect(added.recommendedExtractionSeconds).toEqual({ min: 22, max: 35 })
    expect(added.icon).toBe('cup')
    expect(added.themeColor).toBe('#112233')
    expect(added.accentColor).toBe('#445566')
    expect(added.automaticThemeColor).toBe(automaticDrinkTheme('cup').themeColor.toUpperCase())
    expect(added.profileId).toBe(appProfileFixture.id)
    expect(client.createProfile).not.toHaveBeenCalled()
  })

  it('本机导入先于曲线加载完成时，加载后复用已有同名曲线而不重复创建', async () => {
    const client = fakeClient()
    let resolveWizardProfiles!: (records: ProfileRecord[]) => void
    const wizardProfiles = new Promise<ProfileRecord[]>((resolve) => { resolveWizardProfiles = resolve })
    client.getProfiles
      .mockResolvedValueOnce([defaultHomeProfileFixture])
      .mockReturnValueOnce(wizardProfiles)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })

    openLocalImport()
    pickShareFile(sharedDrinkFile({ name: '远方浓缩', title: 'Adaptive v2' }))
    const firstProfile: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000012',
      profile: { ...appProfileFixture.profile, title: 'A First Profile' },
    }
    await act(async () => {
      resolveWizardProfiles([firstProfile, defaultHomeProfileFixture, appProfileFixture])
      await wizardProfiles
    })

    expect(await screen.findByText(/已导入饮品内容，并使用本机同名曲线「Adaptive v2」/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    expect((screen.getByRole('button', { name: /Adaptive v2/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))

    const store = client.readDrinks() as DrinkStore
    const added = store.coverFlow[store.coverFlow.length - 1]
    expect(added.translations.zh?.name).toBe('远方浓缩')
    expect(added.profileId).toBe(appProfileFixture.id)
    expect(client.createProfile).not.toHaveBeenCalled()
  })

  it('损坏 JSON、错误格式与不支持版本分别给出明确提示，草稿保持不变', async () => {
    const client = fakeClient()
    await openNewWizardForImport(client)

    openLocalImport()
    pickShareFile('{not json')
    expect(await screen.findByText('分享文件已损坏，无法读取。')).toBeTruthy()

    pickShareFile(sharedDrinkFile({ format: 'other-format' }))
    expect(await screen.findByText('这不是 EasyMode 饮品分享文件。')).toBeTruthy()

    pickShareFile(sharedDrinkFile({ schemaVersion: 2 }))
    expect(await screen.findByText('分享文件版本不受支持。')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '01饮品介绍' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('临时饮品')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('本机没有同名曲线时暂存草稿，保存饮品时才创建曲线并绑定', async () => {
    const client = fakeClient()
    const created = { ...appProfileFixture, id: 'profile:00000000000000000099', profile: { ...appProfileFixture.profile, title: 'Friend Curve' } }
    client.createProfile.mockResolvedValue(created)
    await openNewWizardForImport(client)

    openLocalImport()
    pickShareFile(sharedDrinkFile({ title: 'Friend Curve' }))

    const notice = await screen.findByRole('status')
    expect(notice.textContent).toContain('已导入饮品内容，保存时将新建曲线「Friend Curve」。')
    expect(client.createProfile).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    expect(client.createProfile).toHaveBeenCalledTimes(1)
    expect(client.createProfile).toHaveBeenCalledWith(expect.objectContaining({ title: 'Friend Curve', beverage_type: 'espresso' }))
    const store = client.readDrinks() as DrinkStore
    const added = store.coverFlow[store.coverFlow.length - 1]
    expect(added.profileId).toBe('profile:00000000000000000099')
    expect(client.deleteProfile).not.toHaveBeenCalled()
  })

  it('创建曲线成功但饮品写入失败时撤销新建曲线并显示保存失败', async () => {
    const client = fakeClient()
    const created = { ...appProfileFixture, id: 'profile:00000000000000000099', profile: { ...appProfileFixture.profile, title: 'Friend Curve' } }
    client.createProfile.mockResolvedValue(created)
    await openNewWizardForImport(client)

    openLocalImport()
    pickShareFile(sharedDrinkFile({ title: 'Friend Curve' }))
    await screen.findByRole('status')

    client.setStore.mockRejectedValueOnce(new Error('storage unavailable'))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    await waitFor(() => expect(client.deleteProfile).toHaveBeenCalledWith('profile:00000000000000000099'))
    expect(await screen.findByText('保存失败，当前更改未生效，请重试。')).toBeTruthy()
    expect((client.readDrinks() as DrinkStore).coverFlow.some((item) => item.translations.zh?.name === '浓缩（分享）')).toBe(false)
  })

  it('撤销新建曲线也失败时如实提示曲线未撤销', async () => {
    const client = fakeClient()
    const created = { ...appProfileFixture, id: 'profile:00000000000000000099', profile: { ...appProfileFixture.profile, title: 'Friend Curve' } }
    client.createProfile.mockResolvedValue(created)
    client.deleteProfile.mockRejectedValue(new Error('host refused'))
    await openNewWizardForImport(client)

    openLocalImport()
    pickShareFile(sharedDrinkFile({ title: 'Friend Curve' }))
    await screen.findByRole('status')

    client.setStore.mockRejectedValueOnce(new Error('storage unavailable'))
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))

    expect(await screen.findByText('保存失败；已创建的曲线未能撤销，可在自由创作中手动删除。')).toBeTruthy()
  })
})

describe('P05 向导分享导入入口', () => {
  async function openNewWizardStep1(client: ReturnType<typeof fakeClient>) {
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })
  }

  it('导入、手机录入与分享入口在向导第一、二、三步底栏常驻', async () => {
    const client = fakeClient()
    await openNewWizardStep1(client)

    // 第一步：三个入口常驻；曲线加载后自动选中首条，分享即可用
    expect((screen.getByRole('button', { name: '导入分享文件' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '手机录入' }) as HTMLButtonElement).disabled).toBe(false)
    await waitFor(() => expect((screen.getByRole('button', { name: '分享饮品' }) as HTMLButtonElement).disabled).toBe(false))

    // 第二步：仍然常驻
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '临时饮品' } })
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    expect((screen.getByRole('button', { name: '导入分享文件' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '手机录入' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '分享饮品' }) as HTMLButtonElement).disabled).toBe(false)

    // 第三步：保持常驻
    fireEvent.click(screen.getByRole('button', { name: '下一步' }))
    await screen.findByRole('button', { name: /Adaptive v2/ })
    expect((screen.getByRole('button', { name: '导入分享文件' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '手机录入' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '分享饮品' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('没有可用曲线时分享入口禁用并以提示说明原因', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })

    const share = screen.getByRole('button', { name: '分享饮品' }) as HTMLButtonElement
    await waitFor(() => expect(share.disabled).toBe(true))
    expect(share.getAttribute('title')).toBe('选择曲线后即可分享。')
    // 导入与手机录入不受曲线缺失影响
    expect((screen.getByRole('button', { name: '导入分享文件' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: '手机录入' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('P05 手机录入', () => {
  const phoneImage = 'data:image/png;base64,iVBORw0KGgo='

  function phoneDraft() {
    return {
      drink: {
        translations: { zh: { name: '手机浓缩', description: '手机上填写。', tags: ['手机'] } },
        defaultLanguage: 'zh',
        doseGrams: 20,
        yieldGrams: 45,
        temperatureC: 91,
        recipeNotes: '手机备注。',
        roastLevel: 'light',
        recommendedExtractionSeconds: { min: 25, max: 32 },
        basket: 'standard',
        icon: 'tea',
      },
      image: phoneImage,
      profileId: appProfileFixture.id,
    }
  }

  async function openPhoneEntryDialog(client: ReturnType<typeof fakeClient>) {
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openNewWizardAtStep3(client)
    fireEvent.click(screen.getByRole('button', { name: '手机录入' }))
    return screen.findByRole('dialog', { name: '手机录入' })
  }

  async function openEditPhoneEntryDialog(client: ReturnType<typeof fakeClient>) {
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '编辑浓缩' }))
    await screen.findByRole('heading', { name: '编辑饮品', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    fireEvent.click(screen.getByRole('button', { name: '手机录入' }))
    return screen.findByRole('dialog', { name: '手机录入' })
  }

  it('发起手机录入：写入 2 小时 open 会话并显示二维码，initial 预填当前草稿', async () => {
    const client = fakeClient()
    const dialog = await openPhoneEntryDialog(client)

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything()))
    const session = parsePhoneEntrySession(client.readPhoneEntry())
    expect(session).not.toBeNull()
    expect(session!.status).toBe('open')
    expect(session!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    expect(session!.expiresAt - session!.createdAt).toBe(2 * 60 * 60 * 1000)
    expect(session!.initial?.drink.translations.zh?.name).toBe('临时饮品')
    expect(session!.initial?.drink.translations.zh?.description).toBe('临时介绍。')
    expect(session!.initial?.profileId).toBe(appProfileFixture.id)

    const qr = await within(dialog).findByRole('img', { name: '录入二维码' })
    expect(qr.querySelector('svg')).not.toBeNull()
    expect(within(dialog).getByText(/等待手机传回草稿/)).toBeTruthy()
  })

  it('手机传回草稿后应用到向导并删除会话，用户仍需手动保存', async () => {
    const client = fakeClient()
    await openPhoneEntryDialog(client)
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())).not.toBeNull())
    const session = parsePhoneEntrySession(client.readPhoneEntry())!

    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', draft: phoneDraft() })
    })

    expect(await screen.findByText('已收到手机填写的草稿，确认后请保存。', {}, { timeout: 4500 })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: '手机录入' })).toBeNull()
    expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: '01饮品介绍' }))
    expect((screen.getByLabelText('饮品名称') as HTMLInputElement).value).toBe('手机浓缩')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('手机上填写。')
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    expect((screen.getByRole('button', { name: /Adaptive v2/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))
    const store = client.readDrinks() as DrinkStore
    const added = store.coverFlow[store.coverFlow.length - 1]
    expect(added.translations.zh?.name).toBe('手机浓缩')
    expect(added.doseGrams).toBe(20)
    expect(added.yieldGrams).toBe(45)
    expect(added.temperatureC).toBe(91)
    expect(added.recipeNotes).toBe('手机备注。')
    expect(added.recommendedExtractionSeconds).toEqual({ min: 25, max: 32 })
    expect(added.icon).toBe('custom')
    expect(added.image).toBe(phoneImage)
    expect(added.profileId).toBe(appProfileFixture.id)
  })

  it('手机仅修改文字时保留当前图片、手动颜色和原自动配色', async () => {
    const client = fakeClient()
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{
        ...DEFAULT_DRINK_STORE.coverFlow[0],
        themeColor: '#102030',
        accentColor: '#405060',
        automaticThemeColor: '#112131',
        automaticAccentColor: '#415161',
      }, ...DEFAULT_DRINK_STORE.coverFlow.slice(1)],
    })
    await openEditPhoneEntryDialog(client)
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())).not.toBeNull())
    const session = parsePhoneEntrySession(client.readPhoneEntry())!
    const initial = session.initial!
    const draft = {
      ...initial,
      drink: {
        ...initial.drink,
        translations: {
          ...initial.drink.translations,
          zh: { ...initial.drink.translations.zh!, name: '手机仅修改文字' },
        },
      },
    }

    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', draft })
    })
    expect(await screen.findByText('已收到手机填写的草稿，确认后请保存。', {}, { timeout: 4500 })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '保存饮品' }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'drinks', expect.anything()))

    const saved = (client.readDrinks() as DrinkStore).coverFlow[0]
    expect(saved.translations.zh?.name).toBe('手机仅修改文字')
    expect(saved.image).toBe('./images/espresso.webp')
    expect(saved.themeColor).toBe('#102030')
    expect(saved.accentColor).toBe('#405060')
    expect(saved.automaticThemeColor).toBe('#112131')
    expect(saved.automaticAccentColor).toBe('#415161')
  })

  it('手机回传先于曲线加载完成时，加载后仍选择回传曲线而非默认首项', async () => {
    const client = fakeClient()
    let resolveWizardProfiles!: (records: ProfileRecord[]) => void
    const wizardProfiles = new Promise<ProfileRecord[]>((resolve) => { resolveWizardProfiles = resolve })
    client.getProfiles
      .mockResolvedValueOnce([defaultHomeProfileFixture])
      .mockReturnValueOnce(wizardProfiles)
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '临时饮品' } })
    fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '临时介绍。' } })

    fireEvent.click(screen.getByRole('button', { name: '手机录入' }))
    await screen.findByRole('dialog', { name: '手机录入' })
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())).not.toBeNull())
    const session = parsePhoneEntrySession(client.readPhoneEntry())!
    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', draft: phoneDraft() })
    })
    expect(await screen.findByText('已收到手机填写的草稿，确认后请保存。', {}, { timeout: 4500 })).toBeTruthy()

    const firstProfile: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000012',
      profile: { ...appProfileFixture.profile, title: 'A First Profile' },
    }
    await act(async () => {
      resolveWizardProfiles([firstProfile, defaultHomeProfileFixture, appProfileFixture])
      await wizardProfiles
    })
    fireEvent.click(screen.getByRole('button', { name: '03选择曲线' }))
    const selected = await screen.findByRole('button', { name: /Adaptive v2/ })
    await waitFor(() => expect(selected.getAttribute('aria-pressed')).toBe('true'))
    expect((screen.getByRole('button', { name: /A First Profile/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('false')
  })

  it('新建向导第一步手机录入应用草稿后停留在当前步骤并解锁步骤直达', async () => {
    const client = fakeClient()
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('article', { name: '浓缩，当前位置 1' })
    fireEvent.click(screen.getByRole('button', { name: '添加饮品' }))
    await screen.findByRole('heading', { name: '新建饮品', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '手机录入' }))
    await screen.findByRole('dialog', { name: '手机录入' })
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())).not.toBeNull())
    const session = parsePhoneEntrySession(client.readPhoneEntry())!
    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', draft: phoneDraft() })
    })

    expect(await screen.findByText('已收到手机填写的草稿，确认后请保存。', {}, { timeout: 4500 })).toBeTruthy()
    expect(screen.getByText('1 / 3')).toBeTruthy()
    const step3 = screen.getByRole('button', { name: '03选择曲线' }) as HTMLButtonElement
    expect(step3.disabled).toBe(false)
    fireEvent.click(step3)
    expect((await screen.findByRole('button', { name: /Adaptive v2/ }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')
  })

  it('手机录入对话框没有底部取消按钮，右上角 X 关闭并立即使会话失效', async () => {
    const client = fakeClient()
    const dialog = await openPhoneEntryDialog(client)
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything()))

    expect(within(dialog).queryByRole('button', { name: '取消并关闭' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }))

    await waitFor(() => expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry'))
    expect(screen.queryByRole('dialog', { name: '手机录入' })).toBeNull()
    expect(client.readPhoneEntry()).toBeNull()
  })

  it('宿主未提供录入服务时如实报错，不写入会话', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: false, port: null })
    await openNewWizardAtStep3(client)

    fireEvent.click(screen.getByRole('button', { name: '手机录入' }))

    expect(await screen.findByText('无法开始手机录入，请重试。')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything())
    expect(screen.queryByRole('dialog', { name: '手机录入' })).toBeNull()
  })
})

describe('P06 自由创作', () => {
  async function openFree(client: ReturnType<typeof fakeClient>, records: ProfileRecord[] = [appProfileFixture]) {
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getProfiles.mockResolvedValueOnce([defaultHomeProfileFixture, ...records]).mockResolvedValue(records)
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    client.putWorkflow.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '自由创作' }))
    await screen.findByRole('heading', { name: '自由创作', level: 1 })
  }

  function openProfileBasics(dialog: HTMLElement) {
    fireEvent.click(within(dialog).getByRole('button', { name: '01基本信息' }))
  }

  function openProfileStages(dialog: HTMLElement) {
    const stages = within(dialog).getByRole('button', { name: '02萃取阶段' }) as HTMLButtonElement
    if (!stages.disabled) {
      fireEvent.click(stages)
      return
    }
    const name = within(dialog).getByRole('textbox', { name: '曲线名称' }) as HTMLInputElement
    if (!name.value) fireEvent.change(name, { target: { value: 'Stage draft' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }))
  }

  function expectSolidPlanTargets(chart: Element) {
    for (const selector of ['.target-temperature-path', '.target-flow-path', '.target-pressure-path']) {
      const target = chart.querySelector(selector)
      expect(target, selector).not.toBeNull()
      expect(target?.getAttribute('stroke-dasharray'), selector).toBeNull()
      expect(Number(target?.getAttribute('stroke-opacity')), selector).toBe(1)
    }
  }

  function openProfileGlobal(dialog: HTMLElement) {
    const global = within(dialog).getByRole('button', { name: '03全局设定' }) as HTMLButtonElement
    if (!global.disabled) {
      fireEvent.click(global)
      return
    }
    const name = within(dialog).queryByRole('textbox', { name: '曲线名称' }) as HTMLInputElement | null
    if (name && !name.value) fireEvent.change(name, { target: { value: 'Global draft' } })
    const next = within(dialog).queryByRole('button', { name: '下一步' })
    if (next) fireEvent.click(next)
    const remaining = within(dialog).queryByRole('button', { name: '下一步' })
    if (remaining) fireEvent.click(remaining)
  }

  function saveProfileDraft(dialog: HTMLElement) {
    const global = within(dialog).getByRole('button', { name: '03全局设定' }) as HTMLButtonElement
    if (!global.disabled) fireEvent.click(global)
    const next = within(dialog).queryByRole('button', { name: '下一步' })
    if (next) fireEvent.click(next)
    const remaining = within(dialog).queryByRole('button', { name: '下一步' })
    if (remaining) fireEvent.click(remaining)
    fireEvent.click(within(dialog).getByRole('button', { name: '保存曲线' }))
  }

  function openMaximum(dialog: HTMLElement) {
    openProfileStages(dialog)
    if (within(dialog).queryByRole('region', { name: '阶段 1 Maximum 设置' })) return
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 Maximum' }))
  }

  it('自由创作与曲线弹窗不显示冗余英文 eyebrow 小标题', async () => {
    const client = fakeClient()
    await openFree(client)
    expect(document.querySelector('.free-shell .eyebrow')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    expect(screen.getByRole('dialog', { name: '添加新曲线' }).querySelector('.eyebrow')).toBeNull()
  })

  function measureNotes(element: HTMLElement, scrollHeight: number, clientHeight: number) {
    Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => scrollHeight })
    Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => clientHeight })
    act(() => { window.dispatchEvent(new Event('resize')) })
  }

  it('自由创作 Notes 仅在溢出时提供原位展开，收起后仍保留完整文本', async () => {
    const client = fakeClient()
    const notes = '第一段说明。\n第二段说明。\n第三段说明。\n第四段说明。\n第五段说明。'
    await openFree(client, [{ ...appProfileFixture, profile: { ...appProfileFixture.profile, notes } }])
    const paragraph = document.querySelector('.free-detail-heading p') as HTMLElement

    measureNotes(paragraph, 160, 74)
    const expand = await screen.findByRole('button', { name: '展开曲线说明' })
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(expand)

    const collapse = screen.getByRole('button', { name: '收起曲线说明' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    expect(paragraph.classList).toContain('is-expanded')
    expect(paragraph.textContent).toBe(notes)
    fireEvent.click(collapse)
    expect(screen.getByRole('button', { name: '展开曲线说明' }).getAttribute('aria-expanded')).toBe('false')
    expect(paragraph.classList).not.toContain('is-expanded')

    measureNotes(paragraph, 74, 74)
    await waitFor(() => expect(screen.queryByRole('button', { name: '展开曲线说明' })).toBeNull())
  })

  it('自由创作切换曲线后 Notes 恢复固定收起状态', async () => {
    const client = fakeClient()
    const alpha = namedProfile('profile:00000000000000000002', 'Alpha')
    const beta = namedProfile('profile:00000000000000000003', 'Beta')
    alpha.profile.notes = 'Alpha 长说明'
    beta.profile.notes = 'Beta 长说明'
    await openFree(client, [alpha, beta])

    measureNotes(document.querySelector('.free-detail-heading p') as HTMLElement, 160, 74)
    fireEvent.click(await screen.findByRole('button', { name: '展开曲线说明' }))
    expect(document.querySelector('.free-detail-heading p')?.classList).toContain('is-expanded')

    fireEvent.click(screen.getByRole('option', { name: /Beta/ }))
    expect(document.querySelector('.free-detail-heading p')?.classList).not.toContain('is-expanded')
    expect(document.querySelector('.free-detail-heading p')?.textContent).toBe('Beta 长说明')

    fireEvent.click(screen.getByRole('option', { name: /Alpha/ }))
    expect(document.querySelector('.free-detail-heading p')?.classList).not.toContain('is-expanded')
    measureNotes(document.querySelector('.free-detail-heading p') as HTMLElement, 160, 74)
    expect((await screen.findByRole('button', { name: '展开曲线说明' })).getAttribute('aria-expanded')).toBe('false')
  })

  it('自由创作显示带坐标和计划温度的完整图，并跟随本杯温度覆盖', async () => {
    const client = fakeClient()
    const record: ProfileRecord = {
      ...appProfileFixture,
      profile: {
        ...appProfileFixture.profile,
        steps: [
          { ...appProfileFixture.profile.steps[0], temperature: 90 },
          { ...appProfileFixture.profile.steps[0], temperature: 94 },
        ],
      },
    }
    await openFree(client, [record])
    const detail = screen.getByRole('region', { name: '曲线具体信息' })
    const chart = within(detail).getByRole('img', { name: '计划曲线预览' })
    expect(chart.querySelectorAll('.time-grid').length).toBeGreaterThan(0)
    expect(chart.querySelectorAll('.pressure-tick-label').length).toBeGreaterThan(0)
    expect(chart.querySelector('.target-temperature-path')?.getAttribute('d')).not.toBe('')
    expect(chart.querySelector('.target-flow-path')?.getAttribute('stroke')).toBe('var(--chart-flow)')
    expectSolidPlanTargets(chart)
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).toBe('')
    expect(chart.querySelector('.machine-target-pressure-path')?.getAttribute('d')).toBe('')
    expect(within(detail).getAllByText('计划目标').length).toBeGreaterThan(0)
    expect(within(detail).queryByText('机器目标')).toBeNull()
    const originalTemperaturePath = chart.querySelector('.target-temperature-path')?.getAttribute('d')

    fireEvent.click(screen.getByRole('tab', { name: '本杯萃取温度' }))
    fireEvent.change(screen.getByRole('slider', { name: '本杯萃取温度' }), { target: { value: '96' } })

    expect(chart.querySelector('.target-temperature-path')?.getAttribute('d')).not.toBe(originalTemperaturePath)
    expect(record.profile.steps.map((step) => step.temperature)).toEqual([90, 94])
    expect(client.updateProfile).not.toHaveBeenCalled()
  })

  it('编辑器第②步常驻草稿预览，编辑即时刷新，非法数值隐藏整张图', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileStages(dialog)
    const preview = within(dialog).getByRole('region', { name: '草稿计划预览' })
    const cards = within(dialog).getByRole('list', { name: '阶段卡片' })
    expect(preview.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const chart = within(preview).getByRole('img', { name: '计划曲线预览' })
    expectSolidPlanTargets(chart)
    const initialFlow = chart.querySelector('.target-flow-path')?.getAttribute('d')

    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 泵' }))
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 流速' }), { target: { value: '3.5' } })
    expect(chart.querySelector('.target-flow-path')?.getAttribute('d')).not.toBe(initialFlow)
    expect(client.createProfile).not.toHaveBeenCalled()

    openMaximum(dialog)
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '128' } })
    expect(within(dialog).queryByRole('img', { name: '计划曲线预览' })).toBeNull()
    expect(within(dialog).getByRole('region', { name: '草稿计划预览' }).textContent).toContain('当前草稿包含无效数值，无法预览计划曲线。')
    expect(within(dialog).getByRole('list', { name: '阶段卡片' })).toBeTruthy()

    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '30' } })
    expect(within(dialog).getByRole('img', { name: '计划曲线预览' })).toBeTruthy()
    expect(client.createProfile).not.toHaveBeenCalled()
  })

  it('曲线编辑器按基本信息、萃取阶段、全局设定分步，新建逐步解锁且仅最后一步保存', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    const steps = within(dialog).getByRole('navigation', { name: '曲线编辑步骤' })
    const stages = within(steps).getByRole('button', { name: '02萃取阶段' })
    const global = within(steps).getByRole('button', { name: '03全局设定' })

    expect(within(dialog).getByText('1 / 3')).toBeTruthy()
    expect(within(dialog).getByRole('region', { name: '基本信息' })).toBeTruthy()
    expect(within(dialog).queryByRole('list', { name: '阶段卡片' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: '保存曲线' })).toBeNull()
    expect(stages).toHaveProperty('disabled', true)
    expect(global).toHaveProperty('disabled', true)

    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('请填写曲线名称。')
    expect(within(dialog).getByText('1 / 3')).toBeTruthy()
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: '三步草稿' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线说明' }), { target: { value: '往返后仍保留' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }))

    expect(within(dialog).getByText('2 / 3')).toBeTruthy()
    expect(within(dialog).getByRole('list', { name: '阶段卡片' })).toBeTruthy()
    expect(within(dialog).queryByRole('textbox', { name: '曲线名称' })).toBeNull()
    expect(global).toHaveProperty('disabled', true)
    fireEvent.click(within(dialog).getByRole('button', { name: '上一步' }))
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', '三步草稿')
    expect(within(dialog).getByRole('textbox', { name: '曲线说明' })).toHaveProperty('value', '往返后仍保留')
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }))
    expect(within(dialog).getByText('3 / 3')).toBeTruthy()
    expect(within(dialog).getByRole('region', { name: '全局设定' })).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: '下一步' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: '保存曲线' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '导入曲线' })).toBeTruthy()
  })

  it('编辑与复制已有曲线从基本信息打开但三步均可直达', async () => {
    const client = fakeClient()
    await openFree(client)
    for (const trigger of ['编辑曲线Adaptive v2', '复制并另存为']) {
      fireEvent.click(screen.getByRole('button', { name: trigger }))
      const dialog = screen.getByRole('dialog')
      expect(within(dialog).getByText('1 / 3')).toBeTruthy()
      expect(within(dialog).getByRole('region', { name: '基本信息' })).toBeTruthy()
      openProfileStages(dialog)
      const preview = within(dialog).getByRole('region', { name: '草稿计划预览' })
      expectSolidPlanTargets(within(preview).getByRole('img', { name: '计划曲线预览' }))
      fireEvent.click(within(dialog).getByRole('button', { name: '03全局设定' }))
      expect(within(dialog).getByText('3 / 3')).toBeTruthy()
      expect(within(dialog).getByRole('region', { name: '全局设定' })).toBeTruthy()
      expect(within(dialog).queryByRole('button', { name: '导入曲线' })).toBeNull()
      fireEvent.click(within(dialog).getByRole('button', { name: '返回自由创作' }))
    }
  })

  it('自由创作搜索下不显示萃取类型，底部分享紧邻复制并另存为且位于右下操作组', async () => {
    const client = fakeClient()
    await openFree(client)

    const browser = document.querySelector('.profile-browser') as HTMLElement
    expect(within(browser).getByRole('textbox', { name: '搜索曲线' })).toBeTruthy()
    expect(within(browser).queryByRole('group', { name: '按萃取类型搜索' })).toBeNull()
    const footer = document.querySelector('.free-footer') as HTMLElement
    const actions = within(footer).getAllByRole('button')
    expect(actions.map((action) => action.textContent)).toEqual(['添加新曲线', '分享曲线', '复制并另存为'])
    expect(actions[0].compareDocumentPosition(actions[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(actions[1].parentElement?.classList.contains('save-actions')).toBe(true)
    expect(actions[1].compareDocumentPosition(actions[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('.free-detail-actions')?.querySelector('[aria-label="分享曲线Adaptive v2"]')).toBeNull()
  })

  it('新建曲线后左侧选中并滚动定位到该真实记录', async () => {
    const client = fakeClient()
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    const saved: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile: { ...appProfileFixture.profile, title: 'Zulu Flow' },
    }
    client.createProfile.mockResolvedValue(saved)
    await openFree(client)
    await screen.findByRole('option', { name: /Adaptive v2/ })
    scrollIntoView.mockClear()
    fireEvent.change(screen.getByRole('textbox', { name: '搜索曲线' }), { target: { value: 'Adaptive' } })

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Zulu Flow' } })
    saveProfileDraft(dialog)

    const option = await screen.findByRole('option', { name: /Zulu Flow/ })
    await waitFor(() => expect(option.getAttribute('aria-selected')).toBe('true'))
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }))
    expect(scrollIntoView.mock.instances).toContain(option)
  })

  it('阶段工作区使用不带实色主按钮样式的轻量加号添加按钮', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileStages(dialog)
    const addStage = within(dialog).getByRole('button', { name: '添加阶段' })

    expect(addStage.querySelector('svg')).not.toBeNull()
    expect(addStage.classList).toContain('wizard-action')
    expect(addStage.classList).not.toContain('wizard-next')
  })

  it('曲线编辑器沿用进入前当前饮品的主题背景色', async () => {
    const client = fakeClient()
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{
        ...DEFAULT_DRINK_STORE.coverFlow[0],
        themeColor: '#e5e9dc',
        accentColor: '#39755a',
      }],
    })
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' }) as HTMLElement

    expect(dialog.style.backgroundColor).toBe('rgb(229, 233, 220)')
    expect(dialog.style.getPropertyValue('--drink-accent')).toBe('#39755a')
  })

  it('曲线编辑器在左上角提供返回自由创作，不再使用右上角关闭按钮', async () => {
    const client = fakeClient()
    await openFree(client)
    const trigger = screen.getByRole('button', { name: '添加新曲线' })
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    const header = dialog.querySelector('.profile-editor-header') as HTMLElement
    const back = within(header).getByRole('button', { name: '返回自由创作' })

    expect(header.firstElementChild).toBe(back)
    expect(within(dialog).queryByRole('button', { name: '关闭曲线编辑器' })).toBeNull()
    fireEvent.click(back)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: '自由创作', level: 1 })).toBeTruthy()
    expect(document.activeElement).toBe(trigger)
  })

  it('左侧曲线列表只显示名称，并按名称升序排列', async () => {
    const client = fakeClient()
    const named = (id: string, title: string): ProfileRecord => ({
      ...appProfileFixture,
      id,
      isDefault: false,
      metadata: { source: 'easy-mode', easyModeCategory: '不应出现在列表的分类' },
      profile: { ...appProfileFixture.profile, title, notes: '不应出现在列表的介绍' },
    })
    await openFree(client, [
      named('profile:00000000000000000002', 'Zulu'),
      appProfileFixture,
      named('profile:00000000000000000003', 'Alpha'),
    ])

    const options = screen.getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['Adaptive v2', 'Alpha', 'Zulu'])
    expect(options.every((option) => option.querySelector('small') === null)).toBe(true)
  })

  const namedProfile = (id: string, title: string): ProfileRecord => ({
    ...appProfileFixture,
    id,
    isDefault: false,
    profile: { ...appProfileFixture.profile, title },
  })

  it('进入自由创作默认选中显示排序第一条并立即同步，收藏曲线排在最前', async () => {
    const client = fakeClient()
    const zulu = namedProfile('profile:00000000000000000002', 'Zulu')
    const alpha = namedProfile('profile:00000000000000000003', 'Alpha')
    client.setProfileFavorites({ schemaVersion: 1, ids: [alpha.id] })
    await openFree(client, [zulu, appProfileFixture, alpha])

    const options = screen.getAllByRole('option')
    expect(options.map((option) => option.querySelector('strong')?.textContent)).toEqual(['Alpha', 'Adaptive v2', 'Zulu'])
    expect(screen.getByRole('option', { name: /Alpha/ }).getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Alpha' })))
  })

  it('无收藏时默认选中标题排序第一条而非 API 顺序第一条', async () => {
    const client = fakeClient()
    const zulu = namedProfile('profile:00000000000000000002', 'Zulu')
    const alpha = namedProfile('profile:00000000000000000003', 'Alpha')
    await openFree(client, [zulu, appProfileFixture, alpha])

    expect(screen.getByRole('option', { name: /Adaptive v2/ }).getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Adaptive v2' })))
  })

  it('卡片爱心收藏写入 KV 并立即重排，再次点击取消；详情头部爱心同步同一状态', async () => {
    const client = fakeClient()
    const zulu = namedProfile('profile:00000000000000000002', 'Zulu')
    await openFree(client, [zulu, appProfileFixture])

    const names = () => screen.getAllByRole('option').map((option) => option.querySelector('strong')?.textContent)
    expect(names()).toEqual(['Adaptive v2', 'Zulu'])

    // 卡片上的爱心：收藏 Zulu
    fireEvent.click(screen.getByRole('button', { name: '收藏曲线Zulu' }))
    await waitFor(() => expect(client.readProfileFavorites()).toEqual({ schemaVersion: 1, ids: [zulu.id] }))
    await waitFor(() => expect(names()).toEqual(['Zulu', 'Adaptive v2']))
    // 收藏不改动选中与同步：仍是默认选中的 Adaptive v2
    expect(screen.getByRole('option', { name: /Adaptive v2/ }).getAttribute('aria-selected')).toBe('true')
    expect((screen.getByRole('button', { name: '取消收藏曲线Zulu' })).getAttribute('aria-pressed')).toBe('true')

    // 详情头部爱心与卡片同一状态：选中 Zulu 后两处都显示已收藏
    fireEvent.click(screen.getByRole('option', { name: /Zulu/ }))
    const detail = document.querySelector('.free-detail') as HTMLElement
    expect(within(detail).getByRole('button', { name: '取消收藏曲线Zulu' }).getAttribute('aria-pressed')).toBe('true')

    // 详情头部取消收藏
    fireEvent.click(within(detail).getByRole('button', { name: '取消收藏曲线Zulu' }))
    await waitFor(() => expect(client.readProfileFavorites()).toEqual({ schemaVersion: 1, ids: [] }))
    await waitFor(() => expect(names()).toEqual(['Adaptive v2', 'Zulu']))
  })

  it('非法收藏 KV 按空收藏处理，页面正常加载', async () => {
    const client = fakeClient()
    const zulu = namedProfile('profile:00000000000000000002', 'Zulu')
    client.setProfileFavorites({ schemaVersion: 2, ids: ['profile:00000000000000000002'] })
    await openFree(client, [zulu, appProfileFixture])

    const names = screen.getAllByRole('option').map((option) => option.querySelector('strong')?.textContent)
    expect(names).toEqual(['Adaptive v2', 'Zulu'])
    expect(screen.getByRole('option', { name: /Adaptive v2/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('收藏写入失败保留旧状态并提示，不改变排序', async () => {
    const client = fakeClient()
    const zulu = namedProfile('profile:00000000000000000002', 'Zulu')
    await openFree(client, [zulu, appProfileFixture])

    client.setStore.mockRejectedValueOnce(new Error('storage unavailable'))
    fireEvent.click(screen.getByRole('button', { name: '收藏曲线Zulu' }))
    expect((await screen.findAllByRole('alert')).some((alert) => alert.textContent === '收藏保存失败，请重试。')).toBe(true)
    expect(client.readProfileFavorites()).toBeNull()
    expect(screen.getByRole('button', { name: '收藏曲线Zulu' }).getAttribute('aria-pressed')).toBe('false')
    const names = screen.getAllByRole('option').map((option) => option.querySelector('strong')?.textContent)
    expect(names).toEqual(['Adaptive v2', 'Zulu'])
  })

  it('本机分享曲线：写入官方单条曲线快照并打开系统浏览器，不谎报已保存', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    const custom = namedProfile('profile:00000000000000000002', 'My Flow')
    await openFree(client, [custom, appProfileFixture])

    fireEvent.click(screen.getByRole('option', { name: /My Flow/ }))
    fireEvent.click(screen.getByRole('button', { name: '分享曲线My Flow' }))
    const dialog = await screen.findByRole('dialog', { name: '分享曲线' })
    expect(within(dialog).getByText('My Flow')).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))
    await waitFor(() => expect(client.openExternal).toHaveBeenCalledTimes(1))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    expect(snapshot!.kind).toBe('profile')
    expect(snapshot!.expiresAt - snapshot!.createdAt).toBe(10 * 60 * 1000)
    expect(snapshot!.fileName).toBe('My Flow.json')
    expect(snapshot!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    const url = new URL(client.openExternal.mock.calls[0][0] as string)
    expect(url.origin).toBe('http://127.0.0.1:24800')
    expect(url.searchParams.get('share')).toBe(snapshot!.token)
    // 官方单条 Profile JSON：无私有信封、无 id/metadata 包装。
    const payload = JSON.parse(snapshot!.payload) as Record<string, unknown>
    expect(payload.title).toBe('My Flow')
    expect(payload.format).toBeUndefined()
    expect(payload.schemaVersion).toBeUndefined()
    expect(payload.id).toBeUndefined()
    expect(payload.metadata).toBeUndefined()
    expect(Array.isArray(payload.steps)).toBe(true)

    expect(await within(dialog).findByText('已打开系统浏览器，请在浏览器中完成下载。')).toBeTruthy()
    expect(within(dialog).queryByText('分享文件已保存。')).toBeNull()
    expect(screen.getByRole('dialog', { name: '分享曲线' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'My Flow', level: 2 })).toBeTruthy()
  })

  it('分享曲线内容不含本杯临时参数改动', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    const custom = namedProfile('profile:00000000000000000002', 'My Flow')
    const originalTemperature = custom.profile.steps[0].temperature
    await openFree(client, [custom, appProfileFixture])

    fireEvent.click(screen.getByRole('option', { name: /My Flow/ }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯萃取温度' }))
    fireEvent.change(screen.getByRole('slider', { name: '本杯萃取温度' }), { target: { value: String(originalTemperature + 3) } })

    fireEvent.click(screen.getByRole('button', { name: '分享曲线My Flow' }))
    const dialog = await screen.findByRole('dialog', { name: '分享曲线' })
    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))
    await waitFor(() => expect(client.openExternal).toHaveBeenCalledTimes(1))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    const payload = JSON.parse(snapshot!.payload) as { steps: Array<{ temperature: number }> }
    expect(payload.steps[0].temperature).toBe(originalTemperature)
  })

  it('曲线扫码下载：写入 kind=profile 的 10 分钟快照并显示二维码', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    const custom = namedProfile('profile:00000000000000000002', 'My Flow')
    await openFree(client, [custom, appProfileFixture])

    fireEvent.click(screen.getByRole('option', { name: /My Flow/ }))
    fireEvent.click(screen.getByRole('button', { name: '分享曲线My Flow' }))
    const dialog = await screen.findByRole('dialog', { name: '分享曲线' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码下载/ }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'shareDownload', expect.anything()))
    const snapshot = parseShareSnapshot(client.readShareDownload())
    expect(snapshot).not.toBeNull()
    expect(snapshot!.kind).toBe('profile')
    expect(snapshot!.expiresAt - snapshot!.createdAt).toBe(10 * 60 * 1000)
    expect(snapshot!.fileName).toBe('My Flow.json')
    expect(snapshot!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    const payload = JSON.parse(snapshot!.payload) as { title: string; format?: string }
    expect(payload.title).toBe('My Flow')
    expect(payload.format).toBeUndefined()
    expect(client.openExternal).not.toHaveBeenCalled()

    const qr = await within(dialog).findByRole('img', { name: '下载二维码' })
    expect(qr.querySelector('svg')).not.toBeNull()
    expect(within(dialog).getByText('My Flow.json')).toBeTruthy()
  })

  it('本机分享曲线时 Skin 服务不可用则报错，不写快照也不打开浏览器', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: false, port: null })
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '分享曲线Adaptive v2' }))
    const dialog = await screen.findByRole('dialog', { name: '分享曲线' })
    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe('分享失败，请重试。')
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'shareDownload', expect.anything())
    expect(client.openExternal).not.toHaveBeenCalled()
  })

  it('曲线系统浏览器打开失败时对话框内报错并保留对话框可重试', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    client.openExternal.mockImplementation(() => { throw new Error('denied') })
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '分享曲线Adaptive v2' }))
    const dialog = await screen.findByRole('dialog', { name: '分享曲线' })
    fireEvent.click(within(dialog).getByRole('button', { name: /保存分享文件到本地/ }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe('分享失败，请重试。')
    expect(screen.getByRole('dialog', { name: '分享曲线' })).toBeTruthy()
    expect((within(dialog).getByRole('button', { name: /保存分享文件到本地/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  function pickProfileShareFile(content: string) {
    const input = screen.getByLabelText('选择曲线文件')
    fireEvent.change(input, { target: { files: [new File([content], 'profile.json', { type: 'application/json' })] } })
  }

  it('新建曲线表单提供导入入口：弹出本机与手机扫码两选项，曲线库标题栏不再提供导入', async () => {
    const client = fakeClient()
    await openFree(client, [appProfileFixture])
    expect(screen.queryByRole('button', { name: '导入曲线' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click')
    try {
      fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
      const dialog = await screen.findByRole('dialog', { name: '导入曲线' })
      expect(within(dialog).getByRole('button', { name: /从本机选择文件/ })).toBeTruthy()
      expect(within(dialog).getByRole('button', { name: /手机扫码导入/ })).toBeTruthy()

      fireEvent.click(within(dialog).getByRole('button', { name: /从本机选择文件/ }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: '导入曲线' })).toBeNull())
      expect(clickSpy).toHaveBeenCalled()
      expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything())
      expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
    } finally {
      clickSpy.mockRestore()
    }
  })

  it('新建表单导入与步骤操作组成右侧操作组，保存提示与上一步留在左侧', async () => {
    const client = fakeClient()
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    const footer = editor.querySelector('.profile-editor-footer') as HTMLElement
    const importButton = within(footer).getByRole('button', { name: '导入曲线' })
    const nextButton = within(footer).getByRole('button', { name: '下一步' })
    const actions = importButton.parentElement

    expect(actions).toBe(nextButton.parentElement)
    expect(actions?.classList.contains('save-actions')).toBe(true)
    expect(footer.children).toHaveLength(2)
    expect(footer.firstElementChild?.textContent).toBe('保存后自动选中并同步到咖啡机。')
    expect(footer.lastElementChild).toBe(actions)
    expect(within(footer).queryByRole('button', { name: '保存曲线' })).toBeNull()

    fireEvent.change(within(editor).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Footer draft' } })
    fireEvent.click(nextButton)
    expect(within(footer).getByRole('button', { name: '导入曲线' })).toBeTruthy()
    fireEvent.click(within(footer).getByRole('button', { name: '下一步' }))
    const saveButton = within(footer).getByRole('button', { name: '保存曲线' })
    expect(within(footer).getByRole('button', { name: '导入曲线' }).parentElement).toBe(saveButton.parentElement)
    expect(within(footer).getByRole('button', { name: '上一步' })).toBeTruthy()
  })

  it('编辑与另存副本模式不提供导入入口', async () => {
    const client = fakeClient()
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Adaptive v2' }))
    const editDialog = screen.getByRole('dialog', { name: '编辑曲线' })
    expect(within(editDialog).queryByRole('button', { name: '导入曲线' })).toBeNull()
    fireEvent.click(within(editDialog).getByRole('button', { name: '返回自由创作' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编辑曲线' })).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: '复制并另存为' }))
    const copyDialog = screen.getByRole('dialog', { name: '另存为曲线' })
    expect(within(copyDialog).queryByRole('button', { name: '导入曲线' })).toBeNull()
  })

  it('新建表单本机导入官方单条曲线：填充草稿并停留表单，保存后按既有路径创建', async () => {
    const client = fakeClient()
    const imported = namedProfile('profile:00000000000000000009', 'Imported Flow')
    client.createProfile.mockResolvedValue(imported)
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
    fireEvent.click(screen.getByRole('button', { name: /从本机选择文件/ }))
    pickProfileShareFile(JSON.stringify({ ...appProfileFixture.profile, title: 'Imported Flow' }))

    // 导入只填充草稿：不创建曲线，编辑器保持打开并显示 inline 提示
    expect(await within(editor).findByDisplayValue('Imported Flow')).toBeTruthy()
    expect(within(editor).getByText('1 / 3')).toBeTruthy()
    expect(within(editor).queryByRole('textbox', { name: '阶段 1 名称' })).toBeNull()
    expect(within(editor).getByRole('button', { name: '03全局设定' })).toHaveProperty('disabled', false)
    openProfileStages(editor)
    expect((within(editor).getByRole('textbox', { name: '阶段 1 名称' }) as HTMLInputElement).value).toBe('Extraction')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
    const notice = await within(editor).findByRole('status')
    expect(notice.textContent).toBe('已导入曲线内容，检查后保存。')

    saveProfileDraft(editor)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    const [profile, options] = client.createProfile.mock.calls[0] as [ProfileData, { metadata?: ProfileMetadata } | undefined]
    expect(profile.title).toBe('Imported Flow')
    expect(options?.metadata?.source).toBe('easy-mode')
    await waitFor(() => expect(screen.getByRole('option', { name: /Imported Flow/ }).getAttribute('aria-selected')).toBe('true'))
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Imported Flow' })))
  })

  it('导入与本机曲线同名的分享文件不预改名，保存时按既有查重拦截', async () => {
    const client = fakeClient()
    const existing = namedProfile('profile:00000000000000000002', 'My Flow')
    await openFree(client, [existing, appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
    fireEvent.click(screen.getByRole('button', { name: /从本机选择文件/ }))
    pickProfileShareFile(JSON.stringify({ ...appProfileFixture.profile, title: 'My Flow' }))

    // 不预改名、不提示改名：草稿标题保持文件原标题
    expect(await within(editor).findByDisplayValue('My Flow')).toBeTruthy()
    expect(client.createProfile).not.toHaveBeenCalled()

    saveProfileDraft(editor)
    const error = await within(editor).findByRole('alert')
    expect(error.textContent).toBe('曲线名称已存在，请换一个。')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(client.updateProfile).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
  })

  it('导入宿主整库导出记录数组：表单拒绝批量导入，不改动草稿', async () => {
    const client = fakeClient()
    await openFree(client, [appProfileFixture])

    const records = [
      { id: 'profile:00000000000000000077', profile: { ...appProfileFixture.profile, title: 'First Flow' }, metadata: { source: 'easy-mode', easyModeCategory: '美式', easyModeTags: ['花香'] } },
      { id: 'profile:00000000000000000079', profile: { ...appProfileFixture.profile, title: 'Second Flow' } },
    ]
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
    fireEvent.click(screen.getByRole('button', { name: /从本机选择文件/ }))
    pickProfileShareFile(JSON.stringify(records))

    const error = await within(editor).findByRole('alert')
    expect(error.textContent).toBe('暂不支持批量导入，请选择官方单条曲线文件。')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect((within(editor).getByRole('textbox', { name: '曲线名称' }) as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
  })

  it('导入损坏文件时表单级报错且不改动草稿', async () => {
    const client = fakeClient()
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
    fireEvent.click(screen.getByRole('button', { name: /从本机选择文件/ }))
    pickProfileShareFile('{not json')

    const error = await within(editor).findByRole('alert')
    expect(error.textContent).toBe('文件不是有效的 JSON。')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect((within(editor).getByRole('textbox', { name: '曲线名称' }) as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
  })

  it('手机扫码导入曲线：importKind=profile 会话，手机传回后填充表单并清理会话', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    const created = namedProfile('profile:00000000000000000009', 'Phone Flow')
    client.createProfile.mockResolvedValue(created)
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
    const dialog = await screen.findByRole('dialog', { name: '导入曲线' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码导入/ }))
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything()))
    const session = parsePhoneEntrySession(client.readPhoneEntry())
    expect(session).not.toBeNull()
    expect(session!.mode).toBe('import')
    expect(session!.importKind).toBe('profile')
    expect(session!.status).toBe('open')
    expect(session!.pageBackground).toBe(DEFAULT_DRINK_STORE.coverFlow[0].themeColor)
    const qr = await within(dialog).findByRole('img', { name: '导入二维码' })
    expect(qr.querySelector('svg')).not.toBeNull()

    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session!, status: 'submitted', sharePayload: JSON.stringify({ ...appProfileFixture.profile, title: 'Phone Flow' }) })
    })

    // 手机传回后填充草稿并停留在编辑器，导入对话框关闭，不直接创建曲线
    expect(await within(editor).findByDisplayValue('Phone Flow', {}, { timeout: 4500 })).toBeTruthy()
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '导入曲线' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
    expect(client.deleteStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry')
    const notice = await within(editor).findByRole('status')
    expect(notice.textContent).toBe('已导入曲线内容，检查后保存。')

    saveProfileDraft(editor)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    const [profile] = client.createProfile.mock.calls[0] as [ProfileData]
    expect(profile.title).toBe('Phone Flow')
    await waitFor(() => expect(screen.getByRole('option', { name: /Phone Flow/ }).getAttribute('aria-selected')).toBe('true'))
  })

  it('手机传回损坏曲线文件时导入对话框内报错并保持打开', async () => {
    const client = fakeClient()
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 24800 })
    await openFree(client, [appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.click(within(editor).getByRole('button', { name: '导入曲线' }))
    const dialog = await screen.findByRole('dialog', { name: '导入曲线' })
    fireEvent.click(within(dialog).getByRole('button', { name: /手机扫码导入/ }))
    await waitFor(() => expect(parsePhoneEntrySession(client.readPhoneEntry())?.importKind).toBe('profile'))
    const session = parsePhoneEntrySession(client.readPhoneEntry())!

    await act(async () => {
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', sharePayload: '{not json' })
    })

    const qrDialog = await screen.findByRole('dialog', { name: '导入曲线' })
    const error = await within(qrDialog).findByRole('alert', {}, { timeout: 4500 })
    expect(error.textContent).toBe('文件不是有效的 JSON。')
    expect(screen.getByRole('dialog', { name: '导入曲线' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: '添加新曲线' })).toBeTruthy()
    expect(client.createProfile).not.toHaveBeenCalled()
  })

  it('官方内置曲线显示官方中文译名并可搜索译文，Workflow 与编辑副本仍保留原始标题', async () => {
    const client = fakeClient()
    const londonium: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      isDefault: true,
      metadata: { source: 'bundled', filename: 'Londonium.json' },
      profile: { ...appProfileFixture.profile, title: 'Londonium' },
    }
    const translated = 'Damian Brakel 模拟 Londinium R 单簧拉杆机的程序'
    await openFree(client, [appProfileFixture, londonium])

    fireEvent.click(screen.getByRole('option', { name: translated }))
    expect(screen.getByRole('option', { name: translated }).textContent).toBe(translated)
    expect(screen.getByRole('heading', { name: translated, level: 2 })).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Londonium' })))
    fireEvent.change(screen.getByRole('textbox', { name: '搜索曲线' }), { target: { value: '单簧拉杆机' } })
    expect(screen.getByRole('option', { name: translated })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: `编辑曲线${translated}` }))
    const dialog = screen.getByRole('dialog', { name: '另存为曲线' })
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', 'Londonium 副本')
  })

  it('只翻译可信内置曲线，按显示名排序，并在英文环境回退原始标题', async () => {
    const client = fakeClient()
    const londonium: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      isDefault: true,
      metadata: { source: 'bundled', filename: 'Londonium.json' },
      profile: { ...appProfileFixture.profile, title: 'Londonium' },
    }
    const userCopy: ProfileRecord = {
      ...londonium,
      id: 'profile:00000000000000000003',
      isDefault: false,
      metadata: { source: 'easy-mode', filename: 'Londonium.json' },
    }
    const defaultProfile: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000004',
      isDefault: true,
      metadata: { source: 'bundled', filename: 'Default1.json' },
      profile: { ...appProfileFixture.profile, title: 'Default' },
    }
    await openFree(client, [defaultProfile, userCopy, appProfileFixture, londonium])
    const names = () => screen.getAllByRole('option').map((option) => option.textContent)

    expect(names()).toEqual([
      '基本',
      'Adaptive v2',
      'Damian Brakel 模拟 Londinium R 单簧拉杆机的程序',
      'Londonium',
    ])
    const i18n = await initI18n('zh')
    await act(async () => { await i18n.changeLanguage('zh-Hant') })
    expect(names()).toContain('Damian Brakel 模擬 Londinium R 單簧拉桿機的程序')
    await act(async () => { await i18n.changeLanguage('en') })
    expect(names()).toEqual(['Adaptive v2', 'Default', 'Londonium', 'Londonium'])
  })

  it('显示真实曲线库与详情，默认选中并同步为不带旧饮品身份的自由创作 Workflow', async () => {
    const client = fakeClient()
    await openFree(client)

    const list = screen.getByRole('listbox', { name: '选择萃取曲线' })
    const selectedOption = within(list).getByRole('option', { name: /Adaptive v2/ })
    expect(selectedOption.getAttribute('aria-selected')).toBe('true')
    expect(selectedOption.querySelector('svg')).toBeNull()
    expect(await screen.findByRole('heading', { name: 'Adaptive v2', level: 2 })).toBeTruthy()
    expect(screen.getByRole('img', { name: '计划曲线预览' })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    expect(screen.queryByRole('button', { name: '存为饮品' })).toBeNull()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    expect(client.putWorkflow).toHaveBeenCalledWith({
      name: 'Adaptive v2',
      profile: appProfileFixture.profile,
      context: {
        targetYield: 36,
        targetWaterVolume: 36,
        finalBeverageType: 'espresso',
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'free',
            profileId: appProfileFixture.id,
          },
        },
      },
    })
    expect((await screen.findByRole('status')).textContent).toContain('已同步到咖啡机')
  })

  it('详情参数来自选中 Profile 的真实阶段数据', async () => {
    const client = fakeClient()
    await openFree(client)
    const specs = screen.getByRole('group', { name: '曲线参数' })
    expect(specs.textContent).toContain('目标水温')
    expect(specs.textContent).toContain('93°C')
    expect(specs.textContent).toContain('3 bar')
    expect(specs.textContent).toContain('1.5 ml/s')
    expect(specs.textContent).toContain('30 秒')
  })

  it('本杯临时参数复用配方滑杆，去掉加减按钮且粉重液重上限为建议值两倍', async () => {
    const client = fakeClient()
    await openFree(client)
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })

    const yieldTab = screen.getByRole('tab', { name: '本杯液重' })
    expect(yieldTab.getAttribute('aria-selected')).toBe('false')
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('spinbutton', { name: '本杯液重' })).toBeNull()

    fireEvent.click(yieldTab)
    const yieldSlider = screen.getByRole('slider', { name: '本杯液重' })
    expect(yieldSlider).toHaveProperty('value', '36')
    expect(yieldSlider).toHaveProperty('max', '72')
    const sliderOnlyRegion = yieldSlider.closest('.recipe-slider')
    expect(sliderOnlyRegion).not.toBeNull()
    expect(sliderOnlyRegion?.textContent).toBe('')
    expect(sliderOnlyRegion?.querySelector('label, output, .slider-limits')).toBeNull()
    expect(yieldSlider.getAttribute('aria-label')).toBe('本杯液重')
    expect(yieldSlider.getAttribute('aria-valuetext')).toBe('36 g')
    expect(document.activeElement).toBe(yieldSlider)
    expect(screen.queryByRole('button', { name: '增加本杯液重' })).toBeNull()
    expect(screen.queryByRole('button', { name: '减少本杯液重' })).toBeNull()
    fireEvent.change(yieldSlider, { target: { value: '60' } })
    expect(screen.getByRole('button', { name: '返回本杯参数' }).textContent).toContain('60g')

    fireEvent.click(screen.getByRole('button', { name: '返回本杯参数' }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯粉重' }))
    const doseSlider = screen.getByRole('slider', { name: '本杯粉重' })
    expect(doseSlider).toHaveProperty('value', '18')
    expect(doseSlider).toHaveProperty('max', '36')
    expect(doseSlider.closest('.recipe-slider')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '返回本杯参数' }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯萃取温度' }))
    expect(screen.getByRole('slider', { name: '本杯萃取温度' })).toHaveProperty('max', '105')
  })

  it('本杯单项调节点击外部会返回参数卡且不抢占外部焦点', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('tab', { name: '本杯液重' }))
    expect(screen.getByRole('slider', { name: '本杯液重' })).toBeTruthy()

    const search = screen.getByRole('textbox', { name: '搜索曲线' })
    search.focus()
    fireEvent.pointerDown(search)

    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('tab', { name: '本杯液重' })).toBeTruthy()
    expect(document.activeElement).toBe(search)
  })

  it('本杯滑杆按经校验的默认建议值计算两倍上限，编辑后量程不继续增长', async () => {
    const client = fakeClient()
    const record: ProfileRecord = {
      ...appProfileFixture,
      metadata: { ...appProfileFixture.metadata, easyModeDoseWeight: 12.5, easyModeYieldWeight: 50 },
    }
    await openFree(client, [record])
    fireEvent.click(screen.getByRole('tab', { name: '本杯粉重' }))
    const dose = screen.getByRole('slider', { name: '本杯粉重' })
    expect(dose).toHaveProperty('value', '12.5')
    expect(dose).toHaveProperty('max', '25')
    fireEvent.change(dose, { target: { value: '25' } })
    expect(dose).toHaveProperty('max', '25')

    fireEvent.click(screen.getByRole('button', { name: '返回本杯参数' }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯液重' }))
    const yieldWeight = screen.getByRole('slider', { name: '本杯液重' })
    expect(yieldWeight).toHaveProperty('value', '50')
    expect(yieldWeight).toHaveProperty('max', '100')
    fireEvent.change(yieldWeight, { target: { value: '100' } })
    expect(yieldWeight).toHaveProperty('max', '100')
  })

  it('自由创作详情可临时调整粉重、液重和温度，显示粉水比并同步真实 Workflow', async () => {
    const client = fakeClient()
    const record: ProfileRecord = {
      ...appProfileFixture,
      metadata: { ...appProfileFixture.metadata, easyModeDoseWeight: 19, easyModeYieldWeight: 38 },
      profile: {
        ...appProfileFixture.profile,
        target_volume: 45,
        steps: [
          { ...appProfileFixture.profile.steps[0], name: 'Prefill', temperature: 90 },
          { ...appProfileFixture.profile.steps[0], name: 'Extraction', temperature: 94 },
        ],
      },
    }
    await openFree(client, [record])
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    expect(client.putWorkflow.mock.calls[0][0]).toMatchObject({
      context: { targetYield: 38, targetWaterVolume: 45 },
      profile: { steps: [{ temperature: 90 }, { temperature: 94 }] },
    })
    expect(client.putWorkflow.mock.calls[0][0].context).not.toHaveProperty('targetDoseWeight')
    client.putWorkflow.mockClear()

    const dose = screen.getByRole('tab', { name: '本杯粉重' })
    const yieldTab = screen.getByRole('tab', { name: '本杯液重' })
    const temperature = screen.getByRole('tab', { name: '本杯萃取温度' })
    expect(dose.textContent).toContain('19g')
    expect(yieldTab.textContent).toContain('38g')
    expect(temperature.textContent).toContain('90°C')
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByText('粉水比 1:2')).toBeTruthy()

    fireEvent.click(dose)
    fireEvent.change(screen.getByRole('slider', { name: '本杯粉重' }), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '返回本杯参数' }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯液重' }))
    fireEvent.change(screen.getByRole('slider', { name: '本杯液重' }), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '返回本杯参数' }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯萃取温度' }))
    fireEvent.change(screen.getByRole('slider', { name: '本杯萃取温度' }), { target: { value: '96' } })

    expect(screen.getByText('粉水比 1:1')).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    const patch = client.putWorkflow.mock.calls[0][0]
    expect(patch).toMatchObject({
      context: { targetYield: 20, targetWaterVolume: 45 },
      profile: { steps: [{ temperature: 96 }, { temperature: 96 }] },
    })
    expect(patch.context).not.toHaveProperty('targetDoseWeight')
    expect(patch.context.extras['easy-mode']).toEqual({
      schemaVersion: 1,
      source: 'free',
      profileId: 'profile:0f476cbe44c4d5b340d8',
    })
    expect(patch.context.extras['easy-mode'].profileId).not.toBe(record.id)
    expect(record.profile.steps.map((step) => step.temperature)).toEqual([90, 94])
    expect(client.updateProfile).not.toHaveBeenCalled()
    expect(client.createProfile).not.toHaveBeenCalled()
  })

  it('本杯临时参数滑杆限制范围且只同步合法 Workflow', async () => {
    const client = fakeClient()
    await openFree(client)
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    client.putWorkflow.mockClear()

    fireEvent.click(screen.getByRole('tab', { name: '本杯液重' }))
    const yieldWeight = screen.getByRole('slider', { name: '本杯液重' })
    fireEvent.change(yieldWeight, { target: { value: '0' } })
    expect(yieldWeight).toHaveProperty('value', '0.1')
    fireEvent.change(yieldWeight, { target: { value: '1001' } })
    expect(yieldWeight).toHaveProperty('value', '72')

    fireEvent.click(screen.getByRole('button', { name: '返回本杯参数' }))
    fireEvent.click(screen.getByRole('tab', { name: '本杯萃取温度' }))
    const temperature = screen.getByRole('slider', { name: '本杯萃取温度' })
    fireEvent.change(temperature, { target: { value: '106' } })
    expect(temperature).toHaveProperty('value', '105')
    fireEvent.change(temperature, { target: { value: '-1' } })
    expect(temperature).toHaveProperty('value', '0')

    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    expect(client.putWorkflow.mock.calls[0][0]).toMatchObject({
      context: { targetYield: 72 },
      profile: { steps: [{ temperature: 0 }] },
    })
  })

  it('按名称或说明搜索，并同步后来选中的曲线', async () => {
    const client = fakeClient()
    const second: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      metadata: { source: 'user' },
      profile: {
        ...appProfileFixture.profile,
        title: 'Slow Bloom',
        notes: '柔和甜感',
        beverage_type: 'pourover',
      },
    }
    await openFree(client, [appProfileFixture, second])
    client.putWorkflow.mockClear()

    fireEvent.change(screen.getByRole('textbox', { name: '搜索曲线' }), { target: { value: 'slow' } })
    const list = screen.getByRole('listbox', { name: '选择萃取曲线' })
    expect(within(list).queryByRole('option', { name: /Adaptive v2/ })).toBeNull()
    fireEvent.click(within(list).getByRole('option', { name: /Slow Bloom/ }))

    expect(await screen.findByRole('heading', { name: 'Slow Bloom', level: 2 })).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    expect(client.putWorkflow.mock.calls[0][0]).toMatchObject({
      name: 'Slow Bloom',
      context: {
        finalBeverageType: 'pourover',
        extras: { 'easy-mode': { source: 'free', profileId: second.id } },
      },
    })

    fireEvent.change(screen.getByRole('textbox', { name: '搜索曲线' }), { target: { value: '没有这条曲线' } })
    expect(within(list).queryByRole('option')).toBeNull()
    expect(screen.getByText('没有找到相关曲线，请换个关键词。')).toBeTruthy()
  })

  it('同步失败后可重新点击同一曲线重试，不让上次失败状态掩盖后续结果', async () => {
    const client = fakeClient()
    await openFree(client)
    client.putWorkflow.mockClear()
    client.putWorkflow.mockRejectedValueOnce(new Error('offline'))
    const option = screen.getByRole('option', { name: /Adaptive v2/ })

    fireEvent.click(option)
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    expect((await screen.findByRole('status')).textContent).toContain('同步失败')

    client.putWorkflow.mockResolvedValueOnce(undefined)
    fireEvent.click(option)
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(2), { timeout: 1500 })
    expect((await screen.findByRole('status')).textContent).toContain('已同步到咖啡机')
  })

  it('五种真实萃取类型使用大按钮，茶只作为手冲的显示分类说明', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      id: 'profile:00000000000000000003',
      profile,
      visibility: 'visible',
      isDefault: false,
      metadata: { source: 'easy-mode' },
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    const nameField = within(dialog).getByRole('textbox', { name: '曲线名称' })
    expect(document.activeElement).not.toBe(nameField)

    const beverage = within(dialog).getByRole('group', { name: '萃取类型' })
    expect(within(beverage).getByRole('button', { name: 'Espresso' })).toHaveProperty('disabled', false)
    expect(within(beverage).getByRole('button', { name: 'Espresso' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(beverage).getByRole('button', { name: '校准' })).toBeTruthy()
    expect(within(beverage).getByRole('button', { name: '手动' })).toBeTruthy()
    expect(within(beverage).queryByRole('button', { name: '茶' })).toBeNull()
    fireEvent.click(within(beverage).getByRole('button', { name: '清洁' }))
    expect(within(beverage).getByRole('button', { name: '清洁' }).getAttribute('aria-pressed')).toBe('true')
    expect(dialog.textContent).toContain('茶')
    expect(dialog.textContent).toContain('显示分类')

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 泵' }))
    const pump = within(dialog).getByRole('group', { name: '阶段 1 泵模式' })
    fireEvent.click(within(pump).getByRole('button', { name: '压力' }))
    expect(within(pump).getByRole('button', { name: '压力' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(dialog).getByRole('slider', { name: '阶段 1 压力' })).toBeTruthy()
    expect(within(dialog).queryByRole('slider', { name: '阶段 1 流速' })).toBeNull()

    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Touch Pressure' } })
    saveProfileDraft(dialog)
    expect(within(dialog).queryByRole('alert')).toBeNull()
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0]).toMatchObject({
      beverage_type: 'cleaning',
      steps: [{ pump: 'pressure' }],
    })
  })

  it('新建曲线从一个真实阶段开始，编辑参数后保存、选中并同步', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData, options: { metadata?: ProfileMetadata }) => ({
      id: 'profile:00000000000000000003',
      profile,
      visibility: 'visible',
      isDefault: false,
      metadata: options.metadata,
    }))
    await openFree(client)
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    client.putWorkflow.mockClear()

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileStages(dialog)
    expect(within(dialog).getByRole('listitem', { name: '阶段 1' })).toBeTruthy()
    expect(within(dialog).queryByRole('group', { name: '阶段 1' })).toBeNull()
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Morning Flow' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '显示分类' }), { target: { value: '美式' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线说明' }), { target: { value: '每日柔和' } })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 温度' }))
    fireEvent.change(within(dialog).getByRole('slider', { name: '阶段 1 水温' }), { target: { value: '94' } })
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 水温' })).toHaveProperty('value', '94')
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 泵' }))
    fireEvent.change(within(dialog).getByRole('slider', { name: '阶段 1 流速' }), { target: { value: '2.2' } })
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 流速' })).toHaveProperty('value', '2.2')
    openMaximum(dialog)
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '42' } })
    expect(within(dialog).getByRole('slider', { name: '阶段 1 时长' })).toHaveProperty('value', '42')
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    const [profile, options] = client.createProfile.mock.calls[0]
    expect(profile).toMatchObject({
      title: 'Morning Flow',
      notes: '每日柔和',
      beverage_type: 'espresso',
      steps: [{ temperature: 94, flow: 2.2, seconds: 42, pump: 'flow' }],
    })
    expect(options).toEqual({ metadata: { source: 'easy-mode', easyModeCategory: '美式' } })
    expect(await screen.findByRole('heading', { name: 'Morning Flow', level: 2 })).toBeTruthy()
    expect(screen.getByRole('option', { name: /Morning Flow/ }).getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    expect(client.putWorkflow.mock.calls[0][0]).toMatchObject({
      name: 'Morning Flow',
      context: { extras: { 'easy-mode': { source: 'free', profileId: 'profile:00000000000000000003' } } },
    })
  })

  it('编辑器左侧可设置默认建议粉重和液重，并真实写入曲线 metadata', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData, options: { metadata?: ProfileMetadata }) => ({
      id: 'profile:00000000000000000003',
      profile,
      visibility: 'visible',
      isDefault: false,
      metadata: options.metadata,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Suggested Recipe' } })

    const dose = within(dialog).getByRole('spinbutton', { name: '默认建议粉重' })
    const yieldWeight = within(dialog).getByRole('spinbutton', { name: '默认建议液重' })
    expect(dose).toHaveProperty('value', '18')
    expect(yieldWeight).toHaveProperty('value', '36')
    fireEvent.change(dose, { target: { value: '20' } })
    fireEvent.change(yieldWeight, { target: { value: '40.5' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    const [profile, options] = client.createProfile.mock.calls[0]
    expect(options).toEqual({
      metadata: {
        source: 'easy-mode',
        easyModeCategory: '',
        easyModeDoseWeight: 20,
        easyModeYieldWeight: 40.5,
      },
    })
    expect(profile).not.toHaveProperty('easyModeDoseWeight')
    expect(profile).not.toHaveProperty('easyModeYieldWeight')
  })

  it('默认建议粉重或液重越界时回到基本信息并标红对应输入', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Invalid recommendations' } })

    const invalidRecommendations = [
      ['默认建议粉重', '0', '18', '默认建议粉重：当前值 0 g，允许范围为 0.1–50 g。'],
      ['默认建议液重', '1001', '36', '默认建议液重：当前值 1001 g，允许范围为 0.1–1000 g。'],
    ] as const
    for (const [label, value, reset, message] of invalidRecommendations) {
      openProfileBasics(dialog)
      fireEvent.change(within(dialog).getByRole('spinbutton', { name: label }), { target: { value } })
      saveProfileDraft(dialog)

      expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', message)
      expect(within(dialog).getByText('1 / 3')).toBeTruthy()
      expect(within(dialog).getByRole('spinbutton', { name: label })).toHaveProperty('ariaInvalid', 'true')
      expect(client.createProfile).not.toHaveBeenCalled()
      fireEvent.change(within(dialog).getByRole('spinbutton', { name: label }), { target: { value: reset } })
    }
  })

  it('编辑器拆分并修剪标签，随新曲线真实写入 metadata', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData, options: { metadata?: ProfileMetadata }) => ({
      id: 'profile:00000000000000000003',
      profile,
      visibility: 'visible',
      isDefault: false,
      metadata: options.metadata,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Tagged Flow' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: '标签' }), {
      target: { value: ' 花香、低压力，尾韵干净, 柔和 ' },
    })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][1]).toEqual({
      metadata: {
        source: 'easy-mode',
        easyModeCategory: '',
        easyModeTags: ['花香', '低压力', '尾韵干净', '柔和'],
      },
    })
  })

  it('曲线标签超过 12 项或单项超过 24 字符时本地拦截，不调用保存 API', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Valid Tags' } })
    const tags = within(dialog).getByRole('textbox', { name: '标签' })

    fireEvent.change(tags, { target: { value: Array.from({ length: 13 }, (_, index) => `标签${index + 1}`).join('、') } })
    saveProfileDraft(dialog)
    expect((await within(dialog).findByRole('alert')).textContent).toContain('最多 12 个标签，每个不超过 24 个字符。')
    expect(within(dialog).getByRole('button', { name: '01基本信息' }).getAttribute('aria-current')).toBe('step')
    expect(client.createProfile).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByRole('textbox', { name: '标签' }), { target: { value: '超'.repeat(25) } })
    saveProfileDraft(dialog)
    expect((await within(dialog).findByRole('alert')).textContent).toContain('最多 12 个标签，每个不超过 24 个字符。')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('textbox', { name: '标签' })).toHaveProperty('value', '超'.repeat(25))
  })

  it('保存进行中锁定全部编辑控件，避免在飞请求与后续草稿不一致', async () => {
    const client = fakeClient()
    const saved: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile: { ...appProfileFixture.profile, title: 'Unique Flow' },
    }
    let resolveSave!: (record: ProfileRecord) => void
    client.createProfile.mockReturnValue(new Promise<ProfileRecord>((resolve) => {
      resolveSave = resolve
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Unique Flow' } })
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))

    const fields = Array.from(dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('button, input, select, textarea'))
    expect(fields.length).toBeGreaterThan(0)
    expect(fields.every((field) => field.disabled)).toBe(true)
    expect(within(dialog).getByRole('button', { name: '正在保存…' })).toHaveProperty('disabled', true)

    resolveSave(saved)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '添加新曲线' })).toBeNull())
  })

  it('编辑用户曲线生成新 id 后，读取最新饮品 Store 并更新所有引用', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      metadata: { source: 'easy-mode', easyModeCategory: '日常' },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    const updated: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000003',
      profile: {
        ...custom.profile,
        steps: [{ ...custom.profile.steps[0], seconds: 42 }],
      },
    }
    const store: DrinkStore = {
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => index < 2 ? { ...drink, profileId: custom.id } : drink),
    }
    client.setDrinks(store)
    client.updateProfile.mockResolvedValue(updated)
    await openFree(client, [custom])

    fireEvent.click(screen.getByRole('button', { name: '编辑曲线My Flow' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openMaximum(dialog)
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '42' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledTimes(1))
    expect(client.updateProfile).toHaveBeenCalledWith(custom.id, {
      profile: updated.profile,
      metadata: { source: 'easy-mode', easyModeCategory: '日常' },
    })
    await waitFor(() => {
      const saved = client.readDrinks() as DrinkStore
      expect(saved.coverFlow.map((drink) => drink.profileId)).toEqual([updated.id, updated.id, 'tea_portafilter_pressurized'])
    })
    expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'drinks')
    expect(await screen.findByRole('heading', { name: 'My Flow', level: 2 })).toBeTruthy()
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      context: expect.objectContaining({
        extras: { 'easy-mode': { schemaVersion: 1, source: 'free', profileId: updated.id } },
      }),
    })))
  })

  it('编辑已有曲线时载入并更新标签，保存后可立即按新标签搜索', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      metadata: { source: 'easy-mode', easyModeCategory: '日常', easyModeTags: ['旧标签'] },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => index === 0 ? { ...drink, profileId: custom.id } : drink),
    })
    client.updateProfile.mockImplementation(async (_id: string, patch: { profile: ProfileData; metadata: ProfileMetadata }) => ({
      ...custom,
      profile: patch.profile,
      metadata: patch.metadata,
    }))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线My Flow' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    expect(within(dialog).getByRole('textbox', { name: '标签' })).toHaveProperty('value', '旧标签')
    fireEvent.change(within(dialog).getByRole('textbox', { name: '标签' }), { target: { value: '花香、低压力' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledWith(custom.id, {
      profile: custom.profile,
      metadata: { source: 'easy-mode', easyModeCategory: '日常', easyModeTags: ['花香', '低压力'] },
    }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.change(screen.getByRole('textbox', { name: '搜索曲线' }), { target: { value: '低压力' } })
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['My Flow'])
  })

  it('曲线已更新但饮品引用写入失败时保留草稿，重试只补写引用', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    const updated: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000003',
      profile: { ...custom.profile, steps: [{ ...custom.profile.steps[0], seconds: 42 }] },
    }
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => index === 0 ? { ...drink, profileId: custom.id } : drink),
    })
    client.updateProfile.mockResolvedValue(updated)
    client.setStore.mockImplementationOnce(() => Promise.reject(new Error('KV offline')))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线My Flow' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openMaximum(dialog)
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '42' } })

    saveProfileDraft(dialog)
    expect((await within(dialog).findByRole('alert')).textContent).toContain('曲线已保存，但饮品引用更新失败；请重试。')
    openMaximum(dialog)
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' })).toHaveProperty('value', '42')
    expect(client.updateProfile).toHaveBeenCalledTimes(1)

    saveProfileDraft(dialog)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编辑曲线' })).toBeNull())
    expect(client.updateProfile).toHaveBeenCalledTimes(1)
    expect(client.setStore).toHaveBeenCalledTimes(2)
    expect((client.readDrinks() as DrinkStore).coverFlow[0].profileId).toBe(updated.id)
  })

  it('被饮品引用的曲线禁止删除，并列出全部引用饮品', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => index < 2 ? { ...drink, profileId: custom.id } : drink),
    })
    await openFree(client, [custom, {
      ...custom,
      id: 'profile:00000000000000000002',
      profile: { ...custom.profile, title: 'Other Flow' },
    }])

    fireEvent.click(screen.getByRole('button', { name: '删除曲线My Flow' }))
    const dialog = await screen.findByRole('alertdialog', { name: '无法删除「My Flow」' })
    expect(dialog.textContent).toContain('浓缩')
    expect(dialog.textContent).toContain('手冲')
    expect(within(dialog).queryByRole('button', { name: '确认删除' })).toBeNull()
    expect(client.deleteProfile).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: '保留曲线' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('未被引用的用户曲线经二次确认后软删除，并选中下一条真实曲线', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000004',
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    const other: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000002',
      profile: { ...custom.profile, title: 'Other Flow' },
    }
    client.deleteProfile.mockResolvedValue(undefined)
    await openFree(client, [custom, other, appProfileFixture])

    // 默认选中是显示排序第一条（Adaptive v2）；先点选 My Flow 再删除。
    fireEvent.click(screen.getByRole('option', { name: /My Flow/ }))
    fireEvent.click(screen.getByRole('button', { name: '删除曲线My Flow' }))
    const dialog = await screen.findByRole('alertdialog', { name: '删除「My Flow」？' })
    expect(client.deleteProfile).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }))

    await waitFor(() => expect(client.deleteProfile).toHaveBeenCalledWith(custom.id))
    expect(screen.queryByRole('option', { name: /My Flow/ })).toBeNull()
    expect(screen.getByRole('option', { name: /Other Flow/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('heading', { name: 'Other Flow', level: 2 })).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('删除用户曲线后可重建同名同内容曲线，恢复宿主返回的软删除记录并同步', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000004',
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: '我的浓缩' },
    }
    const other: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000002',
      profile: { ...custom.profile, title: 'Other Flow' },
    }
    const deletedSameName: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000003',
      visibility: 'hidden',
    }
    client.deleteProfile.mockResolvedValue(undefined)
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      ...custom,
      visibility: 'deleted',
      profile,
    }))
    client.setProfileVisibility.mockResolvedValue({ ...custom, visibility: 'visible' })
    await openFree(client, [custom, other, deletedSameName, appProfileFixture])

    fireEvent.click(screen.getByRole('button', { name: '删除曲线我的浓缩' }))
    const confirmation = await screen.findByRole('alertdialog', { name: '删除「我的浓缩」？' })
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认删除' }))
    await waitFor(() => expect(client.deleteProfile).toHaveBeenCalledWith(custom.id))

    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const editor = screen.getByRole('dialog', { name: '添加新曲线' })
    fireEvent.change(within(editor).getByRole('textbox', { name: '曲线名称' }), { target: { value: '我的浓缩' } })
    saveProfileDraft(editor)

    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0].title).toBe('我的浓缩')
    await waitFor(() => expect(client.setProfileVisibility).toHaveBeenCalledWith(custom.id, 'visible'))
    expect(screen.queryByRole('dialog', { name: '添加新曲线' })).toBeNull()
    expect(screen.getByRole('heading', { name: '我的浓缩', level: 2 })).toBeTruthy()
    expect(screen.getByRole('option', { name: /我的浓缩/ }).getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      context: expect.objectContaining({ extras: { 'easy-mode': expect.objectContaining({ profileId: custom.id }) } }),
    })))
  })

  it('内置曲线不提供删除或隐藏，已被宿主隐藏的曲线仍可恢复', async () => {
    const client = fakeClient()
    const bundled: ProfileRecord = { ...appProfileFixture, isDefault: true, visibility: 'hidden' }
    const custom: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000004',
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: 'Other Flow' },
    }
    client.restoreDefaultProfile.mockResolvedValue({ ...bundled, visibility: 'visible' })
    await openFree(client, [custom, bundled])

    fireEvent.click(screen.getByRole('button', { name: '显示隐藏曲线' }))
    const hidden = screen.getByRole('region', { name: '隐藏的曲线' })
    expect(hidden.textContent).toContain('Adaptive v2')
    fireEvent.click(within(hidden).getByRole('button', { name: '恢复默认曲线Adaptive v2' }))
    await waitFor(() => expect(client.restoreDefaultProfile).toHaveBeenCalledWith('best_practice.json'))
    fireEvent.click(await screen.findByRole('option', { name: /Adaptive v2/ }))

    expect(screen.queryByRole('button', { name: '删除曲线Adaptive v2' })).toBeNull()
    expect(screen.queryByRole('button', { name: '隐藏曲线Adaptive v2' })).toBeNull()
    expect(client.deleteProfile).not.toHaveBeenCalled()
  })

  it('编辑器按界面范围验证阶段参数，越界时不调用创建 API', async () => {
    const client = fakeClient()
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Valid name' } })
    openMaximum(dialog)
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '128' } })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '在阶段 1 后添加' }))
    expect(within(dialog).getByRole('listitem', { name: '阶段 2' }).getAttribute('aria-current')).toBe('step')

    saveProfileDraft(dialog)

    expect((await within(dialog).findByRole('alert')).textContent).toBe('阶段 1 时长：当前值 128 秒，允许范围为 0–127 秒。')
    expect(within(dialog).getByRole('region', { name: '阶段 1 Maximum 设置' })).toBeTruthy()
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' })).toHaveProperty('value', '128')
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }).getAttribute('aria-invalid')).toBe('true')
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(client.createProfile).not.toHaveBeenCalled()
    openProfileBasics(dialog)
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', 'Valid name')
  })

  it('编辑曲线保留原名称时不受历史同名记录影响，可以正常保存', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    const legacyDuplicate: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000003',
      visibility: 'hidden',
    }
    client.updateProfile.mockResolvedValue(custom)
    await openFree(client, [appProfileFixture, custom, legacyDuplicate])
    fireEvent.click(screen.getByRole('option', { name: 'My Flow' }))
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线My Flow' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', 'My Flow')

    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledWith(custom.id, {
      profile: custom.profile,
      metadata: { source: 'easy-mode', easyModeCategory: '' },
    }))
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('空名称、大小写与全角重名均在本地拦截，API 失败后保留草稿并可重试', async () => {
    const client = fakeClient()
    const saved: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile: { ...appProfileFixture.profile, title: 'Unique Flow' },
    }
    client.createProfile.mockRejectedValueOnce(new Error('network offline')).mockResolvedValue(saved)
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })

    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('请填写曲线名称。')
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: '  Ａｄａｐｔｉｖｅ Ｖ２  ' } })
    saveProfileDraft(dialog)
    expect((await within(dialog).findByRole('alert')).textContent).toContain('曲线名称已存在，请换一个。')
    expect(within(dialog).getByText('1 / 3')).toBeTruthy()
    expect(client.createProfile).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Unique Flow' } })
    saveProfileDraft(dialog)
    expect((await within(dialog).findByRole('alert')).textContent).toContain('保存失败，草稿仍保留，请重试。')
    expect(within(dialog).getByText('3 / 3')).toBeTruthy()
    openProfileBasics(dialog)
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', 'Unique Flow')
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog', { name: '添加新曲线' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Unique Flow', level: 2 })).toBeTruthy()
  })

  it('宿主返回内容重复的已有曲线时明确提示关联结果，不伪造新副本', async () => {
    const client = fakeClient()
    client.createProfile.mockResolvedValue(appProfileFixture)
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '复制并另存为' }))
    const dialog = screen.getByRole('dialog', { name: '另存为曲线' })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option', { name: /Adaptive v2/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('status', { name: '曲线保存结果' }).textContent).toContain('内容与现有曲线相同，已关联「Adaptive v2」，未新建副本。')
  })

  it('机器接管时隐藏曲线编辑器，返回后保留新建草稿与阶段修改', async () => {
    const client = fakeClient()
    client.getWorkflow.mockResolvedValue({
      id: 'workflow-free',
      name: 'Adaptive v2',
      targetYield: 36,
      actualYield: null,
      profile: appProfileFixture.profile,
    })
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    fireEvent.change(screen.getByRole('textbox', { name: '曲线名称' }), { target: { value: '萃取时的曲线草稿' } })
    openMaximum(screen.getByRole('dialog', { name: '添加新曲线' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '42' } })

    act(() => client.emitSnapshot({ state: 'espresso', substate: 'pouring', timestamp: '2026-11-16T08:00:00.000Z' }))
    expect(screen.queryByRole('dialog', { name: '添加新曲线' })).toBeNull()
    expect(document.querySelector('.profile-editor-dialog')).not.toBeNull()
    expect((document.querySelector('.app-view > div') as HTMLElement).hidden).toBe(true)

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-16T08:00:30.000Z' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回到自由创作' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    expect(within(dialog).getByText('2 / 3')).toBeTruthy()
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' })).toHaveProperty('value', '42')
    openProfileBasics(dialog)
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', '萃取时的曲线草稿')
  })

  it('引用写入失败后继续修改草稿时，从已保存的新曲线更新而不是丢弃新修改', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    const first: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000003',
      profile: { ...custom.profile, steps: [{ ...custom.profile.steps[0], seconds: 42 }] },
    }
    const second: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000004',
      profile: { ...custom.profile, steps: [{ ...custom.profile.steps[0], seconds: 43 }] },
    }
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => index === 0 ? { ...drink, profileId: custom.id } : drink),
    })
    client.updateProfile.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    client.setStore.mockImplementationOnce(() => Promise.reject(new Error('KV offline')))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线My Flow' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openMaximum(dialog)
    const seconds = within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' })
    fireEvent.change(seconds, { target: { value: '42' } })
    saveProfileDraft(dialog)
    await within(dialog).findByRole('alert')

    openMaximum(dialog)
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '43' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledTimes(2))
    expect(client.updateProfile.mock.calls[1][0]).toBe(first.id)
    expect(client.updateProfile.mock.calls[1][1].profile.steps[0].seconds).toBe(43)
    await waitFor(() => expect((client.readDrinks() as DrinkStore).coverFlow[0].profileId).toBe(second.id))
  })

  it('引用写入失败后只修改标签也会保存到新曲线，不错误复用旧标签的 pending 记录', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      metadata: { source: 'easy-mode', easyModeTags: ['旧标签'] },
      profile: { ...appProfileFixture.profile, title: 'My Flow' },
    }
    const first: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000003',
      metadata: { ...custom.metadata, easyModeTags: ['第一次'] },
    }
    const second: ProfileRecord = {
      ...custom,
      id: 'profile:00000000000000000004',
      metadata: { ...custom.metadata, easyModeTags: ['第二次'] },
    }
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: DEFAULT_DRINK_STORE.coverFlow.map((drink, index) => index === 0 ? { ...drink, profileId: custom.id } : drink),
    })
    client.updateProfile.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    client.setStore.mockImplementationOnce(() => Promise.reject(new Error('KV offline')))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线My Flow' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    const tags = within(dialog).getByRole('textbox', { name: '标签' })
    fireEvent.change(tags, { target: { value: '第一次' } })
    saveProfileDraft(dialog)
    await within(dialog).findByRole('alert')

    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '标签' }), { target: { value: '第二次' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledTimes(2))
    expect(client.updateProfile.mock.calls[1][0]).toBe(first.id)
    expect(client.updateProfile.mock.calls[1][1].metadata.easyModeTags).toEqual(['第二次'])
    await waitFor(() => expect((client.readDrinks() as DrinkStore).coverFlow[0].profileId).toBe(second.id))
  })

  it('曲线编辑器支持 Tab 首尾循环、Escape 关闭并恢复触发按钮焦点', async () => {
    const client = fakeClient()
    await openFree(client)
    const trigger = screen.getByRole('button', { name: '添加新曲线' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    const back = within(dialog).getByRole('button', { name: '返回自由创作' })
    expect(within(dialog).getByRole('group', { name: '萃取类型' })).toBeTruthy()
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    expect(within(dialog).getByRole('textbox', { name: '曲线说明' })).toBeTruthy()
    const next = within(dialog).getByRole('button', { name: '下一步' })

    next.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(back)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(next)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('只剩一条可见曲线时禁止删除，保证至少保留一条可用曲线', async () => {
    const client = fakeClient()
    await openFree(client)
    expect((screen.getByRole('button', { name: '删除曲线Adaptive v2' }) as HTMLButtonElement).disabled).toBe(true)
    expect(client.deleteProfile).not.toHaveBeenCalled()
  })

  it('重复内容命中隐藏记录时先恢复可见，再选中并同步该真实记录', async () => {
    const client = fakeClient()
    const hidden: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      visibility: 'hidden',
      isDefault: false,
    }
    const restored = { ...hidden, visibility: 'visible' as const }
    client.createProfile.mockResolvedValue(hidden)
    client.setProfileVisibility.mockResolvedValue(restored)
    await openFree(client, [appProfileFixture, hidden])
    fireEvent.click(screen.getByRole('button', { name: '复制并另存为' }))
    const dialog = screen.getByRole('dialog', { name: '另存为曲线' })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.setProfileVisibility).toHaveBeenCalledWith(hidden.id, 'visible'))
    const options = await screen.findAllByRole('option', { name: /Adaptive v2/ })
    expect(options).toHaveLength(2)
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      context: expect.objectContaining({ extras: { 'easy-mode': expect.objectContaining({ profileId: restored.id }) } }),
    })))
  })

  it('内置曲线只能另存副本，保留完整 v2 字段并记录父曲线', async () => {
    const client = fakeClient()
    const bundled: ProfileRecord = {
      ...appProfileFixture,
      isDefault: true,
      profile: {
        ...appProfileFixture.profile,
        steps: [{
          ...appProfileFixture.profile.steps[0],
          exit: { type: 'pressure', condition: 'over', value: 9 },
          limiter: { value: 2, range: 0.8 },
        }],
      },
    }
    client.createProfile.mockResolvedValue({
      ...bundled,
      id: 'profile:00000000000000000003',
      isDefault: false,
      parentId: bundled.id,
      profile: { ...bundled.profile, title: 'Adaptive copy' },
    })
    await openFree(client, [bundled])

    const editButton = screen.getByRole('button', { name: '编辑曲线Adaptive v2' })
    expect(editButton.textContent).toBe('编辑')
    expect(screen.queryByRole('button', { name: '删除曲线Adaptive v2' })).toBeNull()
    expect(screen.queryByRole('button', { name: '隐藏曲线Adaptive v2' })).toBeNull()
    fireEvent.click(editButton)
    const dialog = screen.getByRole('dialog', { name: '另存为曲线' })
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', 'Adaptive v2 副本')
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Adaptive copy' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    const [profile, options] = client.createProfile.mock.calls[0]
    expect(profile).toEqual({ ...bundled.profile, title: 'Adaptive copy' })
    expect(options).toEqual({
      parentId: bundled.id,
      metadata: { source: 'easy-mode', easyModeCategory: '' },
    })
    expect(client.updateProfile).not.toHaveBeenCalled()
  })

  it('搜索匹配显示分类、萃取类型、用户标签与官方内置技术标签', async () => {
    const client = fakeClient()
    const categorized: ProfileRecord = {
      ...appProfileFixture,
      isDefault: true,
      metadata: { ...appProfileFixture.metadata, easyModeCategory: '每日柔和', easyModeTags: ['花香', '尾韵干净'] },
    }
    const pourover: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000002',
      isDefault: false,
      metadata: { source: 'easy-mode', easyModeCategory: '手冲', easyModeTags: ['低压力'] },
      profile: { ...appProfileFixture.profile, title: 'Filter One', beverage_type: 'pourover' },
    }
    const cleaning: ProfileRecord = {
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      metadata: { source: 'easy-mode' },
      profile: { ...appProfileFixture.profile, title: 'Cleaning flush', beverage_type: 'cleaning' },
    }
    await openFree(client, [categorized, pourover, cleaning])
    const search = (value: string) => fireEvent.change(screen.getByRole('textbox', { name: '搜索曲线' }), { target: { value } })

    search('每日柔和')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Adaptive v2'])
    expect(categorized.profile.beverage_type).toBe('espresso')
    search('花香')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Adaptive v2'])
    search('settings_2c')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Adaptive v2'])
    search('手冲')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Filter One'])
    search('pourover')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Filter One'])
    search('清洁')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Cleaning flush'])
    search('')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Adaptive v2', 'Cleaning flush', 'Filter One'])
  })

  it('所有阶段以完整摘要卡片并列，新阶段插入当前卡片后并可排序删除', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileStages(dialog)
    const strip = within(dialog).getByRole('list', { name: '阶段卡片' })
    expect(within(strip).getAllByRole('listitem')).toHaveLength(1)
    const first = within(strip).getByRole('listitem', { name: '阶段 1' })
    expect(within(first).getByRole('button', { name: '编辑阶段 1 温度' }).textContent).toContain('咖啡')
    expect(within(first).getByRole('button', { name: '编辑阶段 1 泵' }).textContent).toContain('流量')
    expect(within(first).getByRole('button', { name: '编辑阶段 1 限制' }).textContent).toContain('关闭')
    expect(within(first).getByRole('button', { name: '编辑阶段 1 Maximum' }).textContent).toContain('30')
    expect(within(first).getByRole('button', { name: '编辑阶段 1 继续条件' }).textContent).toContain('关闭')
    fireEvent.change(within(first).getByRole('textbox', { name: '阶段 1 名称' }), { target: { value: 'Preinfusion' } })

    fireEvent.click(within(first).getByRole('button', { name: '在阶段 1 后添加' }))
    let cards = within(strip).getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    expect(cards[1].getAttribute('aria-current')).toBe('step')
    fireEvent.change(within(cards[1]).getByRole('textbox', { name: '阶段 2 名称' }), { target: { value: 'Bloom' } })
    fireEvent.click(within(cards[0]).getByRole('button', { name: '在阶段 1 后添加' }))
    cards = within(strip).getAllByRole('listitem')
    expect(cards.map((card) => (within(card).getByRole('textbox') as HTMLInputElement).value)).toEqual(['Preinfusion', 'Preinfusion', 'Bloom'])
    expect(cards[1].getAttribute('aria-current')).toBe('step')
    fireEvent.change(within(cards[1]).getByRole('textbox', { name: '阶段 2 名称' }), { target: { value: 'Inserted' } })

    fireEvent.click(within(cards[0]).getByRole('button', { name: '后移阶段 1' }))
    cards = within(strip).getAllByRole('listitem')
    expect(cards.map((card) => (within(card).getByRole('textbox') as HTMLInputElement).value)).toEqual(['Inserted', 'Preinfusion', 'Bloom'])
    fireEvent.click(within(cards[1]).getByRole('button', { name: '删除阶段 2' }))
    cards = within(strip).getAllByRole('listitem')
    expect(cards.map((card) => (within(card).getByRole('textbox') as HTMLInputElement).value)).toEqual(['Inserted', 'Bloom'])
    fireEvent.click(within(cards[1]).getByRole('button', { name: '删除阶段 2' }))
    cards = within(strip).getAllByRole('listitem')
    expect(cards).toHaveLength(1)
    expect((within(cards[0]).getByRole('button', { name: '删除阶段 1' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('插入与删除保持各阶段身份，不串改来源或连带删除后一阶段', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      profile: {
        ...appProfileFixture.profile,
        title: 'Stable stages',
        steps: ['Alpha', 'Beta', 'Gamma'].map((name, index) => ({
          ...appProfileFixture.profile.steps[0],
          name,
          temperature: 90 + index,
        })),
      },
    }
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Stable stages' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openProfileStages(dialog)
    const names = () => within(dialog).getAllByRole('listitem')
      .map((card) => (within(card).getByRole('textbox') as HTMLInputElement).value)
    const betaInput = within(dialog).getByRole('textbox', { name: '阶段 2 名称' }) as HTMLInputElement

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '在阶段 1 后添加' }))
    expect(betaInput).toHaveProperty('value', 'Beta')
    expect(names()).toEqual(['Alpha', 'Alpha', 'Beta', 'Gamma'])
    fireEvent.change(betaInput, { target: { value: 'Beta edited' } })
    expect(names()).toEqual(['Alpha', 'Alpha', 'Beta edited', 'Gamma'])

    const removeInserted = within(dialog).getByRole('button', { name: '删除阶段 2' })
    act(() => {
      removeInserted.click()
      removeInserted.click()
    })
    expect(names()).toEqual(['Alpha', 'Beta edited', 'Gamma'])
  })

  it('复制阶段的 limiter 与 exit 独立修改，不污染来源阶段', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      profile: {
        ...appProfileFixture.profile,
        title: 'Clone isolation',
        steps: [{
          ...appProfileFixture.profile.steps[0],
          exit: { type: 'pressure', condition: 'over', value: 4 },
          limiter: { value: 9, range: 0.6 },
        }],
      },
    }
    client.updateProfile.mockImplementation(async (_id: string, patch: { profile: ProfileData }) => ({ ...custom, profile: patch.profile }))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Clone isolation' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '在阶段 1 后添加' }))

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 2 限制' }))
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 2 压力上限' }), { target: { value: '7' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 2 限制容差' }), { target: { value: '1.1' } })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 2 继续条件' }))
    fireEvent.click(within(within(dialog).getByRole('group', { name: '阶段 2 继续条件比较' })).getByRole('button', { name: '低于' }))
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 2 继续条件阈值' }), { target: { value: '2' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledTimes(1))
    const steps = client.updateProfile.mock.calls[0][1].profile.steps
    expect(steps[0].exit).toEqual({ type: 'pressure', condition: 'over', value: 4 })
    expect(steps[0].limiter).toEqual({ value: 9, range: 0.6 })
    expect(steps[1].exit).toEqual({ type: 'pressure', condition: 'under', value: 2 })
    expect(steps[1].limiter).toEqual({ value: 7, range: 1.1 })
    expect(custom.profile.steps[0].exit).toEqual({ type: 'pressure', condition: 'over', value: 4 })
    expect(custom.profile.steps[0].limiter).toEqual({ value: 9, range: 0.6 })
  })

  it('编辑器保存全局停止、预热、容量计数与统一 Range，保留各阶段限制值', async () => {
    const client = fakeClient()
    const flowStep = {
      ...appProfileFixture.profile.steps[0],
      name: 'Flow',
      pump: 'flow' as const,
      flow: 2,
      limiter: { value: 8, range: 0.6 },
    }
    const pressureStep = {
      ...appProfileFixture.profile.steps[0],
      name: 'Pressure',
      pump: 'pressure' as const,
      pressure: 9,
      limiter: { value: 4, range: 0.4 },
    }
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      profile: {
        ...appProfileFixture.profile,
        title: 'Global settings',
        steps: [flowStep, pressureStep],
        target_volume_count_start: 0,
      },
    }
    client.updateProfile.mockImplementation(async (_id, patch) => ({ ...custom, ...patch }))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Global settings' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openProfileGlobal(dialog)

    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '预热储水盘' }), { target: { value: '40' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '停止于重量' }), { target: { value: '42.5' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '停止于容量' }), { target: { value: '80' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '预浸结束于' }), { target: { value: '1' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '流量 Range' }), { target: { value: '1.2' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '压力 Range' }), { target: { value: '0.8' } })
    saveProfileDraft(dialog)

    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledTimes(1))
    const saved = client.updateProfile.mock.calls[0][1].profile as ProfileData
    expect(saved.tank_temperature).toBe(40)
    expect(saved.target_weight).toBe(42.5)
    expect(saved.target_volume).toBe(80)
    expect(saved.target_volume_count_start).toBe(1)
    expect(saved.steps[0].limiter).toEqual({ value: 8, range: 0.8 })
    expect(saved.steps[1].limiter).toEqual({ value: 4, range: 1.2 })
    expect(custom.profile.steps[0].limiter).toEqual({ value: 8, range: 0.6 })
    expect(custom.profile.steps[1].limiter).toEqual({ value: 4, range: 0.4 })
    expect(saved).not.toHaveProperty('maximum_flow_range_advanced')
    expect(saved).not.toHaveProperty('maximum_pressure_range_advanced')
  })

  it('全局参数错误指出字段、当前值和范围，并定位全局设定中的输入', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = { ...appProfileFixture, isDefault: false }
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Adaptive v2' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openProfileGlobal(dialog)
    const input = within(dialog).getByRole('spinbutton', { name: '预热储水盘' })

    fireEvent.change(input, { target: { value: '46' } })
    openProfileStages(dialog)
    saveProfileDraft(dialog)

    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '预热储水盘：当前值 46 °C，允许范围为 0–45 °C。')
    expect(within(dialog).getByRole('spinbutton', { name: '预热储水盘' })).toHaveProperty('ariaInvalid', 'true')
    expect(client.updateProfile).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: '03全局设定' }).getAttribute('aria-current')).toBe('step')
  })

  it('全局 Range 错误定位全局设定而不是误跳到阶段编辑', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Invalid Range' } })
    openProfileGlobal(dialog)
    const input = within(dialog).getByRole('spinbutton', { name: '压力 Range' })

    fireEvent.change(input, { target: { value: '6' } })
    openProfileStages(dialog)
    saveProfileDraft(dialog)

    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '压力 Range：当前值 6 bar，允许范围为 0–5 bar。')
    expect(within(dialog).getByRole('spinbutton', { name: '压力 Range' })).toHaveProperty('ariaInvalid', 'true')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: '03全局设定' }).getAttribute('aria-current')).toBe('step')
  })

  it('单阶段限制容差错误仍定位该阶段，不误报为全局 Range', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Invalid stage Range' } })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 限制' }))
    fireEvent.click(within(within(dialog).getByRole('group', { name: '阶段 1 限制开关' })).getByRole('button', { name: '开启' }))
    const input = within(dialog).getByRole('spinbutton', { name: '阶段 1 限制容差' })

    fireEvent.change(input, { target: { value: '6' } })
    saveProfileDraft(dialog)

    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '阶段 1 限制容差：当前值 6 ±，允许范围为 0–5 ±。')
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 限制容差' })).toHaveProperty('ariaInvalid', 'true')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: '02萃取阶段' }).getAttribute('aria-current')).toBe('step')
    expect(within(dialog).getByRole('region', { name: '阶段 1 限制设置' })).toBeTruthy()
  })

  it('100 个阶段时禁用所有新增入口，删除后可再次添加', async () => {
    const client = fakeClient()
    const full: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      profile: {
        ...appProfileFixture.profile,
        title: 'Full profile',
        steps: Array.from({ length: 100 }, (_, index) => ({ ...appProfileFixture.profile.steps[0], name: `Stage ${index + 1}` })),
      },
    }
    await openFree(client, [full])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Full profile' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openProfileStages(dialog)
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(100)
    expect(within(dialog).getByRole('button', { name: '添加阶段' })).toHaveProperty('disabled', true)
    expect(within(dialog).getByRole('button', { name: '在阶段 100 后添加' })).toHaveProperty('disabled', true)

    fireEvent.click(within(dialog).getByRole('button', { name: '删除阶段 100' }))
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(99)
    expect(within(dialog).getByRole('button', { name: '在阶段 99 后添加' })).toHaveProperty('disabled', false)
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '在阶段 99 后添加' }))
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(100)
  })

  it('新卡片滚动到可见位置，展开时以收起入口替换摘要并管理焦点', async () => {
    const client = fakeClient()
    const scrollIntoView = vi.fn()
    const scrollTo = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    Object.defineProperty(HTMLDivElement.prototype, 'scrollTo', { configurable: true, value: scrollTo })
    await openFree(client)
    scrollIntoView.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileStages(dialog)
    const summary = within(dialog).getByRole('button', { name: '编辑阶段 1 温度' })

    summary.focus()
    fireEvent.click(summary)
    const collapse = within(dialog).getByRole('button', { name: '收起阶段 1 温度设置' })
    expect(within(dialog).queryByRole('button', { name: '编辑阶段 1 温度' })).toBeNull()
    expect(within(dialog).getByRole('region', { name: '阶段 1 温度设置' }).textContent).not.toContain('咖啡 · 93°C')
    expect(document.activeElement).toBe(collapse)
    fireEvent.click(collapse)
    const restoredSummary = within(dialog).getByRole('button', { name: '编辑阶段 1 温度' })
    expect(document.activeElement).toBe(restoredSummary)
    expect(restoredSummary.textContent).toContain('咖啡 · 93°C')
    expect(within(dialog).queryByRole('region', { name: '阶段 1 温度设置' })).toBeNull()
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '在阶段 1 后添加' }))
    expect(within(dialog).getByRole('listitem', { name: '阶段 2' }).getAttribute('aria-current')).toBe('step')
    expect(scrollTo).toHaveBeenCalledWith({ left: expect.any(Number), behavior: 'smooth' })
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('编辑器左侧用三步导航切换基本信息、萃取阶段与全局设定', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Adaptive v2' }))
    const dialog = await screen.findByRole('dialog', { name: '编辑曲线' })
    const basicsButton = within(dialog).getByRole('button', { name: '01基本信息' })
    const basics = within(dialog).getByRole('region', { name: '基本信息' })

    expect(basicsButton.getAttribute('aria-current')).toBe('step')
    expect(within(basics).getByRole('textbox', { name: '曲线名称' })).toBeTruthy()
    expect(within(basics).getByRole('spinbutton', { name: '默认建议粉重' })).toBeTruthy()
    expect(within(basics).queryByRole('spinbutton', { name: '预热储水盘' })).toBeNull()
    expect(within(dialog).queryByRole('list', { name: '阶段卡片' })).toBeNull()

    openProfileGlobal(dialog)
    expect(within(dialog).getByRole('button', { name: '03全局设定' }).getAttribute('aria-current')).toBe('step')
    const globalSettings = within(dialog).getByRole('region', { name: '全局设定' })
    expect(within(globalSettings).getByRole('spinbutton', { name: '预热储水盘' })).toBeTruthy()
    expect(within(globalSettings).queryByRole('spinbutton', { name: '默认建议粉重' })).toBeNull()
    expect(within(dialog).queryByRole('textbox', { name: '曲线名称' })).toBeNull()
    expect(within(dialog).queryByRole('list', { name: '阶段卡片' })).toBeNull()

    openProfileStages(dialog)
    expect(within(dialog).getByRole('button', { name: '02萃取阶段' }).getAttribute('aria-current')).toBe('step')
    expect(within(dialog).getByRole('list', { name: '阶段卡片' })).toBeTruthy()
    expect(within(dialog).queryByRole('region', { name: '全局设定' })).toBeNull()
  })

  it('编辑器不自动聚焦名称，步骤往返保留基本信息与阶段卡片交互', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    const basics = within(dialog).getByRole('region', { name: '基本信息' })

    expect(basics).toHaveProperty('className', 'profile-editor-basics')
    expect(document.activeElement).not.toBe(within(basics).getByRole('textbox', { name: '曲线名称' }))
    fireEvent.change(within(basics).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Small tablet' } })
    openProfileGlobal(dialog)
    expect(within(dialog).getByRole('button', { name: '03全局设定' }).getAttribute('aria-current')).toBe('step')
    openProfileBasics(dialog)
    expect(within(dialog).getByRole('textbox', { name: '曲线名称' })).toHaveProperty('value', 'Small tablet')
    expect(within(dialog).getByRole('spinbutton', { name: '默认建议粉重' })).toBeTruthy()
    openProfileStages(dialog)
    expect(within(dialog).getByRole('region', { name: '萃取阶段' })).toHaveProperty('className', 'profile-editor-stages active')
    openMaximum(dialog)
    const cards = within(dialog).getByRole('list', { name: '阶段卡片' })
    expect(cards.contains(within(dialog).getByRole('region', { name: '阶段 1 Maximum 设置' }))).toBe(true)
  })

  it('条件编辑控件替换当前摘要，切换卡片后仅保留一项展开', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '在阶段 1 后添加' }))
    const cards = within(dialog).getAllByRole('listitem')
    const trigger = within(cards[0]).getByRole('button', { name: '编辑阶段 1 温度' })
    trigger.focus()
    fireEvent.click(trigger)

    const condition = within(dialog).getByRole('region', { name: '阶段 1 温度设置' })
    expect(cards[0].contains(condition)).toBe(true)
    expect(within(cards[0]).queryByRole('button', { name: '编辑阶段 1 温度' })).toBeNull()
    expect(document.activeElement).toBe(within(condition).getByRole('button', { name: '收起阶段 1 温度设置' }))
    expect(within(dialog).getByRole('list', { name: '阶段卡片' })).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: '返回阶段卡片' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: '确认' })).toBeNull()
    fireEvent.change(within(condition).getByRole('spinbutton', { name: '阶段 1 水温' }), { target: { value: '94.5' } })
    expect(within(condition).getByRole('spinbutton', { name: '阶段 1 水温' })).toHaveProperty('value', '94.5')
    expect(client.createProfile).not.toHaveBeenCalled()

    const secondTrigger = within(cards[1]).getByRole('button', { name: '编辑阶段 2 泵' })
    secondTrigger.focus()
    fireEvent.click(secondTrigger)
    const pumpCondition = within(dialog).getByRole('region', { name: '阶段 2 泵设置' })
    expect(cards[1].contains(pumpCondition)).toBe(true)
    expect(within(cards[1]).queryByRole('button', { name: '编辑阶段 2 泵' })).toBeNull()
    expect(document.activeElement).toBe(within(pumpCondition).getByRole('button', { name: '收起阶段 2 泵设置' }))
    expect(within(dialog).queryByRole('region', { name: '阶段 1 温度设置' })).toBeNull()
    expect(within(cards[0]).getByRole('button', { name: '编辑阶段 1 温度' }).textContent).toContain('94.5°C')
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2)

    fireEvent.click(within(pumpCondition).getByRole('button', { name: '收起阶段 2 泵设置' }))
    expect(within(cards[1]).getByRole('button', { name: '编辑阶段 2 泵' }).getAttribute('aria-expanded')).toBe('false')
    expect(within(dialog).queryByRole('region', { name: '阶段 2 泵设置' })).toBeNull()
  })

  it('温度与泵摘要在卡片内展开，完整编辑来源、切换速度和目标后保存', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 温度' }))
    const sensor = within(dialog).getByRole('group', { name: '阶段 1 温度来源' })
    fireEvent.click(within(sensor).getByRole('button', { name: '水' }))
    const temperature = within(dialog).getByRole('slider', { name: '阶段 1 水温' })
    expect(temperature).toHaveProperty('step', '0.5')
    fireEvent.change(temperature, { target: { value: '94.5' } })

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 泵' }))
    const pump = within(dialog).getByRole('group', { name: '阶段 1 泵模式' })
    fireEvent.click(within(pump).getByRole('button', { name: '压力' }))
    const transition = within(dialog).getByRole('group', { name: '阶段 1 切换速度' })
    fireEvent.click(within(transition).getByRole('button', { name: '快地' }))
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 压力' }), { target: { value: '6.5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '收起阶段 1 泵设置' }))
    expect(within(dialog).getByRole('button', { name: '编辑阶段 1 温度' }).textContent).toContain('水')
    expect(within(dialog).getByRole('button', { name: '编辑阶段 1 泵' }).textContent).toContain('快地')

    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Complete pump' } })
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0].steps[0]).toMatchObject({
      sensor: 'water', temperature: 94.5, pump: 'pressure', pressure: 6.5, transition: 'fast',
    })
  })

  it('限制器按泵模式显示相反变量上限，并保存默认值、修改值与容差', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 限制' }))
    const toggle = within(dialog).getByRole('group', { name: '阶段 1 限制开关' })
    fireEvent.click(within(toggle).getByRole('button', { name: '开启' }))
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 压力上限' })).toHaveProperty('value', '9')
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 压力上限' })).toHaveProperty('max', '12')
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 限制容差' })).toHaveProperty('value', '0.6')
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 限制容差' })).toHaveProperty('max', '5')
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 限制容差' }), { target: { value: '1.2' } })

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 泵' }))
    const pump = within(dialog).getByRole('group', { name: '阶段 1 泵模式' })
    fireEvent.click(within(pump).getByRole('button', { name: '压力' }))
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 限制' }))
    const cap = within(dialog).getByRole('spinbutton', { name: '阶段 1 流量上限' })
    expect(cap).toHaveProperty('max', '15')
    fireEvent.change(cap, { target: { value: '8' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '收起阶段 1 限制设置' }))
    expect(within(dialog).getByRole('button', { name: '编辑阶段 1 限制' }).textContent).toContain('流量')

    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Limited pressure' } })
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0].steps[0]).toMatchObject({
      pump: 'pressure', limiter: { value: 8, range: 1.2 },
    })
  })

  it('Maximum 在卡片内编辑重量、时间与容量，空重量按关闭保存且摘要同步', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 Maximum' }))
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 重量' })).toHaveProperty('value', '')
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 容量' })).toHaveProperty('value', '0')
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '42' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 容量' }), { target: { value: '500' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 重量' }), { target: { value: '45' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '收起阶段 1 Maximum 设置' }))
    const summary = within(dialog).getByRole('button', { name: '编辑阶段 1 Maximum' }).textContent
    expect(summary).toContain('42')
    expect(summary).toContain('500')
    expect(summary).toContain('45')

    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Maximums' } })
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0].steps[0]).toMatchObject({ seconds: 42, volume: 500, weight: 45 })
  })

  it('Maximum 越界保留草稿且不保存，清空重量与零时间容量按关闭写回', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      ...appProfileFixture, id: 'profile:00000000000000000003', isDefault: false, profile,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Maximum limits' } })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 Maximum' }))
    const invalidMaximums = [
      ['阶段 1 重量', '1001', '', '阶段 1 重量：当前值 1001 g，允许范围为 0–1000 g。'],
      ['阶段 1 时长', '128', '30', '阶段 1 时长：当前值 128 秒，允许范围为 0–127 秒。'],
      ['阶段 1 容量', '1024', '0', '阶段 1 容量：当前值 1024 ml，允许范围为 0–1023 ml。'],
    ] as const
    for (const [label, value, reset, message] of invalidMaximums) {
      fireEvent.change(within(dialog).getByRole('spinbutton', { name: label }), { target: { value } })
      saveProfileDraft(dialog)
      expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', message)
      expect(client.createProfile).not.toHaveBeenCalled()
      expect(within(dialog).getByRole('spinbutton', { name: label })).toHaveProperty('value', value)
      fireEvent.change(within(dialog).getByRole('spinbutton', { name: label }), { target: { value: reset } })
    }

    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 重量' }), { target: { value: '' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' }), { target: { value: '0' } })
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 容量' }), { target: { value: '0' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '收起阶段 1 Maximum 设置' }))
    expect(within(dialog).getByRole('button', { name: '编辑阶段 1 Maximum' }).textContent).not.toMatch(/[1-9]/)
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0].steps[0]).toMatchObject({ weight: null, seconds: 0, volume: 0 })
  })

  it('Maximum 三个滑杆归零时显示关闭而不是零或空白', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openMaximum(dialog)
    const condition = within(dialog).getByRole('region', { name: '阶段 1 Maximum 设置' })

    for (const label of ['阶段 1 重量', '阶段 1 时长', '阶段 1 容量']) {
      fireEvent.change(within(condition).getByRole('slider', { name: label }), { target: { value: '0' } })
      expect(within(condition).getByRole('slider', { name: label })).toHaveProperty('value', '0')
      expect(within(condition).getByRole('spinbutton', { name: label }).getAttribute('aria-valuetext')).toBe('关闭')
    }
    expect(within(condition).getAllByText('关闭')).toHaveLength(3)
  })

  it('Maximum 必填数值清空时保留空草稿并阻止保存，不静默改成零', async () => {
    const client = fakeClient()
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })
    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Required maximum' } })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 Maximum' }))
    const seconds = within(dialog).getByRole('spinbutton', { name: '阶段 1 时长' })

    fireEvent.change(seconds, { target: { value: '' } })
    expect(seconds).toHaveProperty('value', '')
    saveProfileDraft(dialog)
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '阶段 1 时长：当前值 未填写，允许范围为 0–127 秒。')
    expect(client.createProfile).not.toHaveBeenCalled()
    expect(seconds).toHaveProperty('value', '')
  })

  it('继续条件可启用并编辑压力或流量、超过或低于及阈值后真实保存', async () => {
    const client = fakeClient()
    client.createProfile.mockImplementation(async (profile: ProfileData) => ({
      ...appProfileFixture,
      id: 'profile:00000000000000000003',
      isDefault: false,
      profile,
    }))
    await openFree(client)
    fireEvent.click(screen.getByRole('button', { name: '添加新曲线' }))
    const dialog = screen.getByRole('dialog', { name: '添加新曲线' })

    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 继续条件' }))
    expect(within(dialog).queryByRole('spinbutton', { name: '阶段 1 继续条件阈值' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('group', { name: '阶段 1 继续条件开关' }).querySelectorAll('button')[1])
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 继续条件阈值' })).toHaveProperty('value', '6')
    fireEvent.click(within(within(dialog).getByRole('group', { name: '阶段 1 继续条件类型' })).getByRole('button', { name: '流量' }))
    fireEvent.click(within(within(dialog).getByRole('group', { name: '阶段 1 继续条件比较' })).getByRole('button', { name: '低于' }))
    const threshold = within(dialog).getByRole('spinbutton', { name: '阶段 1 继续条件阈值' })
    expect(threshold).toHaveProperty('max', '8')
    fireEvent.change(threshold, { target: { value: '2.5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '收起阶段 1 继续条件设置' }))
    expect(within(dialog).getByRole('button', { name: '编辑阶段 1 继续条件' }).textContent).toContain('流量 低于 2.5 ml/s')

    openProfileBasics(dialog)
    fireEvent.change(within(dialog).getByRole('textbox', { name: '曲线名称' }), { target: { value: 'Move on flow' } })
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.createProfile).toHaveBeenCalledTimes(1))
    expect(client.createProfile.mock.calls[0][0].steps[0].exit).toEqual({ type: 'flow', condition: 'under', value: 2.5 })
  })

  it('继续条件启用后的零或越界阈值保留修正控件，明确关闭写 null', async () => {
    const client = fakeClient()
    const custom: ProfileRecord = {
      ...appProfileFixture,
      isDefault: false,
      profile: { ...appProfileFixture.profile, title: 'Exit safety' },
    }
    client.updateProfile.mockImplementation(async (_id: string, patch: { profile: ProfileData }) => ({ ...custom, profile: patch.profile }))
    await openFree(client, [custom])
    fireEvent.click(screen.getByRole('button', { name: '编辑曲线Exit safety' }))
    const dialog = screen.getByRole('dialog', { name: '编辑曲线' })
    openProfileStages(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: '编辑阶段 1 继续条件' }))
    fireEvent.click(within(within(dialog).getByRole('group', { name: '阶段 1 继续条件开关' })).getByRole('button', { name: '开启' }))
    const threshold = within(dialog).getByRole('spinbutton', { name: '阶段 1 继续条件阈值' })

    fireEvent.change(threshold, { target: { value: '0' } })
    expect(within(dialog).getByRole('spinbutton', { name: '阶段 1 继续条件阈值' })).toHaveProperty('value', '0')
    saveProfileDraft(dialog)
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '阶段 1 继续条件阈值：当前值 0 bar，允许范围为 大于 0 且不超过 12 bar。')
    expect(client.updateProfile).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: '阶段 1 继续条件阈值' }), { target: { value: '13' } })
    saveProfileDraft(dialog)
    expect(client.updateProfile).not.toHaveBeenCalled()

    fireEvent.click(within(within(dialog).getByRole('group', { name: '阶段 1 继续条件开关' })).getByRole('button', { name: '关闭' }))
    saveProfileDraft(dialog)
    await waitFor(() => expect(client.updateProfile).toHaveBeenCalledTimes(1))
    expect(client.updateProfile.mock.calls[0][1].profile.steps[0].exit).toBeNull()
  })

  it('真实萃取接管时显示自由创作曲线名，完成后返回原曲线详情', async () => {
    const client = fakeClient()
    await openFree(client)
    client.getWorkflow.mockResolvedValue({
      id: 'workflow-free',
      name: 'Adaptive v2',
      targetYield: 36,
      actualYield: null,
      profile: appProfileFixture.profile,
    })

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-16T08:00:00.000Z',
      pressure: 8.8, flow: 1.5, profileFrame: 0,
    }))
    expect(await screen.findByRole('heading', { name: 'Adaptive v2', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '自由创作', level: 1 })).toBeNull()
    const extraction = screen.getByRole('main')
    expect(within(extraction).getByText('自由创作')).toBeTruthy()
    expect(within(extraction).getAllByText('Adaptive v2')).toHaveLength(1)

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-16T08:00:30.000Z' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回到自由创作' }))
    expect(await screen.findByRole('heading', { name: '自由创作', level: 1 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Adaptive v2', level: 2 })).toBeTruthy()
  })
})

describe('P07 萃取历史', () => {
  const summary: ShotSummary = {
    id: 'shot-2026-001',
    timestamp: '2026-11-19T08:00:00+08:00',
    profile: appProfileFixture.profile,
    profileId: 'profile:6a601718091872d5167f',
    easyMode: {
      schemaVersion: 1,
      source: 'drink',
      profileId: 'profile:6a601718091872d5167f',
      drinkId: 'espresso',
      drinkName: '浓缩',
    },
    actualYield: 36,
    stopReason: 'targetWeight',
  }

  const machine = (
    timestamp: string,
    substate: string,
    pressure: number,
    mixTemperature: number,
  ): ShotDetail['measurements'][number]['machine'] => ({
    timestamp,
    state: 'espresso',
    substate,
    pressure,
    flow: pressure > 0 ? 2.5 : 0,
    targetPressure: 9,
    targetFlow: 2,
    mixTemperature,
    groupTemperature: mixTemperature + 3,
    profileFrame: 0,
  })

  const detail: ShotDetail = {
    ...summary,
    measurements: [{
      machine: machine('2026-11-19T00:00:01.000Z', 'pouring', 4, 90),
      scale: { timestamp: '2026-11-19T00:00:01.010Z', weight: 0, weightFlow: 0 },
      volume: 0,
    }, {
      machine: machine('2026-11-19T00:00:05.000Z', 'pouring', 9, 94),
      scale: { timestamp: '2026-11-19T00:00:05.010Z', weight: 36.2, weightFlow: 1.2 },
      volume: 30,
    }, {
      machine: machine('2026-11-19T00:00:06.000Z', 'pouringDone', 0, 94),
      scale: { timestamp: '2026-11-19T00:00:06.010Z', weight: 36.4, weightFlow: 0 },
      volume: 31,
    }],
  }

  it('左侧选择真实摘要，右侧另取详情并联动完整曲线与共享实测指标', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))

    expect(await screen.findByRole('heading', { name: '萃取历史', level: 1 })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    await waitFor(() => expect(client.getShots).toHaveBeenCalledWith({ limit: 20, offset: 0 }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    const option = within(list).getByRole('option')
    expect(option.getAttribute('aria-selected')).toBe('true')
    expect(option.textContent).toContain('08:00')
    expect(option.textContent).toContain('2026/11/19')
    expect(option.textContent).toContain('浓缩')
    expect(option.textContent).toContain('Adaptive v2')
    expect(option.textContent).toContain('36.0')

    await waitFor(() => expect(client.getShot).toHaveBeenCalledWith('shot-2026-001'))
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    expect(within(detailRegion).getByRole('heading', { name: '浓缩', level: 2 })).toBeTruthy()
    expect(within(detailRegion).getByText('Adaptive v2')).toBeTruthy()
    expect(within(detailRegion).getByText('2026/11/19 · 08:00')).toBeTruthy()
    const chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })
    expect(chart.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet')
    expect(chart.getAttribute('viewBox')).toBe('0 0 1000 460')
    expect([...chart.querySelectorAll('.pressure-tick-label')].map((element) => element.textContent)).toEqual([
      '12', '10.5', '9', '7.5', '6', '4.5', '3', '1.5', '0',
    ])
    const pressureGrid = [...chart.querySelectorAll('.pressure-grid')]
    expect(pressureGrid[0]?.getAttribute('y1')).toBe('50')
    expect(pressureGrid[pressureGrid.length - 1]?.getAttribute('y1')).toBe('430')
    expect(chart.querySelector('.time-tick-label')?.getAttribute('y')).toBe('454')
    expect(chart.querySelector('.live-pressure-path')?.getAttribute('d')).not.toBe('')
    const summaryMetrics = detailRegion.querySelector('.extraction-summary-metrics') as HTMLElement
    expect(summaryMetrics).not.toBeNull()
    expect(Array.from(summaryMetrics.children).map((tile) => tile.querySelector('span')?.textContent)).toEqual([
      '平均水温', '压力', '流速', '萃取时长', '出杯液重',
    ])
    expect(within(summaryMetrics).getByText('出杯液重').parentElement?.textContent).toContain('36.4')
    expect(within(summaryMetrics).getByText('萃取时长').parentElement?.textContent).toContain('00:04')
    expect(within(summaryMetrics).getByText('平均水温').parentElement?.textContent).toContain('92.0')
    expect(within(summaryMetrics).getByText('平均水温').parentElement?.textContent).toContain('°C')
    expect(within(summaryMetrics).getByText('压力').parentElement?.textContent).toContain('9.0')
    expect(within(summaryMetrics).getByText('压力').parentElement?.textContent).toContain('bar')
    expect(within(summaryMetrics).getByText('流速').parentElement?.textContent).toContain('2.5')
    expect(within(summaryMetrics).getByText('流速').parentElement?.textContent).toContain('ml/s')
    expect(within(detailRegion).queryByText('峰值压力')).toBeNull()
    expect(detailRegion.querySelector('.history-metrics')).toBeNull()
  })
  it('全屏历史详情在机器接管后恢复同一 Shot 与时刻回读', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const enter = await screen.findByRole('button', { name: '全屏查看' })
    const detailElement = document.querySelector('.history-detail') as HTMLElement
    const chart = screen.getByRole('slider', { name: '完整萃取曲线' })
    fireEvent.keyDown(chart, { key: 'End' })
    const readout = screen.getByRole('region', { name: '历史时刻数据' })
    fireEvent.click(enter)
    expect(detailElement.classList.contains('is-fullscreen')).toBe(true)

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-19T00:10:00.000Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    const stop = await screen.findByRole('button', { name: '停止' })
    stop.focus()
    expect(screen.queryByRole('dialog', { name: '萃取记录详情' })).toBeNull()
    expect(document.querySelector('.history-detail')).toBe(detailElement)
    expect(detailElement.classList.contains('is-fullscreen')).toBe(true)
    expect(document.querySelector('.shot-history-readout')).toBe(readout)
    expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(detailElement.classList.contains('is-fullscreen')).toBe(true)

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-19T00:10:05.000Z' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回萃取历史' }))

    expect(await screen.findByRole('dialog', { name: '萃取记录详情' })).toBe(detailElement)
    expect(screen.getByRole('region', { name: '历史时刻数据' })).toBe(readout)
  })

  it('历史本机分享保存分享时主页当前饮品背景，而不是历史记录或默认色', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.setDrinks({
      ...DEFAULT_DRINK_STORE,
      coverFlow: [{ ...DEFAULT_DRINK_STORE.coverFlow[0], themeColor: '#123456' }, ...DEFAULT_DRINK_STORE.coverFlow.slice(1)],
    })
    client.getSkinServerStatus.mockResolvedValue({ serving: true, port: 8888 })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    fireEvent.click(await screen.findByRole('button', { name: '分享萃取记录' }))
    fireEvent.click(screen.getByRole('button', { name: /保存分享文件到本地/ }))
    fireEvent.click(screen.getByRole('button', { name: '打开系统浏览器' }))
    await screen.findByRole('status')

    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'historyShare', expect.objectContaining({
      shotId: summary.id, pageBackground: '#123456',
    }))
  })

  it('历史曲线随容器尺寸自适应 viewBox、压力刻度与最小绘图高度', async () => {
    const resizeCallbacks: Array<(rect: { width: number; height: number }) => void> = []
    class MockResizeObserver {
      private readonly callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) { this.callback = callback }
      observe(element: Element) {
        resizeCallbacks.push((rect) => this.callback([{ contentRect: rect, target: element } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver))
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    const chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })
    const stage = chart.closest('.extraction-chart-stage') as HTMLElement
    expect(stage).not.toBeNull()
    expect(chart.getAttribute('viewBox')).toBe('0 0 1000 460')
    expect(resizeCallbacks.length).toBeGreaterThan(0)

    act(() => resizeCallbacks.forEach((notify) => notify({ width: 1000, height: 700 })))
    expect(chart.getAttribute('viewBox')).toBe('0 0 1000 700')
    expect([...chart.querySelectorAll('.pressure-tick-label')].map((element) => element.textContent)).toEqual([
      '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0',
    ])
    expect(stage.style.minHeight).toBe('240px')

    act(() => resizeCallbacks.forEach((notify) => notify({ width: 1000, height: 200 })))
    expect(chart.getAttribute('viewBox')).toBe('0 0 1000 240')
    expect([...chart.querySelectorAll('.pressure-tick-label')].map((element) => element.textContent)).toEqual([
      '12', '9', '6', '3', '0',
    ])
    expect(stage.style.minHeight).toBe('240px')

    act(() => resizeCallbacks.forEach((notify) => notify({ width: 500, height: 900 })))
    expect(chart.getAttribute('viewBox')).toBe('0 0 1000 1800')
    expect([...chart.querySelectorAll('.pressure-tick-label')].map((element) => element.textContent)).toEqual([
      '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0',
    ])
    expect(stage.style.minHeight).toBe('200px')
  })
  it('历史时间轴按默认 Skin 的实际样本范围，不以 Profile 总时长为下限', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    const chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })

    expect(chart.getAttribute('aria-valuemax')).toBe('5.01')
    expect([...chart.querySelectorAll('.time-tick-label')].map((element) => element.textContent)).toEqual([
      '0s', '1s', '2s', '3s', '4s', '5s',
    ])
    expect(chart.querySelector('.live-time-cursor')?.getAttribute('x1')).toBe('774.53')
    for (const path of chart.querySelectorAll('.target-pressure-path, .target-flow-path, .target-temperature-path')) {
      expect(path.parentElement?.getAttribute('clip-path') ?? '').toMatch(/^url\(#.+\)$/)
    }
    const clipRect = chart.querySelector('clipPath rect')
    expect(clipRect?.getAttribute('x')).toBe('40')
    expect(clipRect?.getAttribute('width')).toBe('920')

    fireEvent.keyDown(chart, { key: 'End' })
    expect(chart.getAttribute('aria-valuenow')).toBe('5.01')
    const readout = within(detailRegion).getByRole('region', { name: '历史时刻数据' })
    expect(within(readout).getByText('压力').parentElement?.textContent).toContain('9.0 bar')
    expect(within(readout).getByText('出杯液重').parentElement?.textContent).toContain('36.4 g')
  })

  it('历史曲线以首个真实萃取帧为 0 秒，首帧各机器维度有数据且不回填较晚秤帧', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    const chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })

    for (const selector of ['.live-pressure-path', '.live-flow-path', '.live-temperature-path']) {
      expect(chart.querySelector(selector)?.getAttribute('d')?.startsWith('M40 ')).toBe(true)
    }
    expect(chart.querySelector('.live-output-path')?.getAttribute('d')?.startsWith('M40 ')).toBe(false)

    fireEvent.keyDown(chart, { key: 'Home' })
    let readout = within(detailRegion).getByRole('region', { name: '历史时刻数据' })
    expect(readout.textContent).toContain('历史时刻 00:00')
    expect(within(readout).getByText('压力').parentElement?.textContent).toContain('4.0 bar')
    expect(within(readout).getByText('流速').parentElement?.textContent).toContain('2.5 ml/s')
    expect(within(readout).getByText('水温').parentElement?.textContent).toContain('90.0°C')
    expect(within(readout).getByText('出杯液重').parentElement?.textContent).toContain('--')

    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    readout = within(detailRegion).getByRole('region', { name: '历史时刻数据' })
    expect(within(readout).getByText('出杯液重').parentElement?.textContent).toContain('0.0 g')
  })

  it('历史详情复用萃取完成态的时刻回读、阶段实际时长与结束原因，并提供含平均值的逐阶段报告', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const replayProfile = {
      ...summary.profile,
      steps: [
        { ...summary.profile.steps[0], name: 'preinfusion', seconds: 5 },
        { ...summary.profile.steps[0], name: 'Extraction', seconds: 30 },
      ],
    }
    const replaySummary = { ...summary, profile: replayProfile }
    const frame = (
      timestamp: string,
      substate: string,
      profileFrame: number,
      pressure: number,
      weight: number,
    ): ShotDetail['measurements'][number] => ({
      machine: { ...machine(timestamp, substate, pressure, 90 + profileFrame * 4), profileFrame },
      scale: { timestamp, weight, weightFlow: weight > 0 ? 1 : 0 },
      volume: null,
    })
    client.getShots.mockResolvedValue({ items: [replaySummary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue({
      ...replaySummary,
      measurements: [
        frame('2026-11-19T00:00:01.000Z', 'preinfusion', 0, 3, 0),
        frame('2026-11-19T00:00:05.000Z', 'pouring', 0, 4, 2),
        frame('2026-11-19T00:00:06.000Z', 'pouring', 1, 8, 10),
        frame('2026-11-19T00:00:10.000Z', 'pouring', 1, 9, 36),
        frame('2026-11-19T00:00:11.000Z', 'pouringDone', 1, 0, 36.4),
      ],
    })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const detailRegion = await screen.findByRole('region', { name: '萃取记录详情' })
    const summaryMetrics = within(detailRegion).getByText('萃取时长').parentElement
    expect(summaryMetrics?.textContent).toContain('00:09')

    const chart = await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })
    fireEvent.keyDown(chart, { key: 'Home' })
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    const readout = within(detailRegion).getByRole('region', { name: '历史时刻数据' })
    expect(readout.textContent).toContain('历史时刻 00:01')
    expect(within(readout).getByText('压力').parentElement?.textContent).toContain('3.0 bar')
    expect(within(readout).getByText('流速').parentElement?.textContent).toContain('2.5 ml/s')
    expect(within(readout).getByText('水温').parentElement?.textContent).toContain('90.0°C')
    expect(within(readout).getByText('出杯液重').parentElement?.textContent).toContain('0.0 g')

    const stages = within(detailRegion).getByRole('region', { name: 'Profile 阶段' })
    const cards = within(stages).getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    expect(cards[0].textContent).toContain('预浸泡')
    expect(cards[0].textContent).toContain('00:05')
    expect(cards[1].textContent).toContain('萃取')
    expect(cards[1].textContent).toContain('00:05')
    const inferred = within(cards[0]).getByRole('button', { name: /数据推测：达到阶段时长 5 秒/ })
    fireEvent.click(inferred)
    expect(within(cards[0]).getByRole('tooltip').textContent).toContain('数据推测：达到阶段时长 5 秒')
    expect(cards[1].textContent).toContain('达到目标液重，萃取已停止')
    expect(detailRegion.querySelector('.history-complete .completion-title')).toBeNull()
    expect(within(detailRegion).queryByRole('button', { name: /返回/ })).toBeNull()

    const openReport = within(detailRegion).getByRole('button', { name: '查看阶段报告' })
    fireEvent.click(openReport)
    const report = screen.getByRole('dialog', { name: '阶段报告' })
    const reportHeader = report.querySelector('.stage-report-header')
    expect(reportHeader?.querySelector('p')).toBeNull()
    expect(reportHeader?.textContent).not.toContain(replayProfile.title)
    expect(reportHeader?.querySelector(':scope > span')?.textContent).toBe('开始与结束为真实样本；括号内为目标值。')
    expect(report.querySelector('.stage-report-content')?.textContent).not.toContain('开始与结束为真实样本；括号内为目标值。')
    expect(report.querySelector('.stage-report-footer button > .stage-report-close-label')?.textContent).toBe('关闭报告窗口')
    const firstReport = within(report).getByRole('region', { name: '阶段 1 预浸泡' })
    expect(firstReport.textContent).toContain('数据推测：达到阶段时长 5 秒')
    const firstRows = within(firstReport).getAllByRole('row').map((row) => row.textContent)
    expect(firstRows).toEqual([
      '数据开始平均结束',
      '时间 (秒)0-4',
      '水温 (°C)90(93)90(93)90(93)',
      '压力 (bar)3.00(9.00)3.50(9.00)4.00(9.00)',
      '流速 (ml/s)2.50(2.00)2.50(2.00)2.50(2.00)',
      '液重 (g)0.01.02.0',
    ])
    const finalReport = within(report).getByRole('region', { name: '阶段 2 萃取' })
    expect(finalReport.textContent).toContain('达到目标液重，萃取已停止')
    const finalRows = within(finalReport).getAllByRole('row').map((row) => row.textContent)
    expect(finalRows).toContain('时间 (秒)5-10')
    expect(finalRows).toContain('水温 (°C)94(93)94(93)94(93)')
    expect(finalRows).toContain('压力 (bar)8.00(9.00)5.67(9.00)0.00(9.00)')
    expect(finalRows).toContain('流速 (ml/s)2.50(2.00)1.67(2.00)0.00(2.00)')
    expect(finalRows).toContain('液重 (g)10.027.536.4')

    fireEvent.click(within(report).getByRole('button', { name: '关闭报告窗口' }))
    expect(screen.queryByRole('dialog', { name: '阶段报告' })).toBeNull()
    expect(document.activeElement).toBe(openReport)
  })

  it('记录可左滑揭示删除，经确认后调用真实 API 并选中下一条', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const second = { ...summary, id: 'shot-second', profile: { ...summary.profile, title: 'Second curve' } }
    client.getShots.mockResolvedValue({ items: [summary, second], total: 2, limit: 20, offset: 0 })
    client.getShot.mockImplementation((id: string) => Promise.resolve({
      ...detail, id, profile: id === second.id ? second.profile : summary.profile,
    }))
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    await screen.findByRole('slider', { name: '完整萃取曲线' })
    const first = within(list).getAllByRole('option')[0]

    fireEvent.pointerDown(first, { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 180, clientY: 40, buttons: 1 })
    fireEvent.pointerMove(first, { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 80, clientY: 42, buttons: 1 })
    fireEvent.pointerUp(first, { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 80, clientY: 42, buttons: 0 })
    fireEvent.click(screen.getByRole('button', { name: '删除 浓缩 08:00' }))

    const dialog = screen.getByRole('alertdialog', { name: '删除萃取记录？' })
    expect(dialog.textContent).toContain('此操作无法撤销')
    fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }))

    await waitFor(() => expect(client.deleteShot).toHaveBeenCalledWith(summary.id))
    await waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(1))
    expect(within(list).getByRole('option').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('1 条记录')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Second curve', level: 3 })).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('删除请求期间不重复提交，失败保留记录与详情并可在原对话框重试', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    let rejectDelete!: (error: Error) => void
    client.deleteShot.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectDelete = reject }))
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    await screen.findByRole('slider', { name: '完整萃取曲线' })
    const option = within(list).getByRole('option')

    fireEvent.keyDown(option, { key: 'Delete' })
    fireEvent.click(screen.getByRole('button', { name: '删除 浓缩 08:00' }))
    const dialog = screen.getByRole('alertdialog', { name: '删除萃取记录？' })
    const confirm = within(dialog).getByRole('button', { name: '确认删除' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(client.deleteShot).toHaveBeenCalledTimes(1)

    await act(async () => rejectDelete(new Error('offline')))
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', '删除失败，记录仍保留，请重试。')
    expect(within(list).getByRole('option')).toBeTruthy()
    expect(screen.getByRole('slider', { name: '完整萃取曲线' })).toBeTruthy()

    client.deleteShot.mockResolvedValueOnce(undefined)
    fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(await screen.findByText('还没有萃取记录。')).toBeTruthy()
    expect(screen.getByText('0 条记录')).toBeTruthy()
    expect(client.deleteShot).toHaveBeenCalledTimes(2)
  })

  it('仅在内嵌 Profile 内容身份一致时显示饮品或自由创作，其余记录归为其他来源', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const variants: ShotSummary[] = [
      summary,
      {
        ...summary,
        id: 'shot-free',
        easyMode: { schemaVersion: 1, source: 'free', profileId: summary.profileId },
      },
      {
        ...summary,
        id: 'shot-mismatched',
        easyMode: { ...summary.easyMode!, profileId: 'profile:00000000000000000000' },
      },
      { ...summary, id: 'shot-without-identity', easyMode: null },
    ]
    client.getShots.mockResolvedValue({ items: variants, total: variants.length, limit: 20, offset: 0 })
    client.getShot.mockImplementation((id: string) => Promise.resolve({
      ...detail,
      id,
      easyMode: variants.find((shot) => shot.id === id)?.easyMode ?? null,
    }))
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    const detailRegion = screen.getByRole('region', { name: '萃取记录详情' })

    for (const [index, expected] of [
      { primary: '浓缩', secondary: 'Adaptive v2' },
      { primary: 'Adaptive v2', secondary: '自由创作' },
      { primary: '其他来源', secondary: 'Adaptive v2' },
      { primary: '其他来源', secondary: 'Adaptive v2' },
    ].entries()) {
      fireEvent.click(within(list).getAllByRole('option')[index])
      expect(await within(detailRegion).findByRole('heading', { name: expected.primary, level: 2 })).toBeTruthy()
      expect(within(detailRegion).getByRole('heading', { name: expected.secondary, level: 3 })).toBeTruthy()
      const copy = within(list).getAllByRole('option')[index].querySelector('.history-record-copy') as HTMLElement
      expect(copy.querySelector('strong')?.textContent).toBe(expected.primary)
      expect(copy.querySelector('small')?.textContent).toBe(expected.secondary)
    }
  })

  it.each([
    { language: 'en', navigation: 'Histories', select: 'Select a shot', detail: 'Shot details', chart: 'Complete extraction chart', duration: 'Time', averageTemperature: 'Avg. Temp.', yieldLabel: 'Weight' },
    { language: 'zh-Hant', navigation: '萃取歷史', select: '選擇萃取記錄', detail: '萃取記錄詳情', chart: '完整萃取曲線', duration: '萃取時長', averageTemperature: '平均水溫', yieldLabel: '出杯液重' },
  ])('$language 历史页使用完整翻译并保留 Shot 中的名称快照', async ({ language, navigation, select, detail: detailLabel, chart, duration, averageTemperature, yieldLabel }) => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language, completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: navigation }))

    expect(await screen.findByRole('heading', { name: navigation, level: 1 })).toBeTruthy()
    expect(await screen.findByRole('listbox', { name: select })).toBeTruthy()
    const detailRegion = screen.getByRole('region', { name: detailLabel })
    expect(await within(detailRegion).findByRole('slider', { name: chart })).toBeTruthy()
    expect(within(detailRegion).getByRole('heading', { name: '浓缩', level: 2 })).toBeTruthy()
    expect(within(detailRegion).getByText(duration).parentElement?.textContent).toContain('00:04')
    expect(within(detailRegion).getByText(averageTemperature).parentElement?.textContent).toContain('°C')
    expect(within(detailRegion).getByText(yieldLabel).parentElement?.textContent).toContain('g')
  })

  it('没有 Shot 时显示真实空态，不请求或伪造详情', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))

    expect(await screen.findByText('还没有萃取记录。')).toBeTruthy()
    expect(screen.getByText('选择一条记录查看详情。')).toBeTruthy()
    expect(screen.getByText('0 条记录')).toBeTruthy()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(client.getShot).not.toHaveBeenCalled()
  })

  it('无摘要液重时用详情秤重补全；手动液重明确标注，完全缺失显示 --', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const scaleOnly = { ...summary, id: 'shot-scale-only', actualYield: null }
    const manualOnly = { ...summary, id: 'shot-manual-only', actualYield: 40 }
    const missing = { ...summary, id: 'shot-missing', actualYield: null }
    client.getShots.mockResolvedValue({ items: [scaleOnly, manualOnly, missing], total: 3, limit: 20, offset: 0 })
    client.getShot.mockImplementation((id: string) => {
      if (id === scaleOnly.id) return Promise.resolve({
        ...scaleOnly,
        measurements: [{ machine: detail.measurements[0].machine, scale: { timestamp: '2026-11-19T00:00:01.010Z', weight: 12.5, weightFlow: 1 }, volume: null }],
      })
      if (id === manualOnly.id) return Promise.resolve({
        ...manualOnly,
        measurements: [{ machine: detail.measurements[0].machine, scale: null, volume: null }],
      })
      return Promise.resolve({ ...missing, measurements: [] })
    })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    const detailRegion = screen.getByRole('region', { name: '萃取记录详情' })
    await within(detailRegion).findByRole('slider', { name: '完整萃取曲线' })

    expect(within(list).getAllByRole('option')[0].textContent).toContain('--')
    expect(within(list).getAllByRole('option')[0].textContent).not.toContain('手动记录')
    expect(within(detailRegion).getByText('出杯液重').parentElement?.textContent).toContain('12.5')
    expect(within(detailRegion).getByText('出杯液重').parentElement?.textContent).not.toContain('手动记录')

    fireEvent.click(within(list).getAllByRole('option')[1])
    await waitFor(() => expect(within(detailRegion).getByText('出杯液重').parentElement?.textContent).toContain('40.0'))
    expect(within(list).getAllByRole('option')[1].textContent).not.toContain('手动记录')
    expect(within(detailRegion).getByText('出杯液重').parentElement?.textContent).toContain('手动记录')

    fireEvent.click(within(list).getAllByRole('option')[2])
    await waitFor(() => expect(within(detailRegion).getByText('出杯液重').parentElement?.textContent).toContain('暂无有效秤重或手动记录'))
    const summaryMetrics = detailRegion.querySelector('.extraction-summary-metrics') as HTMLElement
    for (const label of ['出杯液重', '萃取时长', '平均水温', '压力', '流速']) {
      expect(within(summaryMetrics).getByText(label).parentElement?.textContent).toContain('--')
    }
  })

  it('详情读取失败保留列表选择，重试只重新请求当前详情', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots.mockResolvedValue({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(detail)
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '这条记录的详情读取失败，请重试。重新读取')
    expect(within(list).getByRole('option').getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('slider', { name: '完整萃取曲线' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))

    expect(await screen.findByRole('slider', { name: '完整萃取曲线' })).toBeTruthy()
    expect(client.getShots).toHaveBeenCalledTimes(1)
    expect(client.getShot).toHaveBeenCalledTimes(2)
    expect(client.getShot).toHaveBeenLastCalledWith(summary.id)
  })

  it('列表读取失败时不伪造记录，重新读取成功后恢复首条详情', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShots
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [summary], total: 1, limit: 20, offset: 0 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '萃取历史读取失败，请重试。重新读取')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(client.getShot).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))

    expect(await screen.findByRole('listbox', { name: '选择萃取记录' })).toBeTruthy()
    expect(await screen.findByRole('slider', { name: '完整萃取曲线' })).toBeTruthy()
    expect(client.getShots).toHaveBeenCalledTimes(2)
    expect(client.getShots).toHaveBeenLastCalledWith({ limit: 20, offset: 0 })
  })

  it('快速切换记录时，较早详情的晚到响应不会覆盖当前选择', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const second: ShotSummary = {
      ...summary,
      id: 'shot-second',
      profile: { ...summary.profile, title: 'Second curve' },
      easyMode: { schemaVersion: 1, source: 'free', profileId: summary.profileId },
    }
    let resolveFirst!: (shot: ShotDetail) => void
    let resolveSecond!: (shot: ShotDetail) => void
    client.getShots.mockResolvedValue({ items: [summary, second], total: 2, limit: 20, offset: 0 })
    client.getShot.mockImplementation((id: string) => new Promise<ShotDetail>((resolve) => {
      if (id === summary.id) resolveFirst = resolve
      else resolveSecond = resolve
    }))
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    await waitFor(() => expect(client.getShot).toHaveBeenCalledWith(summary.id))

    fireEvent.click(within(list).getAllByRole('option')[1])
    await waitFor(() => expect(client.getShot).toHaveBeenCalledWith(second.id))
    await act(async () => resolveSecond({ ...second, measurements: detail.measurements }))
    const detailRegion = screen.getByRole('region', { name: '萃取记录详情' })
    expect(await within(detailRegion).findByRole('heading', { name: 'Second curve', level: 2 })).toBeTruthy()
    expect(within(detailRegion).getByRole('heading', { name: '自由创作', level: 3 })).toBeTruthy()

    await act(async () => resolveFirst(detail))

    expect(within(detailRegion).getByRole('heading', { name: 'Second curve', level: 2 })).toBeTruthy()
    expect(within(detailRegion).getByRole('heading', { name: '自由创作', level: 3 })).toBeTruthy()
    expect(within(detailRegion).queryByRole('heading', { name: 'Adaptive v2' })).toBeNull()
  })

  it('列表向上滚动接近末尾自动按当前数量 offset 加载，保留当前选中详情', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...summary,
      id: `shot-page-1-${index}`,
      timestamp: `2026-11-19T08:${String(index).padStart(2, '0')}:00+08:00`,
    }))
    const last = { ...summary, id: 'shot-page-2-20', timestamp: '2026-11-19T09:00:00+08:00' }
    client.getShots
      .mockResolvedValueOnce({ items: firstPage, total: 21, limit: 20, offset: 0 })
      .mockResolvedValueOnce({ items: [last], total: 21, limit: 20, offset: 20 })
    client.getShot.mockImplementation((id: string) => Promise.resolve({ ...detail, id }))
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    await within(list).findAllByRole('option')
    await within(screen.getByRole('region', { name: '萃取记录详情' })).findByRole('slider', { name: '完整萃取曲线' })

    expect(client.getShots).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '加载更多' })).toBeNull()
    Object.defineProperties(list, {
      scrollHeight: { configurable: true, value: 2000 },
      clientHeight: { configurable: true, value: 300 },
    })
    list.scrollTop = 1500
    fireEvent.scroll(list)
    fireEvent.scroll(list)

    await waitFor(() => expect(client.getShots).toHaveBeenNthCalledWith(2, { limit: 20, offset: 20 }))
    await waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(21))
    expect(within(list).getAllByRole('option')[0].getAttribute('aria-selected')).toBe('true')
    expect(client.getShot).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '加载更多' })).toBeNull()
    expect(screen.getByText('21 条记录')).toBeTruthy()

    fireEvent.click(within(list).getAllByRole('option')[20])
    await waitFor(() => expect(client.getShot).toHaveBeenCalledWith('shot-page-2-20'))
    expect(within(list).getAllByRole('option')[20].getAttribute('aria-selected')).toBe('true')
  })

  it('滚动加载失败保留当前详情，离开末尾后再次滚回可按原 offset 重试', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...summary,
      id: `shot-more-${index}`,
    }))
    const last = { ...summary, id: 'shot-more-last' }
    client.getShots
      .mockResolvedValueOnce({ items: firstPage, total: 21, limit: 20, offset: 0 })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [last], total: 21, limit: 20, offset: 20 })
    client.getShot.mockResolvedValue(detail)
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    const list = await screen.findByRole('listbox', { name: '选择萃取记录' })
    await screen.findByRole('slider', { name: '完整萃取曲线' })

    Object.defineProperties(list, {
      scrollHeight: { configurable: true, value: 2000 },
      clientHeight: { configurable: true, value: 300 },
    })
    list.scrollTop = 1500
    fireEvent.scroll(list)

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '更多记录读取失败，请离开末尾后再次向上滚动重试。')
    expect(within(list).getAllByRole('option')).toHaveLength(20)
    expect(screen.getByRole('slider', { name: '完整萃取曲线' })).toBeTruthy()
    expect(client.getShot).toHaveBeenCalledTimes(1)

    list.scrollTop = 0
    fireEvent.scroll(list)
    list.scrollTop = 1500
    fireEvent.scroll(list)

    await waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(21))
    expect(client.getShots).toHaveBeenNthCalledWith(3, { limit: 20, offset: 20 })
    expect(client.getShot).toHaveBeenCalledTimes(1)
  })
})

describe('首启引导', () => {
  it('首次启动按原型顺序显示三种语言，未选择时继续不可用', async () => {
    await renderApp()
    await screen.findByRole('heading', { name: '选择语言' })
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '简体中文',
      '繁體中文',
      'English',
      '继续',
    ])
    expect((screen.getByRole('button', { name: '继续' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('DECENT × DECAID')).toBeNull()
  })

  it('点选语言后立即预览对应文案', async () => {
    await renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '繁體中文' }))
    expect(screen.getByRole('heading', { name: '選擇語言' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '繼續' })).toBeTruthy()
  })

  it('语言写入期间禁用继续按钮，重复点击不会重复写 KV 或提前留下本地语言', async () => {
    const client = fakeClient()
    const storage = memoryStorage()
    await renderApp(client, storage)
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    let finishSave: (() => void) | undefined
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishSave = () => resolve()
    }))
    const confirm = screen.getByRole('button', { name: '继续' }) as HTMLButtonElement

    fireEvent.click(confirm)
    expect(confirm.disabled).toBe(true)
    await waitFor(() => expect(client.setStore).toHaveBeenCalledTimes(1))
    expect(storage.getItem('easymode.language')).toBeNull()
    fireEvent.click(confirm)
    expect(client.setStore).toHaveBeenCalledTimes(1)

    await act(async () => finishSave?.())
    expect(await screen.findByText('在屏幕上选择饮品，用冲煮头开始或停止。')).toBeTruthy()
    expect(storage.getItem('easymode.language')).toBe('zh')
  })

  it('确认语言后写入 KV 并进入四功能介绍', async () => {
    const { client } = await renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))

    expect(await screen.findByText('在屏幕上选择饮品，用冲煮头开始或停止。')).toBeTruthy()
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'zh',
      completed: false,
    }))
  })

  it('首启语言保存失败仍继续本次引导，不留下本地语言并在下次重新选择', async () => {
    const client = fakeClient()
    const storage = memoryStorage()
    client.setStore.mockRejectedValueOnce(new Error('offline'))
    await renderApp(client, storage)
    fireEvent.click(await screen.findByRole('button', { name: 'English' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('Choose a drink on screen. Start or stop at the group head.')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Not saved yet. Setup will restart the next time you open the app.')
    expect(storage.getItem('easymode.language')).toBeNull()

    cleanup()
    const nextClient = fakeClient()
    await renderApp(nextClient, storage)
    expect(await screen.findByRole('heading', { name: '选择语言' })).toBeTruthy()
    expect(nextClient.setStore).not.toHaveBeenCalled()
  })

  it('四功能介绍显示圆形冲煮头示意、四个实体功能与停止，没有跳过入口', async () => {
    await renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))

    expect(await screen.findByRole('img', {
      name: '冲煮头四功能示意：上方热水、右方蒸气、下方萃取、左方冲洗，中央停止',
    })).toBeTruthy()
    for (const label of ['热水', '蒸气', '萃取', '冲洗', '停止']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    expect(screen.queryByRole('button', { name: '跳过' })).toBeNull()
  })

  it('开始使用会写入首启完成标记并进入主页', async () => {
    const { client } = await renderApp()
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    fireEvent.click(await screen.findByRole('button', { name: '开始使用' }))

    await waitFor(() => expect(client.setStore).toHaveBeenNthCalledWith(2, 'easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'zh',
      completed: true,
    }))
    expect(await screen.findByText('自由创作')).toBeTruthy()
  })

  it('系统设置与休眠使用真实页面入口并可返回主页，不再显示占位', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByText('自由创作')

    fireEvent.click(screen.getByRole('button', { name: '系统设置' }))
    expect(await screen.findByRole('heading', { name: '系统设置' })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await screen.findByText('自由创作')

    await holdSleep()
    expect(await screen.findByRole('heading', { name: '休眠' })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await screen.findByText('自由创作')
  })

  it('离开并返回主页会重新提交当前饮品 Workflow', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture])
    await renderApp(client)

    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(1), { timeout: 1500 })
    fireEvent.click(screen.getByRole('button', { name: '萃取历史' }))
    await screen.findByRole('heading', { name: '萃取历史' })
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))

    await waitFor(() => expect(client.putWorkflow).toHaveBeenCalledTimes(2), { timeout: 1500 })
    expect(client.putWorkflow.mock.calls[1][0]).toMatchObject({
      name: '浓缩',
      context: { extras: { 'easy-mode': { drinkId: 'espresso', source: 'drink' } } },
    })
  })

  it('KV 已完成首启时直接进入主页', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)

    expect(await screen.findByText('自由创作')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '选择语言' })).toBeNull()
    expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'onboarding')
  })

  it('从主页切换语言会保留完成标记并直接返回主页', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    const languageEntry = await screen.findByRole('button', { name: 'ZH' })
    expect(languageEntry.textContent).toBe('EN')
    fireEvent.click(languageEntry)
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'en',
      completed: true,
    }))
    expect(await screen.findByText('Free Brew')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'EN' }).textContent).toBe('中')
  })

  it('KV 缺失时迁移有效的旧 localStorage 语言并只补看四功能介绍', async () => {
    const storage = memoryStorage()
    storage.setItem('easymode.language', 'zh-Hant')
    const client = fakeClient()

    await renderApp(client, storage)

    expect(await screen.findByText('在螢幕上選擇飲品，用沖煮頭開始或停止。')).toBeTruthy()
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'zh-Hant',
      completed: false,
    }))
  })

  it('语言选择优先于真实预热状态，确认语言后预热才接管介绍页', async () => {
    const { client } = await renderApp()
    await screen.findByRole('heading', { name: '选择语言' })

    act(() => client.emitSnapshot({ state: 'preheating', substate: 'preparingForShot' }))
    expect(screen.getByRole('heading', { name: '选择语言' })).toBeTruthy()
    expect(document.querySelector('.extraction-shell')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    await screen.findByText('在屏幕上选择饮品，用冲煮头开始或停止。')
    expect(document.querySelector('.extraction-shell .live-state')?.getAttribute('aria-label')).toBe('机器正在预热')

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    expect(await screen.findByText('在屏幕上选择饮品，用冲煮头开始或停止。')).toBeTruthy()
    expect(client.setStore).toHaveBeenCalledTimes(1)
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'zh',
      completed: false,
    })
  })

  it('冲煮头和水位设置页不被真实萃取状态接管，其他页面仍跟随机器状态', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '冲煮头和水位设置' }))
    await screen.findByRole('heading', { name: '冲煮头和水位设置' })

    act(() => client.emitSnapshot({ state: 'espresso', substate: 'pouring' }))
    expect(await screen.findByRole('heading', { name: '冲煮头和水位设置' })).toBeTruthy()
    expect(screen.queryByText('尚未实现')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('DE1 已连接')

    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(document.querySelector('.extraction-shell .live-state')?.getAttribute('aria-label')).toBe('正在萃取')
    expect(document.querySelector('.extraction-title-header .connection-label:last-child')?.textContent).toBe('DE1 已连接')
  })

  it('当前饮品主题覆盖整个应用视口，主页与萃取页背景一致', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    const { container } = await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    await screen.findByRole('heading', { name: '泡茶', level: 1 })

    const appView = container.firstElementChild as HTMLElement
    await waitFor(() => expect(getComputedStyle(appView).backgroundColor).toBe('rgb(226, 234, 219)'))
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 2.1, flow: 4.5, profileFrame: 0,
    }))
    expect(getComputedStyle(appView).backgroundColor).toBe('rgb(226, 234, 219)')
    expect((document.querySelector('.extraction-shell') as HTMLElement).style.getPropertyValue('--page-bg')).toBe('#e2eadb')
  })

  it('热水运行页只显示大计时器和设定参数，点击计时器区域停止', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'hotWater', substate: 'pouring', timestamp: '2026-11-14T08:00:00.000Z',
      pressure: 1.2, flow: 4.8, mixTemperature: 74.5, targetMixTemperature: 75,
    }))
    act(() => client.emitScaleSnapshot({
      timestamp: '2026-11-14T08:00:00.500Z', weight: 12.34, weightFlow: 4.9,
    }))
    act(() => client.emitSnapshot({
      state: 'hotWater', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 1.3, flow: 5, mixTemperature: 75.1, targetMixTemperature: 75,
    }))

    expect(await screen.findByRole('heading', { name: '热水', level: 1 })).toBeTruthy()
    const runningStatus = screen.getByRole('status', { name: '正在出热水' })
    expect(runningStatus.previousElementSibling?.classList.contains('utility-activity-body')).toBe(true)
    expect(runningStatus.nextElementSibling?.classList.contains('utility-activity-footer')).toBe(true)
    expect(document.querySelector('.utility-activity-header .utility-activity-state')).toBeNull()
    expect(Array.from(document.querySelectorAll('.utility-activity-header .connection-label')).map((element) => element.textContent)).toEqual([
      '蓝牙秤已连接', 'DE1 已连接',
    ])
    expect(document.querySelector('.utility-activity-elapsed')?.textContent).toBe('00:02')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('50 ml')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('30 秒')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('75°C')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('10.0 ml/s')
    expect(document.querySelector('.utility-pattern')).toBeNull()
    expect(document.querySelector('.utility-activity-metrics')).toBeNull()
    expect(document.querySelector('.utility-activity-header .back-button')).toBeNull()
    expect(document.querySelector('.utility-activity-footer .stop-button')).toBeNull()
    expect(document.querySelector('.extraction-chart-panel')).toBeNull()
    expect(screen.queryByRole('button', { name: '查看阶段报告' })).toBeNull()

    const elapsed = document.querySelector('.utility-activity-elapsed') as HTMLElement
    fireEvent.click(elapsed)
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:02.100Z' }))
    expect(await screen.findByRole('button', { name: '下一款饮品' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '热水', level: 1 })).toBeNull()
  })

  it('热水运行页可通过空格键停止，没有独立返回按钮', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'hotWater', substate: 'pouring', timestamp: '2026-11-14T08:00:00.000Z', flow: 4.8,
    }))
    const stopSurface = await screen.findByRole('button', { name: '停止热水' })
    expect(screen.queryByRole('button', { name: '返回主页' })).toBeNull()
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    fireEvent.keyDown(stopSurface, { key: ' ', code: 'Space' })
    expect(client.setMachineState).toHaveBeenCalledWith('idle')

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:02.100Z' }))
    expect(document.querySelector('.utility-activity-shell')).toBeNull()
  })

  it('蒸气运行页显示设定并区分暂停与吹扫，按 Enter 停止', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'steam', substate: 'pouring', timestamp: '2026-11-14T08:10:00.000Z',
      pressure: 1.4, flow: 0.8, steamTemperature: 148,
    }))
    act(() => client.emitSnapshot({
      state: 'steam', substate: 'pouring', timestamp: '2026-11-14T08:10:03.000Z',
      pressure: 1.5, flow: 0.9, steamTemperature: 151,
    }))

    expect(await screen.findByRole('heading', { name: '蒸气', level: 1 })).toBeTruthy()
    expect(screen.getByRole('status', { name: '正在出蒸气' })).toBeTruthy()
    expect(document.querySelector('.utility-activity-elapsed')?.textContent).toBe('00:03')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('150°C')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('50 秒')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('0.8 ml/s')
    expect(document.querySelector('.utility-activity-header .extraction-device-statuses')?.textContent).toBe('DE1 已连接')
    expect(document.querySelector('.utility-pattern')).toBeNull()
    expect(document.querySelector('.utility-activity-metrics')).toBeNull()
    expect(document.querySelector('.utility-activity-header .back-button')).toBeNull()
    expect(document.querySelector('.extraction-chart-panel')).toBeNull()

    act(() => client.emitSnapshot({
      state: 'steam', substate: 'puffing', timestamp: '2026-11-14T08:10:04.000Z',
      pressure: 0.8, flow: 0.5, steamTemperature: 150,
    }))
    expect(screen.getByRole('status', { name: '正在吹扫' })).toBeTruthy()
    act(() => client.emitSnapshot({
      state: 'steam', substate: 'pausedSteam', timestamp: '2026-11-14T08:10:05.000Z',
      pressure: 0, flow: 0, steamTemperature: 149,
    }))
    expect(screen.getByRole('status', { name: '蒸气已暂停' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: '停止蒸气' }), { key: 'Enter', code: 'Enter' })
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
  })

  it('冲洗运行页点击设定参数区域停止，自然结束不保留咖啡完成页', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'flush', substate: 'pouring', timestamp: '2026-11-14T08:20:00.000Z',
      pressure: 1, flow: 5.8, mixTemperature: 88,
    }))
    act(() => client.emitSnapshot({
      state: 'flush', substate: 'pouring', timestamp: '2026-11-14T08:20:05.000Z',
      pressure: 1.1, flow: 6, mixTemperature: 89.8,
    }))

    expect(await screen.findByRole('heading', { name: '冲煮头冲洗', level: 1 })).toBeTruthy()
    const runningStatus = screen.getByRole('status', { name: '正在冲洗冲煮头' })
    expect(runningStatus.previousElementSibling?.classList.contains('utility-activity-body')).toBe(true)
    expect(runningStatus.nextElementSibling?.classList.contains('utility-activity-footer')).toBe(true)
    expect(document.querySelector('.utility-activity-elapsed')?.textContent).toBe('00:05')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('90°C')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('10 秒')
    expect(document.querySelector('.utility-activity-target')?.textContent).toContain('6.0 ml/s')
    expect(document.querySelector('.utility-activity-header .extraction-device-statuses')?.textContent).toBe('DE1 已连接')
    expect(document.querySelector('.utility-pattern')).toBeNull()
    expect(document.querySelector('.utility-activity-metrics')).toBeNull()
    expect(document.querySelector('.utility-activity-header .back-button')).toBeNull()
    expect(document.querySelector('.extraction-chart-panel')).toBeNull()

    fireEvent.click(document.querySelector('.utility-activity-target') as HTMLElement)
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:20:05.100Z' }))
    expect(await screen.findByRole('button', { name: '下一款饮品' })).toBeTruthy()

    act(() => client.emitSnapshot({
      state: 'flush', substate: 'pouring', timestamp: '2026-11-14T08:21:00.000Z',
      pressure: 1, flow: 5.8, mixTemperature: 88,
    }))
    expect(await screen.findByRole('heading', { name: '冲煮头冲洗', level: 1 })).toBeTruthy()
    act(() => client.emitSnapshot({
      state: 'flush', substate: 'pouringDone', timestamp: '2026-11-14T08:21:10.000Z',
      pressure: 0, flow: 0, mixTemperature: 89,
    }))
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:21:10.100Z' }))
    expect(await screen.findByRole('button', { name: '下一款饮品' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '冲煮头冲洗', level: 1 })).toBeNull()
    expect(screen.queryByRole('button', { name: '查看阶段报告' })).toBeNull()
  })

  it.each([
    { language: 'zh-Hant', state: 'flush', substate: 'pouring', running: '正在沖洗沖煮頭' },
    { language: 'en', state: 'flush', substate: 'pouring', running: 'Rinsing group head' },
    { language: 'en', state: 'steam', substate: 'pouring', running: 'Dispensing steam' },
  ] as const)('$language $state 运行状态与计时器、设定值的文案一致', async ({ language, state, substate, running }) => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language, completed: true })
    await renderApp(client)
    act(() => client.emitSnapshot({
      state, substate, timestamp: '2026-11-14T08:20:00.000Z', mixTemperature: 88, steamTemperature: 150,
    }))
    expect(await screen.findByRole('status', { name: running })).toBeTruthy()
  })

  it('萃取接管显示最新同状态遥测，手动停止后显示结果并保留来源页与当前饮品', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getProfiles.mockResolvedValue([defaultHomeProfileFixture, appProfileFixture])
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: '下一款饮品' }))
    await screen.findByRole('heading', { name: '手冲', level: 1 })

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 9.1, flow: 2.5, profileFrame: 0,
    }))
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.getByText('9.1')).toBeTruthy()
    expect(screen.queryByText('萃取详情尚未实现')).toBeNull()
    expect((document.querySelector('.extraction-shell') as HTMLElement).style.getPropertyValue('--page-bg')).toBe('#edd9d2')

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.100Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    expect(await screen.findByText('8.8')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(client.setMachineState).toHaveBeenCalledWith('idle')

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    expect(await screen.findByText('萃取已结束，未收到结束原因')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(await screen.findByRole('heading', { name: '手冲', level: 1 })).toBeTruthy()
  })

  it('萃取中可返回主页且不停止机器，同杯完成仍显示报告入口', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    expect(await screen.findByText('8.8')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    expect(await screen.findByRole('button', { name: '下一款饮品' })).toBeTruthy()
    expect(client.setMachineState).not.toHaveBeenCalled()

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:03.000Z',
      pressure: 8.6, flow: 2.3, profileFrame: 0,
    }))
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    expect(screen.getByRole('button', { name: '下一款饮品' })).toBeTruthy()

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouringDone', timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))
    expect(await screen.findByRole('button', { name: '查看阶段报告' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '查看阶段报告' }))
    const dialog = await screen.findByRole('dialog', { name: '阶段报告' })
    expect(dialog.textContent).toContain('8.80')
    expect(dialog.textContent).toContain('5.80')
  })

  it('完成页通过 App 真实 client 按本杯 shotId 打开持久化 Shot 分享', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    client.getShot.mockResolvedValue(parseShotRecord({
      id: 'shot-live-1', timestamp: '2026-11-14T08:00:02.000Z', stopReason: 'targetWeight',
      annotations: { actualYield: 36 },
      workflow: { id: 'workflow-1', name: '浓缩', profile: appProfileFixture.profile, context: {} },
      measurements: [],
    }))
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    act(() => client.emitShotState({
      event: 'state', timestamp: '2026-11-14T08:00:02.000Z', shotId: 'shot-live-1',
      state: 'pouring', machineState: 'espresso', machineSubstate: 'pouring', profileFrame: 0,
      scaleConnected: true, scaleLost: false, machineHasAutonomousSAW: false, decision: null,
    }))
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouringDone', timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))

    fireEvent.click(await screen.findByRole('button', { name: '分享萃取记录' }))
    expect(client.getShot).toHaveBeenCalledWith('shot-live-1')
    const dialog = await screen.findByRole('dialog', { name: '分享萃取记录' })
    expect(await within(dialog).findByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'historyShare', expect.anything())
  })

  it('完成后手动返回来源页，后续完成帧不重复接管，新萃取仍可接管', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '萃取历史' }))
    await screen.findByRole('heading', { name: '萃取历史' })

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouringDone', timestamp: '2026-11-14T08:00:30.000Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))
    fireEvent.click(await screen.findByRole('button', { name: '返回萃取历史' }))
    expect(await screen.findByRole('heading', { name: '萃取历史' })).toBeTruthy()

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouringDone', timestamp: '2026-11-14T08:00:30.100Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))
    expect(screen.queryByRole('button', { name: '返回萃取历史' })).toBeNull()
    expect(screen.getByRole('heading', { name: '萃取历史' })).toBeTruthy()

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:01:00.000Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    expect(await screen.findByText('8.8')).toBeTruthy()
  })

  it('真实完成帧后转 idle 仍保留完成结果，直到用户手动返回', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 8.6, flow: 2.3, profileFrame: 0,
    }))
    expect(document.querySelectorAll('.extraction-summary-metrics > div')[3].textContent).toBe('时长00:04')
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouringDone', timestamp: '2026-11-14T08:00:30.000Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))
    expect(await screen.findByText('萃取已结束，未收到结束原因')).toBeTruthy()

    act(() => client.emitSnapshot({
      state: 'idle', substate: 'pouringDone', timestamp: '2026-11-14T08:00:30.100Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:30.200Z' }))

    expect(screen.getByText('萃取已结束，未收到结束原因')).toBeTruthy()
    expect(document.querySelectorAll('.extraction-summary-metrics > div')[3].textContent).toBe('时长00:04')
    expect(document.querySelector('.live-state')?.getAttribute('aria-label')).toBe('已完成')
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:31.000Z' }))
    expect(screen.queryByText('萃取已结束，未收到结束原因')).toBeNull()
  })

  it('萃取直接转 idle 时保持最后一杯结果，直到手动返回', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:02.000Z',
      pressure: 8.8, flow: 2.4, profileFrame: 0,
    }))
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:00:06.000Z',
      pressure: 8.6, flow: 2.3, profileFrame: 0,
    }))
    expect(document.querySelectorAll('.extraction-summary-metrics > div')[3].textContent).toBe('时长00:04')

    act(() => client.emitSnapshot({
      state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:06.100Z',
      pressure: 0, flow: 0, profileFrame: 0,
    }))

    expect(await screen.findByText('萃取已结束，未收到结束原因')).toBeTruthy()
    expect(document.querySelectorAll('.extraction-summary-metrics > div')[3].textContent).toBe('时长00:04')
    expect(screen.getByText('8.6')).toBeTruthy()
    expect(document.querySelector('.live-state')?.getAttribute('aria-label')).toBe('已完成')
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    expect(screen.queryByText('萃取已结束，未收到结束原因')).toBeNull()
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-14T08:00:07.000Z' }))
    expect(screen.queryByText('萃取已结束，未收到结束原因')).toBeNull()
    act(() => client.emitSnapshot({
      state: 'espresso', substate: 'pouring', timestamp: '2026-11-14T08:01:00.000Z',
      pressure: 7.2, flow: 2, profileFrame: 0,
    }))
    expect(await screen.findByRole('button', { name: '停止' })).toBeTruthy()
  })

  it('缺水提示手动返回后不被同一异常重复接管，状态恢复后仍能提示新异常', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({ state: 'needsWater', substate: 'needsWater' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回主页' }))
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()

    act(() => client.emitSnapshot({ state: 'needsWater', substate: 'needsWater' }))
    expect(screen.queryByRole('heading', { name: '水箱需要加水' })).toBeNull()
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    act(() => client.emitSnapshot({ state: 'needsWater', substate: 'needsWater' }))
    expect(await screen.findByRole('heading', { name: '水箱需要加水' })).toBeTruthy()
  })

  it('首启完成写入期间禁用开始按钮，重复点击不会重复写 KV', async () => {
    const client = fakeClient()
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    const start = await screen.findByRole('button', { name: '开始使用' }) as HTMLButtonElement
    let finishSave: (() => void) | undefined
    client.setStore.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishSave = () => resolve()
    }))

    fireEvent.click(start)
    expect(start.disabled).toBe(true)
    fireEvent.click(start)
    expect(client.setStore).toHaveBeenCalledTimes(2)

    await act(async () => finishSave?.())
    expect(await screen.findByText('自由创作')).toBeTruthy()
  })

  it('首启完成保存失败时留在介绍页，提示错误并允许重试', async () => {
    const client = fakeClient()
    client.setStore.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'))
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    fireEvent.click(await screen.findByRole('button', { name: '开始使用' }))

    expect((await screen.findByRole('alert')).textContent).toBe('保存失败，请重试。')
    expect(screen.getByRole('button', { name: '开始使用' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '开始使用' }))

    expect(await screen.findByText('自由创作')).toBeTruthy()
    expect(client.setStore).toHaveBeenCalledTimes(3)
    expect(client.setStore).toHaveBeenLastCalledWith('easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'zh',
      completed: true,
    })
  })

  it('首启语言保存失败后仍可完成本次引导', async () => {
    const client = fakeClient()
    client.setStore.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '简体中文' }))
    fireEvent.click(screen.getByRole('button', { name: '继续' }))

    expect((await screen.findByRole('alert')).textContent).toBe('暂未保存，下次启动将重新引导。')
    fireEvent.click(screen.getByRole('button', { name: '开始使用' }))
    expect(await screen.findByText('自由创作')).toBeTruthy()
    expect(client.setStore).toHaveBeenLastCalledWith('easy-mode', 'onboarding', {
      schemaVersion: 1,
      language: 'zh',
      completed: true,
    })
  })
})

describe('P08 冲煮头和水位设置', () => {
  async function openMachineSettings(client: ReturnType<typeof fakeClient>) {
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    const entry = await screen.findByRole('button', { name: '冲煮头和水位设置' })
    const summary = screen.getByRole('group', { name: '咖啡机实时参数' })
    await waitFor(() => expect(summary.textContent).toContain('75°C'))
    fireEvent.click(entry)
    await screen.findByRole('heading', { name: '冲煮头和水位设置', level: 1 })
  }

  it('慢水位请求期间四张卡片同时占位，成功后更新原水位卡片', async () => {
    const client = fakeClient()
    let finishWaterLoad!: (value: { currentLevel: number; refillLevel: number }) => void
    client.getMachineWaterLevels.mockImplementationOnce(() => new Promise((resolve) => { finishWaterLoad = resolve }))
    await openMachineSettings(client)

    expect((await screen.findByRole('button', { name: '设置热水' })).textContent).toContain('出水温度 75°C')
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水量 50 ml')
    const waterCard = screen.getByRole('button', { name: '设置水箱水位' }) as HTMLButtonElement
    expect(waterCard.disabled).toBe(true)
    expect(waterCard.textContent).toContain('载入中…')
    expect(waterCard.textContent).not.toContain('45 mm')
    const grid = document.querySelector('.operation-grid') as HTMLElement
    expect(grid.children).toHaveLength(4)
    expect(grid.lastElementChild).toBe(waterCard)

    await act(async () => finishWaterLoad({ currentLevel: 44, refillLevel: 12 }))
    expect(screen.getByRole('button', { name: '设置水箱水位' })).toBe(waterCard)
    expect(waterCard.disabled).toBe(false)
    expect(waterCard.textContent).toContain('44 mm')
    expect(waterCard.textContent).toContain('缺水阈值 12 mm')
  })

  it('水位读取失败不影响原三项设置，并可独立重试载入真实毫米值', async () => {
    const client = fakeClient()
    client.getMachineWaterLevels
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ currentLevel: 44, refillLevel: 12 })
    await openMachineSettings(client)

    expect((await screen.findByRole('button', { name: '设置热水' })).textContent).toContain('出水温度 75°C')
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水量 50 ml')
    const errorAlert = await screen.findByRole('alert')
    expect(errorAlert.textContent).toContain('水箱水位读取失败，请重试。')
    const errorCard = errorAlert.closest('.water-level-card') as HTMLElement
    expect(errorCard).not.toBeNull()
    expect(errorCard.textContent).toContain('水箱水位')
    expect(screen.queryByRole('button', { name: '设置水箱水位' })).toBeNull()

    fireEvent.click(within(errorCard).getByRole('button', { name: '重新读取水位' }))
    expect((await screen.findByRole('button', { name: '设置水箱水位' })).textContent).toContain('44 mm')
    expect(screen.getByRole('button', { name: '设置水箱水位' }).textContent).toContain('缺水阈值 12 mm')
    expect(client.putMachineWaterRefillLevel).not.toHaveBeenCalled()
  })

  it('四张卡片的底部指标各自独占一行，设置入口保持在底部右侧', async () => {
    const client = fakeClient()
    await openMachineSettings(client)

    const expectedMetrics = [
      ['出水温度 75°C', '出水量 50 ml'],
      ['蒸气温度 150°C', '蒸气时长 50 秒', '蒸气流量 0.8 ml/s'],
      ['冲洗时长 10 秒', '冲洗流速 6 ml/s'],
      ['当前水位 45 mm', '缺水阈值 10 mm'],
    ]
    const cards = Array.from(document.querySelectorAll('.operation-grid > .operation-card'))
    expect(cards).toHaveLength(4)
    for (const [index, card] of cards.entries()) {
      expect(Array.from(card.querySelectorAll('.operation-card-metric')).map((metric) => metric.textContent)).toEqual(expectedMetrics[index])
      expect(card.querySelector('.operation-card-footer > .operation-card-settings')?.textContent).toBe('设置')
    }
  })

  it('窗口变化时按四卡自然最大高度统一底部，并能重新测量缩小高度', async () => {
    const client = fakeClient()
    await openMachineSettings(client)

    const grid = document.querySelector('.operation-grid') as HTMLElement
    const footers = Array.from(grid.querySelectorAll<HTMLElement>('.operation-card-footer'))
    expect(footers).toHaveLength(4)
    const heights = [60, 88, 60, 72]
    const rectSpies = footers.map((footer, index) => vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue({ height: heights[index] } as DOMRect))

    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(grid.style.getPropertyValue('--utility-footer-height')).toBe('88px')

    rectSpies[1]!.mockReturnValue({ height: 68 } as DOMRect)
    rectSpies[3]!.mockReturnValue({ height: 76 } as DOMRect)
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(grid.style.getPropertyValue('--utility-footer-height')).toBe('76px')
  })

  it('英文水位卡片保留独立指标行，弹窗说明阈值方向和上报延迟', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'en', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: 'Group Head & Water Level' }))
    const waterCard = await screen.findByRole('button', { name: 'Set Water tank level' })

    expect(Array.from(waterCard.querySelectorAll('.operation-card-metric')).map((metric) => metric.textContent)).toEqual([
      'Current level 45 mm',
      'Warning level 10 mm',
    ])
    fireEvent.click(waterCard)
    const dialog = await screen.findByRole('dialog', { name: 'Set Water tank level' })
    expect(dialog.classList.contains('utility-dialog-water')).toBe(true)
    const description = dialog.querySelector('.utility-save-hint')?.textContent ?? ''
    expect(description).toContain('Higher values alert you to refill earlier')
    expect(description).toContain('0 mm alerts only when the level reaches 0 mm; it does not turn the alert off.')
    expect(description).toContain('After saving, wait for the machine’s next report.')
    expect(description).toContain('The current value may remain unchanged until then; check again shortly.')
    expect((within(dialog).getByRole('slider', { name: 'Warning level' }) as HTMLInputElement).step).toBe('1')
  })

  it('英文参数卡片与弹窗省略重复上下文，设置入口继续使用 Set', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'en', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: 'Group Head & Water Level' }))

    const hotWater = await screen.findByRole('button', { name: 'Set Hot water' })
    const steam = screen.getByRole('button', { name: 'Set Steam' })
    const rinse = screen.getByRole('button', { name: 'Set Group-head rinse' })
    expect(Array.from(hotWater.querySelectorAll('.operation-card-metric')).map((metric) => metric.textContent)).toEqual([
      'Temperature 75°C', 'Volume 50 ml',
    ])
    expect(Array.from(steam.querySelectorAll('.operation-card-metric')).map((metric) => metric.textContent)).toEqual([
      'Temperature 150°C', 'Duration 50 s', 'Flow 0.8 ml/s',
    ])
    expect(Array.from(rinse.querySelectorAll('.operation-card-metric')).map((metric) => metric.textContent)).toEqual([
      'Duration 10 s', 'Flow 6 ml/s',
    ])

    for (const [trigger, title, labels] of [
      [hotWater, 'Set Hot water', ['Temperature', 'Volume']],
      [steam, 'Set Steam', ['Temperature', 'Duration', 'Flow']],
      [rinse, 'Set Group-head rinse', ['Duration', 'Flow']],
    ] as const) {
      fireEvent.click(trigger)
      const dialog = await screen.findByRole('dialog', { name: title })
      for (const label of labels) expect(within(dialog).getByRole('slider', { name: label })).toBeTruthy()
      expect(within(dialog).queryByRole('button', { name: 'Edit' })).toBeNull()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close settings' }))
    }
  })

  it('水位弹窗展示当前毫米值与官方 0–30 mm 缺水阈值滑杆', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置水箱水位' }))

    const dialog = await screen.findByRole('dialog', { name: '设置水箱水位' })
    expect(within(dialog).getByText('当前水位').parentElement?.textContent).toContain('45 mm')
    const threshold = within(dialog).getByRole('slider', { name: '缺水阈值' }) as HTMLInputElement
    expect(threshold.value).toBe('10')
    expect(threshold.min).toBe('0')
    expect(threshold.max).toBe('30')
    expect(threshold.step).toBe('1')
    expect(within(dialog).getByText('0 mm')).toBeTruthy()
    expect(within(dialog).getByText('30 mm')).toBeTruthy()
    const description = dialog.querySelector('.utility-save-hint')?.textContent ?? ''
    expect(description).toContain('保存后作为下次使用的默认值，不会立即启动。')
    expect(description).toContain('数值越大，越早提醒加水')
    expect(description).toContain('0 mm 表示水位降至 0 mm 时才提醒，不是关闭提醒。')
    expect(description).toContain('保存后，需等待咖啡机下次上报才会更新。期间当前值可能仍显示旧值，请稍后重新查看。')
  })

  it('保存缺水阈值必须 POST 后 GET 回读，卡片只显示回读确认值', async () => {
    const client = fakeClient()
    client.getMachineWaterLevels
      .mockResolvedValueOnce({ currentLevel: 45, refillLevel: 10 })
      .mockResolvedValueOnce({ currentLevel: 45, refillLevel: 18 })
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置水箱水位' }))
    fireEvent.change(await screen.findByRole('slider', { name: '缺水阈值' }), { target: { value: '18' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(client.putMachineWaterRefillLevel).toHaveBeenCalledWith(18))
    await waitFor(() => expect(client.getMachineWaterLevels).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: '设置水箱水位' }).textContent).toContain('缺水阈值 18 mm')
    expect(client.putWorkflowUtilities).not.toHaveBeenCalled()
    expect(client.setMachineState).not.toHaveBeenCalled()
  })

  it('水位 POST 后回读失败时保留旧水位、当前草稿和弹窗，不显示保存成功', async () => {
    const client = fakeClient()
    client.getMachineWaterLevels
      .mockResolvedValueOnce({ currentLevel: 45, refillLevel: 10 })
      .mockRejectedValueOnce(new Error('readback failed'))
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置水箱水位' }))
    fireEvent.change(await screen.findByRole('slider', { name: '缺水阈值' }), { target: { value: '18' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    expect((await screen.findByRole('alert')).textContent).toBe('保存失败，草稿仍保留，请重试。')
    expect(screen.getByRole('dialog', { name: '设置水箱水位' })).toBeTruthy()
    expect((screen.getByRole('slider', { name: '缺水阈值' }) as HTMLInputElement).value).toBe('18')
    expect(screen.getByRole('button', { name: '设置水箱水位' }).textContent).toContain('缺水阈值 10 mm')
    expect(screen.getByRole('button', { name: '设置水箱水位' }).textContent).not.toContain('缺水阈值 18 mm')
  })

  it('水位 POST 完成但回读未完成时仍锁定弹窗，并防止重复保存', async () => {
    const client = fakeClient()
    let finishPost!: () => void
    let finishReadback!: (value: { currentLevel: number; refillLevel: number }) => void
    client.putMachineWaterRefillLevel.mockImplementationOnce(() => new Promise<void>((resolve) => { finishPost = resolve }))
    client.getMachineWaterLevels
      .mockResolvedValueOnce({ currentLevel: 45, refillLevel: 10 })
      .mockImplementationOnce(() => new Promise((resolve) => { finishReadback = resolve }))
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置水箱水位' }))
    fireEvent.change(await screen.findByRole('slider', { name: '缺水阈值' }), { target: { value: '18' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    const saving = screen.getByRole('button', { name: '正在保存…' }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '缺水阈值' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '取消' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(saving)
    expect(client.putMachineWaterRefillLevel).toHaveBeenCalledTimes(1)

    await act(async () => finishPost())
    expect(client.getMachineWaterLevels).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: '正在保存…' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: '设置水箱水位' })).toBeTruthy()

    await act(async () => finishReadback({ currentLevel: 45, refillLevel: 18 }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: '设置水箱水位' }).textContent).toContain('缺水阈值 18 mm')
  })

  it('离开设置页后，晚到的水位读取结果不会重新显示水位卡片', async () => {
    const client = fakeClient()
    let finishWaterLoad!: (value: { currentLevel: number; refillLevel: number }) => void
    client.getMachineWaterLevels.mockImplementationOnce(() => new Promise((resolve) => { finishWaterLoad = resolve }))
    await openMachineSettings(client)
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await screen.findByText('自由创作')

    await act(async () => finishWaterLoad({ currentLevel: 45, refillLevel: 10 }))
    expect(screen.queryByRole('button', { name: '设置水箱水位' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '冲煮头和水位设置', level: 1 })).toBeNull()
  })

  it('离开冲煮头和水位设置后，晚到的读取结果不会重新显示参数页', async () => {
    const client = fakeClient()
    let finishLoad!: (value: typeof appWorkflowUtilities) => void
    client.getWorkflowUtilities
      .mockResolvedValueOnce(appWorkflowUtilities)
      .mockImplementationOnce(() => new Promise((resolve) => { finishLoad = resolve }))
    await openMachineSettings(client)
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await screen.findByText('自由创作')

    await act(async () => finishLoad(appWorkflowUtilities))
    expect(screen.queryByRole('button', { name: '设置热水' })).toBeNull()
    expect(screen.queryByRole('heading', { name: '冲煮头和水位设置', level: 1 })).toBeNull()
    expect(client.putWorkflowUtilities).not.toHaveBeenCalled()
  })

  it('读取失败时不显示参数卡，重新读取成功后显示真实值', async () => {
    const client = fakeClient()
    client.getWorkflowUtilities
      .mockResolvedValueOnce(appWorkflowUtilities)
      .mockRejectedValueOnce(new Error('offline'))
    await openMachineSettings(client)

    expect((await screen.findByRole('alert')).textContent).toContain('机器参数读取失败，请重试。')
    expect(screen.queryByRole('button', { name: '设置热水' })).toBeNull()
    expect(client.putWorkflowUtilities).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect((await screen.findByRole('button', { name: '设置热水' })).textContent).toContain('出水温度 75°C')
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水量 50 ml')
    expect(client.getWorkflowUtilities).toHaveBeenCalledTimes(3)
  })

  it('从真实 Workflow 显示热水、蒸气和冲洗参数卡片，不启动机器', async () => {
    const client = fakeClient()
    await openMachineSettings(client)

    expect((await screen.findByRole('button', { name: '设置热水' })).textContent).toContain('出水温度 75°C')
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水量 50 ml')
    expect(screen.getByRole('button', { name: '设置蒸气' }).textContent).toContain('蒸气温度 150°C')
    expect(screen.getByRole('button', { name: '设置蒸气' }).textContent).toContain('蒸气时长 50 秒')
    expect(screen.getByRole('button', { name: '设置冲煮头冲洗' }).textContent).toContain('冲洗时长 10 秒')
    expect(screen.getByRole('button', { name: '设置冲煮头冲洗' }).textContent).toContain('冲洗流速 6 ml/s')
    expect(screen.queryByText('尚未实现')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('DE1 已连接')
    expect(client.getWorkflowUtilities).toHaveBeenCalledTimes(2)
    expect(client.putWorkflowUtilities).not.toHaveBeenCalled()
    expect(client.setMachineState).not.toHaveBeenCalled()
  })

  it('编辑热水温度与出水量后整体保存三组 Workflow 参数，保留未编辑字段', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置热水' }))

    expect(await screen.findByRole('dialog', { name: '设置热水' })).toBeTruthy()
    fireEvent.change(screen.getByRole('slider', { name: '出水温度' }), { target: { value: '80' } })
    fireEvent.change(screen.getByRole('slider', { name: '出水量' }), { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(client.putWorkflowUtilities).toHaveBeenCalledWith({
      ...appWorkflowUtilities,
      hotWaterData: { ...appWorkflowUtilities.hotWaterData, targetTemperature: 80, volume: 60 },
    }))
    expect(client.setMachineState).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水温度 80°C')
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水量 60 ml')
  })

  it('编辑蒸气温度、时长与流量，保留关闭阈值和其他真实参数', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置蒸气' }))

    expect(await screen.findByRole('dialog', { name: '设置蒸气' })).toBeTruthy()
    fireEvent.change(screen.getByRole('slider', { name: '蒸气温度' }), { target: { value: '155' } })
    fireEvent.change(screen.getByRole('slider', { name: '蒸气时长' }), { target: { value: '45' } })
    fireEvent.change(screen.getByRole('slider', { name: '蒸气流量' }), { target: { value: '1.2' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(client.putWorkflowUtilities).toHaveBeenCalledWith({
      ...appWorkflowUtilities,
      steamSettings: { ...appWorkflowUtilities.steamSettings, targetTemperature: 155, duration: 45, flow: 1.2 },
    }))
    expect(client.setMachineState).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: '设置蒸气' }).textContent).toContain('蒸气温度 155°C')
    expect(screen.getByRole('button', { name: '设置蒸气' }).textContent).toContain('蒸气时长 45 秒')
    expect(screen.getByRole('button', { name: '设置蒸气' }).textContent).toContain('蒸气流量 1.2 ml/s')
  })

  it('弹窗内关闭再开启恢复上次调节的温度、时长和流量', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置蒸气' }))

    fireEvent.change(await screen.findByRole('slider', { name: '蒸气温度' }), { target: { value: '155' } })
    fireEvent.change(screen.getByRole('slider', { name: '蒸气时长' }), { target: { value: '45' } })
    fireEvent.change(screen.getByRole('slider', { name: '蒸气流量' }), { target: { value: '1.2' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '蒸气加热' }))
    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).value).toBe('155')
    fireEvent.click(screen.getByRole('checkbox', { name: '蒸气加热' }))

    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).value).toBe('155')
    expect((screen.getByRole('slider', { name: '蒸气时长' }) as HTMLInputElement).value).toBe('45')
    expect((screen.getByRole('slider', { name: '蒸气流量' }) as HTMLInputElement).value).toBe('1.2')
  })

  it('蒸气开关说明关闭不会清除本次调节', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置蒸气' }))

    const dialog = await screen.findByRole('dialog', { name: '设置蒸气' })
    expect(within(dialog).getByText('关闭不会清除本次调节，重新开启即可恢复温度、时长与流量。')).toBeTruthy()
  })

  it('关闭或取消蒸气弹窗丢弃未保存草稿并恢复已保存值', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    const trigger = await screen.findByRole('button', { name: '设置蒸气' })
    fireEvent.click(trigger)
    fireEvent.change(await screen.findByRole('slider', { name: '蒸气温度' }), { target: { value: '155' } })
    fireEvent.change(screen.getByRole('slider', { name: '蒸气时长' }), { target: { value: '45' } })
    fireEvent.change(screen.getByRole('slider', { name: '蒸气流量' }), { target: { value: '1.2' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '蒸气加热' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }))

    fireEvent.click(trigger)
    expect((await screen.findByRole('checkbox', { name: '蒸气加热' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).value).toBe('150')
    expect((screen.getByRole('slider', { name: '蒸气时长' }) as HTMLInputElement).value).toBe('50')
    expect((screen.getByRole('slider', { name: '蒸气流量' }) as HTMLInputElement).value).toBe('0.8')

    fireEvent.change(screen.getByRole('slider', { name: '蒸气温度' }), { target: { value: '160' } })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    fireEvent.click(trigger)
    expect((await screen.findByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).value).toBe('150')
    expect(client.putWorkflowUtilities).not.toHaveBeenCalled()
  })

  it('编辑冲洗时长与真实流速，不虚构冲洗水量', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置冲煮头冲洗' }))

    expect(await screen.findByRole('dialog', { name: '设置冲煮头冲洗' })).toBeTruthy()
    fireEvent.change(screen.getByRole('slider', { name: '冲洗时长' }), { target: { value: '12' } })
    fireEvent.change(screen.getByRole('slider', { name: '冲洗流速' }), { target: { value: '5.5' } })
    expect(screen.queryByRole('slider', { name: '冲洗水量' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(client.putWorkflowUtilities).toHaveBeenCalledWith({
      ...appWorkflowUtilities,
      rinseData: { ...appWorkflowUtilities.rinseData, duration: 12, flow: 5.5 },
    }))
    expect(client.setMachineState).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: '设置冲煮头冲洗' }).textContent).toContain('冲洗时长 12 秒')
    expect(screen.getByRole('button', { name: '设置冲煮头冲洗' }).textContent).toContain('冲洗流速 5.5 ml/s')
  })

  it('蒸气关闭时按官方规范禁用温度、时长和流量，保存仍保持关闭', async () => {
    const client = fakeClient()
    client.getWorkflowUtilities.mockResolvedValue({
      ...appWorkflowUtilities,
      steamSettings: { ...appWorkflowUtilities.steamSettings, targetTemperature: 0 },
    })
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置蒸气' }))

    expect(await screen.findByRole('dialog', { name: '设置蒸气' })).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: '蒸气加热' }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).value).toBe('135')
    expect((screen.getByRole('slider', { name: '蒸气时长' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气流量' }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(client.putWorkflowUtilities).toHaveBeenCalledWith({
      ...appWorkflowUtilities,
      steamSettings: { ...appWorkflowUtilities.steamSettings, targetTemperature: 0 },
    }))
  })

  it('关闭的蒸气可由统一开关显式开启到官方默认 135°C，也可再次关闭', async () => {
    const client = fakeClient()
    client.getWorkflowUtilities.mockResolvedValue({
      ...appWorkflowUtilities,
      steamSettings: { ...appWorkflowUtilities.steamSettings, targetTemperature: 0 },
    })
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置蒸气' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: '蒸气加热' }))

    const temperature = screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement
    expect(temperature.value).toBe('135')
    expect(temperature.disabled).toBe(false)
    expect((screen.getByRole('slider', { name: '蒸气时长' }) as HTMLInputElement).disabled).toBe(false)
    expect((screen.getByRole('slider', { name: '蒸气流量' }) as HTMLInputElement).disabled).toBe(false)
    fireEvent.change(temperature, { target: { value: '160' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '蒸气加热' }))
    expect(temperature.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(client.putWorkflowUtilities).toHaveBeenCalledWith({
      ...appWorkflowUtilities,
      steamSettings: { ...appWorkflowUtilities.steamSettings, targetTemperature: 0 },
    }))
  })

  it('保存期间锁定参数并防止重复提交，失败保留草稿且可在原弹窗重试', async () => {
    const client = fakeClient()
    let rejectSave!: (error: Error) => void
    client.putWorkflowUtilities.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectSave = reject }))
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置热水' }))
    fireEvent.change(screen.getByRole('slider', { name: '出水温度' }), { target: { value: '80' } })
    fireEvent.change(screen.getByRole('slider', { name: '出水量' }), { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    const saving = screen.getByRole('button', { name: '正在保存…' }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '出水温度' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '出水量' }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(saving)
    expect(client.putWorkflowUtilities).toHaveBeenCalledTimes(1)

    await act(async () => rejectSave(new Error('offline')))
    expect((await screen.findByRole('alert')).textContent).toBe('保存失败，草稿仍保留，请重试。')
    expect(screen.getByRole('dialog', { name: '设置热水' })).toBeTruthy()
    expect((screen.getByRole('slider', { name: '出水温度' }) as HTMLInputElement).value).toBe('80')
    expect((screen.getByRole('slider', { name: '出水量' }) as HTMLInputElement).value).toBe('60')

    client.putWorkflowUtilities.mockResolvedValueOnce(undefined)
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(client.putWorkflowUtilities).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水温度 80°C')
    expect(screen.getByRole('button', { name: '设置热水' }).textContent).toContain('出水量 60 ml')
  })

  it('参数弹窗支持统一关闭按钮、取消、Tab 焦点圈定、Escape 与焦点恢复', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    const trigger = await screen.findByRole('button', { name: '设置热水' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: '设置热水' })
    const close = within(dialog).getByRole('button', { name: '关闭设置' })
    const save = within(dialog).getByRole('button', { name: '保存设置' })

    close.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(save)
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(close)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('button', { name: '关闭设置' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    fireEvent.click(trigger)
    fireEvent.change(screen.getByRole('slider', { name: '出水温度' }), { target: { value: '90' } })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(client.putWorkflowUtilities).not.toHaveBeenCalled()
    expect(trigger.textContent).toContain('出水温度 75°C')
    expect(trigger.textContent).toContain('出水量 50 ml')
  })

  it('参数弹窗显示实时数值、真实量程和只保存不启动的说明', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置热水' }))
    const dialog = await screen.findByRole('dialog', { name: '设置热水' })

    expect(within(dialog).getByText('保存后作为下次使用的默认值，不会立即启动。')).toBeTruthy()
    expect(within(dialog).getByRole('status', { name: '出水温度 75 °C' }).textContent).toBe('75°C')
    expect(within(dialog).getByRole('status', { name: '出水量 50 ml' }).textContent).toBe('50ml')
    expect(within(dialog).getByText('50 °C')).toBeTruthy()
    expect(within(dialog).getByText('95 °C')).toBeTruthy()
    expect(within(dialog).getByText('0 ml')).toBeTruthy()
    expect(within(dialog).getByText('250 ml')).toBeTruthy()

    fireEvent.change(within(dialog).getByRole('slider', { name: '出水温度' }), { target: { value: '80' } })
    fireEvent.change(within(dialog).getByRole('slider', { name: '出水量' }), { target: { value: '60' } })
    expect(within(dialog).getByRole('status', { name: '出水温度 80 °C' }).textContent).toBe('80°C')
    expect(within(dialog).getByRole('status', { name: '出水量 60 ml' }).textContent).toBe('60ml')
    expect(client.setMachineState).not.toHaveBeenCalled()
  })

  it('蒸气与冲洗弹窗显示各自的真实当前值、单位和量程', async () => {
    const client = fakeClient()
    await openMachineSettings(client)
    fireEvent.click(await screen.findByRole('button', { name: '设置蒸气' }))
    let dialog = await screen.findByRole('dialog', { name: '设置蒸气' })
    expect(within(dialog).getByText('保存后作为下次使用的默认值，不会立即启动。')).toBeTruthy()
    expect(within(dialog).getByRole('status', { name: '蒸气温度 150 °C' })).toBeTruthy()
    expect(within(dialog).getByRole('status', { name: '蒸气时长 50 秒' })).toBeTruthy()
    expect(within(dialog).getByRole('status', { name: '蒸气流量 0.8 ml/s' })).toBeTruthy()
    expect(within(dialog).getByText('135 °C')).toBeTruthy()
    expect(within(dialog).getByText('170 °C')).toBeTruthy()
    expect(within(dialog).getByText('0 秒')).toBeTruthy()
    expect(within(dialog).getByText('120 秒')).toBeTruthy()
    expect(within(dialog).getByText('0.4 ml/s')).toBeTruthy()
    expect(within(dialog).getByText('2.5 ml/s')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '保存设置' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: '设置冲煮头冲洗' }))
    dialog = await screen.findByRole('dialog', { name: '设置冲煮头冲洗' })
    expect(within(dialog).getByText('保存后作为下次使用的默认值，不会立即启动。')).toBeTruthy()
    expect(within(dialog).getByRole('status', { name: '冲洗时长 10 秒' })).toBeTruthy()
    expect(within(dialog).getByRole('status', { name: '冲洗流速 6 ml/s' })).toBeTruthy()
    expect(within(dialog).getByText('60 秒')).toBeTruthy()
    expect(within(dialog).getByText('1 ml/s')).toBeTruthy()
    expect(within(dialog).getByText('8 ml/s')).toBeTruthy()
  })

  it('蒸气保存期间禁止重复提交、取消和 Escape，完成后恢复卡片焦点', async () => {
    const client = fakeClient()
    let finishSave!: () => void
    client.putWorkflowUtilities.mockImplementationOnce(() => new Promise<void>((resolve) => { finishSave = resolve }))
    await openMachineSettings(client)
    const trigger = await screen.findByRole('button', { name: '设置蒸气' })
    trigger.focus()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    const saving = screen.getByRole('button', { name: '正在保存…' }) as HTMLButtonElement
    const cancel = screen.getByRole('button', { name: '取消' }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect(cancel.disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气温度' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气时长' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('slider', { name: '蒸气流量' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('checkbox', { name: '蒸气加热' }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '返回主页' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(saving)
    fireEvent.click(cancel)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '设置蒸气' })).toBeTruthy()
    expect(client.putWorkflowUtilities).toHaveBeenCalledTimes(1)

    await act(async () => finishSave())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(trigger)
  })

  it.each([
    { language: 'en', navigation: 'Group Head & Water Level', configure: 'Set Hot water', dialog: 'Set Hot water', temperature: 'Temperature', volume: 'Volume', save: 'Save settings', hint: 'Saved as the default for next time. This does not start the machine.' },
    { language: 'zh-Hant', navigation: '沖煮頭和水位設定', configure: '設定熱水', dialog: '設定熱水', temperature: '出水溫度', volume: '出水量', save: '儲存設定', hint: '儲存後作為下次使用的預設值，不會立即啟動。' },
  ])('$language 冲煮头和水位设置使用完整翻译', async ({ language, navigation, configure, dialog: title, temperature, volume, save, hint }) => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language, completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: navigation }))
    expect(await screen.findByRole('heading', { name: navigation, level: 1 })).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: configure }))

    const dialog = await screen.findByRole('dialog', { name: title })
    expect(within(dialog).getByRole('slider', { name: temperature })).toBeTruthy()
    expect(within(dialog).getByRole('slider', { name: volume })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: save })).toBeTruthy()
    expect(within(dialog).getByText(hint)).toBeTruthy()
  })
})

describe('P09 系统设置', () => {
  function expectFixedSystemAction(button: HTMLElement) {
    expect(button.classList.contains('text-button')).toBe(true)
    expect(button.classList.contains('wizard-action')).toBe(true)
    expect(button.closest('.system-panel-heading')).toBeNull()
    const footer = button.closest('footer.system-settings-action-bar')
    expect(footer).not.toBeNull()
    const panel = footer?.parentElement ?? null
    expect(panel?.classList.contains('system-action-panel')).toBe(true)
    const scroll = panel?.querySelector(':scope > .system-action-scroll, :scope > .system-skin-scroll')
    expect(scroll).not.toBeNull()
    expect(scroll!.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }

  it('按任务分为三组并将高级设置作为最后一个独立分类，默认进入账号', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))

    expect(screen.getAllByRole('tablist')).toHaveLength(1)
    expect(screen.getByRole('tab', { name: '账号', selected: true })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '高级设置', selected: false })).toBeTruthy()
    const categoryTabs = within(screen.getByRole('tablist', { name: '系统设置分类' })).getAllByRole('tab')
    expect(categoryTabs.map((tab) => tab.getAttribute('aria-label'))).toEqual([
      '账号', 'Skin', '显示管理', '设备连接', '插件', '电量管理', '维护管理', '咖啡机信息', '系统信息', '用户手册', '系统反馈', '高级设置',
    ])
    for (const name of ['个人与外观', '设备与扩展', '信息与支持']) {
      expect(screen.getByText(name).tabIndex).toBe(-1)
      expect(screen.queryByRole('tab', { name })).toBeNull()
      expect(screen.queryByRole('button', { name })).toBeNull()
    }

    fireEvent.click(screen.getByRole('tab', { name: '高级设置' }))
    expect(screen.getByRole('tab', { name: '高级设置', selected: true })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '账号', selected: false })).toBeTruthy()
    expect(await screen.findByRole('tabpanel', { name: '高级设置' })).toBeTruthy()
  })

  it('分类 tab 支持跨组方向键与 Home/End 移动焦点，确认前不触发切换', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))

    const account = screen.getByRole('tab', { name: '账号', selected: true })
    const skins = screen.getByRole('tab', { name: 'Skin', selected: false })
    const display = screen.getByRole('tab', { name: '显示管理', selected: false })
    const devices = screen.getByRole('tab', { name: '设备连接', selected: false })
    account.focus()
    fireEvent.keyDown(account, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(skins)
    expect(skins.tabIndex).toBe(0)
    expect(account.tabIndex).toBe(-1)
    expect(screen.getByRole('tab', { name: '账号', selected: true })).toBe(account)
    expect(client.getSkins).not.toHaveBeenCalled()

    fireEvent.keyDown(skins, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(display)
    fireEvent.keyDown(display, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(devices)
    expect(screen.getByRole('tab', { name: '账号', selected: true })).toBe(account)
    expect(client.getDevices).not.toHaveBeenCalled()

    fireEvent.click(devices)
    expect(await screen.findByRole('tabpanel', { name: '设备连接' })).toBeTruthy()
    fireEvent.keyDown(devices, { key: 'End' })
    const lastCategory = screen.getByRole('tab', { name: '高级设置', selected: false })
    expect(document.activeElement).toBe(lastCategory)
    fireEvent.click(lastCategory)
    expect(await screen.findByRole('tabpanel', { name: '高级设置' })).toBeTruthy()
    fireEvent.keyDown(lastCategory, { key: 'Home' })
    expect(document.activeElement).toBe(account)
    fireEvent.click(account)

    const tabs = screen.getAllByRole('tab')
    for (const tab of tabs) {
      const controlled = tab.getAttribute('aria-controls')
      if (controlled) expect(document.getElementById(controlled)).not.toBeNull()
      if (tab.getAttribute('aria-selected') === 'false') expect(controlled).toBeNull()
    }
  })

  it('切换分类时右侧内容从顶部开始，不继承上一分类的滚动位置', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '显示管理' }))
    const displayPanel = await screen.findByRole('tabpanel', { name: '显示管理' })
    await within(displayPanel).findByRole('slider', { name: '屏幕亮度' })
    displayPanel.scrollTop = 120

    fireEvent.click(screen.getByRole('tab', { name: '电量管理' }))
    const powerPanel = await screen.findByRole('tabpanel', { name: '电量管理' })
    expect(powerPanel.scrollTop).toBe(0)
    expect(within(powerPanel).getByRole('heading', { name: '电量管理', level: 2 })).toBeTruthy()
  })

  it('高级面板使用普通设置的卡片选项、表单间距和固定原生操作栏', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '高级设置' }))

    const panel = await screen.findByRole('tabpanel', { name: '高级设置' })
    expect(within(panel).getByRole('heading', { name: '高级设置', level: 2 })).toBeTruthy()
    const theme = await within(panel).findByRole('radiogroup', { name: '主题模式' })
    expect(theme.closest('.system-choice-card-field')).not.toBeNull()
    expect(within(theme).getByRole('radio', { name: '深色' }).closest('.system-choice-card')).not.toBeNull()
    expect(panel.querySelector('.system-action-scroll .system-settings-form')).not.toBeNull()
    expect(panel.querySelector('.system-native-advanced')).toBeNull()
    expectFixedSystemAction(within(panel).getByRole('button', { name: '在 Decaid 中打开高级管理' }))
  })

  it('所有分类提供易扫读的短说明且不干扰简洁的可访问名称', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))

    const categories = [
      ['账号', '授权状态与原生管理'],
      ['Skin', '已安装界面与切换'],
      ['显示管理', '亮度与屏幕唤醒'],
      ['设备连接', '扫描、连接与解除绑定'],
      ['插件', '查看已安装清单'],
      ['电量管理', '智能充电与夜间时段'],
      ['维护管理', '清洁与除垢'],
      ['咖啡机信息', '型号、版本与序列号'],
      ['系统信息', '版本、提交与网络'],
      ['用户手册', '上手指南与联系支持'],
      ['系统反馈', '提交公开 Issue'],
      ['高级设置', '主题、Gateway 与日志'],
    ]
    for (const [name, note] of categories) {
      const tab = screen.getByRole('tab', { name })
      expect(within(tab).getByText(note)).toBeTruthy()
    }
  })

  it('左侧分类右侧显示真实账号授权状态和原生操作边界', async () => {
    const client = fakeClient()
    client.getAccountStatus.mockResolvedValue({ loggedIn: true })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))

    expect(await screen.findByRole('heading', { name: '系统设置', level: 1 })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '账号', selected: true })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Skin', selected: false })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '设备连接', selected: false })).toBeTruthy()
    expect(await screen.findByText('已授权 Decent 账号')).toBeTruthy()
    expect(screen.getByText('登录与退出请在 Decaid App 的 Decent Account 页面完成。')).toBeTruthy()
    expect(screen.queryByLabelText('密码')).toBeNull()
    expect(client.getAccountStatus).toHaveBeenCalledTimes(1)
  })

  it.each([
    { language: 'en', navigation: 'Settings', account: 'Decent account authorization is not confirmed', devices: 'Device connections', scan: 'Scan for devices', disconnect: 'Disconnect DE1-XYZ', connect: 'Connect Decent Scale' },
    { language: 'zh-Hant', navigation: '系統設定', account: '尚未確認 Decent 帳號授權', devices: '裝置連線', scan: '掃描裝置', disconnect: '中斷 DE1-XYZ', connect: '連線 Decent Scale' },
  ])('$language 系统设置账号与设备使用完整翻译', async ({ language, navigation, account, devices, scan, disconnect, connect }) => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language, completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: navigation }))
    expect(await screen.findByRole('heading', { name: navigation, level: 1 })).toBeTruthy()
    expect(await screen.findByText(account)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: devices }))
    const panel = await screen.findByRole('tabpanel', { name: devices })
    expect(await within(panel).findByRole('button', { name: scan })).toBeTruthy()
    expect(within(panel).getByRole('button', { name: disconnect })).toBeTruthy()
    expect(within(panel).getByRole('button', { name: connect })).toBeTruthy()
  })

  it('账号状态读取失败明确提示并可在原页重试', async () => {
    const client = fakeClient()
    client.getAccountStatus.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ loggedIn: false })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))

    expect((await screen.findByRole('alert')).textContent).toContain('账号状态读取失败，请重试。')
    expect(screen.queryByText('尚未确认 Decent 账号授权')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(await screen.findByText('尚未确认 Decent 账号授权')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(client.getAccountStatus).toHaveBeenCalledTimes(2)
  })

  it('账号面板只通过原生桥打开 Decaid，不收集密码或保存令牌', async () => {
    const client = fakeClient()
    client.canOpenDashboard.mockReturnValue(true)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    await screen.findByText('尚未确认 Decent 账号授权')

    fireEvent.click(screen.getByRole('button', { name: '在 Decaid 中管理账号' }))
    expect(client.openDashboard).toHaveBeenCalledTimes(1)
    expect(client.setStore).not.toHaveBeenCalledWith('easy-mode', 'account', expect.anything())
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('Decaid 原生入口异常时保留账号页并显示失败反馈', async () => {
    const client = fakeClient()
    client.canOpenDashboard.mockReturnValue(true)
    client.openDashboard.mockImplementation(() => { throw new Error('native bridge failed') })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    await screen.findByText('尚未确认 Decent 账号授权')

    fireEvent.click(screen.getByRole('button', { name: '在 Decaid 中管理账号' }))
    expect((await screen.findByRole('alert')).textContent).toContain('无法打开 Decaid，请手动返回 Decaid App 后重试。')
    expect(screen.getByRole('heading', { name: '系统设置', level: 1 })).toBeTruthy()
  })

  it('Skin 当前项仅显示圆圈勾，候选卡片经确认后才请求原生换肤且不乐观改变当前项', async () => {
    const client = fakeClient()
    client.canSwitchSkin.mockReturnValue(true)
    client.requestSkinSwitch.mockReturnValue(true)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))

    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })
    expect(await within(panel).findByText('EasyMode')).toBeTruthy()
    expect(within(panel).getByText('Streamline')).toBeTruthy()
    expect(within(panel).queryByText('当前使用')).toBeNull()
    expect(within(panel).queryByText('切换')).toBeNull()
    const currentCard = within(panel).getByRole('button', { name: 'EasyMode，当前使用' }) as HTMLButtonElement
    expect(currentCard.disabled).toBe(true)
    expect(currentCard.querySelectorAll('.system-current-skin-check')).toHaveLength(1)
    expect(currentCard.querySelector('.system-current-skin-check circle')).not.toBeNull()
    const trigger = within(panel).getByRole('button', { name: '切换到 Streamline' }) as HTMLButtonElement

    fireEvent.click(trigger)
    const dialog = await screen.findByRole('alertdialog', { name: '切换到 Streamline？' })
    expect(client.requestSkinSwitch).not.toHaveBeenCalled()
    expect(within(dialog).getByText('Decaid 将请求重新载入当前界面，完成切换到 Streamline。')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(client.requestSkinSwitch).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)

    fireEvent.click(trigger)
    const confirmation = await screen.findByRole('alertdialog', { name: '切换到 Streamline？' })
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认切换' }))
    expect(client.requestSkinSwitch).toHaveBeenCalledTimes(1)
    expect(client.requestSkinSwitch).toHaveBeenCalledWith('streamline.js')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(await within(panel).findByText('已请求切换到 Streamline，等待 Decaid 重新载入。')).toBeTruthy()
    expect(currentCard.classList.contains('current')).toBe(true)
    expect(currentCard.querySelectorAll('.system-current-skin-check')).toHaveLength(1)
    expect(trigger.disabled).toBe(true)
  })

  it('Skin 切换确认支持焦点圈定、Escape 和背景取消，均不调用原生桥', async () => {
    const client = fakeClient()
    client.canSwitchSkin.mockReturnValue(true)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))
    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })
    const trigger = await within(panel).findByRole('button', { name: '切换到 Streamline' })

    fireEvent.click(trigger)
    let dialog = await screen.findByRole('alertdialog', { name: '切换到 Streamline？' })
    const cancel = within(dialog).getByRole('button', { name: '取消' })
    const confirm = within(dialog).getByRole('button', { name: '确认切换' })
    confirm.focus()
    fireEvent.keyDown(confirm, { key: 'Tab' })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(confirm)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    fireEvent.click(trigger)
    dialog = await screen.findByRole('alertdialog', { name: '切换到 Streamline？' })
    const backdrop = dialog.parentElement
    expect(backdrop?.classList.contains('library-backdrop')).toBe(true)
    fireEvent.mouseDown(backdrop as HTMLElement)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(client.requestSkinSwitch).not.toHaveBeenCalled()
  })

  it('Skin 提供独立滚动区域和真实 Decaid 更新入口', async () => {
    const client = fakeClient()
    client.canOpenDashboard.mockReturnValue(true)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))
    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })

    const region = await within(panel).findByRole('region', { name: '已安装 Skin' })
    expect(region).toBeTruthy()
    const update = within(panel).getByRole('button', { name: '在 Decaid 中检查更新' })
    expectFixedSystemAction(update)
    fireEvent.click(update)
    expect(client.openDashboard).toHaveBeenCalledTimes(1)
  })

  it('Skin 更新原生入口失败时明确提示且不改变当前 Skin', async () => {
    const client = fakeClient()
    client.canOpenDashboard.mockReturnValue(true)
    client.openDashboard.mockImplementation(() => { throw new Error('native bridge failed') })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))
    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })
    fireEvent.click(await within(panel).findByRole('button', { name: '在 Decaid 中检查更新' }))

    expect((await within(panel).findByRole('alert')).textContent).toContain('无法打开 Decaid，请手动返回 Decaid App 后重试。')
    expect(within(panel).getByRole('button', { name: 'EasyMode，当前使用' })).toBeTruthy()
    expect(within(panel).queryByText('当前使用')).toBeNull()
  })

  it('Skin 列表或当前项读取失败可重试，不把空列表当成真实状态', async () => {
    const client = fakeClient()
    client.getSkins.mockRejectedValueOnce(new Error('offline'))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))
    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })

    expect((await within(panel).findByRole('alert')).textContent).toContain('Skin 列表读取失败，请重试。')
    expect(within(panel).queryByText('暂无可用 Skin')).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: '重新读取' }))
    expect(await within(panel).findByText('Streamline')).toBeTruthy()
    expect(within(panel).queryByRole('alert')).toBeNull()
  })

  it('Skin 空列表或当前项不在已安装列表时不展示虚假的可用状态', async () => {
    const client = fakeClient()
    client.getSkins.mockResolvedValue([])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))
    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })

    expect((await within(panel).findByRole('alert')).textContent).toContain('Skin 列表读取失败，请重试。')
    expect(within(panel).queryByRole('button', { name: 'EasyMode，当前使用' })).toBeNull()
  })

  it('换肤桥拒绝请求时保留当前项并显示失败反馈', async () => {
    const client = fakeClient()
    client.canSwitchSkin.mockReturnValue(true)
    client.requestSkinSwitch.mockReturnValue(false)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Skin' }))
    const panel = await screen.findByRole('tabpanel', { name: 'Skin' })
    const trigger = await within(panel).findByRole('button', { name: '切换到 Streamline' })

    fireEvent.click(trigger)
    const dialog = await screen.findByRole('alertdialog', { name: '切换到 Streamline？' })
    expect(client.requestSkinSwitch).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: '确认切换' }))
    expect(client.requestSkinSwitch).toHaveBeenCalledTimes(1)
    expect((await within(panel).findByRole('alert')).textContent).toContain('换肤请求未被 Decaid 接受，当前 Skin 未更改。')
    expect(within(panel).queryByText('已请求切换到 Streamline，等待 Decaid 重新载入。')).toBeNull()
    expect((trigger as HTMLButtonElement).disabled).toBe(false)
    expect(within(panel).getByRole('button', { name: 'EasyMode，当前使用' }).querySelectorAll('.system-current-skin-check')).toHaveLength(1)
    expect(within(panel).queryByText('当前使用')).toBeNull()
  })

  it('插件面板读取真实清单并由原生入口管理安装与更新', async () => {
    const client = fakeClient()
    client.canOpenDashboard.mockReturnValue(true)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '插件' }))
    const panel = await screen.findByRole('tabpanel', { name: '插件' })

    expect(await within(panel).findByText('DYE2')).toBeTruthy()
    expect(within(panel).getByText('Decent')).toBeTruthy()
    expect(within(panel).getByText('v1.2.3')).toBeTruthy()
    expect(within(panel).getByText('已加载 · 自动加载')).toBeTruthy()
    const manage = within(panel).getByRole('button', { name: '在 Decaid 中管理插件' })
    expectFixedSystemAction(manage)
    fireEvent.click(manage)
    expect(client.openDashboard).toHaveBeenCalledTimes(1)
  })

  it('显示管理读写真实亮度并区分请求值与低电量下的实际值', async () => {
    const client = fakeClient()
    client.setDisplayBrightness.mockResolvedValue({
      wakeLockEnabled: true, wakeLockOverride: false, brightness: 55, requestedBrightness: 75,
      lowBatteryBrightnessActive: true, platformSupported: { brightness: true, wakeLock: true },
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '显示管理' }))
    const panel = await screen.findByRole('tabpanel', { name: '显示管理' })

    const brightness = await within(panel).findByRole('slider', { name: '屏幕亮度' })
    expect(brightness.closest('.recipe-slider')?.classList.contains('system-brightness-slider')).toBe(true)
    expect((brightness as HTMLInputElement).value).toBe('60')
    fireEvent.change(brightness, { target: { value: '75' } })
    await waitFor(() => expect(client.setDisplayBrightness).toHaveBeenCalledWith(75))
    expect(await within(panel).findByText('实际亮度 55%')).toBeTruthy()
    expect(within(panel).getByText('请求亮度 75%')).toBeTruthy()
    expect(within(panel).getByText('低电量亮度限制已生效，实际亮度可能低于请求值。')).toBeTruthy()
  })

  it('显示管理通过真实唤醒锁控制屏幕常亮并说明屏保边界', async () => {
    const client = fakeClient()
    client.setDisplayWakeLock.mockResolvedValue({
      wakeLockEnabled: false, wakeLockOverride: true, brightness: 60, requestedBrightness: 60,
      lowBatteryBrightnessActive: false, platformSupported: { brightness: true, wakeLock: true },
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '显示管理' }))
    const panel = await screen.findByRole('tabpanel', { name: '显示管理' })

    const wakeLock = await within(panel).findByRole('checkbox', { name: '保持屏幕唤醒' })
    expect((wakeLock as HTMLInputElement).checked).toBe(true)
    expect(within(panel).getByText('Skin 没有独立屏保接口；此处仅控制 Decaid 的屏幕唤醒锁。')).toBeTruthy()
    fireEvent.click(wakeLock)
    await waitFor(() => expect(client.setDisplayWakeLock).toHaveBeenCalledWith(false))
    expect(await within(panel).findByRole('checkbox', { name: '保持屏幕唤醒' })).toHaveProperty('checked', false)
  })

  it('电量管理逐项写入智能充电模式并重新读取真实充电状态', async () => {
    const client = fakeClient()
    client.getSystemSettings.mockResolvedValueOnce({
      chargingMode: 'balanced', nightModeEnabled: false, nightModeSleepTime: 1320,
      nightModeMorningTime: 420, lowBatteryBrightnessLimit: true,
      chargingState: { mode: 'balanced', nightModeEnabled: false, currentPhase: 'normal', batteryPercent: 78, usbChargerOn: true, isEmergency: false },
      gatewayMode: 'disabled', logLevel: 'INFO', themeMode: 'system',
    }).mockResolvedValueOnce({
      chargingMode: 'longevity', nightModeEnabled: false, nightModeSleepTime: 1320,
      nightModeMorningTime: 420, lowBatteryBrightnessLimit: true,
      chargingState: { mode: 'longevity', nightModeEnabled: false, currentPhase: 'hovering', batteryPercent: 80, usbChargerOn: true, isEmergency: false },
      gatewayMode: 'disabled', logLevel: 'INFO', themeMode: 'system',
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '电量管理' }))
    const panel = await screen.findByRole('tabpanel', { name: '电量管理' })

    expect(await within(panel).findByRole('radio', { name: '均衡模式' })).toHaveProperty('checked', true)
    expect(within(panel).getByText('电量 78% · 充电器已连接')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('radio', { name: '长寿模式' }))
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ chargingMode: 'longevity' }))
    expect(await within(panel).findByRole('radio', { name: '长寿模式' })).toHaveProperty('checked', true)
    expect(client.getSystemSettings).toHaveBeenCalledTimes(2)
    expect(await within(panel).findByText('电量 80% · 充电器已连接')).toBeTruthy()
  })

  it('夜间充电和低电量限制分别提交真实时间与单个设置键', async () => {
    const client = fakeClient()
    let settings = {
      chargingMode: 'balanced', nightModeEnabled: false, nightModeSleepTime: 1320,
      nightModeMorningTime: 420, lowBatteryBrightnessLimit: true,
      chargingState: { mode: 'balanced', nightModeEnabled: false, currentPhase: 'normal', batteryPercent: 78, usbChargerOn: true, isEmergency: false },
      gatewayMode: 'disabled', logLevel: 'INFO', themeMode: 'system',
    }
    client.getSystemSettings.mockImplementation(() => Promise.resolve(settings))
    client.updateSystemSettings.mockImplementation((patch) => {
      settings = { ...settings, ...patch }
      return Promise.resolve()
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '电量管理' }))
    const panel = await screen.findByRole('tabpanel', { name: '电量管理' })

    const night = await within(panel).findByRole('checkbox', { name: '启用夜间充电管理' })
    fireEvent.click(night)
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ nightModeEnabled: true }))
    expect(await within(panel).findByRole('checkbox', { name: '启用夜间充电管理' })).toHaveProperty('checked', true)

    fireEvent.change(within(panel).getByLabelText('夜间休眠时间'), { target: { value: '23:30' } })
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ nightModeSleepTime: 1410 }))
    await waitFor(() => expect((within(panel).getByLabelText('夜间休眠时间') as HTMLInputElement).value).toBe('23:30'))

    fireEvent.change(within(panel).getByLabelText('早晨恢复时间'), { target: { value: '07:15' } })
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ nightModeMorningTime: 435 }))
    fireEvent.click(within(panel).getByRole('checkbox', { name: '低电量时限制屏幕亮度' }))
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ lowBatteryBrightnessLimit: false }))
    expect(client.updateSystemSettings).toHaveBeenCalledTimes(4)
  })

  it('维护管理对清洁和除垢二次确认，请求成功不冒充流程完成', async () => {
    const client = fakeClient()
    let finishCleaning: (() => void) | undefined
    client.setMachineState.mockImplementationOnce(() => new Promise<void>((resolve) => { finishCleaning = () => resolve() }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '维护管理' }))
    const panel = await screen.findByRole('tabpanel', { name: '维护管理' })

    expect(within(panel).getByText('Decaid 没有运输模式接口，因此不提供此操作。')).toBeTruthy()
    expect(within(panel).queryByRole('button', { name: /运输模式/ })).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: '开始清洁' }))
    expect(client.setMachineState).not.toHaveBeenCalled()
    const confirm = within(panel).getByRole('button', { name: '确认开始清洁' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(client.setMachineState).toHaveBeenCalledTimes(1)
    expect(client.setMachineState).toHaveBeenCalledWith('cleaning')
    await act(async () => finishCleaning?.())
    expect(await within(panel).findByText('已发送清洁请求；这不代表清洁流程已经完成。')).toBeTruthy()

    fireEvent.click(within(panel).getByRole('button', { name: '开始除垢' }))
    fireEvent.click(within(panel).getByRole('button', { name: '确认开始除垢' }))
    await waitFor(() => expect(client.setMachineState).toHaveBeenCalledWith('descaling'))
    expect(await within(panel).findByText('已发送除垢请求；这不代表除垢流程已经完成。')).toBeTruthy()
  })

  it('系统反馈默认不附带日志或系统信息，提交真实内容并防止重复创建公开 Issue', async () => {
    const client = fakeClient()
    let finishSubmit: (() => void) | undefined
    client.submitFeedback.mockImplementationOnce(() => new Promise((resolve) => {
      finishSubmit = () => resolve({ issueUrl: 'https://github.com/decentespresso/decaid/issues/42', issueNumber: 42 })
    }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '系统反馈' }))
    const panel = await screen.findByRole('tabpanel', { name: '系统反馈' })

    expect(within(panel).getByText('反馈将通过你的 Decent 账号发布为公开 GitHub Issue，请勿填写密码或其他敏感信息。')).toBeTruthy()
    expect(within(panel).getByRole('checkbox', { name: '附带日志' })).toHaveProperty('checked', false)
    expect(within(panel).getByRole('checkbox', { name: '附带系统信息' })).toHaveProperty('checked', false)
    fireEvent.change(within(panel).getByRole('textbox', { name: '反馈内容' }), { target: { value: '萃取时压力异常' } })
    fireEvent.click(within(panel).getByRole('radio', { name: '问题报告' }))
    const submit = within(panel).getByRole('button', { name: '提交公开反馈' })
    expectFixedSystemAction(submit)
    fireEvent.click(submit)
    fireEvent.click(submit)
    expect(client.submitFeedback).toHaveBeenCalledTimes(1)
    expect(client.submitFeedback).toHaveBeenCalledWith({ description: '萃取时压力异常', type: 'bug', includeLogs: false, includeSystemInfo: false })
    await act(async () => finishSubmit?.())
    expect(await within(panel).findByText('已创建公开 Issue #42')).toBeTruthy()
    expect(within(panel).getByRole('link', { name: '查看 Issue #42' })).toHaveProperty('href', 'https://github.com/decentespresso/decaid/issues/42')
  })

  it('用户手册提供真实上手指南和联系 Decent 的安全外部链接', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '用户手册' }))
    const panel = await screen.findByRole('tabpanel', { name: '用户手册' })

    const guide = within(panel).getByRole('link', { name: '打开上手指南' })
    const contact = within(panel).getByRole('link', { name: '联系 Decent' })
    expect(guide).toHaveProperty('href', 'https://decentespresso.com/doc/quickstart/')
    expect(contact).toHaveProperty('href', 'https://decentespresso.com/support/submit')
    for (const link of [guide, contact]) {
      expect(link).toHaveProperty('target', '_blank')
      expect(link.getAttribute('rel')).toContain('noopener')
      expect(link.getAttribute('rel')).toContain('noreferrer')
    }
  })

  it('咖啡机信息与系统信息分别读取并展示真实已校验字段', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))

    fireEvent.click(screen.getByRole('tab', { name: '咖啡机信息' }))
    const machinePanel = await screen.findByRole('tabpanel', { name: '咖啡机信息' })
    expect(await within(machinePanel).findByText('DE1PRO')).toBeTruthy()
    expect(within(machinePanel).getByText('1.45')).toBeTruthy()
    expect(within(machinePanel).getByText('12345')).toBeTruthy()
    expect(within(machinePanel).getByText('已安装')).toBeTruthy()
    expect(client.getMachineInfo).toHaveBeenCalledTimes(1)
    expect(client.getSystemInfo).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('tab', { name: '系统信息' }))
    const systemPanel = await screen.findByRole('tabpanel', { name: '系统信息' })
    expect(await within(systemPanel).findByText('0.7.7+123')).toBeTruthy()
    expect(within(systemPanel).getByText('abc1234')).toBeTruthy()
    expect(within(systemPanel).getByText('main')).toBeTruthy()
    expect(within(systemPanel).getByText('192.168.1.10')).toBeTruthy()
    expect(client.getSystemInfo).toHaveBeenCalledTimes(1)
  })

  it('高级设置逐项写入真实主题、网关和日志级别并交还原生专有功能', async () => {
    const client = fakeClient()
    client.canOpenDashboard.mockReturnValue(true)
    let settings = {
      chargingMode: 'balanced', nightModeEnabled: false, nightModeSleepTime: 1320,
      nightModeMorningTime: 420, lowBatteryBrightnessLimit: true,
      chargingState: { mode: 'balanced', nightModeEnabled: false, currentPhase: 'normal', batteryPercent: 78, usbChargerOn: true, isEmergency: false },
      gatewayMode: 'disabled', logLevel: 'INFO', themeMode: 'system',
    }
    client.getSystemSettings.mockImplementation(() => Promise.resolve(settings))
    client.updateSystemSettings.mockImplementation((patch) => {
      settings = { ...settings, ...patch }
      return Promise.resolve()
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '高级设置' }))
    const panel = await screen.findByRole('tabpanel', { name: '高级设置' })

    fireEvent.click(await within(panel).findByRole('radio', { name: '深色' }))
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ themeMode: 'dark' }))
    expect(await within(panel).findByRole('radio', { name: '深色' })).toHaveProperty('checked', true)

    fireEvent.click(within(panel).getByRole('radio', { name: '仅跟踪' }))
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ gatewayMode: 'tracking' }))
    expect(await within(panel).findByRole('radio', { name: '仅跟踪' })).toHaveProperty('checked', true)

    fireEvent.click(within(panel).getByRole('radio', { name: '详细' }))
    await waitFor(() => expect(client.updateSystemSettings).toHaveBeenCalledWith({ logLevel: 'FINE' }))
    expect(await within(panel).findByRole('radio', { name: '详细' })).toHaveProperty('checked', true)
    expect(client.updateSystemSettings).toHaveBeenCalledTimes(3)
    expect(client.getSystemSettings).toHaveBeenCalledTimes(4)

    expect(within(panel).getByText('功能开关、MTU、模拟 WebView 与调试页面仅在 Decaid 原生设置中提供。')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: '在 Decaid 中打开高级管理' }))
    expect(client.openDashboard).toHaveBeenCalledTimes(1)
  })

  it('蓝牙页显示真实设备清单，扫描完成后展示发现设备但不自动连接', async () => {
    const client = fakeClient()
    client.scanDevices.mockResolvedValue([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'connected', type: 'machine', available: true },
      { name: 'DE1-NEW', id: 'de1-new', state: 'discovered', type: 'machine', available: true },
    ])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })

    expect(await within(panel).findByText('DE1-XYZ')).toBeTruthy()
    expect(within(panel).getByText('已连接 · 宿主已记住')).toBeTruthy()
    expect(within(panel).getByText('未连接')).toBeTruthy()
    const scan = within(panel).getByRole('button', { name: '扫描设备' })
    expectFixedSystemAction(scan)
    fireEvent.click(scan)
    expect(await within(panel).findByText('DE1-NEW')).toBeTruthy()
    expect(within(panel).getByText('已发现')).toBeTruthy()
    expect(client.scanDevices).toHaveBeenCalledTimes(1)
    expect(client.connectDevice).not.toHaveBeenCalled()
  })

  it('设备快照明确呈现蓝牙权限、适配器关闭和多设备选择冲突', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('DE1-XYZ')

    act(() => client.emitDeviceSnapshot({
      devices: [], scanning: false, phase: 'idle', pendingAmbiguity: null,
      error: { kind: 'bluetoothPermissionDenied', message: 'Bluetooth permission denied' },
    }))
    expect((await within(panel).findByRole('alert')).textContent).toContain('蓝牙权限未开启，请在系统设置中允许 Decaid 使用蓝牙。')
    act(() => client.emitDeviceSnapshot({
      devices: [], scanning: false, phase: 'idle', pendingAmbiguity: null,
      error: { kind: 'adapterOff', message: 'Bluetooth adapter is off' },
    }))
    expect((await within(panel).findByRole('alert')).textContent).toContain('蓝牙已关闭，请打开系统蓝牙后重试。')
    act(() => client.emitDeviceSnapshot({
      devices: [], scanning: false, phase: 'idle', pendingAmbiguity: 'machinePicker', error: null,
    }))
    expect((await within(panel).findByRole('status', { name: '设备连接提示' })).textContent).toContain('发现多台咖啡机，请先选择要连接的设备。')
  })

  it('断开已连接设备与解除绑定未连接设备分别调用真实接口并刷新', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('DE1-XYZ')

    client.getDevices.mockResolvedValueOnce([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'disconnected', type: 'machine', available: true },
      { name: 'Decent Scale', id: 'scale-1', state: 'disconnected', type: 'scale', available: true },
    ])
    fireEvent.click(within(panel).getByRole('button', { name: '断开 DE1-XYZ' }))
    expect(await within(panel).findByRole('button', { name: '连接 DE1-XYZ' })).toBeTruthy()
    expect(client.disconnectDevice).toHaveBeenCalledWith('de1-1')
    expect(client.forgetDevice).not.toHaveBeenCalledWith('de1-1')

    client.getDevices.mockResolvedValueOnce([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'disconnected', type: 'machine', available: true },
    ])
    fireEvent.click(within(panel).getByRole('button', { name: '解除绑定 Decent Scale' }))
    await waitFor(() => expect(within(panel).queryByText('Decent Scale')).toBeNull())
    expect(client.forgetDevice).toHaveBeenCalledWith('scale-1')
    expect(client.disconnectDevice).not.toHaveBeenCalledWith('scale-1')
    expect(client.getDevices).toHaveBeenCalledTimes(3)
  })

  it('连接冲突先回读真实状态，无法判明原因时不猜测或自动断开其他设备', async () => {
    const client = fakeClient()
    client.getDevices.mockResolvedValueOnce([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'disconnected', type: 'machine', available: true },
    ])
    client.connectDevice.mockRejectedValueOnce(new DeviceOperationError('machine conflict', 409, 'conflict'))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    fireEvent.click(await within(panel).findByRole('button', { name: '连接 DE1-XYZ' }))

    await waitFor(() => expect(client.getDevices).toHaveBeenCalledTimes(2))
    expect((await within(panel).findByRole('alert')).textContent).toContain('设备操作冲突，请检查最新状态后重试。')
    expect(within(panel).queryByText('已连接 · 宿主已记住')).toBeNull()
    expect(within(panel).getByRole('button', { name: '重新读取' })).toBeTruthy()
    expect(client.disconnectDevice).not.toHaveBeenCalled()
  })

  it('设备操作失败不猜结果，可重新读取真实清单后再操作', async () => {
    const client = fakeClient()
    client.getDevices.mockResolvedValueOnce([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'disconnected', type: 'machine', available: true },
    ])
    client.connectDevice.mockRejectedValueOnce(new Error('timed out'))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    fireEvent.click(await within(panel).findByRole('button', { name: '连接 DE1-XYZ' }))

    expect((await within(panel).findByRole('alert')).textContent).toContain('设备操作结果未确认，请重新读取真实状态后再试。')
    expect(within(panel).queryByText('已连接 · 宿主已记住')).toBeNull()
    client.getDevices.mockResolvedValueOnce([
      { name: 'DE1-XYZ', id: 'de1-1', state: 'connected', type: 'machine', available: true },
    ])
    fireEvent.click(within(panel).getByRole('button', { name: '重新读取' }))
    expect(await within(panel).findByText('已连接 · 宿主已记住')).toBeTruthy()
    expect(within(panel).queryByRole('alert')).toBeNull()
  })

  it('发现设备后由用户明确连接，等待真实结果并重新读取已记住状态', async () => {
    const client = fakeClient()
    const discovered = [{ name: 'DE1-NEW', id: 'de1-new', state: 'discovered', type: 'machine', available: true }]
    client.scanDevices.mockResolvedValue(discovered)
    let finishConnect!: () => void
    client.connectDevice.mockImplementationOnce((deviceId: string) => new Promise((resolve) => {
      finishConnect = () => resolve({ deviceId, operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null })
    }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('DE1-XYZ')
    fireEvent.click(within(panel).getByRole('button', { name: '扫描设备' }))
    await within(panel).findByText('DE1-NEW')

    const connect = within(panel).getByRole('button', { name: '连接 DE1-NEW' })
    client.getDevices.mockResolvedValueOnce([{ name: 'DE1-NEW', id: 'de1-new', state: 'connected', type: 'machine', available: true }])
    fireEvent.click(connect)
    expect(client.connectDevice).toHaveBeenCalledWith('de1-new')
    expect((connect as HTMLButtonElement).disabled).toBe(true)
    expect((within(panel).getByRole('button', { name: '扫描设备' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(panel).queryByText('已连接 · 宿主已记住')).toBeNull()

    await act(async () => finishConnect())
    expect(await within(panel).findByText('已连接 · 宿主已记住')).toBeTruthy()
    expect(client.getDevices).toHaveBeenCalledTimes(2)
  })

  it('磨豆机沿用真实通用连接流程，不要求电子秤角色', async () => {
    const client = fakeClient()
    client.getDevices.mockResolvedValue([
      { name: 'Decent Grinder', id: 'grinder-1', state: 'disconnected', type: 'grinder', available: true },
    ])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })

    expect(await within(panel).findByText('磨豆机')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: '连接 Decent Grinder' }))
    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledWith('grinder-1'))
    expect(client.connectDevice.mock.calls[0]).toHaveLength(1)
  })

  it('多电子秤展示真实主辅角色，连接额外秤先选择用途并默认聚焦辅助选项', async () => {
    const client = fakeClient()
    const inventory = [
      { name: 'Old Scale', id: 'scale-1', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'primary' as const },
      { name: 'Aux Scale', id: 'scale-2', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'auxiliary' as const },
      { name: 'New Scale', id: 'scale-3', state: 'discovered' as const, type: 'scale' as const, available: true },
    ]
    client.getDevices.mockResolvedValue(inventory)
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })

    expect(await within(panel).findByText('主秤 · 用于冲煮')).toBeTruthy()
    expect(within(panel).getByText('辅助秤 · 不参与冲煮')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: '连接 New Scale' }))
    const dialog = await within(panel).findByRole('dialog', { name: '选择 New Scale 的用途' })
    expect(client.connectDevice).not.toHaveBeenCalled()
    const auxiliary = within(dialog).getByRole('button', { name: '作为辅助秤' })
    expect(document.activeElement).toBe(auxiliary)
    client.getDevices.mockResolvedValue(inventory.map((device) => device.id === 'scale-3' ? { ...device, state: 'connected' as const, connectionRole: 'auxiliary' as const } : device))
    fireEvent.click(auxiliary)

    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledWith('scale-3', 'auxiliary'))
    expect(client.disconnectDevice).not.toHaveBeenCalled()
    expect(within(panel).queryByRole('button', { name: /去皮/ })).toBeNull()
  })

  it('没有主秤时明确以 primary 连接所选电子秤，不弹出用途选择', async () => {
    const client = fakeClient()
    const scale = { name: 'Decent Scale', id: 'scale-1', state: 'disconnected' as const, type: 'scale' as const, available: true }
    client.getDevices.mockResolvedValue([scale])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('Decent Scale')
    act(() => client.emitDeviceSnapshot({ devices: [scale], scanning: false, phase: 'ready', pendingAmbiguity: 'scalePicker', error: null }))

    fireEvent.click(within(panel).getByRole('button', { name: '连接 Decent Scale' }))
    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledWith('scale-1', 'primary'))
    expect(within(panel).queryByRole('dialog')).toBeNull()
  })

  it('辅秤设为主秤需确认，先释放辅会话再连接且不额外断开或解绑原主秤', async () => {
    const client = fakeClient()
    const oldPrimary = { name: 'Old Scale', id: 'scale-1', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'primary' as const }
    const target = { name: 'Aux Scale', id: 'scale-2', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'auxiliary' as const }
    client.getDevices.mockResolvedValue([oldPrimary, target])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('辅助秤 · 不参与冲煮')

    fireEvent.click(within(panel).getByRole('button', { name: '将 Aux Scale 设为主秤' }))
    const dialog = await within(panel).findByRole('alertdialog', { name: '将 Aux Scale 设为主秤？' })
    expect(client.connectDevice).not.toHaveBeenCalled()
    expect(client.disconnectDevice).not.toHaveBeenCalled()
    client.getDevices.mockResolvedValue([
      { ...oldPrimary, state: 'disconnected' as const, connectionRole: undefined },
      { ...target, connectionRole: 'primary' as const },
    ])
    fireEvent.click(within(dialog).getByRole('button', { name: '确认替换主秤' }))

    await waitFor(() => expect(client.connectDevice).toHaveBeenCalledWith('scale-2', 'primary'))
    expect(client.disconnectDevice).toHaveBeenCalledWith('scale-2')
    expect(client.disconnectDevice).not.toHaveBeenCalledWith('scale-1')
    expect(client.forgetDevice).not.toHaveBeenCalled()
    expect(await within(panel).findByRole('button', { name: '连接 Old Scale' })).toBeTruthy()
  })

  it('新主秤连接失败时恢复原主秤一次，不把目标自动连回辅秤', async () => {
    const client = fakeClient()
    const oldPrimary = { name: 'Old Scale', id: 'scale-1', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'primary' as const }
    const target = { name: 'Aux Scale', id: 'scale-2', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'auxiliary' as const }
    client.getDevices.mockResolvedValue([oldPrimary, target])
    client.connectDevice.mockImplementation((deviceId: string) => deviceId === 'scale-2'
      ? Promise.reject(new Error('target unavailable'))
      : Promise.resolve({ deviceId, operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null, connectionRole: 'primary' }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('辅助秤 · 不参与冲煮')
    client.getDevices.mockResolvedValue([oldPrimary, { ...target, state: 'disconnected' as const, connectionRole: undefined }])

    fireEvent.click(within(panel).getByRole('button', { name: '将 Aux Scale 设为主秤' }))
    fireEvent.click(within(panel).getByRole('button', { name: '确认替换主秤' }))

    expect((await within(panel).findByRole('alert')).textContent).toContain('新主秤连接失败，已恢复原主秤。')
    expect(client.connectDevice.mock.calls).toEqual([['scale-2', 'primary'], ['scale-1', 'primary']])
    expect(client.disconnectDevice).toHaveBeenCalledTimes(1)
    expect(client.disconnectDevice).toHaveBeenCalledWith('scale-2')
    expect(within(panel).queryByRole('button', { name: '重试恢复原主秤' })).toBeNull()
  })

  it('原主秤恢复失败时明确提示并允许手动重试恢复', async () => {
    const client = fakeClient()
    const oldPrimary = { name: 'Old Scale', id: 'scale-1', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'primary' as const }
    const target = { name: 'Aux Scale', id: 'scale-2', state: 'connected' as const, type: 'scale' as const, available: true, connectionRole: 'auxiliary' as const }
    client.getDevices.mockResolvedValue([oldPrimary, target])
    client.connectDevice.mockImplementation((deviceId: string) => {
      if (deviceId === 'scale-2') return Promise.reject(new Error('target unavailable'))
      return Promise.resolve({ deviceId, operation: 'connect', outcome: 'connected', state: 'connected', connectionError: null, connectionRole: 'primary' })
    })
    client.connectDevice.mockRejectedValueOnce(new Error('target unavailable'))
    client.connectDevice.mockRejectedValueOnce(new Error('old scale unavailable'))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    await within(panel).findByText('辅助秤 · 不参与冲煮')
    client.getDevices.mockResolvedValue([
      { ...oldPrimary, state: 'disconnected' as const, connectionRole: undefined },
      { ...target, state: 'disconnected' as const, connectionRole: undefined },
    ])

    fireEvent.click(within(panel).getByRole('button', { name: '将 Aux Scale 设为主秤' }))
    fireEvent.click(within(panel).getByRole('button', { name: '确认替换主秤' }))
    expect((await within(panel).findByRole('alert')).textContent).toContain('新主秤连接失败，原主秤也未能恢复。请检查设备状态后重试。')
    const retry = within(panel).getByRole('button', { name: '重试恢复原主秤' })
    client.getDevices.mockResolvedValue([oldPrimary, { ...target, state: 'disconnected' as const, connectionRole: undefined }])
    fireEvent.click(retry)

    await waitFor(() => expect(within(panel).queryByRole('alert')).toBeNull())
    expect(client.connectDevice.mock.calls).toEqual([
      ['scale-2', 'primary'], ['scale-1', 'primary'], ['scale-1', 'primary'],
    ])
    expect(client.connectDevice.mock.calls.filter(([deviceId]) => deviceId === 'scale-2')).toHaveLength(1)
  })

  it('冲煮中禁止断开或替换主秤，但仍允许把新秤作为辅秤连接', async () => {
    const client = fakeClient()
    client.getDevices.mockResolvedValue([
      { name: 'Old Scale', id: 'scale-1', state: 'connected', type: 'scale', available: true, connectionRole: 'primary' },
      { name: 'Aux Scale', id: 'scale-2', state: 'connected', type: 'scale', available: true, connectionRole: 'auxiliary' },
      { name: 'New Scale', id: 'scale-3', state: 'discovered', type: 'scale', available: true },
    ])
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })
    const disconnect = await within(panel).findByRole('button', { name: '断开 Old Scale' }) as HTMLButtonElement
    const promote = within(panel).getByRole('button', { name: '将 Aux Scale 设为主秤' }) as HTMLButtonElement
    const connect = within(panel).getByRole('button', { name: '连接 New Scale' }) as HTMLButtonElement

    act(() => client.emitSnapshot({ state: 'espresso', substate: 'pouring' }))
    expect(disconnect.disabled).toBe(true)
    expect(promote.disabled).toBe(true)
    expect(connect.disabled).toBe(false)
    fireEvent.click(disconnect)
    fireEvent.click(promote)
    expect(client.disconnectDevice).not.toHaveBeenCalled()
    expect(client.connectDevice).not.toHaveBeenCalled()

    fireEvent.click(connect)
    const dialog = within(panel).getByRole('dialog', { name: '选择 New Scale 的用途', hidden: true })
    expect((within(dialog).getByRole('button', { name: '作为辅助秤', hidden: true }) as HTMLButtonElement).disabled).toBe(false)
    expect((within(dialog).getByRole('button', { name: '替换当前主秤', hidden: true }) as HTMLButtonElement).disabled).toBe(true)
  })

  it.each([
    { language: 'en', navigation: 'Settings', devices: 'Device connections', primary: 'Primary scale · used for brewing', auxiliaryRole: 'Auxiliary scale · not used for brewing', title: 'Choose a role for New Scale', auxiliary: 'Connect as auxiliary', replace: 'Replace current primary scale' },
    { language: 'zh-Hant', navigation: '系統設定', devices: '裝置連線', primary: '主秤 · 用於沖煮', auxiliaryRole: '輔助秤 · 不參與沖煮', title: '選擇 New Scale 的用途', auxiliary: '作為輔助秤', replace: '取代目前主秤' },
  ])('$language 主辅电子秤角色与用途选择使用完整翻译', async ({ language, navigation, devices, primary, auxiliaryRole, title, auxiliary, replace }) => {
    const client = fakeClient()
    client.getDevices.mockResolvedValue([
      { name: 'Old Scale', id: 'scale-1', state: 'connected', type: 'scale', available: true, connectionRole: 'primary' },
      { name: 'Aux Scale', id: 'scale-2', state: 'connected', type: 'scale', available: true, connectionRole: 'auxiliary' },
      { name: 'New Scale', id: 'scale-3', state: 'discovered', type: 'scale', available: true },
    ])
    client.setOnboarding({ schemaVersion: 1, language, completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: navigation }))
    fireEvent.click(screen.getByRole('tab', { name: devices }))
    const panel = await screen.findByRole('tabpanel', { name: devices })
    expect(await within(panel).findByText(primary)).toBeTruthy()
    expect(within(panel).getByText(auxiliaryRole)).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: language === 'en' ? 'Connect New Scale' : '連線 New Scale' }))
    const dialog = await within(panel).findByRole('dialog', { name: title })
    expect(within(dialog).getByRole('button', { name: auxiliary })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: replace })).toBeTruthy()
  })
})

describe('P10 休眠页', () => {
  it('休眠请求明确失败时允许原页重试，不显示休眠成功或发送 idle', async () => {
    const client = fakeClient()
    client.setMachineState.mockRejectedValueOnce(new Error('offline'))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await holdSleep()

    expect((await screen.findByRole('alert')).textContent).toContain('休眠请求未确认，请检查机器状态后重试。')
    expect(screen.queryByRole('button', { name: '轻触唤醒' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重新请求休眠' }))
    expect(await screen.findByRole('status')).toHaveProperty('textContent', '正在请求咖啡机休眠…')
    expect(client.setMachineState).toHaveBeenCalledTimes(2)
    expect(client.setMachineState.mock.calls.every(([state]) => state === 'sleeping')).toBe(true)
    expect(client.setMachineState).not.toHaveBeenCalledWith('idle')
  })

  it('休眠请求失败可返回主页，离开和晚到失败都不会隐式发送唤醒', async () => {
    const client = fakeClient()
    let rejectSleep!: (error: Error) => void
    client.setMachineState.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
      rejectSleep = reject
    }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await holdSleep()
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await act(async () => rejectSleep(new Error('offline')))

    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(client.setMachineState).toHaveBeenCalledTimes(1)
    expect(client.setMachineState).toHaveBeenCalledWith('sleeping')
    expect(client.setMachineState).not.toHaveBeenCalledWith('idle')
  })

  it('真实 sleeping 快照可从任意主页状态进入休眠页，轻触页面本身发送唤醒', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    const sleepScreen = await screen.findByRole('main', { name: '咖啡机已休眠' })
    expect(client.setMachineState).not.toHaveBeenCalled()
    expect(sleepScreen.querySelector('.sleep-saver')).toBeNull()
    expect(sleepScreen.querySelector('.sleep-saver-layer')).toBeNull()
    const wake = screen.getByRole('button', { name: '轻触唤醒' })
    expect(wake.classList.contains('sleep-confirmed-wake')).toBe(true)
    const clock = wake.querySelector('time')
    const brand = screen.getByText('Decent Espresso')
    const title = screen.getByRole('heading', { name: '咖啡机已休眠', level: 1 })
    expect(clock).not.toBeNull()
    expect(clock!.compareDocumentPosition(brand) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(brand.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(sleepScreen)
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
    expect(client.setMachineState).toHaveBeenCalledTimes(1)
  })

  it('休眠确认页显示并逐秒更新本地当前时间，不再加载官方图片屏保', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 24, 21, 8, 0))
    try {
      act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
      const clock = screen.getByText('21:08:00')
      expect(clock.tagName).toBe('TIME')
      expect(clock.getAttribute('datetime')).toBe(new Date(2026, 10, 24, 21, 8, 0).toISOString())
      expect(document.querySelector('[style*="assets/saver"]')).toBeNull()

      act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByText('21:08:01').tagName).toBe('TIME')
      act(() => vi.advanceTimersByTime(59_000))
      expect(screen.getByText('21:09:00').tagName).toBe('TIME')
      expect(document.querySelector('.sleep-saver-layer')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('真实 sleeping 确认后暗屏并释放 Skin 常亮，唤醒时恢复休眠前显示设置', async () => {
    const client = fakeClient()
    client.getDisplayState.mockResolvedValue({
      wakeLockEnabled: true, wakeLockOverride: true, brightness: 60, requestedBrightness: 60,
      lowBatteryBrightnessActive: false, platformSupported: { brightness: true, wakeLock: true },
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await holdSleep()
    expect(client.setDisplayBrightness).not.toHaveBeenCalled()

    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    await screen.findByRole('main', { name: '咖啡机已休眠' })
    await waitFor(() => {
      expect(client.setDisplayBrightness).toHaveBeenCalledWith(0)
      expect(client.setDisplayWakeLock).toHaveBeenCalledWith(false)
    })
    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    expect(client.setDisplayBrightness).toHaveBeenCalledTimes(1)
    expect(client.setDisplayWakeLock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('main', { name: '咖啡机已休眠' }))
    await waitFor(() => {
      expect(client.setDisplayBrightness).toHaveBeenCalledWith(60)
      expect(client.setDisplayWakeLock).toHaveBeenCalledWith(true)
    })
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
  })

  it('外部 idle 快照在慢速显示读取期间唤醒时仍按顺序恢复显示', async () => {
    const client = fakeClient()
    let finishDisplayRead!: () => void
    client.getDisplayState.mockImplementationOnce(() => new Promise((resolve) => {
      finishDisplayRead = () => resolve({
        wakeLockEnabled: true, wakeLockOverride: true, brightness: 45, requestedBrightness: 45,
        lowBatteryBrightnessActive: false, platformSupported: { brightness: true, wakeLock: true },
      })
    }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)

    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    await screen.findByRole('main', { name: '咖啡机已休眠' })
    await waitFor(() => expect(client.getDisplayState).toHaveBeenCalledTimes(1))
    expect(client.setDisplayBrightness).not.toHaveBeenCalled()

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(client.setDisplayBrightness).not.toHaveBeenCalled()

    await act(async () => finishDisplayRead())
    await waitFor(() => {
      expect(client.setDisplayBrightness).toHaveBeenCalledWith(45)
      expect(client.setDisplayWakeLock).toHaveBeenCalledWith(true)
    })
    expect(client.setDisplayBrightness.mock.calls).toEqual([[0], [45]])
    expect(client.setDisplayWakeLock.mock.calls).toEqual([[false], [true]])
    expect(client.setMachineState).not.toHaveBeenCalled()
  })

  it('显示状态读取或暗屏请求失败不阻断 sleeping 确认和唤醒', async () => {
    const client = fakeClient()
    client.getDisplayState.mockRejectedValueOnce(new Error('display offline'))
    client.setDisplayBrightness.mockRejectedValueOnce(new Error('brightness rejected'))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)

    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    expect(await screen.findByRole('main', { name: '咖啡机已休眠' })).toBeTruthy()
    await waitFor(() => {
      expect(client.setDisplayBrightness).toHaveBeenCalledWith(0)
      expect(client.setDisplayWakeLock).toHaveBeenCalledWith(false)
    })
    fireEvent.click(screen.getByRole('main', { name: '咖啡机已休眠' }))
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
    expect(await screen.findByRole('button', { name: '正在唤醒咖啡机…' })).toBeTruthy()
  })

  it('唤醒确认超时解除在飞状态并允许重试，不把 HTTP 超时当成已唤醒', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await holdSleep()
    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    await screen.findByRole('button', { name: '轻触唤醒' })
    vi.useFakeTimers()
    try {
      let rejectFirstWake!: (error: Error) => void
      client.setMachineState.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
        rejectFirstWake = reject
      }))
      fireEvent.click(screen.getByRole('button', { name: '轻触唤醒' }))
      expect(client.setMachineState.mock.calls.filter(([state]) => state === 'idle')).toHaveLength(1)

      act(() => vi.advanceTimersByTime(5000))
      expect(screen.getByRole('alert').textContent).toContain('暂未收到咖啡机的空闲状态确认，请轻触重试。')
      const retry = screen.getByRole('button', { name: '轻触唤醒' }) as HTMLButtonElement
      expect(retry.disabled).toBe(false)
      client.setMachineState.mockImplementationOnce(() => new Promise<void>(() => {}))
      fireEvent.click(retry)
      expect(client.setMachineState.mock.calls.filter(([state]) => state === 'idle')).toHaveLength(2)
      expect(screen.queryByRole('heading', { name: '浓缩', level: 1 })).toBeNull()

      await act(async () => rejectFirstWake(new Error('late first failure')))
      expect(screen.queryByRole('alert')).toBeNull()
      expect((screen.getByRole('button', { name: '正在唤醒咖啡机…' }) as HTMLButtonElement).disabled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('明确唤醒手势只发送一次 idle，并等待真实 idle 快照后返回主页', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await holdSleep()
    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    const wake = await screen.findByRole('button', { name: '轻触唤醒' })
    let finishWake!: () => void
    client.setMachineState.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishWake = resolve
    }))

    fireEvent.click(wake)
    expect(client.setMachineState).toHaveBeenCalledWith('idle')
    expect(client.setMachineState.mock.calls.filter(([state]) => state === 'idle')).toHaveLength(1)
    expect((wake as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(wake)
    fireEvent.click(screen.getByRole('main', { name: '咖啡机已休眠' }))
    expect(client.setMachineState.mock.calls.filter(([state]) => state === 'idle')).toHaveLength(1)
    await act(async () => finishWake())
    expect(screen.queryByRole('heading', { name: '浓缩', level: 1 })).toBeNull()

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    expect(await screen.findByRole('heading', { name: '浓缩', level: 1 })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '轻触唤醒' })).toBeNull()
  })

  it.each([
    { language: 'en', navigation: 'Hold to sleep', pending: 'Requesting machine sleep…', title: 'The machine is asleep', wake: 'Tap to wake', waking: 'Waking the machine…' },
    { language: 'zh-Hant', navigation: '長按休眠', pending: '正在請求咖啡機休眠…', title: '咖啡機已休眠', wake: '輕觸喚醒', waking: '正在喚醒咖啡機…' },
  ])('$language 休眠确认与唤醒使用完整翻译', async ({ language, navigation, pending, title, wake, waking }) => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language, completed: true })
    await renderApp(client)
    await holdSleep(navigation)
    expect(await screen.findByRole('status')).toHaveProperty('textContent', pending)
    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    fireEvent.click(await screen.findByRole('button', { name: wake }))
    expect(screen.getByRole('main', { name: title })).toBeTruthy()
    expect(screen.getByRole('button', { name: waking })).toBeTruthy()
  })

  it('主页请求真实休眠，HTTP 写入后仍等待 sleeping 快照才显示唤醒页', async () => {
    const client = fakeClient()
    let finishSleep!: () => void
    client.setMachineState.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishSleep = resolve
    }))
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await holdSleep()

    expect(client.setMachineState).toHaveBeenCalledWith('sleeping')
    expect(screen.queryByRole('button', { name: '轻触唤醒' })).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('正在请求咖啡机休眠…')
    await act(async () => finishSleep())
    expect(screen.queryByRole('button', { name: '轻触唤醒' })).toBeNull()

    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    expect(await screen.findByRole('button', { name: '轻触唤醒' })).toBeTruthy()
    expect(screen.queryByText('正在请求咖啡机休眠…')).toBeNull()
  })
})

describe('唤醒后蓝牙秤连接提醒', () => {
  const awakeMachine = { name: 'DE1-XYZ', id: 'de1-1', state: 'connected' as const, type: 'machine' as const, available: true }
  const offlineScale = { name: 'Decent Scale', id: 'scale-1', state: 'disconnected' as const, type: 'scale' as const, available: true }

  it('真实 sleeping → idle 唤醒且已记住秤未连接时在主页显示提醒', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    await screen.findByRole('main', { name: '咖啡机已休眠' })
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitDeviceSnapshot({ devices: [awakeMachine, offlineScale], scanning: false, phase: 'ready', pendingAmbiguity: null, error: null }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('已连接 0 / 1')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '全部重连' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '本次忽略' })).toBeTruthy()
  })
})

describe('唤醒后蓝牙秤连接提醒生命周期', () => {
  const awakeMachine = { name: 'DE1-XYZ', id: 'de1-1', state: 'connected' as const, type: 'machine' as const, available: true }
  const offlineScale = { name: 'Decent Scale', id: 'scale-1', state: 'disconnected' as const, type: 'scale' as const, available: true }
  const offlineSnapshot = { devices: [awakeMachine, offlineScale], scanning: false, phase: 'ready' as const, pendingAmbiguity: null, error: null }

  async function wakeToHome(client: ReturnType<typeof fakeClient>) {
    act(() => client.emitSnapshot({ state: 'sleeping', substate: 'sleeping' }))
    await screen.findByRole('main', { name: '咖啡机已休眠' })
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
  }

  it('冷启动与 idle → idle 不出现提醒，也不读取提醒设置', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle' }))
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(client.getStore).not.toHaveBeenCalledWith('easy-mode', 'scaleReminder')
  })

  it('本次忽略后导航离开再回来仍保持关闭', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    await wakeToHome(client)
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    await screen.findByRole('alertdialog')

    fireEvent.click(screen.getByRole('button', { name: '本次忽略' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '整理饮品' }))
    await screen.findByRole('button', { name: '返回主页' })
    fireEvent.click(screen.getByRole('button', { name: '返回主页' }))
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('忽略后第二次真实唤醒重新出现提醒', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    await wakeToHome(client)
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: '本次忽略' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()

    await wakeToHome(client)
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
  })

  it('系统设置关闭提醒后真实唤醒不出现提醒', async () => {
    const client = fakeClient()
    client.setScaleReminder({ schemaVersion: 1, enabled: false })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    await wakeToHome(client)
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    await waitFor(() => expect(client.getStore).toHaveBeenCalledWith('easy-mode', 'scaleReminder'))
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('萃取接管时提醒卸载，返回主页后仍未连接则恢复提醒', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    await wakeToHome(client)
    act(() => client.emitDeviceSnapshot(offlineSnapshot))
    await screen.findByRole('alertdialog')

    act(() => client.emitSnapshot({ state: 'espresso', substate: 'pouring', timestamp: '2026-11-25T08:00:02.000Z' }))
    expect(document.querySelector('.extraction-shell')).not.toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()

    act(() => client.emitSnapshot({ state: 'idle', substate: 'idle', timestamp: '2026-11-25T08:00:30.000Z' }))
    fireEvent.click(await screen.findByRole('button', { name: '返回主页' }))
    await screen.findByRole('heading', { name: '浓缩', level: 1 })
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
  })
})

describe('唤醒秤提醒系统设置开关', () => {
  it('设备连接面板提供唤醒提醒开关，默认开启，写入后重新读取确认', async () => {
    const client = fakeClient()
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })

    const toggle = await within(panel).findByRole('checkbox', { name: '唤醒时提醒连接蓝牙秤' })
    expect(toggle).toHaveProperty('checked', true)

    fireEvent.click(toggle)
    await waitFor(() => expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'scaleReminder', { schemaVersion: 1, enabled: false }))
    await waitFor(() => expect((within(panel).getByRole('checkbox', { name: '唤醒时提醒连接蓝牙秤' }) as HTMLInputElement).checked).toBe(false))
  })

  it('提醒设置写入失败时保留原值并显示警示', async () => {
    const client = fakeClient()
    client.setStore.mockImplementation((_namespace: string, key: string) => {
      if (key === 'scaleReminder') return Promise.reject(new Error('HTTP 500'))
      return Promise.resolve()
    })
    client.setOnboarding({ schemaVersion: 1, language: 'zh', completed: true })
    await renderApp(client)
    fireEvent.click(await screen.findByRole('button', { name: '系统设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '设备连接' }))
    const panel = await screen.findByRole('tabpanel', { name: '设备连接' })

    const toggle = await within(panel).findByRole('checkbox', { name: '唤醒时提醒连接蓝牙秤' })
    fireEvent.click(toggle)
    expect((await within(panel).findByRole('alert')).textContent).toContain('保存失败')
    expect((within(panel).getByRole('checkbox', { name: '唤醒时提醒连接蓝牙秤' }) as HTMLInputElement).checked).toBe(true)
  })
})
