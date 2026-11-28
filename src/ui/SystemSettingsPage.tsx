import { useEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AccountStatus } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { BackButton } from './BackButton'
import {
  AccountIcon, BatteryIcon, BluetoothIcon, ChevronRightIcon, CoffeeIcon, DisplayIcon,
  FeedbackIcon, MaintenanceIcon, ManualIcon, PluginIcon, SkinIcon, SystemInfoIcon,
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
}

const log = createLogger('info')
type SettingsGroup = 'basic' | 'advanced'
type SettingsCategory = 'account' | 'devices' | 'skins' | 'plugins' | 'display' | 'power' | 'maintenance' | 'feedback' | 'manual' | 'machineInfo' | 'systemInfo'
const BASIC_CATEGORIES: readonly SettingsCategory[] = ['account', 'devices', 'plugins', 'skins', 'power', 'display', 'maintenance', 'machineInfo', 'systemInfo', 'manual', 'feedback']
const SETTINGS_GROUPS: readonly SettingsGroup[] = ['basic', 'advanced']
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
}

function nextTabIndex(key: string, current: number, count: number): number | null {
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (current - 1 + count) % count
  if (key === 'ArrowDown' || key === 'ArrowRight') return (current + 1) % count
  return null
}

export function SystemSettingsPage({ client, onBack }: SystemSettingsPageProps) {
  const { t } = useTranslation()
  const [group, setGroup] = useState<SettingsGroup>('basic')
  const [focusedGroup, setFocusedGroup] = useState<SettingsGroup>('basic')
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
    const next = nextTabIndex(event.key, BASIC_CATEGORIES.indexOf(focusedCategory), BASIC_CATEGORIES.length)
    if (next === null) return
    event.preventDefault()
    const id = BASIC_CATEGORIES[next]
    setFocusedCategory(id)
    document.getElementById(`system-tab-${id}`)?.focus()
  }

  const onGroupKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const next = nextTabIndex(event.key, SETTINGS_GROUPS.indexOf(focusedGroup), SETTINGS_GROUPS.length)
    if (next === null) return
    event.preventDefault()
    const id = SETTINGS_GROUPS[next]
    setFocusedGroup(id)
    document.getElementById(`system-group-${id}`)?.focus()
  }

  return (
    <main className="wizard-shell system-settings-shell">
      <header className="page-header">
        <BackButton className="back-button" label={t('common.backHome')} onClick={onBack} />
        <div><h1>{t('nav.systemSettings')}</h1></div>
      </header>
      <div className="system-settings-groups" role="tablist" aria-label={t('system.groups')} onKeyDown={onGroupKeyDown}>
        {SETTINGS_GROUPS.map((id) => (
          <button key={id} id={`system-group-${id}`} type="button" role="tab" tabIndex={focusedGroup === id ? 0 : -1} aria-selected={group === id} aria-controls={group === id ? `system-group-panel-${id}` : undefined} onClick={() => {
            setGroup(id)
            setFocusedGroup(id)
          }}>
            {t(`system.${id}Settings`)}
          </button>
        ))}
      </div>
      {group === 'basic' ? <div id="system-group-panel-basic" className="system-settings-layout" role="tabpanel" aria-labelledby="system-group-basic">
        <nav className="system-settings-tabs" role="tablist" aria-label={t('system.categories')} onKeyDown={onCategoryKeyDown}>
          {BASIC_CATEGORIES.map((id) => {
            const Icon = CATEGORY_ICONS[id]
            return <button key={id} id={`system-tab-${id}`} type="button" role="tab" aria-label={t(`system.${id}`)} tabIndex={focusedCategory === id ? 0 : -1} aria-selected={category === id} aria-controls={category === id ? `system-panel-${id}` : undefined} onClick={() => {
              setCategory(id)
              setFocusedCategory(id)
            }}>
              <Icon className="system-category-icon" />
              <span className="system-category-copy" aria-hidden="true">
                <strong>{t(`system.${id}`)}</strong>
                <small>{t(`system.categoryNotes.${id}`)}</small>
              </span>
              <ChevronRightIcon className="system-category-chevron" />
            </button>
          })}
        </nav>
        <section key={category} id={`system-panel-${category}`} className="system-settings-panel" role="tabpanel" aria-labelledby={`system-tab-${category}`}>
          {category === 'devices' && <SystemDevicesPanel client={client} />}
          {category === 'skins' && <SystemSkinPanel client={client} />}
          {category === 'plugins' && <SystemPluginsPanel client={client} />}
          {category === 'display' && <SystemDisplayPanel client={client} />}
          {category === 'power' && <SystemPowerPanel client={client} />}
          {category === 'maintenance' && <SystemMaintenancePanel client={client} />}
          {category === 'feedback' && <SystemFeedbackPanel client={client} />}
          {category === 'manual' && <SystemManualPanel />}
          {category === 'machineInfo' && <SystemInformationPanel client={client} kind="machine" />}
          {category === 'systemInfo' && <SystemInformationPanel client={client} kind="system" />}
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
        </section>
      </div> : <section id="system-group-panel-advanced" className="system-settings-panel system-advanced-panel" role="tabpanel" aria-labelledby="system-group-advanced">
        <SystemAdvancedPanel client={client} />
      </section>}
    </main>
  )
}
