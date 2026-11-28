import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { createLogger } from '../logging/logger'

interface HoldToSleepButtonProps {
  label: string
  hint: string
  countdownLabel: (count: number) => string
  onComplete: () => void
}

const log = createLogger('info')
const SLEEP_HOLD_DURATION_MS = 2000

export function HoldToSleepButton({ label, hint, countdownLabel, onComplete }: HoldToSleepButtonProps) {
  const [countdown, setCountdown] = useState<number | null>(null)
  const holding = useRef(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const hintId = useId()

  function clearTimers() {
    for (const timer of timers.current) clearTimeout(timer)
    timers.current = []
  }

  function cancel(reason: string) {
    if (!holding.current) return
    holding.current = false
    clearTimers()
    setCountdown(null)
    log.debug('sleep hold cancelled', { reason })
  }

  function begin() {
    if (holding.current) return
    holding.current = true
    setCountdown(3)
    log.debug('sleep hold started')
    timers.current = [
      setTimeout(() => setCountdown(2), Math.ceil(SLEEP_HOLD_DURATION_MS / 3)),
      setTimeout(() => setCountdown(1), Math.ceil(SLEEP_HOLD_DURATION_MS * 2 / 3)),
      setTimeout(() => {
        holding.current = false
        clearTimers()
        setCountdown(null)
        log.info('sleep hold completed', { durationMs: SLEEP_HOLD_DURATION_MS })
        onComplete()
      }, SLEEP_HOLD_DURATION_MS),
    ]
  }

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || event.isPrimary === false) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    begin()
  }

  function onPointerLeave(event: PointerEvent<HTMLButtonElement>) {
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      log.debug('sleep hold pointer leave ignored while captured', { pointerId: event.pointerId })
      return
    }
    cancel('pointer-leave')
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    if (!event.repeat) begin()
  }

  function onKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    cancel(`key-up:${event.key}`)
  }

  useEffect(() => () => {
    holding.current = false
    clearTimers()
  }, [])

  return (
    <button
      type="button"
      className={`sleep-entry${countdown !== null ? ' holding' : ''}`}
      aria-label={label}
      aria-describedby={hintId}
      title={hint}
      style={{ '--sleep-hold-duration': `${SLEEP_HOLD_DURATION_MS}ms` } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerUp={() => cancel('pointer-up')}
      onPointerCancel={() => cancel('pointer-cancel')}
      onPointerLeave={onPointerLeave}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => cancel('blur')}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span id={hintId} hidden>{hint}</span>
      <span className="sleep-entry-label">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span>{label}</span>
      </span>
      {countdown !== null && (
        <span className="sleep-countdown" role="status" aria-live="polite" aria-atomic="true" aria-label={countdownLabel(countdown)}>
          <svg className="sleep-countdown-ring" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeOpacity=".16" strokeWidth="2" />
            <circle className="sleep-countdown-progress" cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" transform="rotate(-90 24 24)" />
          </svg>
          <strong key={countdown}>{countdown}</strong>
        </span>
      )}
    </button>
  )
}
