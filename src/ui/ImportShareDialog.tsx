import { useTranslation } from 'react-i18next'
import type { RefObject } from 'react'
import { CloseIcon, QrCodeIcon, UploadIcon } from './icons'
import { useModalFocus } from './useModalFocus'

interface ImportShareDialogProps {
  /** choose=选择导入方式；qr=等待手机回传分享文件。 */
  stage: 'choose' | 'qr'
  busy: boolean
  /** 发起手机导入失败时的提示，显示在选项态。 */
  error: string
  qrSvg: string | null
  /** 文案前缀：wizard.import=饮品导入；free.import=曲线导入。键名保持一致。 */
  i18nPrefix?: string
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onChooseLocal: () => void
  onChooseQr: () => void
}

export function ImportShareDialog({ stage, busy, error, qrSvg, i18nPrefix = 'wizard.import', triggerRef, onClose, onChooseLocal, onChooseQr }: ImportShareDialogProps) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose, closeDisabled: busy })

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose() }}>
      <section
        ref={dialogRef}
        className="library-dialog share-dialog dialog-scrollable"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-share-title"
        aria-describedby="import-share-description"
      >
        <header className="library-header">
          <div><h2 id="import-share-title">{t(`${i18nPrefix}Share`)}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t(`${i18nPrefix}Close`)} disabled={busy} onClick={onClose}><CloseIcon /></button>
        </header>
        <p id="import-share-description" className="confirm-description">{t(`${i18nPrefix}DialogHint`)}</p>
        {error && <p className="library-save-error" role="alert">{error}</p>}
        {stage === 'choose' ? (
          <div className="share-options">
            <button type="button" className="text-button share-option" disabled={busy} onClick={onChooseLocal}>
              <UploadIcon />
              <span>{t(`${i18nPrefix}ChooseLocal`)}</span>
              <small>{t(`${i18nPrefix}ChooseLocalHint`)}</small>
            </button>
            <button type="button" className="text-button share-option" disabled={busy} onClick={onChooseQr}>
              <QrCodeIcon />
              <span>{t(`${i18nPrefix}ChooseQr`)}</span>
              <small>{t(`${i18nPrefix}ChooseQrHint`)}</small>
            </button>
          </div>
        ) : qrSvg ? (
          <div className="share-qr">
            {/* svg 由 qrcode 库按本机导入 URL 生成，不含外部输入。 */}
            <div className="share-qr-code" role="img" aria-label={t(`${i18nPrefix}QrCode`)} dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <small role="status">{t(`${i18nPrefix}Waiting`)}</small>
          </div>
        ) : null}
      </section>
    </div>
  )
}
