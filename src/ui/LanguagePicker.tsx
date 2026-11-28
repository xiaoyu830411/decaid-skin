import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LanguageCode, LanguageOption } from '../i18n/languageStore'
import { ChevronRightIcon } from './icons'

interface LanguagePickerProps {
  languages: LanguageOption[]
  onConfirm: (code: LanguageCode) => void
  saving?: boolean
  error?: string
}

export function LanguagePicker({ languages, onConfirm, saving = false, error }: LanguagePickerProps) {
  const { t, i18n } = useTranslation()
  const [selected, setSelected] = useState<LanguageCode | null>(null)
  return (
    <main className="onboarding-shell language-shell language-picker">
      <section className="language-content">
        <h1>{t('language.title')}</h1>
        <p>{t('language.subtitle')}</p>
        <ul className="language-list" aria-label={t('language.title')}>
          {languages.map((l) => (
            <li key={l.code}>
              <button
                type="button"
                className={selected === l.code ? 'selected' : ''}
                aria-selected={selected === l.code}
                disabled={saving}
                onClick={() => {
                  setSelected(l.code)
                  void i18n.changeLanguage(l.code)
                }}
              >
                <span>{l.nativeName}</span>
                {selected === l.code && (
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {error && <p role="alert" className="onboarding-error">{error}</p>}
      <footer className="onboarding-footer language-footer">
        <span />
        <button
          type="button"
          className="onboarding-next onboarding-language-next confirm"
          disabled={selected === null || saving}
          aria-busy={saving}
          onClick={() => {
            if (selected) onConfirm(selected)
          }}
        >
          {saving ? t('onboarding.saving') : t('language.confirm')}
          <ChevronRightIcon />
        </button>
      </footer>
    </main>
  )
}
