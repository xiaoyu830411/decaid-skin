import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { createLogger } from '../logging/logger'
import type { WritableMachineState } from '../decaid/client'
import { useModalFocus } from './useModalFocus'

export interface MaintenanceSettingsClient {
  setMachineState(state: WritableMachineState): Promise<void>
}

type MaintenanceAction = 'cleaning' | 'descaling'
const log = createLogger('info')

function MaintenanceConfirmDialog({ action, pending, failed, triggerRef, onCancel, onConfirm }: {
  action: MaintenanceAction
  pending: boolean
  failed: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose: onCancel, closeDisabled: pending })
  return <div className="library-backdrop" onMouseDown={(event) => {
    if (!pending && event.target === event.currentTarget) onCancel()
  }}>
    <section ref={dialogRef} className="library-dialog confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="maintenance-confirm-title">
      <header className="library-header"><div><h2 id="maintenance-confirm-title">{t(`system.${action}ConfirmTitle`)}</h2></div></header>
      <p>{t(`system.${action}ConfirmDescription`)}</p>
      {failed && <p role="alert">{t('system.maintenanceRequestFailed')}</p>}
      <footer className="library-footer"><span /><div className="save-actions">
        <button type="button" className="text-button wizard-action" autoFocus disabled={pending} onClick={onCancel}>{t('system.maintenanceCancel')}</button>
        <button type="button" className="text-button wizard-action" disabled={pending} onClick={onConfirm}>{pending ? t('system.maintenanceRequesting') : t(`system.${action}Confirm`)}</button>
      </div></footer>
    </section>
  </div>
}

export function SystemMaintenancePanel({ client }: { client: MaintenanceSettingsClient }) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState<MaintenanceAction | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [completedRequest, setCompletedRequest] = useState<MaintenanceAction | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const busy = useRef(false)
  const mounted = useRef(true)
  const operation = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      operation.current += 1
    }
  }, [])

  const cancel = () => {
    if (!busy.current) setConfirming(null)
  }

  const request = () => {
    if (!confirming || busy.current) return
    const action = confirming
    busy.current = true
    const id = ++operation.current
    setPending(true)
    setFailed(false)
    setCompletedRequest(null)
    void client.setMachineState(action).then(() => {
      if (!mounted.current || operation.current !== id) return
      setCompletedRequest(action)
      setConfirming(null)
      log.info('maintenance request accepted', { action })
    }).catch((error: unknown) => {
      log.error('maintenance request failed', { action, error: String(error) })
      if (mounted.current && operation.current === id) setFailed(true)
    }).finally(() => {
      busy.current = false
      if (mounted.current && operation.current === id) setPending(false)
    })
  }

  return <>
    <h2>{t('system.maintenance')}</h2>
    <p>{t('system.maintenanceHint')}</p>
    <div className="system-maintenance-actions">
      {(['cleaning', 'descaling'] as const).map((action) => <button key={action} ref={confirming === action ? triggerRef : undefined} type="button" className="system-secondary-action" disabled={pending} onClick={(event) => {
        triggerRef.current = event.currentTarget
        setFailed(false)
        setConfirming(action)
      }}>{t(`system.start${action === 'cleaning' ? 'Cleaning' : 'Descaling'}`)}</button>)}
    </div>
    {completedRequest && <p role="status">{t(`system.${completedRequest}Requested`)}</p>}
    <p>{t('system.transportUnavailable')}</p>
    {confirming && <MaintenanceConfirmDialog action={confirming} pending={pending} failed={failed} triggerRef={triggerRef} onCancel={cancel} onConfirm={request} />}
  </>
}
