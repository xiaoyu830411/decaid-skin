import { useTranslation } from 'react-i18next'
import { formatShotDecimal as decimal, formatShotDuration as duration } from '../shots/format'
import type { ShotChartFrame, ShotChartScaleFrame } from './ShotChart'

interface ShotHistoryReadoutProps {
  selectedElapsed: number
  historyStart: number
  frames: ShotChartFrame[]
  scaleFrames: ShotChartScaleFrame[]
}

export function ShotHistoryReadout({ selectedElapsed, historyStart, frames, scaleFrames }: ShotHistoryReadoutProps) {
  const { t } = useTranslation()
  const elapsedSeconds = (frame: ShotChartFrame | ShotChartScaleFrame) => Number.isFinite(frame.elapsedMs)
    ? (frame.elapsedMs as number) / 1000
    : (Date.parse(frame.timestamp ?? '') - historyStart) / 1000
  const machine = frames.reduce<ShotChartFrame | undefined>((latest, frame) => {
    const elapsed = elapsedSeconds(frame)
    return (frame.substate === 'preinfusion' || frame.substate === 'pouring')
      && Number.isFinite(elapsed) && elapsed <= selectedElapsed ? frame : latest
  }, undefined)
  const scale = scaleFrames.reduce<ShotChartScaleFrame | undefined>((latest, frame) => {
    const elapsed = elapsedSeconds(frame)
    return Number.isFinite(elapsed) && elapsed <= selectedElapsed ? frame : latest
  }, undefined)

  return (
    <section className="shot-history-readout" aria-label={t('extraction.historySample')} aria-live="polite">
      <strong>{t('extraction.historyTime', { value: duration(selectedElapsed) })}</strong>
      <div>
        <span>{t('extraction.pressure')}<b>{decimal(machine?.pressure)}{typeof machine?.pressure === 'number' ? ' bar' : ''}</b></span>
        <span>{t('extraction.flow')}<b>{decimal(machine?.flow)}{typeof machine?.flow === 'number' ? ' ml/s' : ''}</b></span>
        <span>{t('extraction.temperature')}<b>{decimal(machine?.mixTemperature)}{typeof machine?.mixTemperature === 'number' ? '°C' : ''}</b></span>
        <span>{t('extraction.yield')}<b>{decimal(scale?.weight)}{typeof scale?.weight === 'number' ? ' g' : ''}</b></span>
      </div>
    </section>
  )
}
