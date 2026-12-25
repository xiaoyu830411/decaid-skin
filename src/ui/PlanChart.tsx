import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileData } from '../decaid/profile'
import { buildPlanSeries } from '../profiles/plan'
import { ChartLegend } from './ChartControls'
import { ShotChart } from './ShotChart'

interface PlanChartProps {
  profile: ProfileData
  regionLabel: string
  invalidMessage: string
  className?: string
}

export function PlanChart({ profile, regionLabel, invalidMessage, className = '' }: PlanChartProps) {
  const { t } = useTranslation()
  const plan = useMemo(() => buildPlanSeries(profile.steps), [profile.steps])
  return (
    <section className={`plan-chart-region ${className}`.trim()} aria-label={regionLabel}>
      <div className="plan-chart-legend"><ChartLegend planOnly /></div>
      {plan ? (
        <ShotChart
          steps={profile.steps}
          plan={plan}
          planTargetStyle="solid"
          frames={[]}
          timeRange="fullPlan"
          ariaLabel={t('extraction.planChart')}
          viewBoxHeight={360}
        />
      ) : (
        <p className="chart-empty" role="status">{invalidMessage}</p>
      )}
    </section>
  )
}
