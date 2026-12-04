import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useModalFocus } from './useModalFocus'

interface MissingProfileDialogProps {
  onBind: () => void
  onDismiss: () => void
}

export function MissingProfileDialog({ onBind, onDismiss }: MissingProfileDialogProps) {
  const { t } = useTranslation()
  const triggerRef = useRef<HTMLElement | null>(null)
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onDismiss })

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onDismiss() }}>
      <section
        ref={dialogRef}
        className="library-dialog confirm-dialog missing-profile-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="missing-profile-title"
        aria-describedby="missing-profile-description"
      >
        <header className="library-header">
          <div><h2 id="missing-profile-title">{t('home.profileMissing.title')}</h2></div>
        </header>
        <p id="missing-profile-description" className="confirm-description">{t('home.profileMissing.description')}</p>
        <footer className="library-footer confirm-footer">
          <button type="button" className="text-button confirm-keep" autoFocus onClick={onDismiss}>{t('home.profileMissing.dismiss')}</button>
          <button type="button" className="text-button" onClick={onBind}>{t('home.profileMissing.bindNow')}</button>
        </footer>
      </section>
    </div>
  )
}
