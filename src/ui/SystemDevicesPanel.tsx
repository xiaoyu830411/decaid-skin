import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { DeviceOperationError } from '../decaid/client'
import type { DeviceConnectResult, DeviceInfo, DeviceManagementSnapshot, DeviceManagementStatus } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { ToggleField } from './ToggleField'
import { SystemSettingsActionBar } from './SystemSettingsActionBar'
import { useModalFocus } from './useModalFocus'
import {
  DEFAULT_SCALE_REMINDER_SETTINGS,
  SCALE_REMINDER_STORE_KEY,
  SCALE_REMINDER_STORE_NAMESPACE,
  parseScaleReminderSettings,
} from './scaleReminder'

type DeviceConnectionRole = NonNullable<DeviceInfo['connectionRole']>
type DeviceAction = 'connect' | 'disconnect' | 'forget'
type PendingOperation = { id: string; action: DeviceAction | 'replace' | 'restore' }

export interface DeviceSettingsClient {
  getDevices(): Promise<DeviceInfo[]>
  scanDevices(): Promise<DeviceInfo[]>
  connectDevice(deviceId: string, connectionRole?: DeviceConnectionRole): Promise<DeviceConnectResult>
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

function ScaleRoleDialog({ device, shotActive, triggerRef, onCancel, onAuxiliary, onReplace }: {
  device: DeviceInfo
  shotActive: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onAuxiliary: () => void
  onReplace: () => void
}) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel })
  return <div className="library-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onCancel()
  }}>
    <section ref={dialogRef} className="library-dialog confirm-modal" role="dialog" aria-modal="true" aria-labelledby="scale-role-title" aria-describedby="scale-role-description">
      <header className="library-header"><div><h2 id="scale-role-title">{t('system.scaleRoleTitle', { name: device.name })}</h2></div></header>
      <p id="scale-role-description">{t('system.scaleRoleDescription')}</p>
      <footer className="library-footer"><span /><div className="save-actions">
        <button type="button" className="text-button wizard-action" onClick={onCancel}>{t('system.scaleRoleCancel')}</button>
        <button type="button" className="text-button wizard-action" autoFocus onClick={onAuxiliary}>{t('system.scaleRoleAuxiliary')}</button>
        <button type="button" className="text-button wizard-action" disabled={shotActive} onClick={onReplace}>{t('system.scaleRoleReplace')}</button>
      </div></footer>
    </section>
  </div>
}

function ScaleReplacementDialog({ target, currentPrimary, shotActive, triggerRef, onCancel, onConfirm }: {
  target: DeviceInfo
  currentPrimary: DeviceInfo | null
  shotActive: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel })
  return <div className="library-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onCancel()
  }}>
    <section ref={dialogRef} className="library-dialog confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="scale-replace-title" aria-describedby="scale-replace-description">
      <header className="library-header"><div><h2 id="scale-replace-title">{t('system.scaleReplaceTitle', { name: target.name })}</h2></div></header>
      <p id="scale-replace-description">{t(currentPrimary ? 'system.scaleReplaceDescription' : 'system.scaleSetPrimaryDescription', {
        name: target.name,
        current: currentPrimary?.name ?? '',
      })}</p>
      <footer className="library-footer"><span /><div className="save-actions">
        <button type="button" className="text-button wizard-action" autoFocus onClick={onCancel}>{t('system.scaleRoleCancel')}</button>
        <button type="button" className="text-button wizard-action" disabled={shotActive} onClick={onConfirm}>{t(currentPrimary ? 'system.scaleReplaceConfirm' : 'system.scaleSetPrimaryConfirm')}</button>
      </div></footer>
    </section>
  </div>
}

export function SystemDevicesPanel({ client, shotActive }: { client: DeviceSettingsClient; shotActive: boolean }) {
  const { t } = useTranslation()
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [scanPending, setScanPending] = useState(false)
  const [hostScanning, setHostScanning] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pendingOperation, setPendingOperation] = useState<PendingOperation | null>(null)
  const [hostError, setHostError] = useState<DeviceManagementSnapshot['error']>(null)
  const [pendingAmbiguity, setPendingAmbiguity] = useState<DeviceManagementSnapshot['pendingAmbiguity']>(null)
  const [connection, setConnection] = useState<DeviceManagementStatus>({ phase: 'connected', attempt: 0 })
  const [reminderEnabled, setReminderEnabled] = useState<boolean | null>(null)
  const [reminderPending, setReminderPending] = useState(false)
  const [reminderError, setReminderError] = useState(false)
  const [roleTargetId, setRoleTargetId] = useState<string | null>(null)
  const [replacementTargetId, setReplacementTargetId] = useState<string | null>(null)
  const [recoveryTarget, setRecoveryTarget] = useState<DeviceInfo | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const busyRef = useRef(false)
  const reminderBusyRef = useRef(false)
  const mounted = useRef(true)

  const currentPrimary = devices.find((device) => device.type === 'scale'
    && device.state === 'connected' && device.connectionRole === 'primary') ?? null
  const roleTarget = devices.find((device) => device.id === roleTargetId) ?? null
  const replacementTarget = devices.find((device) => device.id === replacementTargetId) ?? null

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
    if (!recoveryTarget) setActionError(null)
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

  const operationErrorMessage = (error: unknown, action: DeviceAction) => {
    if (action === 'connect' && error instanceof DeviceOperationError
      && (error.status === 409 || error.outcome === 'conflict')) {
      return error.hostMessage
        ? t('system.deviceConflictReason', { message: error.hostMessage })
        : t('system.deviceOperationConflict')
    }
    return t('system.deviceOperationUnconfirmed')
  }

  const operate = (device: DeviceInfo, action: DeviceAction, connectionRole?: DeviceConnectionRole) => {
    if (busyRef.current) return
    if (action === 'disconnect' && shotActive && device.type === 'scale' && device.connectionRole === 'primary') return
    busyRef.current = true
    setPendingOperation({ id: device.id, action })
    if (!recoveryTarget) setActionError(null)
    void (async () => {
      if (action === 'connect') {
        if (connectionRole) await client.connectDevice(device.id, connectionRole)
        else await client.connectDevice(device.id)
      } else if (action === 'disconnect') await client.disconnectDevice(device.id)
      else await client.forgetDevice(device.id)
      return client.getDevices()
    })().then((inventory) => {
      if (!mounted.current) return
      setDevices(inventory)
      setLoadState('ready')
      if (connectionRole === 'primary' && recoveryTarget?.id === device.id) setRecoveryTarget(null)
      log.info('device operation refreshed', { deviceId: device.id, action, connectionRole: connectionRole ?? null, count: inventory.length })
    }).catch(async (error: unknown) => {
      const conflict = action === 'connect' && error instanceof DeviceOperationError
        && (error.status === 409 || error.outcome === 'conflict')
      log.error('device operation unconfirmed', {
        deviceId: device.id,
        action,
        connectionRole: connectionRole ?? null,
        deviceState: device.state,
        status: error instanceof DeviceOperationError ? error.status : null,
        outcome: error instanceof DeviceOperationError ? error.outcome ?? null : null,
        error: String(error),
      })
      if (mounted.current) setActionError(operationErrorMessage(error, action))
      if (conflict) {
        try {
          const inventory = await client.getDevices()
          log.info('device conflict inventory read back; waiting for a fresh management snapshot', {
            deviceId: device.id,
            devices: inventory.map((item) => ({ id: item.id, state: item.state, connectionRole: item.connectionRole ?? null })),
          })
        } catch (readbackError) {
          log.error('device conflict inventory readback failed', { deviceId: device.id, error: String(readbackError) })
        }
      }
    }).finally(() => {
      busyRef.current = false
      if (mounted.current) setPendingOperation(null)
    })
  }

  const requestConnect = (device: DeviceInfo, trigger: HTMLButtonElement) => {
    if (device.type !== 'scale') {
      operate(device, 'connect')
      return
    }
    if (!currentPrimary) {
      operate(device, 'connect', 'primary')
      return
    }
    if (busyRef.current) return
    triggerRef.current = trigger
    setActionError(null)
    setRoleTargetId(device.id)
  }

  const requestReplacement = (device: DeviceInfo, trigger?: HTMLButtonElement) => {
    if (shotActive || busyRef.current) return
    if (trigger) triggerRef.current = trigger
    setActionError(null)
    setRoleTargetId(null)
    setReplacementTargetId(device.id)
  }

  const replacePrimary = (target: DeviceInfo, previousPrimary: DeviceInfo | null) => {
    if (busyRef.current || shotActive) return
    busyRef.current = true
    setReplacementTargetId(null)
    setRoleTargetId(null)
    setRecoveryTarget(null)
    setActionError(null)
    setPendingOperation({ id: target.id, action: 'replace' })
    void (async () => {
      if (target.state === 'connected' && target.connectionRole === 'auxiliary') {
        await client.disconnectDevice(target.id)
      }
      try {
        await client.connectDevice(target.id, 'primary')
      } catch (error) {
        log.error('new primary scale connection failed', {
          deviceId: target.id,
          previousPrimaryId: previousPrimary?.id ?? null,
          status: error instanceof DeviceOperationError ? error.status : null,
          error: String(error),
        })
        if (!previousPrimary) throw error
        try {
          await client.connectDevice(previousPrimary.id, 'primary')
          if (mounted.current) setActionError(t('system.primaryReplaceRestored'))
        } catch (restoreError) {
          log.error('previous primary scale restore failed', { deviceId: previousPrimary.id, error: String(restoreError) })
          if (mounted.current) {
            setRecoveryTarget(previousPrimary)
            setActionError(t('system.primaryReplaceRestoreFailed'))
          }
        }
      }
    })().then(() => {
      if (mounted.current) setLoadNonce((value) => value + 1)
    }).catch((error: unknown) => {
      log.error('primary scale replacement unconfirmed', { deviceId: target.id, error: String(error) })
      if (mounted.current) {
        setActionError(operationErrorMessage(error, 'connect'))
        setLoadNonce((value) => value + 1)
      }
    }).finally(() => {
      busyRef.current = false
      if (mounted.current) setPendingOperation(null)
    })
  }

  const retryPrimaryRestore = () => {
    if (busyRef.current || !recoveryTarget) return
    const target = recoveryTarget
    busyRef.current = true
    setPendingOperation({ id: target.id, action: 'restore' })
    setActionError(null)
    void client.connectDevice(target.id, 'primary').then(() => {
      if (!mounted.current) return
      setRecoveryTarget(null)
      setLoadNonce((value) => value + 1)
      log.info('previous primary scale restored on retry', { deviceId: target.id })
    }).catch((error: unknown) => {
      log.error('previous primary scale retry failed', { deviceId: target.id, error: String(error) })
      if (mounted.current) {
        setActionError(t('system.primaryReplaceRestoreFailed'))
        setLoadNonce((value) => value + 1)
      }
    }).finally(() => {
      busyRef.current = false
      if (mounted.current) setPendingOperation(null)
    })
  }

  return <div className="system-action-panel system-device-panel">
    <div className="system-panel-heading">
      <div><h2>{t('system.devices')}</h2><p>{t('system.devicesHint')}</p></div>
    </div>
    <div className="system-action-scroll">
      {connection.phase === 'reconnecting' && <p role="status">{t('system.devicesReconnecting', { attempt: connection.attempt })}</p>}
      {reminderEnabled !== null && <div className="system-scale-reminder">
        <ToggleField label={t('system.scaleReminderEnabled')} checked={reminderEnabled} disabled={reminderPending} onChange={updateReminder} />
        <p className="system-scale-reminder-hint">{t('system.scaleReminderHint')}</p>
        {reminderError && <p role="alert">{t('system.scaleReminderSaveFailed')}</p>}
      </div>}
      {shotActive && currentPrimary && <p className="system-scale-shot-hint">{t('system.scaleShotProtection')}</p>}
      {hostError && <p role="alert">{t(hostError.kind === 'bluetoothPermissionDenied'
        ? 'system.bluetoothPermissionDenied'
        : hostError.kind === 'adapterOff' ? 'system.bluetoothAdapterOff' : 'system.deviceHostError', { message: hostError.message })}</p>}
      {pendingAmbiguity && <p role="status" aria-label={t('system.deviceConnectionNotice')}>{t(pendingAmbiguity === 'machinePicker' ? 'system.machinePickerRequired' : 'system.scalePickerRequired')}</p>}
      {(actionError || recoveryTarget) && <div role="alert">
        {actionError && <p>{actionError}</p>}
        {recoveryTarget && <button type="button" disabled={pendingOperation !== null} onClick={retryPrimaryRestore}>{t('system.retryPrimaryRestore')}</button>}
        <button type="button" onClick={() => {
          if (!recoveryTarget) setActionError(null)
          setLoadNonce((value) => value + 1)
        }}>{t('system.retry')}</button>
      </div>}
      {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
      {loadState === 'error' && <div role="alert"><p>{t('system.devicesLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
      {loadState === 'ready' && <>
        {devices.length === 0 && !scanning && <p>{t('system.noDevices')}</p>}
        <ul className="system-device-list" aria-label={t('system.deviceList')}>
          {devices.map((device) => {
            const primaryLocked = shotActive && device.type === 'scale' && device.connectionRole === 'primary'
            return <li key={device.id} className="system-device-card">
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
                {device.type === 'scale' && device.state === 'connected' && device.connectionRole && <small className="system-device-role">{t(device.connectionRole === 'primary' ? 'system.scalePrimaryRole' : 'system.scaleAuxiliaryRole')}</small>}
              </div>
              <div className="system-device-actions">
                {(device.state === 'discovered' || (device.state === 'disconnected' && device.available)) && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null} onClick={(event) => requestConnect(device, event.currentTarget)}>
                  {t('system.connectNamed', { name: device.name })}
                </button>}
                {device.type === 'scale' && device.state === 'connected' && device.connectionRole === 'auxiliary' && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null || shotActive} onClick={(event) => requestReplacement(device, event.currentTarget)}>
                  {t('system.setPrimaryNamed', { name: device.name })}
                </button>}
                {device.state === 'connected' && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null || primaryLocked} onClick={() => operate(device, 'disconnect')}>
                  {t('system.disconnectNamed', { name: device.name })}
                </button>}
                {(device.state === 'disconnected' || !device.available) && <button type="button" className="system-secondary-action system-device-action" disabled={scanning || pendingOperation !== null} onClick={() => operate(device, 'forget')}>
                  {t('system.forgetNamed', { name: device.name })}
                </button>}
              </div>
            </li>
          })}
        </ul>
      </>}
    </div>
    <SystemSettingsActionBar>
      <button type="button" className="text-button wizard-action" disabled={scanning || pendingOperation !== null} onClick={scan}>{scanning ? t('system.scanning') : t('system.scanDevices')}</button>
    </SystemSettingsActionBar>
    {roleTarget && <ScaleRoleDialog device={roleTarget} shotActive={shotActive} triggerRef={triggerRef} onCancel={() => setRoleTargetId(null)} onAuxiliary={() => {
      const target = roleTarget
      setRoleTargetId(null)
      operate(target, 'connect', 'auxiliary')
    }} onReplace={() => requestReplacement(roleTarget)} />}
    {replacementTarget && <ScaleReplacementDialog target={replacementTarget} currentPrimary={currentPrimary} shotActive={shotActive} triggerRef={triggerRef} onCancel={() => setReplacementTargetId(null)} onConfirm={() => replacePrimary(replacementTarget, currentPrimary)} />}
  </div>
}
