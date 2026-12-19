import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ShotDetail } from '../decaid/shots'
import { createLogger } from '../logging/logger'
import { reconstructShotReplay } from '../shots/replay'
import { exportHistoryChartPng } from '../shots/exportPng'
import { buildHistoryShareFileStem, serializeRecordedProfileShare, serializeShotShare } from '../shots/share'
import {
  isHistoryShareReferenceExpired,
  parseHistoryShareReference,
  type HistoryShareReference,
} from '../shots/historyShareReference'
import { SharePageShell } from './SharePageShell'
import { ShareFileCard } from './ShareFileCard'
import { usePhonePageScroll } from './usePhonePageScroll'

const log = createLogger('info')

export interface HistoryShareDownloadClient {
  getStore<T>(namespace: string, key: string): Promise<T | null>
  getShot(id: string): Promise<ShotDetail>
}

interface Props {
  token: string
  client: HistoryShareDownloadClient
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; reference: HistoryShareReference }
  | { status: 'expired' }
  | { status: 'invalid' }
  | { status: 'error' }

const FILE_KINDS = ['shot', 'profile', 'image'] as const
type FileKind = typeof FILE_KINDS[number]

export function HistoryShareDownloadPage({ token, client }: Props) {
  const { t, i18n } = useTranslation()
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  const [errors, setErrors] = useState<Partial<Record<FileKind, boolean>>>({})
  usePhonePageScroll()

  useEffect(() => {
    let alive = true
    const load = async () => {
      setState({ status: 'loading' })
      log.info('history share download reference load started', { token })
      try {
        const raw = await client.getStore<unknown>('easy-mode', 'historyShare')
        if (!alive) return
        const reference = parseHistoryShareReference(raw, token)
        if (!reference) {
          log.warn('history share download reference rejected', { token })
          setState({ status: 'invalid' })
          return
        }
        if (isHistoryShareReferenceExpired(reference, Date.now())) {
          log.info('history share download expired', { token, shotId: reference.shotId, expiresAt: reference.expiresAt })
          setState({ status: 'expired' })
          return
        }
        log.info('history share download reference ready', {
          token,
          shotId: reference.shotId,
          hasMeasurements: reference.hasMeasurements,
          expiresAt: reference.expiresAt,
        })
        setState({ status: 'ready', reference })
      } catch (cause) {
        if (!alive) return
        log.error('history share download reference load failed', { token, error: String(cause) })
        setState({ status: 'error' })
      }
    }
    void load()
    return () => { alive = false }
  }, [client, token, nonce])

  const download = async (kind: 'shot' | 'profile' | 'image') => {
    if (state.status !== 'ready') return
    const { shotId } = state.reference
    setErrors((current) => ({ ...current, [kind]: false }))
    log.info('history share file download started', { shotId, kind })
    try {
      const detail = await client.getShot(shotId)
      const replay = reconstructShotReplay(detail)
      const startedAt = replay.startedAt ?? detail.timestamp
      const title = (detail.easyMode?.source === 'drink' ? detail.easyMode.drinkName : null) ?? detail.profile.title
      const stem = buildHistoryShareFileStem(title, startedAt)
      if (!stem) throw new Error('invalid shot file stem')
      let blob: Blob
      let extension: string
      let bytes: number
      if (kind === 'image') {
        const png = await exportHistoryChartPng(detail, {
          title,
          chartRange: state.reference.chartRange,
          startedAtLabel: new Intl.DateTimeFormat(i18n.language, {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
          }).format(new Date(startedAt)),
          legend: [
            { label: t('extraction.flow'), color: 'var(--chart-flow)' },
            { label: t('extraction.pressure'), color: 'var(--chart-pressure)' },
            { label: '°C', color: 'var(--chart-temperature)' },
            { label: t('extraction.outputFlow'), color: 'var(--chart-output)' },
            { label: t('extraction.actual'), color: '#292725' },
            { label: t('extraction.planTarget'), color: '#292725', dash: '10 6', opacity: 0.5 },
            { label: t('extraction.machineTarget'), color: '#292725', dash: '4 5', opacity: 0.75 },
          ],
        })
        blob = png.blob
        extension = 'png'
        bytes = png.bytes
      } else {
        const serialized = kind === 'shot'
          ? serializeShotShare(detail.source)
          : serializeRecordedProfileShare(detail.source)
        if (!serialized.ok) throw new Error(`invalid ${kind}: ${serialized.reason}`)
        blob = new Blob([serialized.text], { type: 'application/json;charset=utf-8' })
        extension = `${kind}.json`
        bytes = serialized.bytes
      }
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${stem}.${extension}`
      anchor.rel = 'noopener'
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 100)
      log.info('history share file download created', { shotId, kind, bytes })
    } catch (cause) {
      setErrors((current) => ({ ...current, [kind]: true }))
      log.error('history share file download failed', { shotId, kind, error: String(cause) })
    }
  }

  return (
    <SharePageShell
      title={t('historyShare.phoneTitle')}
      pageBackground={state.status === 'ready' ? state.reference.pageBackground : undefined}
    >
      {state.status === 'loading' && <p className="share-page-note">{t('historyShare.loading')}</p>}
      {state.status === 'error' && (
        <>
          <p className="share-page-note" role="alert">{t('historyShare.loadFailed')}</p>
          <button type="button" className="text-button share-page-button" onClick={() => setNonce((value) => value + 1)}>{t('historyShare.retry')}</button>
        </>
      )}
      {state.status === 'expired' && <p className="share-page-note">{t('historyShare.expired')}</p>}
      {state.status === 'invalid' && <p className="share-page-note">{t('historyShare.invalid')}</p>}
      {state.status === 'ready' && (
        <>
          <div className="history-share-download-files">
            {FILE_KINDS.map((kind) => (
              <ShareFileCard
                key={kind}
                fileType={kind === 'image' ? 'PNG' : 'JSON'}
                fileName={t(`historyShare.${kind}`)}
                actionLabel={t('historyShare.download')}
                actionAriaLabel={`${t('historyShare.download')}${t(`historyShare.${kind}`)}`}
                disabled={kind === 'image' && !state.reference.hasMeasurements}
                onDownload={() => { void download(kind) }}
              >
                {kind === 'image' && !state.reference.hasMeasurements && <small className="share-page-note">{t('historyShare.noSamples')}</small>}
                {errors[kind] && <small className="share-page-note" role="alert">{t(kind === 'image' ? 'historyShare.imageUnavailable' : 'historyShare.failed')}</small>}
              </ShareFileCard>
            ))}
          </div>
          <small className="share-page-note">{t('historyShare.validity')}</small>
        </>
      )}
    </SharePageShell>
  )
}
