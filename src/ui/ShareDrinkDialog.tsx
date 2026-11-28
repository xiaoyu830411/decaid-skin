import { useTranslation } from 'react-i18next'
import type { RefObject } from 'react'
import { CloseIcon, DownloadIcon, QrCodeIcon } from './icons'
import { useModalFocus } from './useModalFocus'

export interface ShareQrState {
  /** qrcode 库生成的 SVG 字符串，内容由本机分享 URL 决定。 */
  svg: string
  fileName: string
}

interface ShareDrinkDialogProps {
  /** 分享对象名称（饮品名或曲线名）。 */
  subjectName: string
  busy: boolean
  browserOpened: boolean
  error: boolean
  /** 草稿未通过校验时的具体原因；在对话框内展示，不打断分享流程。 */
  invalidDraft: string
  qr: ShareQrState | null
  /** 文案前缀：wizard.share=饮品分享；free.share=曲线分享。键名保持一致。 */
  i18nPrefix?: string
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onOpenLocal: () => void
  onQrDownload: () => void
}

export function ShareDrinkDialog({ subjectName, busy, browserOpened, error, invalidDraft, qr, i18nPrefix = 'wizard.share', triggerRef, onClose, onOpenLocal, onQrDownload }: ShareDrinkDialogProps) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose, closeDisabled: busy })

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose() }}>
      <section
        ref={dialogRef}
        className="library-dialog share-dialog dialog-scrollable"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-drink-title"
        aria-describedby="share-drink-description"
      >
        <header className="library-header">
          <div><h2 id="share-drink-title">{t(i18nPrefix)}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t(`${i18nPrefix}Close`)} disabled={busy} onClick={onClose}><CloseIcon /></button>
        </header>
        <p id="share-drink-description" className="confirm-description">{t(`${i18nPrefix}Description`)}</p>
        <div className="share-drink-summary"><strong>{subjectName}</strong></div>
        {error && <p className="library-save-error" role="alert">{t(`${i18nPrefix}Failed`)}</p>}
        {invalidDraft && <p className="library-save-error" role="alert">{invalidDraft}</p>}
        {browserOpened && <p className="share-saved" role="status">{t(`${i18nPrefix}BrowserOpened`)}</p>}
        <div className="share-options">
          <button type="button" className="text-button share-option" disabled={busy} onClick={onOpenLocal}>
            <DownloadIcon />
            <span>{t(`${i18nPrefix}SaveLocal`)}</span>
            <small>{t(`${i18nPrefix}SaveLocalHint`)}</small>
          </button>
          <button type="button" className="text-button share-option" disabled={busy} onClick={onQrDownload}>
            <QrCodeIcon />
            <span>{t(`${i18nPrefix}Qr`)}</span>
            <small>{t(`${i18nPrefix}QrHint`)}</small>
          </button>
        </div>
        {qr && (
          <div className="share-qr">
            {/* svg 由 qrcode 库按本机分享 URL 生成，不含外部输入。 */}
            <div className="share-qr-code" role="img" aria-label={t(`${i18nPrefix}QrCode`)} dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <strong className="share-qr-file">{qr.fileName}</strong>
            <small>{t(`${i18nPrefix}QrReady`)}</small>
          </div>
        )}
      </section>
    </div>
  )
}
