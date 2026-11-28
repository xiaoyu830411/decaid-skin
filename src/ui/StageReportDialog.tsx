import { useId, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileData } from '../decaid/profile'
import { calculateStageReport, type StageReportMeasurement, type StageReportSample } from '../shots/stageReport'
import type { ShotReplayTiming } from '../shots/replay'
import { formatProfileStepName } from './ShotStageCards'
import { formatStageEndReason } from './stageEndReason'
import { useModalFocus } from './useModalFocus'

interface StageReportDialogProps {
  profile: ProfileData
  measurements: StageReportMeasurement[]
  replay: ShotReplayTiming
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
}

function number(value: number | null, precision: number): string {
  return value === null ? '-' : value.toFixed(precision)
}

function actualTarget(actual: number | null, target: number | null, precision: number): string {
  return `${number(actual, precision)}(${number(target, precision)})`
}

export function StageReportDialog({ profile, measurements, replay, triggerRef, onClose }: StageReportDialogProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose })
  const frames = measurements.map((measurement) => measurement.machine)
  const scaleFrames = measurements.flatMap((measurement) => measurement.scale ? [measurement.scale] : [])

  const row = (label: string, start: string, average: string, end: string) => (
    <tr key={label}><th scope="row">{label}</th><td>{start}</td><td>{average}</td><td>{end}</td></tr>
  )
  const sampleRows = (start: StageReportSample | null, average: StageReportSample | null, end: StageReportSample | null, temperatureTarget: number) => [
    row(t('history.reportMetrics.time'), number(start?.elapsedSeconds ?? null, 0), number(average?.elapsedSeconds ?? null, 0), number(end?.elapsedSeconds ?? null, 0)),
    row(t('history.reportMetrics.temperature'), actualTarget(start?.temperatureC ?? null, temperatureTarget, 0), actualTarget(average?.temperatureC ?? null, temperatureTarget, 0), actualTarget(end?.temperatureC ?? null, temperatureTarget, 0)),
    row(t('history.reportMetrics.pressure'), actualTarget(start?.pressureBar ?? null, start?.targetPressureBar ?? null, 2), actualTarget(average?.pressureBar ?? null, average?.targetPressureBar ?? null, 2), actualTarget(end?.pressureBar ?? null, end?.targetPressureBar ?? null, 2)),
    row(t('history.reportMetrics.flow'), actualTarget(start?.flowMlPerSecond ?? null, start?.targetFlowMlPerSecond ?? null, 2), actualTarget(average?.flowMlPerSecond ?? null, average?.targetFlowMlPerSecond ?? null, 2), actualTarget(end?.flowMlPerSecond ?? null, end?.targetFlowMlPerSecond ?? null, 2)),
    row(t('history.reportMetrics.weight'), number(start?.weightGrams ?? null, 1), number(average?.weightGrams ?? null, 1), number(end?.weightGrams ?? null, 1)),
  ]

  return (
    <div className="library-backdrop stage-report-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section ref={dialogRef} className="library-dialog stage-report-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="stage-report-header">
          <div><h2 id={titleId}>{t('history.reportTitle')}</h2></div>
          <span>{t('history.reportHint')}</span>
        </header>
        <div className="stage-report-content">
          {replay.stages.length === 0 && <p className="history-empty">{t('history.reportEmpty')}</p>}
          {replay.stages.flatMap((stage, index) => {
            const step = profile.steps[stage.frame]
            if (!step) return []
            const data = calculateStageReport(measurements, stage, replay.startedAt)
            const name = formatProfileStepName(step.name, t)
            const label = t('history.reportStage', { index: index + 1, name })
            return <section className="stage-report-stage" aria-label={label} key={`${index}-${stage.frame}`}>
              <header><span>{index + 1}</span><h3>{name}<small>{step.name}</small></h3><b>{t('history.reportDuration', { value: data.durationSeconds ?? '-' })}</b></header>
              <p className="stage-report-reason">{formatStageEndReason(stage, profile.steps, frames, scaleFrames, t)}</p>
              <table aria-label={t('history.reportData', { index: index + 1 })}>
                <thead><tr><th scope="col">{t('history.reportDataLabel')}</th><th scope="col">{t('history.reportStart')}</th><th scope="col">{t('history.reportAverage')}</th><th scope="col">{t('history.reportEnd')}</th></tr></thead>
                <tbody>{sampleRows(data.start, data.average, data.end, step.temperature)}</tbody>
              </table>
            </section>
          })}
        </div>
        <footer className="stage-report-footer"><button type="button" className="text-button" autoFocus onClick={onClose}><span className="stage-report-close-label">{t('history.closeReport')}</span></button></footer>
      </section>
    </div>
  )
}
