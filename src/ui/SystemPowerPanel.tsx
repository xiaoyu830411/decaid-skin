import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CHARGING_MODES, type ChargingMode, type SystemSettingsPatch, type SystemSettingsState } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { ToggleField } from './ToggleField'

export interface PowerSettingsClient {
  getSystemSettings(): Promise<SystemSettingsState>
  updateSystemSettings(patch: SystemSettingsPatch): Promise<void>
}

const log = createLogger('info')

function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null
}

export function SystemPowerPanel({ client }: { client: PowerSettingsClient }) {
  const { t } = useTranslation()
  const [settings, setSettings] = useState<SystemSettingsState | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState(false)
  const busy = useRef(false)
  const mounted = useRef(true)
  const operation = useRef(0)

  useEffect(() => {
    mounted.current = true
    let alive = true
    setLoadState('loading')
    void client.getSystemSettings().then((state) => {
      if (!alive) return
      setSettings(state)
      setLoadState('ready')
      log.info('power settings loaded', { chargingMode: state.chargingMode, hasChargingState: state.chargingState !== null })
    }).catch((error: unknown) => {
      log.error('load power settings failed', { error: String(error) })
      if (alive) setLoadState('error')
    })
    return () => {
      alive = false
      mounted.current = false
      operation.current += 1
    }
  }, [client, loadNonce])

  const update = (patch: SystemSettingsPatch) => {
    if (busy.current) return
    busy.current = true
    const id = ++operation.current
    setPending(true)
    setActionError(false)
    void client.updateSystemSettings(patch).then(() => client.getSystemSettings()).then((state) => {
      if (!mounted.current || operation.current !== id) return
      setSettings(state)
      log.info('power setting refreshed', { key: Object.keys(patch)[0], chargingMode: state.chargingMode })
    }).catch((error: unknown) => {
      log.error('power setting update unconfirmed', { key: Object.keys(patch)[0], error: String(error) })
      if (mounted.current && operation.current === id) setActionError(true)
    }).finally(() => {
      busy.current = false
      if (mounted.current && operation.current === id) setPending(false)
    })
  }

  const charging = settings?.chargingState ?? null
  return <>
    <h2>{t('system.power')}</h2>
    {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
    {loadState === 'error' && <div role="alert"><p>{t('system.powerLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
    {loadState === 'ready' && settings && <div className="system-settings-form">
      <fieldset className="system-choice-field system-choice-card-field" disabled={pending}>
        <legend>{t('system.smartChargingMode')}</legend>
        <div role="radiogroup" aria-label={t('system.smartChargingMode')}>
          {CHARGING_MODES.map((mode: ChargingMode) => <label key={mode} className="system-choice system-choice-card"><input type="radio" name="charging-mode" value={mode} checked={settings.chargingMode === mode} onChange={() => update({ chargingMode: mode })} /><span>{t(`system.chargingModes.${mode}`)}</span></label>)}
        </div>
      </fieldset>
      <ToggleField label={t('system.nightModeEnabled')} checked={settings.nightModeEnabled} disabled={pending} onChange={(checked) => update({ nightModeEnabled: checked })} />
      <div className="system-time-fields">
        <label>{t('system.nightModeSleepTime')}<input type="time" value={minutesToTime(settings.nightModeSleepTime)} disabled={pending || !settings.nightModeEnabled} onChange={(event) => {
          const minutes = timeToMinutes(event.target.value)
          if (minutes !== null) update({ nightModeSleepTime: minutes })
        }} /></label>
        <label>{t('system.nightModeMorningTime')}<input type="time" value={minutesToTime(settings.nightModeMorningTime)} disabled={pending || !settings.nightModeEnabled} onChange={(event) => {
          const minutes = timeToMinutes(event.target.value)
          if (minutes !== null) update({ nightModeMorningTime: minutes })
        }} /></label>
      </div>
      <ToggleField label={t('system.lowBatteryBrightnessLimit')} checked={settings.lowBatteryBrightnessLimit} disabled={pending} onChange={(checked) => update({ lowBatteryBrightnessLimit: checked })} />
      {charging
        ? <p role="status">{t('system.batteryPercent', { value: charging.batteryPercent })} · {t(charging.usbChargerOn ? 'system.chargerConnected' : 'system.chargerDisconnected')}</p>
        : <p role="status">{t('system.chargingStateUnavailable')}</p>}
      {actionError && <p role="alert">{t('system.powerUpdateFailed')}</p>}
    </div>}
  </>
}
