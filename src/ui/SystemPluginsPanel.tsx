import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PluginInfo } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { SystemSettingsActionBar } from './SystemSettingsActionBar'

export interface PluginSettingsClient {
  getPlugins(): Promise<PluginInfo[]>
  canOpenDashboard(): boolean
  openDashboard(): void
}

const log = createLogger('info')

export function SystemPluginsPanel({ client }: { client: PluginSettingsClient }) {
  const { t } = useTranslation()
  const [plugins, setPlugins] = useState<PluginInfo[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [dashboardError, setDashboardError] = useState(false)

  useEffect(() => {
    let alive = true
    setLoadState('loading')
    void client.getPlugins().then((installed) => {
      if (!alive) return
      setPlugins(installed)
      setLoadState('ready')
      log.info('plugin panel loaded', { count: installed.length })
    }).catch((error: unknown) => {
      log.error('load plugins failed', { error: String(error) })
      if (alive) setLoadState('error')
    })
    return () => { alive = false }
  }, [client, loadNonce])

  return <div className="system-action-panel system-plugin-panel">
    <div className="system-panel-heading">
      <div><h2>{t('system.plugins')}</h2><p>{t('system.pluginManagementHint')}</p></div>
    </div>
    <div className="system-action-scroll">
      {dashboardError && <p role="alert">{t('system.dashboardOpenFailed')}</p>}
      {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
      {loadState === 'error' && <div role="alert"><p>{t('system.pluginsLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
      {loadState === 'ready' && <>
        {plugins.length === 0 && <p>{t('system.noPlugins')}</p>}
        <ul className="system-plugin-list" aria-label={t('system.installedPlugins')}>
          {plugins.map((plugin) => <li key={plugin.id} className="system-plugin-card">
            <div><strong>{plugin.name}</strong><small>v{plugin.version}</small></div>
            <p>{plugin.description}</p>
            <small>{plugin.author}</small>
            <span>{plugin.loaded ? t('system.pluginLoaded') : t('system.pluginNotLoaded')}{plugin.autoLoad ? ` · ${t('system.pluginAutoLoad')}` : ''}{plugin.pendingUpdate ? ` · ${t('system.pluginUpdatePending')}` : ''}</span>
          </li>)}
        </ul>
      </>}
    </div>
    <SystemSettingsActionBar>
      <button type="button" className="text-button wizard-action" disabled={!client.canOpenDashboard()} onClick={() => {
        setDashboardError(false)
        try {
          client.openDashboard()
        } catch (error) {
          log.error('open Decaid plugin management failed', { error: String(error) })
          setDashboardError(true)
        }
      }}>{t('system.managePlugins')}</button>
    </SystemSettingsActionBar>
  </div>
}
