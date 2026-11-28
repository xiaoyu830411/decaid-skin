import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createLogger } from '../logging/logger'
import { parseDrinkShare } from '../drinks/share'
import { isShareSessionExpired, parseShareSnapshot } from '../drinks/shareSession'
import { parseProfileShare } from '../profiles/share'
import { SharePageShell } from './SharePageShell'
import { ShareFileCard } from './ShareFileCard'
import { usePhonePageScroll } from './usePhonePageScroll'

const log = createLogger('info')

interface ShareDownloadClient {
  getStore<T>(namespace: string, key: string): Promise<T | null>
}

interface ShareDownloadPageProps {
  token: string
  client: ShareDownloadClient
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; kind: 'drink' | 'profile'; subjectName: string; fileName: string; payload: string; pageBackground?: string }
  | { status: 'expired' }
  | { status: 'invalid' }
  | { status: 'error' }

export function ShareDownloadPage({ token, client }: ShareDownloadPageProps) {
  const { t } = useTranslation()
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  usePhonePageScroll()

  useEffect(() => {
    let alive = true
    const load = async () => {
      setState({ status: 'loading' })
      try {
        const raw = await client.getStore<unknown>('easy-mode', 'shareDownload')
        if (!alive) return
        const snapshot = parseShareSnapshot(raw)
        if (!snapshot || snapshot.token !== token) {
          log.warn('share download rejected', { hasSnapshot: snapshot !== null })
          setState({ status: 'invalid' })
          return
        }
        if (isShareSessionExpired(snapshot, Date.now())) {
          log.info('share download expired', { expiresAt: snapshot.expiresAt })
          setState({ status: 'expired' })
          return
        }
        const kind = snapshot.kind ?? 'drink'
        let subjectName: string
        if (kind === 'profile') {
          // 曲线分享快照：官方单条 Profile JSON，按曲线边界再解析一次。
          const share = parseProfileShare(snapshot.payload)
          if (!share.ok || share.entries.length === 0) {
            log.warn('profile share download payload rejected', { reason: share.ok ? 'empty' : share.reason })
            setState({ status: 'invalid' })
            return
          }
          subjectName = share.entries[0].profile.title
        } else {
          const share = parseDrinkShare(snapshot.payload)
          if (!share.ok) {
            log.warn('share download payload rejected', { reason: share.reason })
            setState({ status: 'invalid' })
            return
          }
          subjectName = share.value.drink.translations[share.value.drink.defaultLanguage]?.name
            ?? Object.values(share.value.drink.translations)[0]?.name
            ?? ''
        }
        log.info('share download ready', { kind, fileName: snapshot.fileName, expiresAt: snapshot.expiresAt })
        setState({
          status: 'ready', kind, subjectName, fileName: snapshot.fileName, payload: snapshot.payload,
          pageBackground: snapshot.pageBackground,
        })
      } catch (cause) {
        if (!alive) return
        log.error('share download load failed', { error: String(cause) })
        setState({ status: 'error' })
      }
    }
    void load()
    return () => { alive = false }
  }, [client, token, nonce])

  const download = () => {
    if (state.status !== 'ready') return
    log.info('share download started', { fileName: state.fileName, length: state.payload.length })
    const blob = new Blob([state.payload], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = state.fileName
    anchor.rel = 'noopener'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 100)
  }

  return (
    <SharePageShell
      title={t(state.status === 'ready' && state.kind === 'profile' ? 'sharePage.profileTitle' : 'sharePage.title')}
      pageBackground={state.status === 'ready' ? state.pageBackground : undefined}
    >
      {state.status === 'loading' && <p className="share-page-note">{t('sharePage.loading')}</p>}
      {state.status === 'error' && (
        <>
          <p className="share-page-note" role="alert">{t('sharePage.loadFailed')}</p>
          <button type="button" className="text-button share-page-button" onClick={() => setNonce((value) => value + 1)}>{t('sharePage.retry')}</button>
        </>
      )}
      {state.status === 'expired' && <p className="share-page-note">{t('sharePage.expired')}</p>}
      {state.status === 'invalid' && <p className="share-page-note">{t('sharePage.invalid')}</p>}
      {state.status === 'ready' && (
        <>
          <ShareFileCard
            fileType="JSON"
            fileName={state.fileName}
            title={state.subjectName}
            actionLabel={t('sharePage.download')}
            onDownload={download}
          />
          <small className="share-page-note">{t('sharePage.validity')}</small>
        </>
      )}
    </SharePageShell>
  )
}
