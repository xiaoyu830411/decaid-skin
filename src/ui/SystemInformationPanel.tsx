import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MachineInfo, SystemInfo } from '../decaid/client'
import { createLogger } from '../logging/logger'

export interface InformationSettingsClient {
  getMachineInfo(): Promise<MachineInfo>
  getSystemInfo(): Promise<SystemInfo>
}

const log = createLogger('info')

export function SystemInformationPanel({ client, kind }: { client: InformationSettingsClient; kind: 'machine' | 'system' }) {
  const { t } = useTranslation()
  const [info, setInfo] = useState<MachineInfo | SystemInfo | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)

  useEffect(() => {
    let alive = true
    setInfo(null)
    setLoadState('loading')
    const request = kind === 'machine' ? client.getMachineInfo() : client.getSystemInfo()
    void request.then((value) => {
      if (!alive) return
      setInfo(value)
      setLoadState('ready')
      log.info('system information loaded', { kind })
    }).catch((error: unknown) => {
      log.error('load system information failed', { kind, error: String(error) })
      if (alive) setLoadState('error')
    })
    return () => { alive = false }
  }, [client, kind, loadNonce])

  const rows: Array<{ label: string; value: string }> = info === null ? [] : 'model' in info
    ? [
        { label: t('system.infoModel'), value: info.model },
        { label: t('system.infoVersion'), value: info.version },
        { label: t('system.infoSerialNumber'), value: info.serialNumber },
        { label: t('system.infoGhc'), value: t(info.groupHeadControllerPresent ? 'system.infoPresent' : 'system.infoAbsent') },
      ]
    : [
        { label: t('system.infoVersion'), value: info.version },
        { label: t('system.infoBuildNumber'), value: info.buildNumber },
        { label: t('system.infoFullVersion'), value: info.fullVersion },
        { label: t('system.infoCommit'), value: info.commitShort },
        { label: t('system.infoBranch'), value: info.branch },
        { label: t('system.infoLocalIp'), value: info.localIp },
      ]

  return <>
    <h2>{t(kind === 'machine' ? 'system.machineInfo' : 'system.systemInfo')}</h2>
    {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
    {loadState === 'error' && <div role="alert"><p>{t('system.infoLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
    {loadState === 'ready' && <dl className="system-info-list">{rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value || '—'}</dd></div>)}</dl>}
  </>
}
