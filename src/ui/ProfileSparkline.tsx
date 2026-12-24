import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileData } from '../decaid/profile'
import { buildPlanDisplaySeries, buildPlanSeries } from '../profiles/plan'
import { planPath, profileDuration } from './profileChart'

interface ProfileSparklineProps {
  profile: ProfileData
  /** @deprecated 计划通道固定使用 --chart-pressure / --chart-flow；暂留可选 prop 兼容尚未移除传参的调用方。 */
  color?: string
}

export function ProfileSparkline({ profile }: ProfileSparklineProps) {
  const { t } = useTranslation()
  const duration = profileDuration(profile)
  const count = profile.steps.length
  const plan = useMemo(() => buildPlanSeries(profile.steps), [profile.steps])
  const displayPlan = useMemo(() => buildPlanDisplaySeries(plan), [plan])
  return (
    <svg
      className="curve-mini profile-sparkline"
      viewBox="0 0 720 260"
      fill="none"
      role="img"
      aria-label={t('home.curveLabel', { name: profile.title, count, seconds: duration })}
      preserveAspectRatio="none"
    >
      <path
        className="flow-path"
        d={planPath(displayPlan, 'flow', 5)}
        stroke="var(--chart-flow)"
        strokeOpacity=".32"
        strokeWidth="1.4"
        strokeDasharray="10 6"
        vectorEffect="non-scaling-stroke"
      />
      <path
        className="pressure-path"
        d={planPath(displayPlan, 'pressure', 12)}
        stroke="var(--chart-pressure)"
        strokeOpacity=".32"
        strokeWidth="1.6"
        strokeDasharray="10 6"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
