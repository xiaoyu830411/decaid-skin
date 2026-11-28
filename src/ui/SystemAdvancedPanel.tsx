import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GatewayMode, LogLevel, SystemSettingsPatch, SystemSettingsState, ThemeMode } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { SystemSettingsActionBar } from './SystemSettingsActionBar'

export interface AdvancedSettingsClient {
  getSystemSettings(): Promise<SystemSettingsState>
  updateSystemSettings(patch: SystemSettingsPatch): Promise<void>
  canOpenDashboard(): boolean
  openDashboard(): void
}

const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark']
const GATEWAY_MODES: readonly GatewayMode[] = ['disabled', 'full', 'tracking']
const LOG_LEVELS: readonly LogLevel[] = ['WARNING', 'INFO', 'FINE', 'FINEST']
const log = createLogger('info')

export function SystemAdvancedPanel({ client }: { client: AdvancedSettingsClient }) {
  const { t } = useTranslation()
  const [settings, setSettings] = useState<SystemSettingsState | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState(false)
  const [dashboardError, setDashboardError] = useState(false)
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
      log.info('advanced settings loaded', { gatewayMode: state.gatewayMode, logLevel: state.logLevel, themeMode: state.themeMode })
    }).catch((error: unknown) => {
      log.error('load advanced settings failed', { error: String(error) })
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
      log.info('advanced setting refreshed', { key: Object.keys(patch)[0] })
    }).catch((error: unknown) => {
      log.error('advanced setting update unconfirmed', { key: Object.keys(patch)[0], error: String(error) })
      if (mounted.current && operation.current === id) setActionError(true)
    }).finally(() => {
      busy.current = false
      if (mounted.current && operation.current === id) setPending(false)
    })
  }

  const choiceGroup = <T extends string>({ legend, name, values, current, patch, label }: {
    legend: string
    name: string
    values: readonly T[]
    current: T
    patch: (value: T) => SystemSettingsPatch
    label: (value: T) => string
  }) => <fieldset className="system-choice-field system-choice-card-field" disabled={pending}>
    <legend>{legend}</legend>
    <div role="radiogroup" aria-label={legend}>
      {values.map((value) => <label key={value} className="system-choice system-choice-card"><input type="radio" name={name} value={value} checked={current === value} onChange={() => update(patch(value))} /><span>{label(value)}</span></label>)}
    </div>
  </fieldset>

  return <div className="system-action-panel system-advanced-panel">
    <div className="system-panel-heading"><div><h2>{t('system.advancedSettings')}</h2></div></div>
    <div className="system-action-scroll">
      {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
      {loadState === 'error' && <div role="alert"><p>{t('system.advancedLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
      {loadState === 'ready' && settings && <div className="system-settings-form">
        {choiceGroup({ legend: t('system.themeMode'), name: 'themeMode', values: THEME_MODES, current: settings.themeMode, patch: (value) => ({ themeMode: value }), label: (value) => t(`system.advancedOptions.themeMode.${value}`) })}
        {choiceGroup({ legend: t('system.gatewayMode'), name: 'gatewayMode', values: GATEWAY_MODES, current: settings.gatewayMode, patch: (value) => ({ gatewayMode: value }), label: (value) => t(`system.advancedOptions.gatewayMode.${value}`) })}
        {choiceGroup({ legend: t('system.logLevel'), name: 'logLevel', values: LOG_LEVELS, current: settings.logLevel, patch: (value) => ({ logLevel: value }), label: (value) => t(`system.advancedOptions.logLevel.${value}`) })}
        {actionError && <p role="alert">{t('system.advancedUpdateFailed')}</p>}
      </div>}
      <p>{t('system.advancedNativeHint')}</p>
      {dashboardError && <p role="alert">{t('system.dashboardOpenFailed')}</p>}
    </div>
    <SystemSettingsActionBar>
      <button type="button" className="text-button wizard-action" disabled={!client.canOpenDashboard()} onClick={() => {
        setDashboardError(false)
        try {
          client.openDashboard()
        } catch (error) {
          log.error('open Decaid advanced settings failed', { error: String(error) })
          setDashboardError(true)
        }
      }}><span>{t('system.openAdvancedManagement')}</span><span aria-hidden="true">↗</span></button>
    </SystemSettingsActionBar>
  </div>
}
