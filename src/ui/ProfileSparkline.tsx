import { useTranslation } from 'react-i18next'
import type { ProfileData } from '../decaid/profile'
import { profileDuration, targetPath } from './profileChart'

interface ProfileSparklineProps {
  profile: ProfileData
  color: string
}

export function ProfileSparkline({ profile, color }: ProfileSparklineProps) {
  const { t } = useTranslation()
  const duration = profileDuration(profile)
  const count = profile.steps.length
  return (
    <svg
      className="curve-mini profile-sparkline"
      viewBox="0 0 720 260"
      fill="none"
      role="img"
      aria-label={t('home.curveLabel', { name: profile.title, count, seconds: duration })}
      preserveAspectRatio="none"
    >
      <path d="M0 244H720" stroke="currentColor" strokeOpacity=".12" strokeWidth="2" />
      <path
        className="flow-path"
        d={targetPath(profile.steps, 'flow', 5)}
        stroke={color}
        strokeOpacity=".48"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="7 9"
      />
      <path
        className="pressure-path"
        d={targetPath(profile.steps, 'pressure', 12)}
        stroke={color}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
