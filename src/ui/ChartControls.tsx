import { useTranslation } from 'react-i18next'
import type { ShotChartRange } from '../shots/chartRange'
import { ChevronLeftIcon, ChevronRightIcon } from './icons'

export function ChartLegend({ planOnly = false }: { planOnly?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="chart-legend" aria-label={t('extraction.chartLegend')}>
      <span className="legend-flow">{t('extraction.flow')}</span>
      <span className="legend-pressure">{t('extraction.pressure')}</span>
      <span className="legend-temperature">°C</span>
      {!planOnly && <span className="legend-output">{t('extraction.outputFlow')}</span>}
      {!planOnly && <span className="legend-actual">{t('extraction.actual')}</span>}
      <span className="legend-plan-target">{t('extraction.planTarget')}</span>
      {!planOnly && <span className="legend-machine-target">{t('extraction.machineTarget')}</span>}
    </div>
  )
}

interface ChartRangeArrowProps {
  value: ShotChartRange
  onChange(value: ShotChartRange): void
  canShowFullPlan: boolean
  canShowActual: boolean
  busy?: boolean
}

export function ChartRangeArrow({
  value,
  onChange,
  canShowFullPlan,
  canShowActual,
  busy = false,
}: ChartRangeArrowProps) {
  const { t } = useTranslation()
  if (value === 'actual' && !canShowFullPlan) return null
  if (value === 'fullPlan' && !canShowActual) return null
  const target = value === 'actual' ? 'fullPlan' : 'actual'
  const label = t(target === 'fullPlan' ? 'extraction.showFullPlan' : 'extraction.showActualRange')
  return (
    <button
      type="button"
      className="chart-range-arrow"
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={() => onChange(target)}
    >
      {target === 'fullPlan' ? <ChevronLeftIcon /> : <ChevronRightIcon />}
    </button>
  )
}
