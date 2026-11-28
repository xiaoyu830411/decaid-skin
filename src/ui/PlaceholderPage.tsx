import { useTranslation } from 'react-i18next'
import { BackButton } from './BackButton'

interface PlaceholderPageProps {
  title: string
  onBack: () => void
  backLabel?: string
}

export function PlaceholderPage({ title, onBack, backLabel }: PlaceholderPageProps) {
  const { t } = useTranslation()
  return (
    <main className="placeholder-page">
      <header className="page-header">
        <BackButton className="back-button" label={backLabel ?? t('common.backHome')} showLabel onClick={onBack} />
        <h1>{title}</h1>
      </header>
      <p className="placeholder-message">{t('common.notImplemented')}</p>
    </main>
  )
}
