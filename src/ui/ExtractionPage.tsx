import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  MachineSnapshotStatus,
  MachineStateSnapshot,
  ProfileRecord,
  ScaleConnectionStatus,
  ScaleSnapshot,
  ShotStateEvent,
  WritableMachineState,
  WorkflowSnapshot,
} from '../decaid/client'
import type { ShotDetail } from '../decaid/shots'
import { calculateShotMetrics } from '../shots/metrics'
import { formatShotDecimal as decimal, formatShotDuration as duration } from '../shots/format'
import { createLogger } from '../logging/logger'
import { type ShotChartScaleFrame } from './ShotChart'
import { ChartLegend } from './ChartControls'
import { ShotChartRangeView } from './ShotChartRangeView'
import type { ShotChartRange } from '../shots/chartRange'
import { ShotHistoryReadout } from './ShotHistoryReadout'
import { formatProfileStepName, ShotStageCards } from './ShotStageCards'
import type { ShotStage } from '../shots/replay'
import { DEFAULT_DRINK_THEME, drinkThemeStyle } from './drinkTheme'
import { AlertCircleIcon, CheckCircleIcon, ChevronLeftIcon, ShareIcon } from './icons'
import { HistoryShare, type HistoryShareClient } from './HistoryShare'
import { StatusBar } from './StatusBar'
import { MetricTile } from './MetricTile'
import { StageReportDialog } from './StageReportDialog'
import { BackButton } from './BackButton'
import { displayProfileTitle } from './profileDisplay'
import type { StageReportMeasurement } from '../shots/stageReport'
import { buildPlanSeries } from '../profiles/plan'
import type { PlanSeries } from '../profiles/plan'
import { advanceShotClock } from '../shots/clock'
import type { ShotClockState } from '../shots/clock'

type ExtractionFrame = MachineStateSnapshot & { elapsedMs?: number }

export interface ExtractionClient extends HistoryShareClient {
  getWorkflow(): Promise<WorkflowSnapshot>
  getProfiles(): Promise<ProfileRecord[]>
  getShot(id: string): Promise<ShotDetail>
  setMachineState(state: WritableMachineState): Promise<void>
  subscribeShotState(listener: (event: ShotStateEvent) => void): () => void
  subscribeScaleSnapshots(
    listener: (snapshot: ScaleSnapshot) => void,
    onStatus?: (status: ScaleConnectionStatus) => void,
  ): () => void
}

interface ExtractionPageProps {
  client: ExtractionClient
  snapshot: MachineStateSnapshot
  connection: MachineSnapshotStatus
  returnLabel: string
  sourceLabel?: string
  onReturn: () => void
  themeColor?: string
  accentColor?: string
}

const log = createLogger('info')

interface ShotTiming {
  shotId: string | null
  startedAt: string | null
  stoppedAt: string | null
  stopReason: string | null
  reachedFrame: number | null
  stages: ShotStage[]
}

const EMPTY_SHOT_TIMING: ShotTiming = {
  shotId: null,
  startedAt: null,
  stoppedAt: null,
  stopReason: null,
  reachedFrame: null,
  stages: [],
}

function isPouringSnapshot(snapshot: MachineStateSnapshot | null): boolean {
  return snapshot?.state === 'espresso'
    && (snapshot.substate === 'preinfusion' || snapshot.substate === 'pouring')
}

// Decaid pairs each machine frame with the latest scale sample inside a
// two-second freshness window. Live reports use the same real-sample boundary.
function liveReportMeasurements(
  frames: MachineStateSnapshot[],
  scaleFrames: ScaleSnapshot[],
): StageReportMeasurement[] {
  return frames.map((machine) => {
    const machineTimestamp = Date.parse(machine.timestamp ?? '')
    const scale = Number.isFinite(machineTimestamp)
      ? scaleFrames.reduce<ScaleSnapshot | null>((latest, candidate) => {
        const candidateTimestamp = Date.parse(candidate.timestamp)
        if (!Number.isFinite(candidateTimestamp) || candidateTimestamp > machineTimestamp
          || machineTimestamp - candidateTimestamp >= 2000) return latest
        return latest === null || candidateTimestamp >= Date.parse(latest.timestamp) ? candidate : latest
      }, null)
      : null
    return { machine, scale }
  })
}

export function ExtractionPage({ client, snapshot, connection, returnLabel, sourceLabel, onReturn, themeColor, accentColor }: ExtractionPageProps) {
  const { t, i18n } = useTranslation()
  const [workflow, setWorkflow] = useState<WorkflowSnapshot | null>(null)
  const [profiles, setProfiles] = useState<ProfileRecord[]>([])
  const [loadError, setLoadError] = useState(false)
  const [scale, setScale] = useState<ScaleSnapshot | null>(null)
  const [scaleFrames, setScaleFrames] = useState<ShotChartScaleFrame[]>([])
  const [scaleConnected, setScaleConnected] = useState<boolean | null>(null)
  const [frames, setFrames] = useState<ExtractionFrame[]>([])
  const lastSnapshot = useRef<MachineStateSnapshot | null>(null)
  const workflowRef = useRef<WorkflowSnapshot | null>(null)
  const [shotPlan, setShotPlan] = useState<PlanSeries | null>(null)
  const shotPlanFrozen = useRef(false)
  const shotClock = useRef<ShotClockState | null>(null)
  const [stopping, setStopping] = useState(false)
  const [stopError, setStopError] = useState(false)
  const [finishedSnapshot, setFinishedSnapshot] = useState<MachineStateSnapshot | null>(null)
  const [shotTiming, setShotTiming] = useState<ShotTiming>(EMPTY_SHOT_TIMING)
  const [selectedHistorySecond, setSelectedHistorySecond] = useState<number | null>(null)
  const [chartRange, setChartRange] = useState<ShotChartRange>('actual')
  const [reportOpen, setReportOpen] = useState(false)
  const reportTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareDetail, setShareDetail] = useState<ShotDetail | null>(null)
  const [shareLoadState, setShareLoadState] = useState<'idle' | 'loading' | 'error' | 'unavailable'>('idle')
  const shareTriggerRef = useRef<HTMLButtonElement | null>(null)
  const shareRequest = useRef(0)

  useEffect(() => {
    let alive = true
    setLoadError(false)
    void client.getWorkflow().then((value) => {
      if (!alive) return
      workflowRef.current = value
      setWorkflow(value)
    }).catch((error: unknown) => {
      log.error('load extraction workflow failed', {
        error: String(error),
        state: snapshot.state,
        substate: snapshot.substate,
      })
      if (alive) setLoadError(true)
    })
    return () => { alive = false }
  }, [client])

  useEffect(() => {
    let alive = true
    void client.getProfiles().then((records) => {
      if (alive) setProfiles(records)
    }).catch((error: unknown) => {
      // 译名读取失败不阻断实时萃取，保留 Workflow 原始曲线名。
      log.error('load extraction profile titles failed', { error: String(error) })
    })
    return () => { alive = false }
  }, [client])

  useEffect(() => client.subscribeShotState((event) => {
    if (event.decision) {
      log.info('shot decision received', {
        shotId: event.shotId,
        kind: event.decision.kind,
        reason: event.decision.reason,
        profileFrame: event.profileFrame,
      })
    }
    setShotTiming((current) => {
      const beginsNewShot = event.state === 'preheating'
        || (event.shotId !== null && current.shotId !== null && event.shotId !== current.shotId)
      const base = beginsNewShot ? EMPTY_SHOT_TIMING : current
      const stopsShot = event.decision !== null
        && ['stop', 'abort', 'terminal'].includes(event.decision.kind)
      let reachedFrame = base.reachedFrame
      let stages = base.stages
      if (event.state === 'pouring' && base.shotId === null && event.profileFrame !== null) {
        stages = stages.map((stage) => stage.frame === event.profileFrame && stage.endedAt === null
          ? { ...stage, startedAt: event.timestamp }
          : stage)
      }
      const reachStage = (frame: number | null) => {
        if (frame === null || (reachedFrame !== null && frame <= reachedFrame)) return
        stages = stages.map((stage) => stage.endedAt === null
          ? { ...stage, endedAt: event.timestamp }
          : stage)
        stages = [...stages, { frame, startedAt: event.timestamp, endedAt: null, endReason: null }]
        reachedFrame = frame
      }
      if (event.decision?.kind === 'advance' && event.decision.reason === 'profileAdvance') {
        const fromFrame = event.decision.data?.fromFrame
        const toFrame = event.decision.data?.toFrame
        if (typeof fromFrame === 'number' && typeof toFrame === 'number') {
          reachStage(toFrame)
          stages = stages.map((stage) => stage.frame === fromFrame
            ? { ...stage, endReason: stage.endReason === null || stage.endReason === 'snapshotAdvance' ? 'profileAdvance' : stage.endReason }
            : stage)
        }
      } else if (event.decision?.kind === 'advance' && event.decision.reason === 'profileSkip') {
        const frame = event.decision.data?.frame
        if (typeof frame === 'number') {
          if (event.profileFrame !== null && event.profileFrame > frame) reachStage(event.profileFrame)
          stages = stages.map((stage) => stage.frame === frame
            ? {
              ...stage,
              endedAt: stage.endedAt ?? event.timestamp,
              endReason: stage.endReason === null || stage.endReason === 'snapshotAdvance' ? 'profileSkip' : stage.endReason,
            }
            : stage)
        }
      } else if (event.decision === null && event.state === 'pouring') {
        reachStage(event.profileFrame)
      }
      if (stopsShot) {
        const finalFrame = stages[stages.length - 1]?.frame
        stages = stages.map((stage) => stage.frame === finalFrame
          && (stage.endedAt === null || stage.endReason === null || stage.endReason === 'snapshotAdvance')
          ? {
            ...stage,
            endedAt: stage.endedAt ?? event.timestamp,
            endReason: event.decision?.reason ?? stage.endReason,
          }
          : stage)
      }
      return {
        shotId: event.shotId ?? base.shotId,
        startedAt: event.state === 'pouring' && event.machineSubstate === 'pouring'
          ? base.shotId === null ? event.timestamp : base.startedAt ?? event.timestamp
          : base.startedAt,
        stoppedAt: stopsShot ? base.stoppedAt ?? event.timestamp : base.stoppedAt,
        stopReason: stopsShot ? base.stopReason ?? event.decision?.reason ?? null : base.stopReason,
        reachedFrame,
        stages,
      }
    })
  }), [client])

  useEffect(() => client.subscribeScaleSnapshots((value) => {
    setScaleConnected(true)
    if (!isPouringSnapshot(lastSnapshot.current)) return
    setScale(value)
    let chartValue: ShotChartScaleFrame = value
    if (shotClock.current !== null && !shotClock.current.usesHostTime) {
      const clock = advanceShotClock(shotClock.current, undefined, performance.now())
      shotClock.current = clock
      chartValue = { ...value, elapsedMs: clock.elapsedMs }
    }
    setScaleFrames((previous) => [...previous, chartValue])
  }, (status) => {
    setScaleConnected(status.connected)
    if (!status.connected && isPouringSnapshot(lastSnapshot.current)) setScale(null)
  }), [client])

  useEffect(() => {
    const previous = lastSnapshot.current
    lastSnapshot.current = snapshot
    const beginsNewShot = snapshot.substate === 'preparingForShot'
    if (snapshot.substate === 'pouringDone') {
      if (previous?.substate !== 'pouringDone') {
        log.info('extraction finished snapshot received', {
          timestamp: snapshot.timestamp,
          profileFrame: snapshot.profileFrame,
        })
        setFinishedSnapshot(snapshot)
      }
    } else {
      setFinishedSnapshot(null)
      setSelectedHistorySecond(null)
      setReportOpen(false)
    }
    if (beginsNewShot && previous?.substate !== 'preparingForShot') {
      log.info('clear previous extraction frames for new shot', {
        previousState: previous?.state,
        previousSubstate: previous?.substate,
        state: snapshot.state,
        substate: snapshot.substate,
      })
      setScale(null)
      setScaleFrames([])
      setShotTiming(EMPTY_SHOT_TIMING)
      setShotPlan(null)
      setChartRange('actual')
      setSelectedHistorySecond(null)
      shotPlanFrozen.current = false
      shotClock.current = null
    }
    let chartSnapshot: ExtractionFrame = snapshot
    if (isPouringSnapshot(snapshot)) {
      const firstExtractionFrame = shotClock.current === null
      const clock = advanceShotClock(shotClock.current, snapshot.timestamp, performance.now())
      shotClock.current = clock
      chartSnapshot = { ...snapshot, elapsedMs: clock.elapsedMs }
      if (firstExtractionFrame && !shotPlanFrozen.current) {
        shotPlanFrozen.current = true
        const nextPlan = buildPlanSeries(workflowRef.current?.profile.steps)
        setShotPlan(nextPlan)
        log.info('freeze immutable shot plan', {
          available: nextPlan !== null,
          totalDurationMs: nextPlan?.totalDurationMs ?? null,
          timestamp: snapshot.timestamp ?? null,
        })
      }
    }
    if (snapshot.substate === 'pouringDone' && snapshot.timestamp) {
      const timestamp = snapshot.timestamp
      setShotTiming((current) => {
        if (!current.stages.some((stage) => stage.endedAt === null)) return current
        return {
          ...current,
          stages: current.stages.map((stage) => stage.endedAt === null
            ? { ...stage, endedAt: timestamp }
            : stage),
        }
      })
    }
    if (isPouringSnapshot(snapshot) && typeof snapshot.profileFrame === 'number' && snapshot.timestamp) {
      const frame = snapshot.profileFrame
      const timestamp = snapshot.timestamp
      if (previous?.profileFrame !== frame) {
        log.info('shot profile frame observed in machine snapshot', {
          previousFrame: previous?.profileFrame ?? null,
          frame,
          timestamp,
        })
      }
      setShotTiming((current) => {
        if (current.reachedFrame !== null && frame <= current.reachedFrame) return current
        const stages = current.stages.map((stage) => stage.endedAt === null
          ? { ...stage, endedAt: timestamp, endReason: stage.endReason ?? 'snapshotAdvance' }
          : stage)
        return {
          ...current,
          startedAt: snapshot.substate === 'pouring' ? current.startedAt ?? timestamp : current.startedAt,
          reachedFrame: frame,
          stages: [...stages, { frame, startedAt: timestamp, endedAt: null, endReason: null }],
        }
      })
    }
    setFrames((previousFrames) => beginsNewShot ? [chartSnapshot] : [...previousFrames, chartSnapshot])
  }, [snapshot])

  const measurements = frames.map((frame, index) => ({
    substate: frame.substate,
    elapsedSeconds: frame.timestamp ? Date.parse(frame.timestamp ?? '') / 1000 : Number.NaN,
    pressureBar: frame.pressure,
    mixTemperatureC: frame.mixTemperature,
    weightGrams: index === frames.length - 1 ? scale?.weight : undefined,
  }))
  const reportMeasurements = useMemo(
    () => liveReportMeasurements(frames, scaleFrames),
    [frames, scaleFrames],
  )
  const metrics = calculateShotMetrics(measurements, workflow?.actualYield)
  const activePlan = useMemo(
    () => buildPlanSeries(workflow?.profile.steps),
    [workflow?.profile.steps],
  )
  const displayedPlan = shotClock.current === null ? activePlan : shotPlan
  const shotStart = shotTiming.startedAt ? Date.parse(shotTiming.startedAt) : Number.NaN
  const shotEnd = Date.parse(shotTiming.stoppedAt ?? snapshot.timestamp ?? '')
  const hasAuthoritativeEnd = snapshot.substate !== 'pouringDone' || shotTiming.stoppedAt !== null
  const authoritativeDuration = hasAuthoritativeEnd && Number.isFinite(shotStart) && Number.isFinite(shotEnd)
    ? Math.max(0, (shotEnd - shotStart) / 1000)
    : null
  const displayedDuration = authoritativeDuration ?? metrics.durationSeconds
  const firstPlottedFrame = frames.find((frame) => isPouringSnapshot(frame) && Number.isFinite(Date.parse(frame.timestamp ?? '')))
  const historyStart = Date.parse(firstPlottedFrame?.timestamp ?? '')
  const currentFrame = shotTiming.shotId !== null ? shotTiming.reachedFrame : snapshot.profileFrame
  const currentStep = workflow && typeof currentFrame === 'number'
    ? workflow.profile.steps[currentFrame]
    : undefined
  const finished = snapshot.substate === 'pouringDone'
  const hasActualSamples = shotClock.current !== null
  const completedRange: ShotChartRange = !hasActualSamples && displayedPlan
    ? 'fullPlan'
    : displayedPlan
      ? chartRange
      : 'actual'
  const displayedRange: ShotChartRange = finished
    ? completedRange
    : hasActualSamples ? 'actual' : 'fullPlan'
  const changeChartRange = (value: ShotChartRange) => {
    setChartRange(value)
    setSelectedHistorySecond(null)
    log.info('extraction chart range changed', { shotId: shotTiming.shotId, value })
  }
  const completionReason = shotTiming.stopReason
    ? t(`extraction.endReason.${shotTiming.stopReason}`, {
      defaultValue: t('extraction.endReason.other', { reason: shotTiming.stopReason }),
    })
    : t('extraction.endReason.unknown')
  const telemetrySnapshot = finishedSnapshot ?? snapshot
  const stop = async () => {
    if (stopping) return
    setStopping(true)
    setStopError(false)
    try {
      await client.setMachineState('idle')
    } catch (error) {
      log.error('stop extraction failed', {
        error: String(error),
        state: snapshot.state,
        substate: snapshot.substate,
      })
      setStopError(true)
    } finally {
      setStopping(false)
    }
  }

  const loadShare = async () => {
    const shotId = shotTiming.shotId
    if (shareDetail && shotId !== null && shareDetail.id === shotId) {
      setShareLoadState('idle')
      return
    }
    if (shareLoadState === 'loading') return
    const request = ++shareRequest.current
    if (!shotId) {
      setShareDetail(null)
      setShareLoadState('unavailable')
      log.warn('extraction share unavailable without shot id')
      return
    }
    setShareDetail(null)
    setShareLoadState('loading')
    log.info('extraction share shot loading', { shotId })
    try {
      const detail = await client.getShot(shotId)
      if (request !== shareRequest.current) return
      setShareDetail(detail)
      setShareLoadState('idle')
      log.info('extraction share shot loaded', { shotId, measurementCount: detail.measurements.length })
    } catch (error) {
      if (request !== shareRequest.current) return
      setShareLoadState('error')
      log.error('extraction share shot load failed', { shotId, error: String(error) })
    }
  }
  const openShare = () => {
    setShareOpen(true)
    log.info('extraction share opened', { shotId: shotTiming.shotId })
    void loadShare()
  }

  useEffect(() => {
    shareRequest.current += 1
    setShareOpen(false)
    setShareDetail(null)
    setShareLoadState('idle')
    return () => { shareRequest.current += 1 }
  }, [finished, shotTiming.shotId])

  const officialWorkflowProfile = workflow
    ? profiles.find((record) => record.isDefault && record.profile.title === workflow.profile.title)
    : undefined
  const workflowProfileTitle = officialWorkflowProfile
    ? displayProfileTitle(officialWorkflowProfile, i18n.language)
    : workflow?.profile.title

  if (snapshot.state === 'needsWater' || snapshot.state === 'error') {
    const needsWater = snapshot.state === 'needsWater'
    return (
      <main
        className="extraction-shell exception-shell"
        style={drinkThemeStyle({
          themeColor: themeColor ?? DEFAULT_DRINK_THEME.themeColor,
          accentColor: accentColor ?? DEFAULT_DRINK_THEME.accentColor,
        })}
      >
        <StatusBar>
          <span className={`connection-label ${connection.phase}`} role="status" aria-live="polite">
            <i aria-hidden="true" />{t(`extraction.connection.${connection.phase}`, { attempt: connection.attempt })}
          </span>
        </StatusBar>
        <section className="exception-panel" role="alert">
          <div className="exception-symbol" aria-hidden="true">
            {needsWater
              ? <svg viewBox="0 0 24 24"><path d="M12 2.5S5.5 9.4 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 9.4 12 2.5 12 2.5Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              : <AlertCircleIcon />}
          </div>
          <h1>{t(needsWater ? 'extraction.needsWaterTitle' : 'extraction.errorTitle')}</h1>
          <p>{t(needsWater ? 'extraction.needsWaterHint' : 'extraction.errorHint')}</p>
          <button type="button" className="stop-button extraction-return" onClick={onReturn}>
            <ChevronLeftIcon />
            {returnLabel}
          </button>
        </section>
      </main>
    )
  }

  return (
    <main
      className={`extraction-shell${snapshot.substate === 'pouringDone' ? ' is-finished' : ''}`}
      style={drinkThemeStyle({
        themeColor: themeColor ?? DEFAULT_DRINK_THEME.themeColor,
        accentColor: accentColor ?? DEFAULT_DRINK_THEME.accentColor,
      })}
    >
      {connection.phase !== 'connected' && (
        <p className="connection-warning" role="alert">
          {t(`extraction.${connection.phase}`, { attempt: connection.attempt })}
        </p>
      )}
      <header className="extraction-summary">
        <div className="extraction-title">
          <div className="page-header extraction-title-header">
            <BackButton className="back-button" label={returnLabel} onClick={onReturn} />
            <div className="extraction-title-copy"><h1>{workflow?.name ?? t('common.loading')}</h1></div>
            <div className="extraction-device-statuses">
              <span
                className={`connection-label ${scaleConnected === null ? 'loading' : scaleConnected ? 'connected' : 'offline'}`}
                role="status"
                aria-live="polite"
              >
                <i aria-hidden="true" />{t(`extraction.scaleConnection.${scaleConnected === null ? 'unknown' : scaleConnected ? 'connected' : 'disconnected'}`)}
              </span>
              <span className={`connection-label ${connection.phase}`} role="status" aria-live="polite">
                <i aria-hidden="true" />{t(`extraction.connection.${connection.phase}`, { attempt: connection.attempt })}
              </span>
            </div>
          </div>
          <span>{sourceLabel ?? workflowProfileTitle ?? '--'}</span>
          {(snapshot.state === 'preheating' || snapshot.substate === 'preparingForShot') && (
            <p className="extraction-state-hint">{t('extraction.preheatingHint')}</p>
          )}
        </div>
        <div className="extraction-summary-metrics">
          <MetricTile
            label={t('extraction.temperature')}
            value={decimal(telemetrySnapshot.groupTemperature)}
            unit={telemetrySnapshot.groupTemperature !== undefined && telemetrySnapshot.groupTemperature !== null ? '°C' : undefined}
          />
          <MetricTile
            label={t('extraction.pressure')}
            value={decimal(telemetrySnapshot.pressure)}
            unit={telemetrySnapshot.pressure !== undefined && telemetrySnapshot.pressure !== null ? 'bar' : undefined}
          />
          <MetricTile
            label={t('extraction.flow')}
            value={decimal(telemetrySnapshot.flow)}
            unit={telemetrySnapshot.flow !== undefined && telemetrySnapshot.flow !== null ? 'ml/s' : undefined}
          />
          <MetricTile label={t('extraction.duration')} value={duration(displayedDuration)} />
          <MetricTile
            label={t('extraction.yield')}
            value={decimal(metrics.actualYield?.grams)}
            unit={metrics.actualYield ? 'g' : undefined}
            note={metrics.actualYield
              ? metrics.actualYield.source === 'manual' && <small className="metric-note">{t('extraction.manualYield')}</small>
              : <small className="metric-note">{t(scaleConnected === false ? 'extraction.scaleDisconnected' : 'extraction.noScaleData')}</small>}
          />
        </div>
        <span
          className={`live-state${finished ? ' finished' : ''}`}
          role="status"
          aria-label={finished ? t('extraction.finished') : snapshot.state === 'preheating' ? t('machine.preheating') : t('extraction.extracting')}
        ><i aria-hidden="true" /></span>
      </header>
      {loadError && <p className="extraction-error" role="alert">{t('extraction.loadFailed')}</p>}
      <section className="extraction-chart-panel" aria-label={t('extraction.liveChart')}>
        <div className="extraction-chart-top">
          <div className="extraction-phase-track">
            {workflow?.profile.steps.filter((_step, index) => (
              shotTiming.stages.length === 0 || shotTiming.stages.some((stage) => stage.frame === index)
            )).map((step) => {
              const index = workflow.profile.steps.indexOf(step)
              return <span className={!finished && step === currentStep ? 'active' : ''} key={`${index}-${step.name}`}><i>{index + 1}</i>{formatProfileStepName(step.name, t)}</span>
            })}
          </div>
          <div className="chart-header-controls">
            <ChartLegend />
          </div>
        </div>
        <div className="extraction-chart-stage">
          <span className="chart-unit">bar / ml/s / g/s</span>
          <ShotChartRangeView
            steps={workflow?.profile.steps ?? []}
            plan={displayedPlan}
            frames={frames}
            temperatureField="groupTemperature"
            scaleFrames={scaleFrames}
            startTimestamp={firstPlottedFrame?.timestamp ?? null}
            endTimestamp={shotTiming.stoppedAt}
            timeRange={displayedRange}
            onRangeChange={changeChartRange}
            canShowFullPlan={displayedPlan !== null}
            canShowActual={hasActualSamples}
            allowRangeSwitch={finished}
            resetKey={shotTiming.shotId ?? 'untracked-shot'}
            stageBoundaries={shotTiming.stages}
            interactive={finished}
            selectedElapsed={selectedHistorySecond}
            onSelectTime={setSelectedHistorySecond}
          />
          {!hasActualSamples && displayedPlan === null && workflow !== null && (
            <p className="chart-empty" role="status">{t('extraction.noCurveData')}</p>
          )}
          {finished && selectedHistorySecond !== null && <ShotHistoryReadout
            selectedElapsed={selectedHistorySecond}
            historyStart={historyStart}
            frames={frames}
            scaleFrames={scaleFrames}
          />}
        </div>
      </section>
      {stopError && <p className="extraction-error" role="alert">{t('extraction.stopFailed')}</p>}
      <footer className="extraction-footer">
        <ShotStageCards
          key={shotTiming.shotId ?? 'untracked-shot'}
          steps={workflow?.profile.steps ?? []}
          stages={shotTiming.stages}
          frames={frames}
          scaleFrames={scaleFrames}
          finished={finished}
          hasShotTiming={shotTiming.shotId !== null}
          activeFrame={currentFrame}
          fallbackTimestamp={shotTiming.stoppedAt ?? snapshot.timestamp}
          actualWeight={metrics.actualYield?.grams}
        />
        {finished ? (
          <section className="extraction-complete" aria-live="polite">
            <span className="completion-title"><CheckCircleIcon />{completionReason}</span>
            <div className="save-actions extraction-share-actions">
              <button
                ref={shareTriggerRef}
                type="button"
                className="text-button wizard-action history-share-trigger"
                aria-label={t('historyShare.dialogTitle')}
                aria-haspopup="dialog"
                title={t('historyShare.dialogTitle')}
                onClick={openShare}
              ><ShareIcon /><span>{t('historyShare.action')}</span></button>
              <button
                ref={reportTriggerRef}
                type="button"
                className="text-button history-report-trigger extraction-report-trigger"
                aria-haspopup="dialog"
                disabled={!workflow}
                onClick={() => {
                  setReportOpen(true)
                  log.info('extraction stage report opened', {
                    shotId: shotTiming.shotId,
                    stageCount: shotTiming.stages.length,
                    measurementCount: reportMeasurements.length,
                  })
                }}
              >{t('history.viewStageReport')}</button>
            </div>
            <small>{t('extraction.returnHint')}</small>
          </section>
        ) : (
          <button type="button" className="stop-button" disabled={stopping} onClick={() => void stop()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" fill="currentColor" /></svg>
            {stopping ? t('extraction.stopping') : t('extraction.stop')}
          </button>
        )}
      </footer>
      {finished && reportOpen && workflow && <StageReportDialog
        profile={workflow.profile}
        measurements={reportMeasurements}
        replay={shotTiming}
        triggerRef={reportTriggerRef}
        onClose={() => {
          setReportOpen(false)
          log.info('extraction stage report closed', { shotId: shotTiming.shotId })
        }}
      />}
      {finished && shareOpen && <HistoryShare
        client={client}
        detail={shareDetail}
        pageBackground={themeColor}
        chartRange={completedRange}
        subjectName={workflow?.name ?? sourceLabel ?? t('extraction.finished')}
        triggerRef={shareTriggerRef}
        sourceState={shareDetail ? 'ready' : shareLoadState === 'idle' ? 'loading' : shareLoadState}
        onRetrySource={() => { void loadShare() }}
        onClose={() => {
          setShareOpen(false)
          log.info('extraction share closed', { shotId: shotTiming.shotId })
        }}
      />}
    </main>
  )
}
