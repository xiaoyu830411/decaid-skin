import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { createLogger } from '../logging/logger'
import { DEFAULT_DRINK_STORE, parseDrinkStore, resolveDrinkContent, type Drink, type DrinkStore } from '../drinks/model'
import { moveDrink, removeDrink } from '../drinks/operations'
import { drinkThemeStyle } from './drinkTheme'
import { ConfirmRemoveDialog } from './ConfirmRemoveDialog'
import { BackButton } from './BackButton'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  EditIcon,
  PlusIcon,
  TrashIcon,
} from './icons'
import { DrinkArtwork } from './DrinkArtwork'
import { useDrinkCardDrag, type DragSession } from './useDrinkCardDrag'

export interface OrganizeDrinksClient {
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
}

interface OrganizeDrinksPageProps {
  client: OrganizeDrinksClient
  currentDrink: Drink | null
  onBack: () => void
  onNewDrink: () => void
  onEditDrink: (drink: Drink) => void
  focusDrinkId?: string | null
  onFocusDrinkHandled?: () => void
}

const log = createLogger('info')
const ARROW_OFFSETS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }

function previewIndex(session: DragSession, index: number): number {
  const { sourceIndex, targetIndex } = session
  if (sourceIndex < targetIndex && index > sourceIndex && index <= targetIndex) return index - 1
  if (sourceIndex > targetIndex && index >= targetIndex && index < sourceIndex) return index + 1
  return index
}

function previewPosition(session: DragSession | null, drinkId: string, index: number): number {
  if (!session?.active) return index
  return session.drinkId === drinkId ? session.targetIndex : previewIndex(session, index)
}

function dragCardStyle(session: DragSession | null, drinkId: string, index: number): CSSProperties | undefined {
  if (!session?.active) return undefined
  if (session.drinkId === drinkId) {
    return { transform: `translate3d(${session.x - session.startX}px, ${session.y - session.startY}px, 0)` }
  }
  const targetIndex = previewIndex(session, index)
  if (targetIndex === index) return undefined
  const origin = session.rects[index]
  const target = session.rects[targetIndex]
  if (!origin || !target) return undefined
  return { transform: `translate3d(${target.left - origin.left}px, ${target.top - origin.top}px, 0)` }
}

export function OrganizeDrinksPage({ client, currentDrink, onBack, onNewDrink, onEditDrink, focusDrinkId, onFocusDrinkHandled }: OrganizeDrinksPageProps) {
  const { t, i18n } = useTranslation()
  const [store, setStore] = useState<DrinkStore | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [loadNonce, setLoadNonce] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<Drink | null>(null)
  const [pendingReorder, setPendingReorder] = useState<{ id: string; targetIndex: number } | null>(null)
  const [removedName, setRemovedName] = useState<string | null>(null)
  const [locatedDrinkId, setLocatedDrinkId] = useState<string | null>(null)
  const savingRef = useRef(false)
  const removeTriggerRef = useRef<HTMLButtonElement | null>(null)
  const gridRef = useRef<HTMLElement>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let alive = true
    const load = async () => {
      setLoadError(false)
      log.debug('load organize drink store', { attempt: loadNonce + 1 })
      try {
        const raw = await client.getStore<unknown>('easy-mode', 'drinks')
        let value = parseDrinkStore(raw)
        if (raw === null) {
          await client.setStore('easy-mode', 'drinks', DEFAULT_DRINK_STORE)
          value = parseDrinkStore(DEFAULT_DRINK_STORE)
          log.info('initialized default drinks from organize page')
        }
        if (!value) throw new Error('invalid easy-mode/drinks store')
        if (alive) setStore(value)
      } catch (error) {
        log.error('load organize drink store failed', { error: String(error), attempt: loadNonce + 1 })
        if (alive) setLoadError(true)
      }
    }
    void load()
    return () => { alive = false }
  }, [client, loadNonce])

  useEffect(() => {
    if (!focusDrinkId || !store) return
    const target = store.coverFlow.findIndex((drink) => drink.id === focusDrinkId)
    if (target < 0) {
      log.warn('organize focus drink not found', { drinkId: focusDrinkId })
      onFocusDrinkHandled?.()
      return
    }
    const element = gridRef.current?.querySelector(`[data-drink-id="${focusDrinkId}"]`)
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    }
    setLocatedDrinkId(focusDrinkId)
    log.info('organize drink located', { drinkId: focusDrinkId, position: target + 1 })
    onFocusDrinkHandled?.()
  }, [focusDrinkId, store, onFocusDrinkHandled])

  useEffect(() => {
    if (!locatedDrinkId) return
    const timer = setTimeout(() => setLocatedDrinkId(null), 2000)
    return () => clearTimeout(timer)
  }, [locatedDrinkId])

  const commit = async (next: DrinkStore, operation: string, drinkId?: string): Promise<boolean> => {
    if (savingRef.current) return false
    const value = parseDrinkStore(next)
    if (!value) {
      log.error('refuse invalid drink store write', { operation, drinkId })
      setSaveError(true)
      return false
    }
    savingRef.current = true
    setSaving(true)
    setSaveError(false)
    log.info('save drink store', {
      operation,
      drinkId,
      coverFlowIds: value.coverFlow.map((drink) => drink.id),
    })
    try {
      await client.setStore('easy-mode', 'drinks', value)
      if (mounted.current) setStore(value)
      log.info('drink store saved', { operation, drinkId })
      return true
    } catch (error) {
      log.error('save drink store failed', { operation, drinkId, error: String(error) })
      if (mounted.current) setSaveError(true)
      return false
    } finally {
      savingRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  const move = (id: string, targetIndex: number) => {
    if (!store) return
    const next = moveDrink(store, id, targetIndex)
    if (next !== store) void commit(next, 'reorder', id)
  }

  const dragMove = (id: string, targetIndex: number) => {
    if (!store) return
    const next = moveDrink(store, id, targetIndex)
    if (next === store) return
    setPendingReorder({ id, targetIndex })
    void commit(next, 'reorder', id).finally(() => {
      if (mounted.current) setPendingReorder(null)
    })
  }

  const { session: dragSession, wiggling, startDrag, stopWiggling } = useDrinkCardDrag({ gridRef, disabled: saving, onMove: dragMove })

  const remove = async (id: string) => {
    if (!store) return
    const drink = store.coverFlow.find((item) => item.id === id)
    if (!drink) return
    const next = removeDrink(store, id)
    if (next !== store && await commit(next, 'remove', id) && mounted.current) {
      setPendingRemoval(null)
      setRemovedName(resolveDrinkContent(drink, i18n.language).name)
    }
  }

  return (
    <main
      className="wizard-shell organize-shell"
      style={currentDrink ? { ...drinkThemeStyle(currentDrink), backgroundColor: currentDrink.themeColor } : undefined}
      onPointerDownCapture={(event) => {
        if (!wiggling || dragSession || !(event.target instanceof Element)) return
        if (event.target.closest('.organize-card, button, .confirm-dialog')) return
        stopWiggling()
      }}
    >
      <header className="page-header">
        <BackButton className="wizard-close" label={t('common.backHome')} disabled={saving} onClick={onBack} />
        <div className="page-heading">
          <h1>{t('nav.organize')}</h1>
        </div>
        {store && <span className="step-count">{t('organize.count', { count: store.coverFlow.length })}</span>}
      </header>
      {saveError && !pendingRemoval && <p className="organize-save-error" role="alert">{t('organize.saveFailed')}</p>}
      {removedName && <p className="organize-feedback" role="status">{t('organize.removed', { name: removedName })}</p>}
      {loadError ? (
        <section className="organize-load-error" role="alert">
          <p>{t('organize.loadFailed')}</p>
          <button type="button" className="text-button" onClick={() => setLoadNonce((value) => value + 1)}>{t('organize.retry')}</button>
        </section>
      ) : !store ? (
        <p className="organize-loading" aria-busy="true">{t('common.loading')}</p>
      ) : (
        <>
          <div className="organize-content">
            <section ref={gridRef} className="organize-grid" aria-label={t('nav.organize')}>
              {(pendingReorder ? moveDrink(store, pendingReorder.id, pendingReorder.targetIndex) : store).coverFlow.map((drink, index) => {
                const content = resolveDrinkContent(drink, i18n.language)
                return (
                <article
                  className={`organize-card${wiggling ? ' is-wiggling' : ''}${pendingReorder ? ' is-reorder-pending' : ''}${dragSession?.active && dragSession.drinkId === drink.id ? ' is-dragging' : ''}${dragSession?.active && dragSession.targetIndex === index && dragSession.drinkId !== drink.id ? ' is-drop-target' : ''}${locatedDrinkId === drink.id ? ' is-located' : ''}`}
                  data-drink-id={drink.id}
                  style={dragCardStyle(dragSession, drink.id, index)}
                  key={drink.id}
                  onPointerDown={(event) => startDrag(event, drink.id, index)}
                  tabIndex={0}
                  aria-roledescription={t('organize.draggable')}
                  aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
                  aria-label={t('organize.position', { name: content.name, index: previewPosition(dragSession, drink.id, index) + 1 })}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || saving) return
                    const offset = ARROW_OFFSETS[event.key]
                    if (offset === undefined) return
                    event.preventDefault()
                    move(drink.id, index + offset)
                  }}
                >
                  <div className="organize-card-inner">
                    <div className="organize-image-wrap">
                      <DrinkArtwork drink={drink} alt="" className="organize-image" />
                      <button type="button" className="organize-edit" aria-label={t('home.editDrink', { name: content.name })} disabled={saving} onClick={() => onEditDrink(drink)}><EditIcon /></button>
                    </div>
                    <div className="organize-card-copy">
                      <span className="organize-position">{String(previewPosition(dragSession, drink.id, index) + 1).padStart(2, '0')}</span>
                      <h2 title={content.name}>{content.name}</h2>
                      <p>{content.description}</p>
                    </div>
                    <div className="organize-card-actions">
                      <button type="button" aria-label={t('organize.moveBack', { name: content.name })} disabled={saving || index === 0} onClick={() => move(drink.id, index - 1)}><ArrowLeftIcon /><span>{t('organize.back')}</span></button>
                      <button type="button" aria-label={t('organize.moveForward', { name: content.name })} disabled={saving || index === store.coverFlow.length - 1} onClick={() => move(drink.id, index + 1)}><ArrowRightIcon /><span>{t('organize.forward')}</span></button>
                      <button type="button" className="organize-remove" aria-label={t('organize.remove', { name: content.name })} disabled={saving || store.coverFlow.length === 1} onClick={(event) => {
                        removeTriggerRef.current = event.currentTarget
                        setRemovedName(null)
                        setSaveError(false)
                        setPendingRemoval(drink)
                      }}><TrashIcon /><span>{t('organize.removeLabel')}</span></button>
                    </div>
                  </div>
                </article>
                )
              })}
              <button type="button" className="organize-add-card" aria-label={t('organize.add')} disabled={saving} onClick={onNewDrink}>
                <PlusIcon />
                <span>{t('organize.add')}</span>
              </button>
            </section>
          </div>
          <footer className="wizard-footer organize-footer">
            <p>{t('organize.hint')}</p>
            <div>
              <button type="button" className="text-button wizard-next" disabled={saving} onClick={onBack}><CheckIcon />{t('organize.done')}</button>
            </div>
          </footer>
        </>
      )}
      {pendingRemoval && (
        <ConfirmRemoveDialog
          drink={pendingRemoval}
          saving={saving}
          saveError={saveError}
          triggerRef={removeTriggerRef}
          onCancel={() => { setSaveError(false); setPendingRemoval(null) }}
          onConfirm={async () => { await remove(pendingRemoval.id) }}
        />
      )}
    </main>
  )
}
