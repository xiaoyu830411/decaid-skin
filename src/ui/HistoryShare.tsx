import { useMemo, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import QRCode from 'qrcode'
import type { ShotDetail } from '../decaid/shots'
import type { Drink } from '../drinks/model'
import type { SystemInfo } from '../decaid/client'
import { serializeShotShare } from '../shots/share'
import { createHistoryShareSession } from '../shots/historyShareSession'
import { createLogger } from '../logging/logger'
import { HistoryShareDialog } from './HistoryShareDialog'
import { DEFAULT_DRINK_THEME } from './drinkTheme'

const log = createLogger('info')

export interface HistoryShareClient {
  getSystemInfo(): Promise<SystemInfo>
  getSkinServerStatus(): Promise<{ serving: boolean; port: number | null }>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  openExternal(url: string): void
}

interface HistoryShareProps {
  client: HistoryShareClient
  detail: ShotDetail
  currentDrink?: Drink | null
  subjectName: string
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose(): void
}

export function HistoryShare({ client, detail, currentDrink = null, subjectName, triggerRef, onClose }: HistoryShareProps) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [browserOpened, setBrowserOpened] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qrSvg, setQrSvg] = useState<string | null>(null)
  const shot = useMemo(() => serializeShotShare(detail.source), [detail.source])

  const openLocal = async () => {
    if (busy) return
    setBusy(true)
    setBrowserOpened(false)
    setError(null)
    log.info('history share local browser session started', { shotId: detail.id })
    try {
      const session = await createHistoryShareSession(client, {
        target: 'local', shotId: detail.id, hasMeasurements: detail.measurements.length > 0,
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      client.openExternal(session.url)
      setBrowserOpened(true)
      log.info('history share local browser opened', { shotId: detail.id, expiresAt: session.reference.expiresAt })
    } catch (cause) {
      setError(t('historyShare.failed'))
      log.error('history share local browser failed', { shotId: detail.id, error: String(cause) })
    } finally {
      setBusy(false)
    }
  }

  const createQr = async () => {
    if (!shot.ok) {
      setError(t('historyShare.sourceUnavailable'))
      log.warn('history share QR rejected without complete native shot', { shotId: detail.id })
      return
    }
    if (busy) return
    setBusy(true)
    setError(null)
    setQrSvg(null)
    log.info('history share QR reference session started', { shotId: detail.id })
    try {
      const session = await createHistoryShareSession(client, {
        target: 'phone', shotId: detail.id, hasMeasurements: detail.measurements.length > 0,
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      const svg = await QRCode.toString(session.url, { type: 'svg', margin: 1, width: 280 })
      setQrSvg(svg)
      log.info('history share QR ready', { shotId: detail.id, expiresAt: session.reference.expiresAt })
    } catch (cause) {
      setError(t('historyShare.failed'))
      log.error('history share QR reference session failed', { shotId: detail.id, error: String(cause) })
    } finally {
      setBusy(false)
    }
  }

  return <HistoryShareDialog
    subjectName={subjectName}
    busy={busy}
    browserOpened={browserOpened}
    error={error}
    qrSvg={qrSvg}
    triggerRef={triggerRef}
    onOpenLocal={() => { void openLocal() }}
    onCreateQr={() => { void createQr() }}
    onClose={onClose}
  />
}
