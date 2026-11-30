import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { HotWaterWorkflowSettings, MachineSnapshotStatus, MachineWaterLevels, RinseWorkflowSettings, SteamWorkflowSettings, WorkflowUtilities } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { BackButton } from './BackButton'
import { CloseIcon } from './icons'
import { useModalFocus } from './useModalFocus'
import { UtilityPattern, type UtilityType } from './UtilityPattern'
import { ToggleField } from './ToggleField'
import { RecipeSlider } from './RecipeSlider'

export interface MachineSettingsClient {
  getWorkflowUtilities(): Promise<WorkflowUtilities>
  putWorkflowUtilities(settings: WorkflowUtilities): Promise<void>
  getMachineWaterLevels(): Promise<MachineWaterLevels>
  putMachineWaterRefillLevel(refillLevel: number): Promise<void>
}

interface MachineSettingsPageProps {
  client: MachineSettingsClient
  connection: MachineSnapshotStatus
  onBack: () => void
}

const log = createLogger('info')

function displayNumber(value: number): string {
  return String(Number(value.toFixed(1)))
}

function UtilityDialog({ type, titleId, title, saving, saveError, triggerRef, onClose, onSave, children, saveHint }: {
  type: UtilityType
  titleId: string
  title: string
  saving: boolean
  saveError: boolean
  triggerRef: RefObject<HTMLElement | null>
  onClose: () => void
  onSave: () => void
  children: ReactNode
  saveHint?: string
}) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose, closeDisabled: saving })
  return <div className="library-backdrop utility-backdrop" onMouseDown={(event) => {
    if (!saving && event.target === event.currentTarget) onClose()
  }}>
    <section ref={dialogRef} className={`library-dialog utility-dialog utility-dialog-${type}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={`${titleId}-description`}>
      <header className="library-header">
        <div><h2 id={titleId}>{title}</h2></div>
        <button type="button" className="text-button wizard-close" aria-label={t('utility.close')} disabled={saving} onClick={onClose}><CloseIcon /></button>
      </header>
      <p id={`${titleId}-description`} className="library-hint utility-save-hint">{saveHint ?? t('utility.saveHint')}</p>
      <div className="utility-modal-body">
        <UtilityPattern type={type} />
        <div className={`utility-fields utility-fields-${type}`}>{children}</div>
      </div>
      {saveError && <p className="library-save-error utility-save-error" role="alert">{t('utility.saveFailed')}</p>}
      <footer className="library-footer utility-dialog-footer">
        <button type="button" className="text-button" disabled={saving} onClick={onClose}>{t('utility.cancel')}</button>
        <button type="button" className="text-button wizard-next" disabled={saving} onClick={onSave}>{saving ? t('utility.saving') : t('utility.save')}</button>
      </footer>
    </section>
  </div>
}

function OperationCardFooter({ metrics, action, alert = false }: { metrics: string[]; action: ReactNode; alert?: boolean }) {
  return <div className="operation-card-footer">
    <small className="operation-card-metrics" role={alert ? 'alert' : undefined}>
      {metrics.map((metric) => <span className="operation-card-metric" key={metric}>{metric}</span>)}
    </small>
    {action}
  </div>
}

export function MachineSettingsPage({ client, connection, onBack }: MachineSettingsPageProps) {
  const { t, i18n } = useTranslation()
  const [settings, setSettings] = useState<WorkflowUtilities | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [waterLevels, setWaterLevels] = useState<MachineWaterLevels | null>(null)
  const [waterLoadState, setWaterLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [waterLoadNonce, setWaterLoadNonce] = useState(0)
  const [hotWaterDraft, setHotWaterDraft] = useState<HotWaterWorkflowSettings | null>(null)
  const [steamDraft, setSteamDraft] = useState<SteamWorkflowSettings | null>(null)
  const [steamEnabled, setSteamEnabled] = useState(true)
  const [rinseDraft, setRinseDraft] = useState<RinseWorkflowSettings | null>(null)
  const [waterDraft, setWaterDraft] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [saveError, setSaveError] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let alive = true
    setLoadState('loading')
    void client.getWorkflowUtilities().then((value) => {
      if (!alive) return
      setSettings(value)
      setLoadState('ready')
      log.info('machine utility settings loaded')
    }).catch((error: unknown) => {
      log.error('load machine utility settings failed', { error: String(error) })
      if (alive) setLoadState('error')
    })
    return () => { alive = false }
  }, [client, loadNonce])

  useEffect(() => {
    let alive = true
    setWaterLoadState('loading')
    void client.getMachineWaterLevels().then((value) => {
      if (!alive) return
      setWaterLevels(value)
      setWaterLoadState('ready')
      log.info('machine water levels loaded', { ...value })
    }).catch((error: unknown) => {
      log.error('load machine water levels failed', { error: String(error), attempt: waterLoadNonce + 1 })
      if (alive) setWaterLoadState('error')
    })
    return () => { alive = false }
  }, [client, waterLoadNonce])

  const cards: Array<{ id: UtilityType; name: string; subtitle: string; metrics: string[] }> = settings ? [
    {
      id: 'hotWater',
      name: t('utility.hotWater'),
      subtitle: t('utility.hotWaterSubtitle'),
      metrics: [
        `${t('utility.temperature')} ${settings.hotWaterData.targetTemperature}°C`,
        `${t('utility.volume')} ${settings.hotWaterData.volume} ml`,
      ],
    },
    {
      id: 'steam',
      name: t('utility.steam'),
      subtitle: t('utility.steamSubtitle'),
      metrics: [
        `${t('utility.steamTemperature')} ${settings.steamSettings.targetTemperature === 0 ? t('utility.disabled') : `${settings.steamSettings.targetTemperature}°C`}`,
        `${t('utility.steamDuration')} ${settings.steamSettings.duration} ${t('utility.seconds')}`,
        `${t('utility.steamFlow')} ${displayNumber(settings.steamSettings.flow)} ml/s`,
      ],
    },
    {
      id: 'flush',
      name: t('utility.flush'),
      subtitle: t('utility.flushSubtitle'),
      metrics: [
        `${t('utility.flushDuration')} ${settings.rinseData.duration} ${t('utility.seconds')}`,
        `${t('utility.flushFlow')} ${displayNumber(settings.rinseData.flow)} ml/s`,
      ],
    },
  ] : []

  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    const alignCardFooters = () => {
      grid.style.removeProperty('--utility-footer-height')
      const naturalFooterHeight = Math.ceil(Math.max(0, ...Array.from(grid.querySelectorAll<HTMLElement>('.operation-card-footer'), (footer) => footer.getBoundingClientRect().height)))
      if (naturalFooterHeight > 0) grid.style.setProperty('--utility-footer-height', `${naturalFooterHeight}px`)
    }
    alignCardFooters()
    window.addEventListener('resize', alignCardFooters)
    return () => window.removeEventListener('resize', alignCardFooters)
  }, [i18n.language, loadState, settings, waterLevels, waterLoadState])

  const saveSettings = (next: WorkflowUtilities, close: () => void, type: UtilityType) => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setSaveError(false)
    void client.putWorkflowUtilities(next).then(() => {
      setSettings(next)
      close()
      log.info('machine utility settings saved', { type })
    }).catch((error: unknown) => {
      setSaveError(true)
      log.error('save machine utility settings failed', { error: String(error), type, settings: next })
    }).finally(() => {
      savingRef.current = false
      setSaving(false)
    })
  }

  const saveWaterLevel = () => {
    if (waterDraft === null || savingRef.current) return
    const refillLevel = waterDraft
    savingRef.current = true
    setSaving(true)
    setSaveError(false)
    log.info('save machine water refill level requested', { refillLevel })
    void client.putMachineWaterRefillLevel(refillLevel)
      .then(() => client.getMachineWaterLevels())
      .then((value) => {
        setWaterLevels(value)
        setWaterLoadState('ready')
        setWaterDraft(null)
        log.info('machine water refill level confirmed', { ...value })
      })
      .catch((error: unknown) => {
        setSaveError(true)
        log.error('save machine water refill level unconfirmed', { error: String(error), refillLevel })
      })
      .finally(() => {
        savingRef.current = false
        setSaving(false)
      })
  }

  return (
    <main className="wizard-shell utility-shell">
      <header className="page-header utility-page-header">
        <BackButton className="back-button" label={t('common.backHome')} disabled={saving} onClick={onBack} />
        <div><h1>{t('nav.machineSettings')}</h1></div>
        <span className={`connection-label ${connection.phase}`} role="status" aria-live="polite">
          <i aria-hidden="true" />{t(`extraction.connection.${connection.phase}`, { attempt: connection.attempt })}
        </span>
      </header>
      <div className="settings-content">
        {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
        {loadState === 'error' && <div role="alert"><p>{t('utility.loadFailed')}</p><button type="button" className="text-button" onClick={() => setLoadNonce((value) => value + 1)}>{t('utility.retry')}</button></div>}
        {(loadState === 'ready' || waterLoadState === 'ready') && <div ref={gridRef} className="operation-grid">
          {loadState === 'ready' && cards.map((card) => <button key={card.id} type="button" className="operation-card" aria-label={t('utility.configure', { name: card.name })} onClick={(event) => {
            triggerRef.current = event.currentTarget
            if (card.id === 'hotWater') { setSaveError(false); setHotWaterDraft({ ...settings!.hotWaterData }) }
            if (card.id === 'steam') {
              setSaveError(false)
              setSteamDraft({ ...settings!.steamSettings })
              setSteamEnabled(settings!.steamSettings.targetTemperature >= 135)
            }
            if (card.id === 'flush') { setSaveError(false); setRinseDraft({ ...settings!.rinseData }) }
          }}>
            <UtilityPattern type={card.id} />
            <div className="operation-card-copy"><strong>{card.name}</strong><span>{card.subtitle}</span></div>
            <OperationCardFooter metrics={card.metrics} action={<span className="operation-card-settings">{t('utility.settings')}</span>} />
          </button>)}
          {waterLoadState === 'error' && <div className="operation-card water-level-card">
            <UtilityPattern type="water" />
            <div className="operation-card-copy"><strong>{t('waterLevel.title')}</strong><span>{t('waterLevel.subtitle')}</span></div>
            <OperationCardFooter alert metrics={[t('waterLevel.loadFailed')]} action={<button type="button" className="text-button water-level-retry operation-card-settings" onClick={() => setWaterLoadNonce((value) => value + 1)}>{t('waterLevel.retry')}</button>} />
          </div>}
          {(waterLoadState === 'loading' || (waterLoadState === 'ready' && waterLevels)) && <button type="button" className="operation-card water-level-card" aria-label={t('utility.configure', { name: t('waterLevel.title') })} disabled={waterLoadState !== 'ready' || !waterLevels} onClick={(event) => {
            if (!waterLevels) return
            triggerRef.current = event.currentTarget
            setSaveError(false)
            setWaterDraft(waterLevels.refillLevel)
          }}>
            <UtilityPattern type="water" />
            <div className="operation-card-copy"><strong>{t('waterLevel.title')}</strong><span>{t('waterLevel.subtitle')}</span></div>
            <OperationCardFooter metrics={waterLoadState === 'loading' || !waterLevels ? [`${t('common.loading')} -- mm`] : [
              `${t('waterLevel.current')} ${displayNumber(waterLevels.currentLevel)} mm`,
              `${t('waterLevel.threshold')} ${displayNumber(waterLevels.refillLevel)} mm`,
            ]} action={<span className="operation-card-settings">{t('utility.settings')}</span>} />
          </button>}
        </div>}
      </div>
      {waterLevels && waterDraft !== null && <UtilityDialog type="water" titleId="water-level-settings-title" title={t('utility.configure', { name: t('waterLevel.title') })} saving={saving} saveError={saveError} triggerRef={triggerRef} onClose={() => setWaterDraft(null)} onSave={saveWaterLevel} saveHint={`${t('utility.saveHint')} ${t('waterLevel.thresholdHint')} ${t('waterLevel.reportingHint')}`}>
        <div className="water-level-current"><span>{t('waterLevel.current')}</span><strong>{displayNumber(waterLevels.currentLevel)} mm</strong></div>
        <RecipeSlider formatValue={displayNumber} showLimitsUnit id="water-refill-level" label={t('waterLevel.threshold')} unit="mm" min={0} max={30} step={1} value={waterDraft} disabled={saving} onChange={setWaterDraft} />
      </UtilityDialog>}
      {settings && hotWaterDraft && <UtilityDialog type="hotWater" titleId="hot-water-settings-title" title={t('utility.configure', { name: t('utility.hotWater') })} saving={saving} saveError={saveError} triggerRef={triggerRef} onClose={() => setHotWaterDraft(null)} onSave={() => {
        saveSettings({ ...settings, hotWaterData: hotWaterDraft }, () => setHotWaterDraft(null), 'hotWater')
      }}>
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="hot-water-temperature" label={t('utility.temperature')} unit="°C" min={50} max={95} step={1} value={hotWaterDraft.targetTemperature} disabled={saving} onChange={(targetTemperature) => {
            setHotWaterDraft((draft) => draft ? { ...draft, targetTemperature } : draft)
          }} />
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="hot-water-volume" label={t('utility.volume')} unit="ml" min={0} max={250} step={1} value={hotWaterDraft.volume} disabled={saving} onChange={(volume) => {
            setHotWaterDraft((draft) => draft ? { ...draft, volume } : draft)
          }} />
        </UtilityDialog>}
      {settings && steamDraft && <UtilityDialog type="steam" titleId="steam-settings-title" title={t('utility.configure', { name: t('utility.steam') })} saving={saving} saveError={saveError} triggerRef={triggerRef} onClose={() => setSteamDraft(null)} onSave={() => {
        saveSettings({ ...settings, steamSettings: { ...steamDraft, targetTemperature: steamEnabled ? steamDraft.targetTemperature : 0 } }, () => setSteamDraft(null), 'steam')
      }}>
          <div className="utility-power-setting">
            <ToggleField className="utility-power" label={t('utility.steamEnabled')} checked={steamEnabled} disabled={saving} onChange={(enabled) => {
              setSteamEnabled(enabled)
              if (enabled) setSteamDraft((draft) => draft ? { ...draft, targetTemperature: draft.targetTemperature >= 135 ? draft.targetTemperature : 135 } : draft)
            }} />
            <p className="utility-power-hint">{t('utility.steamPowerHint')}</p>
          </div>
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="steam-temperature" label={t('utility.steamTemperature')} unit="°C" min={135} max={170} step={1} value={steamDraft.targetTemperature >= 135 ? steamDraft.targetTemperature : 135} disabled={saving || !steamEnabled} onChange={(targetTemperature) => {
            setSteamDraft((draft) => draft ? { ...draft, targetTemperature } : draft)
          }} />
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="steam-duration" label={t('utility.steamDuration')} unit={t('utility.seconds')} min={0} max={120} step={1} value={steamDraft.duration} disabled={saving || !steamEnabled} onChange={(duration) => {
            setSteamDraft((draft) => draft ? { ...draft, duration } : draft)
          }} />
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="steam-flow" label={t('utility.steamFlow')} unit="ml/s" min={0.4} max={2.5} step={0.1} value={steamDraft.flow} disabled={saving || !steamEnabled} onChange={(flow) => {
            setSteamDraft((draft) => draft ? { ...draft, flow } : draft)
          }} />
        </UtilityDialog>}
      {settings && rinseDraft && <UtilityDialog type="flush" titleId="rinse-settings-title" title={t('utility.configure', { name: t('utility.flush') })} saving={saving} saveError={saveError} triggerRef={triggerRef} onClose={() => setRinseDraft(null)} onSave={() => {
        saveSettings({ ...settings, rinseData: rinseDraft }, () => setRinseDraft(null), 'flush')
      }}>
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="rinse-duration" label={t('utility.flushDuration')} unit={t('utility.seconds')} min={0} max={60} step={1} value={rinseDraft.duration} disabled={saving} onChange={(duration) => {
            setRinseDraft((draft) => draft ? { ...draft, duration } : draft)
          }} />
          <RecipeSlider formatValue={displayNumber} showLimitsUnit id="rinse-flow" label={t('utility.flushFlow')} unit="ml/s" min={1} max={8} step={0.1} value={rinseDraft.flow} disabled={saving} onChange={(flow) => {
            setRinseDraft((draft) => draft ? { ...draft, flow } : draft)
          }} />
        </UtilityDialog>}
    </main>
  )
}
