import { useTranslation } from 'react-i18next'
import type { RefObject } from 'react'
import { CloseIcon } from './icons'
import { useModalFocus } from './useModalFocus'

interface PhoneEntryDialogProps {
  qrSvg: string
  busy: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
}

export function PhoneEntryDialog({ qrSvg, busy, triggerRef, onCancel }: PhoneEntryDialogProps) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel, closeDisabled: busy })

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onCancel() }}>
      <section
        ref={dialogRef}
        className="library-dialog share-dialog dialog-scrollable"
        role="dialog"
        aria-modal="true"
        aria-labelledby="phone-entry-title"
        aria-describedby="phone-entry-description"
      >
        <header className="library-header">
          <div><h2 id="phone-entry-title">{t('wizard.phoneEntry')}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t('wizard.phoneEntryClose')} disabled={busy} onClick={onCancel}><CloseIcon /></button>
        </header>
        <p id="phone-entry-description" className="confirm-description">{t('wizard.phoneEntryHint')}</p>
        <div className="share-qr">
          {/* svg 由 qrcode 库按本机录入 URL 生成，不含外部输入。 */}
          <div className="share-qr-code" role="img" aria-label={t('wizard.phoneEntryQr')} dangerouslySetInnerHTML={{ __html: qrSvg }} />
          <small role="status">{t('wizard.phoneEntryWaiting')}</small>
        </div>
      </section>
    </div>
  )
}
