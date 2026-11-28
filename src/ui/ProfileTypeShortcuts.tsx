import { useTranslation } from 'react-i18next'
import type { ProfileData } from '../decaid/client'

interface ProfileTypeShortcutsProps {
  types: readonly ProfileData['beverage_type'][]
  query: string
  onSearch: (query: string) => void
}

export function ProfileTypeShortcuts({ types, query, onSearch }: ProfileTypeShortcutsProps) {
  const { t } = useTranslation()
  const allLabel = t('wizard.allTypes')
  return (
    <div className="profile-type-shortcuts" role="group" aria-label={t('wizard.profileTypeShortcuts')}>
      <button
        type="button"
        className="profile-type-shortcut"
        aria-pressed={query.trim() === ''}
        onClick={() => onSearch('')}
      >
        <span className="profile-type-shortcut-visual">{allLabel}</span>
      </button>
      {types.map((type) => {
        const label = t(`wizard.beverage.${type}`)
        return (
          <button
            key={type}
            type="button"
            className="profile-type-shortcut"
            aria-pressed={query.trim() === label}
            onClick={() => onSearch(label)}
          >
            <span className="profile-type-shortcut-visual">{label}</span>
          </button>
        )
      })}
    </div>
  )
}
