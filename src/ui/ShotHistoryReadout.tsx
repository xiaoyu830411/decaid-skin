import { useTranslation } from 'react-i18next'
import type { ScaleSnapshot } from '../decaid/client'
import { formatShotDecimal as decimal, formatShotDuration as duration } from '../shots/format'
import type { ShotChartFrame } from './ShotChart'

interface ShotHistoryReadoutProps {
  selectedElapsed: number
  historyStart: number
  frames: ShotChartFrame[]
  scaleFrames: ScaleSnapshot[]
}

export function ShotHistoryReadout({ selectedElapsed, historyStart, frames, scaleFrames }: ShotHistoryReadoutProps) {
  const { t } = useTranslation()
  const cutoff = historyStart + selectedElapsed * 1000
  const machine = frames.reduce<ShotChartFrame | undefined>((latest, frame) => {
    const timestamp = Date.parse(frame.timestamp ?? '')
    return (frame.substate === 'preinfusion' || frame.substate === 'pouring')
      && Number.isFinite(timestamp) && timestamp <= cutoff ? frame : latest
  }, undefined)
  const scale = scaleFrames.reduce<ScaleSnapshot | undefined>((latest, frame) => {
    const timestamp = Date.parse(frame.timestamp)
    return Number.isFinite(timestamp) && timestamp <= cutoff ? frame : latest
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
