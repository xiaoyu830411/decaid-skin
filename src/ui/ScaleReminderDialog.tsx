import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useModalFocus } from './useModalFocus'
import type { ScaleReminderView } from './scaleReminder'

type VisibleScaleReminderView = Extract<ScaleReminderView, { visible: true }>

interface ScaleReminderDialogProps {
  view: VisibleScaleReminderView
  busy: boolean
  onReconnectAll: () => void
  onIgnore: () => void
}

export function ScaleReminderDialog({ view, busy, onReconnectAll, onIgnore }: ScaleReminderDialogProps) {
  const { t } = useTranslation()
  const triggerRef = useRef<HTMLElement | null>(null)
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: () => {}, closeDisabled: true })
  const connected = view.scales.length - view.unresolved.length

  return (
    <div className="library-backdrop">
      <section
        ref={dialogRef}
        className="library-dialog confirm-dialog scale-reminder-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="scale-reminder-title"
        aria-describedby="scale-reminder-description"
      >
        <header className="library-header">
          <div><h2 id="scale-reminder-title">{t('home.scaleReminder.title')}</h2></div>
        </header>
        <p id="scale-reminder-description" className="confirm-description">{t('home.scaleReminder.description')}</p>
        <p className="scale-reminder-progress">{t('home.scaleReminder.progress', { connected, total: view.scales.length })}</p>
        <p className={`scale-reminder-status ${view.status}`} role="status">{t(`home.scaleReminder.status.${view.status}`)}</p>
        {view.scales.length > 0 && (
          <ul className="scale-reminder-list">
            {view.scales.map((device) => (
              <li key={device.id}>
                <span className="scale-reminder-device-name">{device.name}</span>
                <span className={`scale-reminder-device-state ${device.state === 'connected' && device.available ? 'ok' : 'pending'}`}>
                  {t(`home.scaleReminder.deviceState.${device.state}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {view.status !== 'success' && (
          <footer className="library-footer confirm-footer">
            <button type="button" className="text-button confirm-keep" autoFocus onClick={onIgnore}>{t('home.scaleReminder.ignore')}</button>
            {(view.status === 'unconnected' || view.status === 'failure') && (
              <button type="button" className="text-button" disabled={busy} onClick={onReconnectAll}>
                {view.status === 'failure' ? t('home.scaleReminder.retry') : t('home.scaleReminder.reconnectAll')}
              </button>
            )}
          </footer>
        )}
      </section>
    </div>
  )
}
