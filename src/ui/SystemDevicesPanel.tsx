import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DeviceOperationError } from '../decaid/client'
import type { DeviceConnectResult, DeviceInfo, DeviceManagementSnapshot, DeviceManagementStatus } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { ToggleField } from './ToggleField'
import {
  DEFAULT_SCALE_REMINDER_SETTINGS,
  SCALE_REMINDER_STORE_KEY,
  SCALE_REMINDER_STORE_NAMESPACE,
  parseScaleReminderSettings,
} from './scaleReminder'

export interface DeviceSettingsClient {
  getDevices(): Promise<DeviceInfo[]>
  scanDevices(): Promise<DeviceInfo[]>
  connectDevice(deviceId: string): Promise<DeviceConnectResult>
  disconnectDevice(deviceId: string): Promise<void>
  forgetDevice(deviceId: string): Promise<void>
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  subscribeDeviceManagementSnapshots(
    listener: (snapshot: DeviceManagementSnapshot) => void,
    onStatus?: (status: DeviceManagementStatus) => void,
  ): () => void
}

const log = createLogger('info')

export function SystemDevicesPanel({ client }: { client: DeviceSettingsClient }) {
  const { t } = useTranslation()
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [scanPending, setScanPending] = useState(false)
  const [hostScanning, setHostScanning] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pendingOperation, setPendingOperation] = useState<{ id: string; action: 'connect' | 'disconnect' | 'forget' } | null>(null)
  const [hostError, setHostError] = useState<DeviceManagementSnapshot['error']>(null)
  const [pendingAmbiguity, setPendingAmbiguity] = useState<DeviceManagementSnapshot['pendingAmbiguity']>(null)
  const [connection, setConnection] = useState<DeviceManagementStatus>({ phase: 'connected', attempt: 0 })
  const [reminderEnabled, setReminderEnabled] = useState<boolean | null>(null)
  const [reminderPending, setReminderPending] = useState(false)
  const [reminderError, setReminderError] = useState(false)
  const busyRef = useRef(false)
  const reminderBusyRef = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const raw = await client.getStore<unknown>(SCALE_REMINDER_STORE_NAMESPACE, SCALE_REMINDER_STORE_KEY)
        const parsed = raw === null ? DEFAULT_SCALE_REMINDER_SETTINGS : parseScaleReminderSettings(raw)
        if (parsed === null) {
          log.warn('invalid scale reminder settings; falling back to default', { payload: JSON.stringify(raw) })
        }
        if (alive) setReminderEnabled((parsed ?? DEFAULT_SCALE_REMINDER_SETTINGS).enabled)
      } catch (error) {
        log.error('load scale reminder settings failed; falling back to default', { error: String(error) })
        if (alive) setReminderEnabled(DEFAULT_SCALE_REMINDER_SETTINGS.enabled)
      }
    }
    void load()
    return () => { alive = false }
  }, [client])

  const updateReminder = (enabled: boolean) => {
    if (reminderBusyRef.current) return
    reminderBusyRef.current = true
    setReminderPending(true)
    setReminderError(false)
    void client.setStore(SCALE_REMINDER_STORE_NAMESPACE, SCALE_REMINDER_STORE_KEY, { schemaVersion: 1, enabled })
      .then(() => client.getStore<unknown>(SCALE_REMINDER_STORE_NAMESPACE, SCALE_REMINDER_STORE_KEY))
      .then((raw) => {
        if (!mounted.current) return
        const parsed = raw === null ? null : parseScaleReminderSettings(raw)
        if (parsed === null) {
          log.error('scale reminder setting readback invalid', { payload: JSON.stringify(raw) })
          setReminderError(true)
          return
        }
        setReminderEnabled(parsed.enabled)
        log.info('scale reminder setting refreshed', { enabled: parsed.enabled })
      })
      .catch((error: unknown) => {
        log.error('scale reminder setting update unconfirmed', { enabled, error: String(error) })
        if (mounted.current) setReminderError(true)
      })
      .finally(() => {
        reminderBusyRef.current = false
        if (mounted.current) setReminderPending(false)
      })
  }

  useEffect(() => {
    let alive = true
    let snapshotReceived = false
    setLoadState('loading')
    const unsubscribe = client.subscribeDeviceManagementSnapshots((snapshot) => {
      if (!alive) return
      snapshotReceived = true
      setDevices(snapshot.devices)
      setHostScanning(snapshot.scanning)
      setHostError(snapshot.error)
      setPendingAmbiguity(snapshot.pendingAmbiguity)
      setLoadState('ready')
      log.info('device management snapshot applied', { count: snapshot.devices.length, scanning: snapshot.scanning, phase: snapshot.phase })
    }, (status) => { if (alive) setConnection(status) })
    void client.getDevices().then((inventory) => {
      if (!alive || snapshotReceived) return
      setDevices(inventory)
      setLoadState('ready')
    }).catch((error: unknown) => {
      log.error('load devices failed', { error: String(error) })
      if (alive && !snapshotReceived) setLoadState('error')
    })
    return () => {
      alive = false
      unsubscribe()
    }
  }, [client, loadNonce])

  const scan = () => {
    if (busyRef.current) return
    busyRef.current = true
    setScanPending(true)
    setActionError(null)
    void client.scanDevices().then((inventory) => {
      if (!mounted.current) return
      setDevices(inventory)
      setLoadState('ready')
    }).catch((error: unknown) => {
      log.error('scan devices failed', { error: String(error) })
      if (mounted.current) setActionError(t('system.scanFailed'))
    }).finally(() => {
      busyRef.current = false
      if (mounted.current) setScanPending(false)
    })
  }

  const scanning = scanPending || hostScanning

  const operate = (device: DeviceInfo, action: 'connect' | 'disconnect' | 'forget') => {
    if (busyRef.current) return
    busyRef.current = true
    setPendingOperation({ id: device.id, action })
    setActionError(null)
    void (async () => {
      if (action === 'connect') await client.connectDevice(device.id)
      else if (action === 'disconnect') await client.disconnectDevice(device.id)
      else await client.forgetDevice(device.id)
      return client.getDevices()
    })().then((inventory) => {
      if (!mounted.current) return
      setDevices(inventory)
      setLoadState('ready')
      log.info('device operation refreshed', { deviceId: device.id, action, count: inventory.length })
    }).catch((error: unknown) => {
      log.error('device operation unconfirmed', {
        deviceId: device.id,
        action,
        deviceState: device.state,
        status: error instanceof DeviceOperationError ? error.status : null,
        outcome: error instanceof DeviceOperationError ? error.outcome ?? null : null,
        error: String(error),
      })
      if (mounted.current) setActionError(t(action === 'connect'
        && error instanceof DeviceOperationError && error.outcome === 'conflict'
        ? 'system.deviceConnectConflict' : 'system.deviceOperationUnconfirmed'))
    }).finally(() => {
      busyRef.current = false
      if (mounted.current) setPendingOperation(null)
    })
  }

  return <>
    <div className="system-panel-heading">
      <div><h2>{t('system.devices')}</h2><p>{t('system.devicesHint')}</p></div>
      <button type="button" className="system-secondary-action" disabled={scanning || pendingOperation !== null} onClick={scan}>{scanning ? t('system.scanning') : t('system.scanDevices')}</button>
    </div>
    {connection.phase === 'reconnecting' && <p role="status">{t('system.devicesReconnecting', { attempt: connection.attempt })}</p>}
    {reminderEnabled !== null && <div className="system-scale-reminder">
      <ToggleField label={t('system.scaleReminderEnabled')} checked={reminderEnabled} disabled={reminderPending} onChange={updateReminder} />
      <p className="system-scale-reminder-hint">{t('system.scaleReminderHint')}</p>
      {reminderError && <p role="alert">{t('system.scaleReminderSaveFailed')}</p>}
    </div>}
    {hostError && <p role="alert">{t(hostError.kind === 'bluetoothPermissionDenied'
      ? 'system.bluetoothPermissionDenied'
      : hostError.kind === 'adapterOff' ? 'system.bluetoothAdapterOff' : 'system.deviceHostError', { message: hostError.message })}</p>}
    {pendingAmbiguity && <p role="status" aria-label={t('system.deviceConnectionNotice')}>{t(pendingAmbiguity === 'machinePicker' ? 'system.machinePickerRequired' : 'system.scalePickerRequired')}</p>}
    {actionError && <div role="alert"><p>{actionError}</p><button type="button" onClick={() => {
      setActionError(null)
      setLoadNonce((value) => value + 1)
    }}>{t('system.retry')}</button></div>}
    {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
    {loadState === 'error' && <div role="alert"><p>{t('system.devicesLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
    {loadState === 'ready' && <>
      {devices.length === 0 && !scanning && <p>{t('system.noDevices')}</p>}
      <ul className="system-device-list" aria-label={t('system.deviceList')}>
        {devices.map((device) => <li key={device.id} className="system-device-card">
          <div className="system-device-copy">
            <span>{t(`system.deviceType.${device.type}`)}</span>
            <strong>{device.name}</strong>
            <small>{t(device.state === 'connected'
              ? 'system.deviceConnected'
              : device.state === 'discovered'
                ? 'system.deviceDiscovered'
                : device.state === 'connecting'
                  ? 'system.deviceConnecting'
                  : device.state === 'disconnecting'
                    ? 'system.deviceDisconnecting'
                    : device.available ? 'system.deviceRemembered' : 'system.deviceUnavailable')}</small>
          </div>
          <div className="system-device-actions">
            {(device.state === 'discovered' || (device.state === 'disconnected' && device.available)) && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null} onClick={() => operate(device, 'connect')}>
              {t('system.connectNamed', { name: device.name })}
            </button>}
            {device.state === 'connected' && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null} onClick={() => operate(device, 'disconnect')}>
              {t('system.disconnectNamed', { name: device.name })}
            </button>}
            {(device.state === 'disconnected' || !device.available) && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null} onClick={() => operate(device, 'forget')}>
              {t('system.forgetNamed', { name: device.name })}
            </button>}
          </div>
        </li>)}
      </ul>
    </>}
  </>
}
