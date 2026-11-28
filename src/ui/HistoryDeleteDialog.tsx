import { useRef, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { CloseIcon, TrashIcon } from './icons'
import { useModalFocus } from './useModalFocus'

interface HistoryDeleteDialogProps {
  deleting: boolean
  failed: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onConfirm: () => Promise<void>
}

export function HistoryDeleteDialog({ deleting, failed, triggerRef, onCancel, onConfirm }: HistoryDeleteDialogProps) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel, closeDisabled: deleting })
  const titleId = useRef('history-delete-title')

  return (
    <div className="library-backdrop" onMouseDown={(event) => {
      if (!deleting && event.target === event.currentTarget) onCancel()
    }}>
      <section ref={dialogRef} className="library-dialog confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby={titleId.current}>
        <header className="library-header">
          <div><h2 id={titleId.current}>{t('history.deleteTitle')}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t('history.keepRecord')} disabled={deleting} onClick={onCancel}><CloseIcon /></button>
        </header>
        <p>{t('history.deleteDescription')}</p>
        {failed && <p className="form-error" role="alert">{t('history.deleteFailed')}</p>}
        <footer className="library-footer"><span /><div className="save-actions">
          <button type="button" className="text-button wizard-action" autoFocus disabled={deleting} onClick={onCancel}>{t('history.keepRecord')}</button>
          <button type="button" className="text-button wizard-action confirm-danger" disabled={deleting} onClick={() => void onConfirm()}>
            <TrashIcon />{deleting ? t('history.deleting') : t('history.confirmDelete')}
          </button>
        </div></footer>
      </section>
    </div>
  )
}
