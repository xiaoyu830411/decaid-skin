import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RefObject } from 'react'
import { createLogger } from '../logging/logger'
import { BackButton } from './BackButton'
import { CloseIcon, DownloadIcon, QrCodeIcon } from './icons'
import { useModalFocus } from './useModalFocus'

const log = createLogger('info')

export interface HistoryShareDialogProps {
  /** 分享对象名称（萃取记录标题）。 */
  subjectName: string
  busy: boolean
  browserOpened: boolean
  /** 已本地化的错误文案；非 null 时以 role=alert 展示。 */
  error: string | null
  /** qrcode 库生成的可信 SVG 字符串，由父组件按本机分享 URL 生成。 */
  qrSvg: string | null
  triggerRef: RefObject<HTMLButtonElement | null>
  /** 完成页需要先读取真实 Shot；历史详情的默认值为 ready。 */
  sourceState?: 'ready' | 'loading' | 'error' | 'unavailable'
  onRetrySource?: () => void
  onOpenLocal(): void
  onCreateQr(): void
  onClose(): void
}

type Mode = 'choose' | 'local' | 'qr'

export function HistoryShareDialog({ subjectName, busy, browserOpened, error, qrSvg, triggerRef, sourceState = 'ready', onRetrySource, onOpenLocal, onCreateQr, onClose }: HistoryShareDialogProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<Mode>('choose')

  const sourceError = sourceState === 'error'
    ? t('historyShare.loadFailed')
    : sourceState === 'unavailable' ? t('historyShare.shotUnavailable') : null

  const handleClose = () => {
    log.debug('history share dialog close requested', { mode })
    onClose()
  }
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: handleClose, closeDisabled: busy })

  const switchMode = (next: Mode) => {
    if (next === mode) return
    log.info('history share dialog mode changed', { from: mode, to: next })
    setMode(next)
  }
  const handleCreateQr = () => {
    log.info('history share dialog qr requested')
    onCreateQr()
  }

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) handleClose() }}>
      <section
        ref={dialogRef}
        className="library-dialog share-dialog dialog-scrollable"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-share-title"
        aria-describedby="history-share-description"
      >
        <header className="library-header">
          <div><h2 id="history-share-title">{t('historyShare.dialogTitle')}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t('historyShare.close')} disabled={busy} onClick={handleClose}><CloseIcon /></button>
        </header>
        <p id="history-share-description" className="confirm-description">{t('historyShare.description')}</p>
        <div className="share-drink-summary"><strong>{subjectName}</strong></div>
        {sourceState === 'loading' && <p className="confirm-description" role="status">{t('historyShare.loading')}</p>}
        {(sourceError || error) && <p className="library-save-error" role="alert">{sourceError ?? error}</p>}
        {sourceState !== 'ready' && sourceState !== 'loading' && onRetrySource && (
          <div className="share-options">
            <button type="button" className="text-button share-option" onClick={() => {
              // 重试按钮在 loading 时卸载，先把焦点留在弹窗内。
              dialogRef.current?.querySelector<HTMLElement>('.wizard-close')?.focus()
              onRetrySource?.()
            }}>{t('historyShare.retry')}</button>
          </div>
        )}
        {sourceState === 'ready' && mode === 'choose' && (
          <div className="share-options">
            <button type="button" className="text-button share-option" disabled={busy} onClick={() => switchMode('local')}>
              <DownloadIcon />
              <span>{t('historyShare.saveLocal')}</span>
            </button>
            <button type="button" className="text-button share-option" disabled={busy} onClick={() => { switchMode('qr'); handleCreateQr() }}>
              <QrCodeIcon />
              <span>{t('historyShare.scanQr')}</span>
              <small>{t('historyShare.validity')}</small>
            </button>
          </div>
        )}
        {sourceState === 'ready' && mode === 'local' && (
          <>
            <div className="share-options">
              <p className="confirm-description">{t('historyShare.localBrowserHint')}</p>
              <button type="button" className="text-button share-option" disabled={busy} onClick={onOpenLocal}>
                <DownloadIcon />
                <span>{t('historyShare.openBrowser')}</span>
              </button>
              {browserOpened && <p className="share-saved" role="status">{t('historyShare.browserOpened')}</p>}
            </div>
            <BackButton className="back-button" label={t('common.back')} showLabel disabled={busy} onClick={() => switchMode('choose')} />
          </>
        )}
        {sourceState === 'ready' && mode === 'qr' && (
          <>
            {busy && !qrSvg && <p className="confirm-description" role="status">{t('historyShare.creating')}</p>}
            {qrSvg && (
              <div className="share-qr">
                {/* svg 由 qrcode 库按本机分享 URL 生成，不含外部输入。 */}
                <div className="share-qr-code" role="img" aria-label={t('historyShare.scanQr')} dangerouslySetInnerHTML={{ __html: qrSvg }} />
                <small>{t('historyShare.qrReady')}</small>
                <small>{t('historyShare.validity')}</small>
              </div>
            )}
            {error && (
              <button type="button" className="text-button share-option" disabled={busy} onClick={handleCreateQr}>
                <QrCodeIcon />
                <span>{t('historyShare.scanQr')}</span>
              </button>
            )}
            <BackButton className="back-button" label={t('common.back')} showLabel disabled={busy} onClick={() => switchMode('choose')} />
          </>
        )}
      </section>
    </div>
  )
}
