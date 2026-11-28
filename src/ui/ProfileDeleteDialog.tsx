import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileRecord } from '../decaid/client'
import { parseDrinkStore, resolveDrinkContent, type Drink } from '../drinks/model'
import { createLogger } from '../logging/logger'
import { CloseIcon } from './icons'
import { useModalFocus } from './useModalFocus'

interface ProfileDeleteDialogProps {
  record: ProfileRecord
  client: {
    getStore<T>(namespace: string, key: string): Promise<T | null>
    deleteProfile(id: string): Promise<void>
  }
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onDeleted: (record: ProfileRecord) => void
}

const log = createLogger('info')

export function ProfileDeleteDialog({ record, client, triggerRef, onClose, onDeleted }: ProfileDeleteDialogProps) {
  const { t, i18n } = useTranslation()
  const [references, setReferences] = useState<Drink[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(false)
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose, closeDisabled: deleting })
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let alive = true
    log.debug('check profile drink references', { profileId: record.id })
    client.getStore<unknown>('easy-mode', 'drinks')
      .then((raw) => {
        const store = parseDrinkStore(raw)
        if (!store) throw new Error('invalid easy-mode/drinks store during profile delete check')
        const filename = record.metadata?.filename?.replace(/\.json$/, '')
        const matches = store.coverFlow.filter((drink) => drink.profileId === record.id || drink.profileId === filename)
        if (alive) setReferences(matches)
      })
      .catch((cause: unknown) => {
        log.error('check profile drink references failed', { profileId: record.id, error: String(cause) })
        if (alive) setLoadError(true)
      })
    return () => { alive = false }
  }, [client, record])

  const blocked = references !== null && references.length > 0
  const confirmDelete = async () => {
    if (deleting || references === null || blocked) return
    setDeleting(true)
    setDeleteError(false)
    try {
      await client.deleteProfile(record.id)
      log.info('profile deleted', { profileId: record.id })
      if (mounted.current) onDeleted(record)
    } catch (cause) {
      log.error('delete profile failed', { profileId: record.id, error: String(cause) })
      if (mounted.current) setDeleteError(true)
    } finally {
      if (mounted.current) setDeleting(false)
    }
  }

  return (
    <div className="library-backdrop" onMouseDown={(event) => { if (!deleting && event.target === event.currentTarget) onClose() }}>
      <section ref={dialogRef} className="library-dialog confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="profile-delete-title">
        <header className="library-header">
          <div><h2 id="profile-delete-title">{t(blocked ? 'free.deleteBlockedTitle' : 'free.deleteTitle', { name: record.profile.title })}</h2></div>
          <button type="button" className="text-button wizard-close" aria-label={t('free.cancelDelete')} disabled={deleting} onClick={onClose}><CloseIcon /></button>
        </header>
        {loadError ? <p role="alert">{t('free.referenceLoadFailed')}</p>
          : references === null ? <p>{t('common.loading')}</p>
            : blocked ? <>
              <p>{t('free.referencedDescription')}</p>
              <ul className="profile-reference-list">{references.map((drink) => <li key={drink.id}>{resolveDrinkContent(drink, i18n.language).name}</li>)}</ul>
            </> : <p>{t('free.deleteDescription')}</p>}
        {deleteError && <p className="form-error" role="alert">{t('free.deleteFailed')}</p>}
        <footer className="library-footer"><span /><div className="save-actions"><button type="button" className="text-button wizard-action" autoFocus disabled={deleting} onClick={onClose}>{t('free.keepProfile')}</button>{references !== null && !blocked && !loadError && <button type="button" className="text-button wizard-action confirm-danger" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? t('free.deleting') : t('free.confirmDelete')}</button>}</div></footer>
      </section>
    </div>
  )
}
