import { useTranslation } from 'react-i18next'

export function SystemManualPanel() {
  const { t } = useTranslation()
  const links = [
    { id: 'guide', href: 'https://decentespresso.com/doc/quickstart/' },
    { id: 'contact', href: 'https://decentespresso.com/support/submit' },
  ] as const
  return <>
    <h2>{t('system.manual')}</h2>
    <p>{t('system.manualHint')}</p>
    <div className="system-manual-links">
      {links.map((link) => <a key={link.id} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={t(`system.manualActions.${link.id}`)}>
        <span><strong>{t(`system.manualLinks.${link.id}`)}</strong><small>{t(`system.manualDescriptions.${link.id}`)}</small></span><span aria-hidden="true">↗</span>
      </a>)}
    </div>
  </>
}
