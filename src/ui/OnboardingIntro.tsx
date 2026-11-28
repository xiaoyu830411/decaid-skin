import { useTranslation } from 'react-i18next'
import { GroupHeadDiagram } from './GroupHeadDiagram'
import { ChevronRightIcon } from './icons'

interface OnboardingIntroProps {
  onComplete: () => void
  saving?: boolean
  error?: string
}

export function OnboardingIntro({ onComplete, saving = false, error }: OnboardingIntroProps) {
  const { t } = useTranslation()
  return (
    <main className="onboarding-shell onboarding-intro">
      <div className="intro-content">
        <figure className="intro-visual">
          <GroupHeadDiagram />
          <figcaption className="intro-caption">{t('onboarding.caption')}</figcaption>
        </figure>
      </div>
      {error && <p role="alert" className="onboarding-error">{error}</p>}
      <footer className="onboarding-footer intro-footer">
        <p>
          <span>1</span>{t('onboarding.stepScreen')}
          <span>2</span>{t('onboarding.stepGroupHead')}
        </p>
        <button
          type="button"
          className="onboarding-next onboarding-intro-next"
          disabled={saving}
          aria-busy={saving}
          onClick={onComplete}
        >
          {saving ? t('onboarding.saving') : t('onboarding.start')}
          <ChevronRightIcon />
        </button>
      </footer>
    </main>
  )
}
