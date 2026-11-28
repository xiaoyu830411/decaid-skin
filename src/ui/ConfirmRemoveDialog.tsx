import { useTranslation } from 'react-i18next'
import type { RefObject } from 'react'
import { resolveDrinkContent, type Drink } from '../drinks/model'
import { CloseIcon, TrashIcon } from './icons'
import { useModalFocus } from './useModalFocus'
import { DrinkArtwork } from './DrinkArtwork'

interface ConfirmRemoveDialogProps {
  drink: Drink
  saving: boolean
  saveError: boolean
  errorMessage?: string
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onConfirm: () => Promise<void>
}

export function ConfirmRemoveDialog({ drink, saving, saveError, errorMessage, triggerRef, onCancel, onConfirm }: ConfirmRemoveDialogProps) {
  const { t, i18n } = useTranslation()
  const content = resolveDrinkContent(drink, i18n.language)
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel, closeDisabled: saving })

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (!saving && event.target === event.currentTarget) onCancel() }}>
      <section
        ref={dialogRef}
        className="library-dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-remove-title"
        aria-describedby="confirm-remove-description"
      >
        <header className="library-header">
          <div><h2 id="confirm-remove-title">{t('organize.removeTitle', { name: content.name })}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t('organize.cancelRemove')} disabled={saving} onClick={onCancel}><CloseIcon /></button>
        </header>
        <p id="confirm-remove-description" className="confirm-description">{t('organize.removeDescription')}</p>
        <div className="confirm-drink">
          <DrinkArtwork drink={drink} alt="" className="confirm-artwork" />
          <div><strong>{content.name}</strong><span>{drink.profileId} · {drink.doseGrams}g / {drink.yieldGrams}g</span></div>
        </div>
        {saveError && <p className="library-save-error" role="alert">{errorMessage ?? t('organize.saveFailed')}</p>}
        <footer className="library-footer confirm-footer">
          <button type="button" className="text-button confirm-keep" autoFocus disabled={saving} onClick={onCancel}>{t('organize.keepDrink')}</button>
          <button type="button" className="text-button confirm-danger" disabled={saving} onClick={() => { void onConfirm() }}><TrashIcon />{t('organize.confirmRemove')}</button>
        </footer>
      </section>
    </div>
  )
}
