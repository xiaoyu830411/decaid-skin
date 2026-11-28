import { Fragment, useEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AccountStatus } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { BackButton } from './BackButton'
import {
  AccountIcon, BatteryIcon, BluetoothIcon, ChevronRightIcon, CoffeeIcon, DisplayIcon,
  FeedbackIcon, GearIcon, MaintenanceIcon, ManualIcon, PluginIcon, SkinIcon, SystemInfoIcon,
} from './icons'
import { SystemSkinPanel, type SkinSettingsClient } from './SystemSkinPanel'
import { SystemDevicesPanel, type DeviceSettingsClient } from './SystemDevicesPanel'
import { SystemPluginsPanel, type PluginSettingsClient } from './SystemPluginsPanel'
import { SystemDisplayPanel, type DisplaySettingsClient } from './SystemDisplayPanel'
import { SystemPowerPanel, type PowerSettingsClient } from './SystemPowerPanel'
import { SystemMaintenancePanel, type MaintenanceSettingsClient } from './SystemMaintenancePanel'
import { SystemFeedbackPanel, type FeedbackSettingsClient } from './SystemFeedbackPanel'
import { SystemManualPanel } from './SystemManualPanel'
import { SystemInformationPanel, type InformationSettingsClient } from './SystemInformationPanel'
import { SystemAdvancedPanel, type AdvancedSettingsClient } from './SystemAdvancedPanel'

export interface SystemSettingsClient extends SkinSettingsClient, DeviceSettingsClient, PluginSettingsClient, DisplaySettingsClient, PowerSettingsClient, MaintenanceSettingsClient, FeedbackSettingsClient, InformationSettingsClient, AdvancedSettingsClient {
  getAccountStatus(): Promise<AccountStatus>
  canOpenDashboard(): boolean
  openDashboard(): void
}

interface SystemSettingsPageProps {
  client: SystemSettingsClient
  onBack: () => void
  shotActive: boolean
}

const log = createLogger('info')
type SettingsCategory = 'account' | 'devices' | 'skins' | 'plugins' | 'display' | 'power' | 'maintenance' | 'feedback' | 'manual' | 'machineInfo' | 'systemInfo' | 'advanced'
type SettingsSection = 'personal' | 'devices' | 'support'
const SETTINGS_CATEGORIES: readonly SettingsCategory[] = ['account', 'skins', 'display', 'devices', 'plugins', 'power', 'maintenance', 'machineInfo', 'systemInfo', 'manual', 'feedback', 'advanced']
const CATEGORY_SECTIONS: Partial<Record<SettingsCategory, SettingsSection>> = {
  account: 'personal',
  devices: 'devices',
  machineInfo: 'support',
}
const CATEGORY_ICONS: Record<SettingsCategory, typeof CoffeeIcon> = {
  account: AccountIcon,
  devices: BluetoothIcon,
  skins: SkinIcon,
  plugins: PluginIcon,
  display: DisplayIcon,
  power: BatteryIcon,
  maintenance: MaintenanceIcon,
  feedback: FeedbackIcon,
  manual: ManualIcon,
  machineInfo: CoffeeIcon,
  systemInfo: SystemInfoIcon,
  advanced: GearIcon,
}

function nextTabIndex(key: string, current: number, count: number): number | null {
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (current - 1 + count) % count
  if (key === 'ArrowDown' || key === 'ArrowRight') return (current + 1) % count
  return null
}

export function SystemSettingsPage({ client, onBack, shotActive }: SystemSettingsPageProps) {
  const { t } = useTranslation()
  const [category, setCategory] = useState<SettingsCategory>('account')
  const [focusedCategory, setFocusedCategory] = useState<SettingsCategory>('account')
  const [account, setAccount] = useState<AccountStatus | null>(null)
  const [accountState, setAccountState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [accountNonce, setAccountNonce] = useState(0)
  const [dashboardError, setDashboardError] = useState(false)

  useEffect(() => {
    let alive = true
    setAccountState('loading')
    void client.getAccountStatus().then((status) => {
      if (!alive) return
      setAccount(status)
      setAccountState('ready')
    }).catch((error: unknown) => {
      log.error('load account status failed', { error: String(error) })
      if (alive) setAccountState('error')
    })
    return () => { alive = false }
  }, [client, accountNonce])

  const onCategoryKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const next = nextTabIndex(event.key, SETTINGS_CATEGORIES.indexOf(focusedCategory), SETTINGS_CATEGORIES.length)
    if (next === null) return
    event.preventDefault()
    const id = SETTINGS_CATEGORIES[next]
    setFocusedCategory(id)
    document.getElementById(`system-tab-${id}`)?.focus()
  }

  return (
    <main className="wizard-shell system-settings-shell">
      <header className="page-header">
        <BackButton className="back-button" label={t('common.backHome')} onClick={onBack} />
        <div><h1>{t('nav.systemSettings')}</h1></div>
      </header>
      <div className="system-settings-layout">
        <nav className="system-settings-tabs" role="tablist" aria-label={t('system.categories')} onKeyDown={onCategoryKeyDown}>
          {SETTINGS_CATEGORIES.map((id) => {
            const Icon = CATEGORY_ICONS[id]
            const section = CATEGORY_SECTIONS[id]
            const label = t(id === 'advanced' ? 'system.advancedSettings' : `system.${id}`)
            return <Fragment key={id}>
              {section && <div className="system-settings-section" aria-hidden="true">{t(`system.navGroups.${section}`)}</div>}
              <button id={`system-tab-${id}`} className={id === 'advanced' ? 'system-category-standalone' : undefined} type="button" role="tab" aria-label={label} tabIndex={focusedCategory === id ? 0 : -1} aria-selected={category === id} aria-controls={category === id ? `system-panel-${id}` : undefined} onClick={() => {
                setCategory(id)
                setFocusedCategory(id)
              }}>
                <Icon className="system-category-icon" />
                <span className="system-category-copy" aria-hidden="true">
                  <strong>{label}</strong>
                  <small>{t(`system.categoryNotes.${id}`)}</small>
                </span>
                <ChevronRightIcon className="system-category-chevron" />
              </button>
            </Fragment>
          })}
        </nav>
        <section key={category} id={`system-panel-${category}`} className="system-settings-panel" role="tabpanel" aria-labelledby={`system-tab-${category}`}>
          <div className="system-settings-panel-inner">
            {category === 'devices' && <SystemDevicesPanel client={client} shotActive={shotActive} />}
            {category === 'skins' && <SystemSkinPanel client={client} />}
            {category === 'plugins' && <SystemPluginsPanel client={client} />}
            {category === 'display' && <SystemDisplayPanel client={client} />}
            {category === 'power' && <SystemPowerPanel client={client} />}
            {category === 'maintenance' && <SystemMaintenancePanel client={client} />}
            {category === 'feedback' && <SystemFeedbackPanel client={client} />}
            {category === 'manual' && <SystemManualPanel />}
            {category === 'machineInfo' && <SystemInformationPanel client={client} kind="machine" />}
            {category === 'systemInfo' && <SystemInformationPanel client={client} kind="system" />}
            {category === 'advanced' && <SystemAdvancedPanel client={client} />}
            {category === 'account' && <>
              <h2>{t('system.account')}</h2>
              {accountState === 'loading' && <p role="status">{t('common.loading')}</p>}
              {accountState === 'error' && <div role="alert"><p>{t('system.accountLoadFailed')}</p><button type="button" onClick={() => setAccountNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
              {accountState === 'ready' && account !== null && <p className="system-account-status" role="status">{t(account.loggedIn ? 'system.accountAuthorized' : 'system.accountNotAuthorized')}</p>}
              <p>{t('system.accountNativeHint')}</p>
              {client.canOpenDashboard()
                ? <button type="button" className="system-primary-action" onClick={() => {
                  setDashboardError(false)
                  try {
                    client.openDashboard()
                  } catch (error) {
                    log.error('open Decaid dashboard failed', { error: String(error) })
                    setDashboardError(true)
                  }
                }}><span>{t('system.manageAccount')}</span><span aria-hidden="true">↗</span></button>
                : <p className="system-bridge-hint">{t('system.dashboardUnavailable')}</p>}
              {dashboardError && <p role="alert">{t('system.dashboardOpenFailed')}</p>}
            </>}
          </div>
        </section>
      </div>
    </main>
  )
}
