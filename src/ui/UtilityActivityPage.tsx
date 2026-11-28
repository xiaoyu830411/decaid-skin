import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  MachineSnapshotStatus,
  MachineStateSnapshot,
  ScaleConnectionStatus,
  ScaleSnapshot,
  WritableMachineState,
  WorkflowUtilities,
} from '../decaid/client'
import { createLogger } from '../logging/logger'
import { formatShotDecimal as decimal, formatShotDuration as duration } from '../shots/format'
import { DEFAULT_DRINK_THEME, drinkThemeStyle } from './drinkTheme'
import { utilityActivityElapsedSeconds } from './utilityActivity'

export interface UtilityActivityClient {
  getWorkflowUtilities(): Promise<WorkflowUtilities>
  setMachineState(state: WritableMachineState): Promise<void>
  subscribeScaleSnapshots(
    listener: (snapshot: ScaleSnapshot) => void,
    onStatus?: (status: ScaleConnectionStatus) => void,
  ): () => void
}

interface UtilityActivityPageProps {
  client: UtilityActivityClient
  snapshot: MachineStateSnapshot & { state: 'hotWater' | 'steam' | 'flush' }
  connection: MachineSnapshotStatus
  themeColor?: string
  accentColor?: string
}

const log = createLogger('info')

export function UtilityActivityPage({
  client,
  snapshot,
  connection,
  themeColor,
  accentColor,
}: UtilityActivityPageProps) {
  const { t } = useTranslation()
  const type = snapshot.state
  const hotWaterActivity = type === 'hotWater'
  const steamActivity = type === 'steam'
  const [settings, setSettings] = useState<WorkflowUtilities | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [scaleConnected, setScaleConnected] = useState<boolean | null>(null)
  const [stopping, setStopping] = useState(false)
  const [stopError, setStopError] = useState(false)
  const startedAt = useRef(snapshot.timestamp)

  useEffect(() => {
    let alive = true
    setLoadError(false)
    void client.getWorkflowUtilities().then((value) => {
      if (!alive) return
      setSettings(value)
      log.info('utility activity settings loaded', { state: snapshot.state })
    }).catch((error: unknown) => {
      log.error('load utility activity settings failed', { error: String(error), state: snapshot.state })
      if (alive) setLoadError(true)
    })
    return () => { alive = false }
  }, [client, snapshot.state])

  useEffect(() => {
    if (!hotWaterActivity) return
    return client.subscribeScaleSnapshots(() => {
      setScaleConnected(true)
    }, (status) => {
      setScaleConnected(status.connected)
    })
  }, [client, hotWaterActivity])

  const elapsed = utilityActivityElapsedSeconds(startedAt.current, snapshot.timestamp)
  const hotWater = settings?.hotWaterData
  const steam = settings?.steamSettings
  const rinse = settings?.rinseData
  const activeTargets = hotWaterActivity ? hotWater : steamActivity ? steam : rinse
  const statusKey = hotWaterActivity ? 'hotWaterRunning'
    : !steamActivity ? 'flushRunning'
      : snapshot.substate === 'puffing' ? 'steamPuffing'
        : snapshot.substate === 'pausedSteam' ? 'steamPaused' : 'steamRunning'

  const stop = async () => {
    if (stopping) return
    setStopping(true)
    setStopError(false)
    log.info('utility activity stop requested', { state: snapshot.state, substate: snapshot.substate })
    try {
      await client.setMachineState('idle')
    } catch (error) {
      log.error('stop utility activity failed', {
        error: String(error), state: snapshot.state, substate: snapshot.substate,
      })
      setStopError(true)
    } finally {
      setStopping(false)
    }
  }

  const stopWithKeyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    void stop()
  }

  return (
    <main
      className={`extraction-shell utility-activity-shell utility-activity-${type}`}
      style={{
        ...drinkThemeStyle({
          themeColor: themeColor ?? DEFAULT_DRINK_THEME.themeColor,
          accentColor: accentColor ?? DEFAULT_DRINK_THEME.accentColor,
        }),
      } as CSSProperties}
      role="button"
      tabIndex={0}
      aria-label={t('utilityActivity.stopActivity', { activity: t(`utility.${type}`) })}
      aria-disabled={stopping}
      onClick={() => void stop()}
      onKeyDown={stopWithKeyboard}
    >
      {connection.phase !== 'connected' && (
        <p className="connection-warning" role="alert">
          {t(`extraction.${connection.phase}`, { attempt: connection.attempt })}
        </p>
      )}
      <header className="page-header extraction-title-header utility-activity-header">
        <div className="extraction-title-copy utility-activity-heading">
          <h1>{t(`utility.${type}`)}</h1>
        </div>
        <div className="extraction-device-statuses">
          {hotWaterActivity && <span
            className={`connection-label ${scaleConnected === null ? 'loading' : scaleConnected ? 'connected' : 'offline'}`}
            role="status"
            aria-live="polite"
          >
            <i aria-hidden="true" />{t(`extraction.scaleConnection.${scaleConnected === null ? 'unknown' : scaleConnected ? 'connected' : 'disconnected'}`)}
          </span>}
          <span className={`connection-label ${connection.phase}`} role="status" aria-live="polite">
            <i aria-hidden="true" />{t(`extraction.connection.${connection.phase}`, { attempt: connection.attempt })}
          </span>
        </div>
      </header>
      {loadError && <p className="extraction-error utility-activity-error" role="alert">
        {t('utility.loadFailed')}
      </p>}
      <section className="utility-activity-body" aria-label={t(`utilityActivity.${type}LiveData`)}>
        <div className="utility-activity-time">
          <span>{t('utilityActivity.elapsed')}</span>
          <strong className="utility-activity-elapsed">{duration(elapsed)}</strong>
        </div>
      </section>
      <span className="utility-activity-state" role="status" aria-label={t(`utilityActivity.${statusKey}`)}>
        <i aria-hidden="true" />{t(`utilityActivity.${statusKey}`)}
      </span>
      {stopError && <p className="extraction-error utility-activity-error" role="alert">{t('extraction.stopFailed')}</p>}
      <footer className="utility-activity-footer">
        <div className="utility-activity-target">
          {hotWaterActivity && <span>
            <small>{t('utilityActivity.targetTemperature')}</small>
            <strong>{hotWater ? `${hotWater.targetTemperature}°C` : '--'}</strong>
          </span>}
          <span>
            <small>{t(hotWaterActivity ? 'utilityActivity.targetVolume' : 'utilityActivity.targetTemperature')}</small>
            <strong>{hotWaterActivity
              ? hotWater ? `${hotWater.volume} ml` : '--'
              : activeTargets ? `${activeTargets.targetTemperature}°C` : '--'}</strong>
          </span>
          <span>
            <small>{t('utilityActivity.targetDuration')}</small>
            <strong>{activeTargets ? `${activeTargets.duration} ${t('utility.seconds')}` : '--'}</strong>
          </span>
          <span>
            <small>{t('utilityActivity.targetFlow')}</small>
            <strong>{activeTargets ? `${decimal(activeTargets.flow)} ml/s` : '--'}</strong>
          </span>
        </div>
        <small className="utility-activity-stop-hint">{t(stopping ? 'extraction.stopping' : 'utilityActivity.tapToStop')}</small>
      </footer>
    </main>
  )
}
