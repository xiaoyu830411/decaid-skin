import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { InstalledSkin } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { CheckCircleIcon } from './icons'
import { useModalFocus } from './useModalFocus'
import { SystemSettingsActionBar } from './SystemSettingsActionBar'

export interface SkinSettingsClient {
  getSkins(): Promise<InstalledSkin[]>
  getDefaultSkin(): Promise<InstalledSkin>
  canSwitchSkin(): boolean
  requestSkinSwitch(skinId: string): boolean
  canOpenDashboard(): boolean
  openDashboard(): void
}

const log = createLogger('info')

function SkinSwitchConfirmDialog({ skin, triggerRef, onCancel, onConfirm }: {
  skin: InstalledSkin
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel })
  return <div className="library-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onCancel()
  }}>
    <section ref={dialogRef} className="library-dialog confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="skin-switch-confirm-title" aria-describedby="skin-switch-confirm-description">
      <header className="library-header"><div><h2 id="skin-switch-confirm-title">{t('system.skinSwitchConfirmTitle', { name: skin.name })}</h2></div></header>
      <p id="skin-switch-confirm-description">{t('system.skinSwitchConfirmDescription', { name: skin.name })}</p>
      <footer className="library-footer"><span /><div className="save-actions">
        <button type="button" className="text-button wizard-action" autoFocus onClick={onCancel}>{t('system.skinSwitchCancel')}</button>
        <button type="button" className="text-button wizard-action" onClick={onConfirm}>{t('system.skinSwitchConfirm')}</button>
      </div></footer>
    </section>
  </div>
}

export function SystemSkinPanel({ client }: { client: SkinSettingsClient }) {
  const { t } = useTranslation()
  const [skins, setSkins] = useState<InstalledSkin[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [switchError, setSwitchError] = useState(false)
  const [dashboardError, setDashboardError] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    let alive = true
    setLoadState('loading')
    void Promise.all([client.getSkins(), client.getDefaultSkin()]).then(([installed, current]) => {
      if (!alive) return
      if (!installed.some((skin) => skin.id === current.id)) {
        throw new Error(`current skin ${current.id} is absent from ${installed.length} installed skins`)
      }
      setSkins(installed)
      setCurrentId(current.id)
      setLoadState('ready')
      log.info('skin panel loaded', { count: installed.length, currentSkinId: current.id })
    }).catch((error: unknown) => {
      log.error('load skin panel failed', { error: String(error) })
      if (alive) setLoadState('error')
    })
    return () => { alive = false }
  }, [client, loadNonce])

  const switchingSkin = skins.find((skin) => skin.id === switchingId) ?? null
  const confirmingSkin = skins.find((skin) => skin.id === confirmingId) ?? null
  const cancelSwitch = () => {
    log.debug('skin switch confirmation cancelled', { skinId: confirmingId, currentSkinId: currentId })
    setConfirmingId(null)
  }
  const confirmSwitch = () => {
    if (!confirmingSkin || switchingId !== null) return
    const skinId = confirmingSkin.id
    setConfirmingId(null)
    if (client.requestSkinSwitch(skinId)) {
      setSwitchError(false)
      setSwitchingId(skinId)
      log.info('skin switch request accepted', { skinId, currentSkinId: currentId })
    } else {
      setSwitchError(true)
      log.warn('skin switch was not accepted', { skinId, currentSkinId: currentId })
    }
  }

  return <div className="system-action-panel system-skin-panel">
    <div className="system-panel-heading">
      <div><h2>{t('system.skins')}</h2><p>{t('system.skinUpdateHint')}</p></div>
    </div>
    {dashboardError && <p role="alert">{t('system.dashboardOpenFailed')}</p>}
    {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
    {loadState === 'error' && <div role="alert"><p>{t('system.skinLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
    {loadState === 'ready' && <>
      {!client.canSwitchSkin() && <p className="system-bridge-hint">{t('system.skinSwitchUnavailable')}</p>}
      {switchingSkin && <p role="status" className="system-action-status">{t('system.skinSwitchRequested', { name: switchingSkin.name })}</p>}
      {switchError && <p role="alert">{t('system.skinSwitchFailed')}</p>}
      <div className="system-skin-scroll" role="region" aria-label={t('system.installedSkins')} tabIndex={0}>
        <div className="system-skin-grid">
          {skins.map((skin) => {
            const current = skin.id === currentId
            return <button key={skin.id} type="button" className={`system-skin-card ${current ? 'current' : ''}`} aria-label={t(current ? 'system.currentSkinNamed' : 'system.switchSkinNamed', { name: skin.name })} disabled={current || switchingId !== null || !client.canSwitchSkin()} onClick={(event) => {
              triggerRef.current = event.currentTarget
              setConfirmingId(skin.id)
              log.debug('skin switch confirmation opened', { skinId: skin.id, currentSkinId: currentId })
            }}>
              <div className="system-skin-card-heading"><strong>{skin.name}</strong></div>
              {skin.version && <small>v{skin.version}</small>}
              {skin.description && <span>{skin.description}</span>}
              {current && <CheckCircleIcon className="system-current-skin-check" />}
            </button>
          })}
        </div>
      </div>
    </>}
    <SystemSettingsActionBar>
      <button type="button" className="text-button wizard-action" disabled={!client.canOpenDashboard()} onClick={() => {
        setDashboardError(false)
        try {
          client.openDashboard()
        } catch (error) {
          log.error('open Decaid skin updates failed', { error: String(error) })
          setDashboardError(true)
        }
      }}>{t('system.checkSkinUpdates')}</button>
    </SystemSettingsActionBar>
    {confirmingSkin && <SkinSwitchConfirmDialog skin={confirmingSkin} triggerRef={triggerRef} onCancel={cancelSwitch} onConfirm={confirmSwitch} />}
  </div>
}
