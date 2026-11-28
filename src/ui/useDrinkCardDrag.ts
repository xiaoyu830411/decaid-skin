import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { createLogger } from '../logging/logger'

const log = createLogger('info')
const HOLD_DELAY = 650
const MOVE_TOLERANCE = 8

export interface DragSession {
  pointerId: number
  drinkId: string
  sourceIndex: number
  targetIndex: number
  startX: number
  startY: number
  x: number
  y: number
  active: boolean
  rects: DOMRect[]
}

interface DrinkCardDragOptions {
  gridRef: RefObject<HTMLElement | null>
  disabled: boolean
  onMove: (id: string, targetIndex: number) => void
}

function closestCardIndex(session: DragSession, x: number, y: number): number {
  let closest = session.sourceIndex
  let closestDistance = Number.POSITIVE_INFINITY
  session.rects.forEach((rect, index) => {
    const distance = (x - (rect.left + rect.width / 2)) ** 2 + (y - (rect.top + rect.height / 2)) ** 2
    if (distance < closestDistance) {
      closest = index
      closestDistance = distance
    }
  })
  return closest
}

export function useDrinkCardDrag({ gridRef, disabled, onMove }: DrinkCardDragOptions) {
  const [session, setSession] = useState<DragSession | null>(null)
  const [wiggling, setWiggling] = useState(false)
  const sessionRef = useRef<DragSession | null>(null)
  const wigglingRef = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const moveRef = useRef(onMove)
  const disabledRef = useRef(disabled)
  moveRef.current = onMove
  disabledRef.current = disabled

  useEffect(() => {
    const clearTimer = () => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
    }
    const finish = () => {
      clearTimer()
      sessionRef.current = null
      setSession(null)
    }
    const pointerMove = (event: PointerEvent) => {
      const current = sessionRef.current
      if (!current || current.pointerId !== event.pointerId) return
      const next = { ...current, x: event.clientX, y: event.clientY }
      if (!current.active) {
        if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > MOVE_TOLERANCE) {
          log.debug('cancel drink drag before hold delay', { drinkId: current.drinkId })
          finish()
        } else {
          sessionRef.current = next
        }
        return
      }
      event.preventDefault()
      next.targetIndex = closestCardIndex(current, event.clientX, event.clientY)
      sessionRef.current = next
      setSession(next)
    }
    const pointerUp = (event: PointerEvent) => {
      const current = sessionRef.current
      if (!current || current.pointerId !== event.pointerId) return
      if (current.active && current.targetIndex !== current.sourceIndex) {
        moveRef.current(current.drinkId, current.targetIndex)
      }
      finish()
    }
    const pointerCancel = (event: PointerEvent) => {
      if (sessionRef.current?.pointerId !== event.pointerId) return
      finish()
    }
    document.addEventListener('pointermove', pointerMove, { passive: false })
    document.addEventListener('pointerup', pointerUp)
    document.addEventListener('pointercancel', pointerCancel)
    return () => {
      document.removeEventListener('pointermove', pointerMove)
      document.removeEventListener('pointerup', pointerUp)
      document.removeEventListener('pointercancel', pointerCancel)
      clearTimer()
      sessionRef.current = null
    }
  }, [])

  const startDrag = (event: ReactPointerEvent<HTMLElement>, drinkId: string, sourceIndex: number) => {
    if (disabledRef.current || sessionRef.current || event.button !== 0 || event.isPrimary === false) return
    if (event.target instanceof Element && event.target.closest('button')) return
    const cards = Array.from(gridRef.current?.querySelectorAll('.organize-card') ?? [])
    const next: DragSession = {
      pointerId: event.pointerId,
      drinkId,
      sourceIndex,
      targetIndex: sourceIndex,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: wigglingRef.current,
      rects: cards.map((card) => card.getBoundingClientRect()),
    }
    sessionRef.current = next
    setSession(next)
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (next.active) {
      log.debug('drink drag started in wiggle mode', { drinkId, sourceIndex })
      return
    }
    timer.current = setTimeout(() => {
      const current = sessionRef.current
      if (!current || current.pointerId !== next.pointerId) return
      const active = { ...current, active: true, targetIndex: closestCardIndex(current, current.x, current.y) }
      sessionRef.current = active
      wigglingRef.current = true
      setWiggling(true)
      setSession(active)
      log.debug('drink drag started', { drinkId, sourceIndex })
    }, HOLD_DELAY)
  }

  const stopWiggling = () => {
    if (!wigglingRef.current) return
    wigglingRef.current = false
    setWiggling(false)
    log.debug('drink wiggle mode stopped')
  }

  return { session, wiggling, startDrag, stopWiggling }
}
