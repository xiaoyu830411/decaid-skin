import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { DeviceOperationError } from '../decaid/client'
import type { DeviceConnectResult, DeviceInfo, DeviceManagementSnapshot, DeviceManagementStatus, MachineSnapshotStatus, MachineStateSnapshot, MachineWaterLevels, MachineWaterLevelsConnectionStatus, ProfileRecord, WorkflowPatch, WorkflowUtilities } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { DEFAULT_DRINK_STORE, parseDrinkStore, resolveDrinkContent, type Drink } from '../drinks/model'
import { WorkflowSyncController, type SyncState } from './workflowSync'
import { ProfileSparkline } from './ProfileSparkline'
import { profileDuration } from './profileChart'
import { displayProfileTitle } from './profileDisplay'
import { GroupHeadHint } from './GroupHeadHint'
import { drinkThemeStyle } from './drinkTheme'
import { DrinkArtwork } from './DrinkArtwork'
import { AlertCircleIcon, CheckCircleIcon, GearIcon } from './icons'
import { StatusBar } from './StatusBar'
import { HoldToSleepButton } from './HoldToSleepButton'
import { MetricTile } from './MetricTile'
import { PROFILE_FIELD_LIMITS } from '../decaid/profile'
import { TemporaryParameterControls, type TemporaryParameterField } from './TemporaryParameterControls'
import { ScaleReminderDialog } from './ScaleReminderDialog'
import { MissingProfileDialog } from './MissingProfileDialog'
import {
  DEFAULT_SCALE_REMINDER_SETTINGS,
  SCALE_REMINDER_STORE_KEY,
  SCALE_REMINDER_STORE_NAMESPACE,
  parseScaleReminderSettings,
  resolveScaleReminderView,
  unresolvedScales,
  type ScaleReminderSettings,
} from './scaleReminder'

export interface HomeClient {
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  getProfiles(): Promise<ProfileRecord[]>
  getWorkflowUtilities(): Promise<WorkflowUtilities>
  putWorkflow(patch: WorkflowPatch): Promise<void>
  getDevices(): Promise<DeviceInfo[]>
  connectDevice(deviceId: string, connectionRole?: DeviceInfo['connectionRole']): Promise<DeviceConnectResult>
  scanAndConnectDevice(deviceId: string): Promise<DeviceConnectResult>
  subscribeDeviceManagementSnapshots(
    listener: (snapshot: DeviceManagementSnapshot) => void,
    onStatus?: (status: DeviceManagementStatus) => void,
  ): () => void
  subscribeMachineWaterLevels(
    listener: (levels: MachineWaterLevels) => void,
    onStatus?: (status: MachineWaterLevelsConnectionStatus) => void,
  ): () => void
}

export type HomeNavigationPage =
  | 'organize'
  | 'free'
  | 'history'
  | 'machineSettings'
  | 'systemSettings'
  | 'sleep'

interface HomeProps {
  client: HomeClient
  onNavigate: (page: HomeNavigationPage) => void
  onEditDrink?: (drink: Drink, options?: { initialStep?: 1 | 3 }) => void
  onActiveDrinkChange?: (drink: Drink) => void
  focusDrinkId?: string | null
  onFocusDrinkHandled?: () => void
  machineSnapshot?: MachineStateSnapshot | null
  machineConnection?: MachineSnapshotStatus
  wakeNonce?: number
  scaleReminderIgnored?: boolean
  onScaleReminderIgnore?: () => void
  extractionVisible?: boolean
}

interface HomeTemporaryExtraction {
  drinkId: string
  doseWeight: number
  yieldWeight: number
  temperature: number
  temperatureOverridden: boolean
}

const log = createLogger('info')

const DRINK_TAG_CAPACITY_QUERY = '(max-width: 960px)'

type DrinkTagCapacity = 2 | 3

function currentDrinkTagCapacity(): DrinkTagCapacity {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(DRINK_TAG_CAPACITY_QUERY).matches ? 2 : 3
}

function useDrinkTagCapacity(): DrinkTagCapacity {
  const [capacity, setCapacity] = useState<DrinkTagCapacity>(currentDrinkTagCapacity)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(DRINK_TAG_CAPACITY_QUERY)
    const update = () => setCapacity(query.matches ? 2 : 3)
    update()
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update)
      return () => query.removeEventListener('change', update)
    }
    query.addListener(update)
    return () => query.removeListener(update)
  }, [])
  return capacity
}

function truncateDrinkTag(tag: string): string {
  const characters = Array.from(tag)
  return characters.length > 3 ? `${characters.slice(0, 3).join('')}...` : tag
}

interface DrinkTagView {
  key: string
  label: string
  title?: string
}

function visibleDrinkTags(tags: readonly string[], capacity: DrinkTagCapacity): DrinkTagView[] {
  const visibleCount = tags.length > capacity ? capacity - 1 : tags.length
  const visible: DrinkTagView[] = tags.slice(0, visibleCount).map((tag, index) => ({
    key: `${index}:${tag}`,
    label: truncateDrinkTag(tag),
    title: tag,
  }))
  if (tags.length > capacity) {
    visible.push({ key: 'overflow', label: `+${tags.length - visibleCount}`, title: undefined })
  }
  return visible
}

export function Home({ client, onNavigate, onEditDrink, onActiveDrinkChange, focusDrinkId, onFocusDrinkHandled, machineSnapshot, machineConnection, wakeNonce = 0, scaleReminderIgnored = false, onScaleReminderIgnore, extractionVisible = false }: HomeProps) {
  const { t, i18n } = useTranslation()
  const drinkTagCapacity = useDrinkTagCapacity()
  const [deviceSnapshot, setDeviceSnapshot] = useState<DeviceManagementSnapshot | null>(null)
  const [connectingDeviceId, setConnectingDeviceId] = useState<string | null>(null)
  const [deviceActionError, setDeviceActionError] = useState<string | null>(null)
  const [utilities, setUtilities] = useState<WorkflowUtilities | null>(null)
  const [waterLevels, setWaterLevels] = useState<MachineWaterLevels | null>(null)
  const [drinks, setDrinks] = useState<Drink[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const [drinkLoadNonce, setDrinkLoadNonce] = useState(0)
  const [profiles, setProfiles] = useState<ProfileRecord[]>([])
  const [profilesLoaded, setProfilesLoaded] = useState(false)
  const [profilesError, setProfilesError] = useState(false)
  const [profileLoadNonce, setProfileLoadNonce] = useState(0)
  const [missingProfileDismissed, setMissingProfileDismissed] = useState(false)
  const [syncState, setSyncState] = useState<SyncState>('syncing')
  const [syncNonce, setSyncNonce] = useState(0)
  const [activeParameter, setActiveParameter] = useState<TemporaryParameterField | null>(null)
  const [temporaryDraft, setTemporaryDraft] = useState<HomeTemporaryExtraction | null>(null)
  const [reminderSettings, setReminderSettings] = useState<ScaleReminderSettings | null>(null)
  const [reminderActivated, setReminderActivated] = useState(false)
  const [dismissedReminderWake, setDismissedReminderWake] = useState<number | null>(null)
  const [reminderReconnecting, setReminderReconnecting] = useState(false)
  const [reminderFailures, setReminderFailures] = useState<ReadonlyMap<string, string>>(new Map())
  const parameterTrigger = useRef<TemporaryParameterField>('currentDose')
  const restoreParameterFocus = useRef(true)
  const parameterInteracted = useRef(false)
  const syncController = useRef<WorkflowSyncController | null>(null)
  const coverFlow = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const connectingDevice = useRef<string | null>(null)
  const mounted = useRef(true)
  const deviceRevision = useRef(0)
  const reminderOperation = useRef(0)

  useEffect(() => {
    let alive = true
    const load = async () => {
      setLoadError(false)
      log.debug('load drink store', { attempt: drinkLoadNonce + 1 })
      try {
        const raw = await client.getStore<unknown>('easy-mode', 'drinks')
        let store = parseDrinkStore(raw)
        if (raw === null) {
          await client.setStore('easy-mode', 'drinks', DEFAULT_DRINK_STORE)
          store = DEFAULT_DRINK_STORE
          log.info('initialized default drink store', { drinkIds: store.coverFlow.map((drink) => drink.id) })
        } else if (!store) {
          throw new Error('invalid easy-mode/drinks store')
        } else {
          log.info('loaded drink store', { drinkIds: store.coverFlow.map((drink) => drink.id) })
        }
        if (alive) setDrinks(store.coverFlow)
      } catch (error) {
        log.error('load drink store failed', { error: String(error), attempt: drinkLoadNonce + 1 })
        if (alive) setLoadError(true)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [client, drinkLoadNonce])

  useEffect(() => {
    let alive = true
    client.getWorkflowUtilities().then((value) => {
      if (alive) setUtilities(value)
    }).catch((error: unknown) => {
      log.error('load home workflow utilities failed', { error: String(error) })
      if (alive) setUtilities(null)
    })
    return () => { alive = false }
  }, [client])

  useEffect(() => {
    return client.subscribeMachineWaterLevels((levels) => {
      log.debug('home water level snapshot received', { ...levels })
      setWaterLevels(levels)
    }, (status) => {
      if (status.connected) {
        log.info('home water level stream connected')
      } else {
        log.warn('home water level stream disconnected; clear last value')
        setWaterLevels(null)
      }
    })
  }, [client])

  useEffect(() => {
    let alive = true
    setProfilesLoaded(false)
    setProfilesError(false)
    client.getProfiles()
      .then((records) => {
        if (alive) {
          setProfiles(records)
          setProfilesLoaded(true)
        }
      })
      .catch((error: unknown) => {
        log.error('load profiles failed', { error: String(error) })
        if (alive) {
          setProfilesError(true)
          setProfilesLoaded(true)
        }
      })
    return () => {
      alive = false
    }
  }, [client, profileLoadNonce, currentIndex])

  const currentDrink = drinks[currentIndex]
  const currentProfile = currentDrink ? resolveProfile(profiles, currentDrink.profileId) : undefined
  const missingProfile = Boolean(currentDrink && profilesLoaded && !profilesError && !currentProfile)
  const currentName = currentDrink ? resolveDrinkContent(currentDrink, i18n.language).name : ''
  const currentDraft = currentDrink && temporaryDraft?.drinkId === currentDrink.id ? temporaryDraft : null

  useEffect(() => {
    restoreParameterFocus.current = false
    setActiveParameter(null)
    setTemporaryDraft(null)
    setMissingProfileDismissed(false)
  }, [currentDrink?.id])

  useEffect(() => {
    if (currentDrink) onActiveDrinkChange?.(currentDrink)
  }, [currentDrink, onActiveDrinkChange])

  useEffect(() => {
    if (!parameterInteracted.current || activeParameter || !restoreParameterFocus.current) return
    document.getElementById(`home-temporary-tab-${parameterTrigger.current}`)?.focus({ preventScroll: true })
  }, [activeParameter])

  useEffect(() => {
    const controller = new WorkflowSyncController({
      putWorkflow: (patch) => client.putWorkflow(patch),
      onState: setSyncState,
      logger: log,
    })
    syncController.current = controller
    return () => {
      controller.dispose()
      syncController.current = null
    }
  }, [client])

  useEffect(() => {
    if (!focusDrinkId || drinks.length === 0) return
    const target = drinks.findIndex((drink) => drink.id === focusDrinkId)
    if (target < 0) {
      log.warn('focused drink not found', { drinkId: focusDrinkId })
      onFocusDrinkHandled?.()
      return
    }
    setCurrentIndex(target)
    const scroller = coverFlow.current
    if (scroller && scroller.clientWidth > 0 && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ left: target * scroller.clientWidth, behavior: 'auto' })
    }
    onFocusDrinkHandled?.()
  }, [drinks, focusDrinkId, onFocusDrinkHandled])

  useEffect(() => {
    return client.subscribeDeviceManagementSnapshots((nextSnapshot) => {
      deviceRevision.current += 1
      setDeviceSnapshot(nextSnapshot)
      const connectedMachines = nextSnapshot.devices.filter((device) => device.type === 'machine' && device.state === 'connected' && device.available)
      if (connectedMachines.length > 1) {
        log.warn('home machine connection is ambiguous', { count: connectedMachines.length, deviceIds: connectedMachines.map((device) => device.id) })
      }
      if (nextSnapshot.error?.kind === 'profileUploadFailed') {
        log.error('machine profile upload failed', {
          phase: nextSnapshot.phase,
          message: nextSnapshot.error.message,
        })
        syncController.current?.fail()
      } else if (nextSnapshot.error === null) {
        log.info('device connection error cleared', { phase: nextSnapshot.phase })
      }
    }, (connection) => {
      if (connection.phase === 'reconnecting') {
        deviceRevision.current += 1
        log.warn('home device snapshot stream reconnecting', { attempt: connection.attempt })
        setDeviceSnapshot(null)
      } else {
        log.info('home device snapshot stream connected', { attempt: connection.attempt })
      }
    })
  }, [client])

  useEffect(() => {
    if (wakeNonce <= 0) return
    reminderOperation.current += 1
    setReminderActivated(false)
    setReminderReconnecting(false)
    setReminderFailures(new Map())
    let alive = true
    const load = async () => {
      try {
        const raw = await client.getStore<unknown>(SCALE_REMINDER_STORE_NAMESPACE, SCALE_REMINDER_STORE_KEY)
        const parsed = raw === null ? DEFAULT_SCALE_REMINDER_SETTINGS : parseScaleReminderSettings(raw)
        if (parsed === null) {
          log.warn('invalid scale reminder settings; falling back to default', { wakeNonce, payload: JSON.stringify(raw) })
        }
        if (alive) setReminderSettings(parsed ?? DEFAULT_SCALE_REMINDER_SETTINGS)
      } catch (error) {
        log.error('load scale reminder settings failed; falling back to default', { wakeNonce, error: String(error) })
        if (alive) setReminderSettings(DEFAULT_SCALE_REMINDER_SETTINGS)
      }
    }
    void load()
    return () => { alive = false }
  }, [client, wakeNonce])

  const reminderWakeActive = wakeNonce > 0
    && reminderSettings?.enabled === true
    && dismissedReminderWake !== wakeNonce
    && !scaleReminderIgnored
  const reminderView = resolveScaleReminderView({
    wakeActive: reminderWakeActive,
    activated: reminderActivated,
    devicesKnown: deviceSnapshot !== null,
    reconnecting: reminderReconnecting,
    failures: reminderFailures,
    devices: deviceSnapshot?.devices ?? [],
  })
  const reminderStatus = reminderView.visible ? reminderView.status : null

  useEffect(() => {
    if (!reminderView.visible || reminderView.status === 'success' || reminderActivated) return
    log.info('wake scale reminder activated', {
      wakeNonce,
      status: reminderView.status,
      unresolved: reminderView.unresolved.map((device) => device.id),
    })
    setReminderActivated(true)
  }, [reminderView, reminderActivated, wakeNonce])

  useEffect(() => {
    if (reminderStatus !== 'success') return
    log.info('wake scale reminder completed; auto close scheduled', { wakeNonce })
    const timer = setTimeout(() => {
      log.info('wake scale reminder auto closed after success', { wakeNonce })
      setDismissedReminderWake(wakeNonce)
    }, 1500)
    return () => clearTimeout(timer)
  }, [reminderStatus, wakeNonce])

  const ignoreScaleReminder = () => {
    reminderOperation.current += 1
    setReminderReconnecting(false)
    setDismissedReminderWake(wakeNonce)
    log.info('wake scale reminder ignored for this wake', { wakeNonce })
    onScaleReminderIgnore?.()
  }

  const reconnectAllScales = async () => {
    if (reminderReconnecting) return
    const operation = reminderOperation.current
    const targets = unresolvedScales(deviceSnapshot?.devices ?? [])
    if (targets.length === 0) return
    setReminderReconnecting(true)
    setReminderFailures(new Map())
    log.info('wake scale reminder batch reconnect started', { wakeNonce, deviceIds: targets.map((device) => device.id) })
    const failures = new Map<string, string>()
    for (const target of targets) {
      if (!mounted.current || reminderOperation.current !== operation) {
        log.info('wake scale reminder batch reconnect aborted', { wakeNonce, deviceId: target.id })
        break
      }
      try {
        await requestDeviceConnection(target.id)
        log.info('wake scale reminder device reconnected', { wakeNonce, deviceId: target.id })
      } catch (error) {
        const outcome = error instanceof DeviceOperationError ? error.outcome ?? 'error' : 'error'
        failures.set(target.id, outcome)
        log.error('wake scale reminder device reconnect failed', {
          wakeNonce,
          deviceId: target.id,
          status: error instanceof DeviceOperationError ? error.status : null,
          outcome,
          error: String(error),
        })
      }
    }
    if (!mounted.current || reminderOperation.current !== operation) return
    setReminderFailures(failures)
    setReminderReconnecting(false)
    log.info('wake scale reminder batch reconnect finished', { wakeNonce, failed: [...failures.keys()] })
  }

  useEffect(() => {
    const controller = syncController.current
    if (!controller || !currentDrink || !profilesLoaded) return
    if (profilesError || !currentProfile) {
      controller.cancel()
      log.error('sync drink failed: profile unavailable', {
        drinkId: currentDrink.id,
        profileId: currentDrink.profileId,
        profilesError,
      })
      setSyncState('error')
      return
    }
    if (currentProfile.profile.beverage_type !== 'espresso' && currentProfile.profile.beverage_type !== 'pourover') {
      controller.cancel()
      log.error('sync drink failed: utility profile cannot be used as a drink', {
        drinkId: currentDrink.id,
        profileId: currentProfile.id,
        beverageType: currentProfile.profile.beverage_type,
      })
      setSyncState('error')
      return
    }
    const patch: WorkflowPatch = {
      name: currentName,
      profile: currentDraft?.temperatureOverridden ? {
        ...currentProfile.profile,
        steps: currentProfile.profile.steps.map((step) => ({ ...step, temperature: currentDraft.temperature })),
      } : currentProfile.profile,
      context: {
        targetDoseWeight: currentDraft?.doseWeight ?? currentDrink.doseGrams,
        targetYield: currentDraft?.yieldWeight ?? currentDrink.yieldGrams,
        targetWaterVolume: currentProfile.profile.target_volume ?? 0,
        finalBeverageType: currentProfile.profile.beverage_type === 'pourover' ? 'filter' : 'espresso',
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'drink',
            drinkId: currentDrink.id,
            drinkName: currentName,
            profileId: currentProfile.id,
          },
        },
      },
    }
    controller.schedule({ patch, drinkId: currentDrink.id, profileId: currentProfile.id })
  }, [currentDrink, currentName, currentProfile, currentDraft, profilesLoaded, profilesError, syncNonce])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      connectingDevice.current = null
    }
  }, [])

  useEffect(() => () => {
    if (scrollTimer.current !== null) clearTimeout(scrollTimer.current)
    if (longPressTimer.current !== null) clearTimeout(longPressTimer.current)
  }, [])

  const selectDrink = (index: number) => {
    const target = Math.max(0, Math.min(drinks.length - 1, index))
    setCurrentIndex(target)
    const scroller = coverFlow.current
    if (scroller && scroller.clientWidth > 0 && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ left: target * scroller.clientWidth, behavior: 'smooth' })
    }
  }

  const handleCoverScroll = () => {
    const scroller = coverFlow.current
    if (!scroller || scroller.clientWidth <= 0) return
    if (scrollTimer.current !== null) clearTimeout(scrollTimer.current)
    scrollTimer.current = setTimeout(() => {
      const width = scroller.clientWidth
      const target = Math.max(0, Math.min(drinks.length - 1, Math.round(scroller.scrollLeft / width)))
      setCurrentIndex(target)
    }, 160)
  }

  const cancelLongPress = () => {
    if (longPressTimer.current !== null) clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }

  const beginLongPress = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.isPrimary === false) return
    if (event.target instanceof Element && event.target.closest('button')) return
    cancelLongPress()
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null
      log.info('open organize from cover long press', { drinkId: currentDrink?.id })
      onNavigate('organize')
    }, 650)
  }

  const requestDeviceConnection = async (deviceId: string) => {
    const device = deviceSnapshot?.devices.find((candidate) => candidate.id === deviceId)
    let strategy = device?.available === false ? 'scanAndConnect' : 'connect'
    let result: DeviceConnectResult
    if (strategy === 'scanAndConnect') {
      result = await client.scanAndConnectDevice(deviceId)
    } else {
      try {
        result = await client.connectDevice(deviceId)
      } catch (error) {
        if (!(error instanceof DeviceOperationError) || error.status !== 404) throw error
        strategy = 'scanAndConnectAfter404'
        log.warn('home direct device connect missed live inventory; retrying with scan', { deviceId, status: error.status, error: String(error) })
        result = await client.scanAndConnectDevice(deviceId)
      }
    }
    log.info('home device connect request completed', { deviceId, strategy, outcome: result.outcome, state: result.state })
    if (!mounted.current) return
    const revision = deviceRevision.current
    const devices = await client.getDevices()
    if (!mounted.current || revision !== deviceRevision.current) {
      log.info('ignore stale home device connect readback', { deviceId, revision, currentRevision: deviceRevision.current })
      return
    }
    setDeviceSnapshot((current) => current ? { ...current, devices } : current)
    log.info('home device connect readback succeeded', { deviceId, deviceCount: devices.length })
  }

  const connectDevice = async (deviceId: string) => {
    if (connectingDevice.current !== null) return
    connectingDevice.current = deviceId
    setConnectingDeviceId(deviceId)
    setDeviceActionError(null)
    log.info('home device connect requested', { deviceId })
    try {
      await requestDeviceConnection(deviceId)
    } catch (error) {
      log.error('home device connect failed', {
        deviceId,
        status: error instanceof DeviceOperationError ? error.status : null,
        outcome: error instanceof DeviceOperationError ? error.outcome ?? null : null,
        error: String(error),
      })
      if (mounted.current) {
        setDeviceActionError(t(error instanceof DeviceOperationError && error.outcome === 'conflict'
          ? 'system.deviceConnectConflict'
          : 'system.deviceOperationUnconfirmed'))
      }
    } finally {
      if (connectingDevice.current === deviceId) connectingDevice.current = null
      if (mounted.current) setConnectingDeviceId(null)
    }
  }

  const retrySync = () => {
    setSyncNonce((nonce) => nonce + 1)
    if (profilesError || !currentProfile) setProfileLoadNonce((nonce) => nonce + 1)
  }

  const openParameter = (field: TemporaryParameterField) => {
    parameterInteracted.current = true
    parameterTrigger.current = field
    restoreParameterFocus.current = true
    setActiveParameter(field)
  }
  const closeParameter = (restoreFocus: boolean) => {
    restoreParameterFocus.current = restoreFocus
    setActiveParameter(null)
  }

  const steamTemperature = utilities?.steamSettings.targetTemperature ?? null
  const currentTemperature = machineConnection?.phase === 'connected' && typeof machineSnapshot?.mixTemperature === 'number'
    ? machineSnapshot.mixTemperature
    : null
  const targetTemperature = currentDraft?.temperature ?? currentDrink?.temperatureC ?? null
  const temperatureAdjustment = currentTemperature !== null && targetTemperature !== null && Math.abs(targetTemperature - currentTemperature) > 2
    ? targetTemperature > currentTemperature ? 'heating' : 'cooling'
    : null
  const lowWater = waterLevels !== null && waterLevels.currentLevel <= waterLevels.refillLevel
  const connectedMachineCount = deviceSnapshot?.devices.filter((device) => device.type === 'machine' && device.state === 'connected' && device.available).length ?? 0
  const visibleDevices = deviceSnapshot?.devices.filter((device) => device.type !== 'machine' || connectedMachineCount <= 1) ?? []
  const primaryScaleConnected = deviceSnapshot?.devices.some((device) => device.type === 'scale' && device.state === 'connected' && device.available && device.connectionRole === 'primary') ?? false
  const scaleDisconnected = deviceSnapshot !== null && !primaryScaleConnected
  const activeParameterData = currentDrink && activeParameter ? (
    activeParameter === 'currentDose'
      ? { field: activeParameter, label: t('home.dose'), value: currentDraft?.doseWeight ?? currentDrink.doseGrams, unit: 'g', ...PROFILE_FIELD_LIMITS.doseWeight, max: Math.min(PROFILE_FIELD_LIMITS.doseWeight.max, currentDrink.doseGrams * 2) }
      : activeParameter === 'currentYield'
        ? { field: activeParameter, label: t('home.yield'), value: currentDraft?.yieldWeight ?? currentDrink.yieldGrams, unit: 'g', ...PROFILE_FIELD_LIMITS.yieldWeight, max: Math.min(PROFILE_FIELD_LIMITS.yieldWeight.max, currentDrink.yieldGrams * 2) }
        : { field: activeParameter, label: t('home.temperature'), value: currentDraft?.temperature ?? currentDrink.temperatureC, unit: '°C', ...PROFILE_FIELD_LIMITS.temperature }
  ) : null
  const updateParameter = (value: number) => {
    if (!currentDrink || !activeParameterData || !Number.isFinite(value)) {
      log.warn('ignore invalid home temporary parameter', { drinkId: currentDrink?.id ?? null, field: activeParameter, value })
      return
    }
    const next = Math.min(activeParameterData.max, Math.max(activeParameterData.min, value))
    const field = activeParameterData.field
    setTemporaryDraft((current) => {
      const draft: HomeTemporaryExtraction = current?.drinkId === currentDrink.id ? current : {
        drinkId: currentDrink.id,
        doseWeight: currentDrink.doseGrams,
        yieldWeight: currentDrink.yieldGrams,
        temperature: currentDrink.temperatureC,
        temperatureOverridden: false,
      }
      if (field === 'currentDose') return { ...draft, doseWeight: next }
      if (field === 'currentYield') return { ...draft, yieldWeight: next }
      return { ...draft, temperature: next, temperatureOverridden: draft.temperatureOverridden || next !== currentDrink.temperatureC }
    })
    log.debug('home temporary parameter changed', { drinkId: currentDrink.id, field, value: next })
  }

  return (
    <div
      className="home"
      style={drinkThemeStyle(currentDrink)}
    >
      <StatusBar
        actionsLabel={t('nav.machineActions')}
        actions={<div className="machine-summary" role="group" aria-label={t('home.machineSummary')}>
          <span className="machine-utility-setting machine-current-temperature"><span>{t('home.currentTemperature')}</span><strong>{currentTemperature === null ? '--' : `${currentTemperature.toFixed(1)}°C`}</strong></span>
          <span className="machine-utility-setting machine-hot-water"><span>{t('utility.hotWater')}</span><strong>{utilities ? `${utilities.hotWaterData.targetTemperature}°C` : '--'}</strong></span>
          <span className="machine-utility-setting machine-steam"><span>{t('utility.steam')}</span><strong>{steamTemperature === null ? '--' : steamTemperature === 0 ? t('utility.disabled') : `${steamTemperature}°C`}</strong><span>{utilities ? `${Number(utilities.steamSettings.flow.toFixed(1))} ml/s` : '--'}</span></span>
          <span className={`machine-water-level${lowWater ? ' low' : ''}`}><span>{t('home.water')}</span><strong className="machine-water-value">{waterLevels ? `${Number(waterLevels.currentLevel.toFixed(1))} mm` : '--'}</strong>{lowWater && <span className="machine-water-warning" role="status">{t('home.lowWater')}</span>}</span>
        </div>}
      >
        <div className="home-devices">
          {deviceSnapshot !== null && connectedMachineCount > 1 && <span className="connection-label loading home-device-name" role="status"><i aria-hidden="true" />{t('home.status.machineUnconfirmed')}</span>}
          {deviceSnapshot === null ? (
            <span className="connection-label loading home-device-name" role="status"><i aria-hidden="true" />{t('home.status.machineUnknown')}</span>
          ) : visibleDevices.map((device) => {
            const connected = device.state === 'connected' && device.available
            const hostConnecting = device.state === 'connecting'
            const connecting = connectingDeviceId === device.id || hostConnecting
            const label = t(connected ? 'home.status.connected' : connecting ? 'home.status.connecting' : device.type === 'scale' ? 'home.status.reconnect' : 'home.status.disconnected', { name: device.name })
            return connected || (hostConnecting && connectingDeviceId !== device.id) ? (
              <span key={device.id} className={`connection-label ${connected ? 'ok' : 'loading'} home-device-name`} role="status"><i aria-hidden="true" />{label}</span>
            ) : (
              <button key={device.id} type="button" className={`connection-label ${connecting ? 'loading' : 'offline'} home-device-name home-device-connect`} aria-label={label} disabled={connectingDeviceId !== null} onClick={() => { void connectDevice(device.id) }}><i aria-hidden="true" />{label}</button>
            )
          })}
        </div>
        {deviceActionError && <p className="home-device-error" role="alert">{deviceActionError}</p>}
      </StatusBar>
      {!currentDrink ? (
        <main className="home-placeholder" aria-busy={!loadError}>
          {loadError ? (
            <div role="alert" className="load-error">
              <p>{t('home.loadFailed')}</p>
              <button type="button" className="text-button" onClick={() => setDrinkLoadNonce((nonce) => nonce + 1)}>
                {t('home.retryLoad')}
              </button>
            </div>
          ) : <p>{t('common.loading')}</p>}
        </main>
      ) : (
        <>
          <main className="home-main">
            <section className="home-stage" aria-label={t('home.coverFlow')}>
              <button
                type="button"
                className="carousel-arrow left"
                aria-label={t('home.previousDrink')}
                disabled={currentIndex === 0}
                onClick={() => selectDrink(currentIndex - 1)}
              >
                ‹
              </button>
              <div className="cover-flow" ref={coverFlow} onScroll={handleCoverScroll}>
                <div className="cover-flow-track">
                  {drinks.map((drink, index) => {
                    const content = resolveDrinkContent(drink, i18n.language)
                    const tags = visibleDrinkTags(content.tags, drinkTagCapacity)
                    return (
                    <div className="cover-flow-slide" key={drink.id}>
                      <article
                        className={`drink-card${index === currentIndex ? ' active' : ''}`}
                        aria-label={t('home.drinkCover', { name: content.name })}
                        onPointerDown={beginLongPress}
                        onPointerMove={cancelLongPress}
                        onPointerUp={cancelLongPress}
                        onPointerCancel={cancelLongPress}
                        onPointerLeave={cancelLongPress}
                        onContextMenu={(event) => event.preventDefault()}
                      >
                      <div className="drink-image-wrap">
                        <DrinkArtwork drink={drink} alt={t('home.coverAlt', { name: content.name })} className="drink-image" />
                      </div>
                      <div className="drink-card-copy">
                        <div className="drink-card-top">
                          <span className="drink-number">{String(index + 1).padStart(2, '0')} / {String(drinks.length).padStart(2, '0')}</span>
                          {index === currentIndex && onEditDrink && (
                            <button type="button" className="edit-drink" aria-label={t('home.editDrink', { name: content.name })} onClick={() => onEditDrink(drink)}>
                              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16-.7 4.7L8 20l11-11-4-4L4 16ZM13.5 6.5l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                              <span>{t('home.edit')}</span>
                            </button>
                          )}
                        </div>
                        <div className="drink-title">
                          {index === currentIndex ? <h1>{content.name}</h1> : <h2>{content.name}</h2>}
                          <p>{content.description}</p>
                        </div>
                        {index === currentIndex && (
                          <>
                            <div className={`card-physical-guide ${syncState}`}>
                              <GroupHeadHint />
                              <p>{syncState === 'ready'
                                ? t('home.physicalHint', { name: content.name })
                                : syncState === 'error'
                                  ? t('home.syncErrorHint')
                                  : t('home.syncingHint', { name: content.name })}</p>
                            </div>
                            <div className="drink-card-bottom">
                              <div className={`drink-tags slots-${drinkTagCapacity}`}>{tags.map((tag) => <span key={tag.key} title={tag.title}>{tag.label}</span>)}</div>
                              <span className={`sync-status ${syncState}`} role="status" aria-live="polite">
                                {syncState === 'ready' ? (
                                  <CheckCircleIcon />
                                ) : syncState === 'error' ? (
                                  <AlertCircleIcon />
                                ) : (
                                  <svg className="spin" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                                )}
                                {t(`home.sync.${syncState}`)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </article>
                    </div>
                    )
                  })}
                </div>
              </div>
              <button
                type="button"
                className="carousel-arrow right"
                aria-label={t('home.nextDrink')}
                disabled={currentIndex === drinks.length - 1}
                onClick={() => selectDrink(currentIndex + 1)}
              >
                ›
              </button>
            </section>
            <span className="swipe-hint">{t('home.swipeHint')}</span>
            <section className="drink-info-panel" aria-label={t('home.currentRecipe')}>
              <div className={`recipe-info${syncState === 'error' ? ' sync-error' : ''}`}>
                {activeParameterData ? <TemporaryParameterControls
                  idPrefix="home-temporary"
                  {...activeParameterData}
                  backLabel={t('home.backToRecipe')}
                  decreaseLabel={t('free.decreaseParameter', { field: activeParameterData.label })}
                  increaseLabel={t('free.increaseParameter', { field: activeParameterData.label })}
                  onChange={updateParameter}
                  onClose={closeParameter}
                /> : <div className="recipe-metrics">
                  <MetricTile id="home-temporary-tab-currentDose" ariaLabel={t('home.adjustParameter', { name: t('home.dose') })} onClick={() => openParameter('currentDose')} label={t('home.dose')} value={currentDraft?.doseWeight ?? currentDrink.doseGrams} unit="g" />
                  <MetricTile id="home-temporary-tab-currentYield" ariaLabel={t('home.adjustParameter', { name: t('home.yield') })} onClick={() => openParameter('currentYield')} className={scaleDisconnected ? 'scale-disconnected' : undefined} label={t('home.yield')} value={currentDraft?.yieldWeight ?? currentDrink.yieldGrams} unit="g" />
                  <MetricTile id="home-temporary-tab-currentTemperature" ariaLabel={t('home.adjustParameter', { name: t('home.temperature') })} onClick={() => openParameter('currentTemperature')} className={temperatureAdjustment ? 'temperature-adjusting' : undefined} label={t('home.temperature')} value={targetTemperature} unit="°C" valueStatus={temperatureAdjustment ? <small className="temperature-adjustment" role="status">{t(`home.temperatureAdjustment.${temperatureAdjustment}`)}</small> : undefined} />
                  <MetricTile className={`basket-metric${currentDrink.basket !== 'standard' ? ' nonstandard-basket' : ''}`} label={t('home.basket')} value={currentDrink.basket === 'custom' && currentDrink.basketNote ? currentDrink.basketNote : t(`home.baskets.${currentDrink.basket}`)} />
                  <div className="profile-metric">
                    <span>{t('home.profile')}</span>
                    {currentProfile ? (
                      <div className="profile-preview">
                        <ProfileSparkline profile={currentProfile.profile} color={currentDrink.accentColor} />
                        <div>
                          <strong>{displayProfileTitle(currentProfile, i18n.language)}</strong>
                          <small className="profile-duration">
                            {t('home.curveDuration', {
                              count: currentProfile.profile.steps.length,
                              seconds: profileDuration(currentProfile.profile),
                            })}
                          </small>
                        </div>
                      </div>
                    ) : <strong>--</strong>}
                  </div>
                </div>}
                {syncState === 'error' && (
                  <button type="button" className="retry-sync" onClick={retrySync}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 5.3M20 5v6h-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    {t('home.retrySync')}
                  </button>
                )}
              </div>
            </section>
          </main>
        </>
      )}
      <footer className="home-navigation">
        <nav className="home-primary-actions" aria-label={t('nav.primary')}>
          <button type="button" onClick={() => onNavigate('organize')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10m4 0h2M4 17h2m4 0h10M14 4v6M6 14v6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            <span>{t('nav.organize')}</span>
          </button>
          <button type="button" onClick={() => onNavigate('free')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18C7 18 8 6 12 6s5 12 9 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>{t('nav.free')}</span>
          </button>
          <button type="button" onClick={() => onNavigate('machineSettings')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.7" /><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
            <span>{t('nav.groupHeadSettings')}</span>
          </button>
          <button type="button" onClick={() => onNavigate('systemSettings')}>
            <GearIcon />
            <span>{t('nav.systemSettings')}</span>
          </button>
        </nav>
        <nav className="home-secondary-actions" aria-label={t('nav.secondary')}>
          <button type="button" onClick={() => onNavigate('history')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>{t('nav.history')}</span>
          </button>
          <HoldToSleepButton
            label={t('nav.sleep')}
            hint={t('home.sleepHoldHint')}
            countdownLabel={(count) => t('home.sleepCountdown', { count })}
            onComplete={() => onNavigate('sleep')}
          />
        </nav>
      </footer>
      {reminderView.visible && !extractionVisible && !missingProfile && (
        <ScaleReminderDialog view={reminderView} busy={reminderReconnecting} onReconnectAll={() => { void reconnectAllScales() }} onIgnore={ignoreScaleReminder} />
      )}
      {currentDrink && missingProfile && !missingProfileDismissed && !extractionVisible && <MissingProfileDialog
        onBind={() => onEditDrink?.(currentDrink, { initialStep: 3 })}
        onDismiss={() => setMissingProfileDismissed(true)}
      />}
    </div>
  )
}

function resolveProfile(records: ProfileRecord[], reference: string): ProfileRecord | undefined {
  const filename = `${reference}.json`
  return records.find((record) => record.visibility === 'visible' && (record.id === reference || record.metadata?.filename === filename))
    ?? records.find((record) => record.id === reference || record.metadata?.filename === filename)
}
