import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DisplayState, MachineSnapshotStatus, MachineStateSnapshot, WritableMachineState } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { BackButton } from './BackButton'
import { SleepConfirmedPage } from './SleepConfirmedPage'

export interface SleepClient {
  setMachineState(state: WritableMachineState): Promise<void>
  getDisplayState(): Promise<DisplayState>
  setDisplayBrightness(brightness: number): Promise<DisplayState>
  setDisplayWakeLock(enabled: boolean): Promise<DisplayState>
}

interface SleepPageProps {
  client: SleepClient
  snapshot: MachineStateSnapshot | null
  connection: MachineSnapshotStatus
  requestOnMount: boolean
  onBack: () => void
}

const log = createLogger('info')
const CONFIRMATION_GRACE_MS = 5000

export function SleepPage({ client, snapshot, connection, requestOnMount, onBack }: SleepPageProps) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<'pendingSleep' | 'sleeping' | 'pendingWake' | 'error'>(
    snapshot?.state === 'sleeping' ? 'sleeping' : 'pendingSleep',
  )
  const [error, setError] = useState<string | null>(null)
  const operation = useRef<{ kind: 'sleep' | 'wake'; id: number } | null>(null)
  const nextOperationId = useRef(0)
  const handledSnapshot = useRef<MachineStateSnapshot | null>(null)
  const confirmationTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)
  const displayTarget = useRef<'bright' | 'dim'>('bright')
  const displayQueue = useRef<Promise<void>>(Promise.resolve())
  const displayMemory = useRef<{ brightness: number; wakeLockOverride: boolean } | null>(null)

  const queueDisplay = (task: () => Promise<void>) => {
    const queued = displayQueue.current.then(task, task)
    displayQueue.current = queued
    void queued
  }

  const reportDisplayFailure = (operationName: string, cause: unknown) => {
    log.error('sleep display operation failed', {
      operation: operationName,
      machineState: snapshot?.state ?? null,
      error: String(cause),
    })
  }

  const dimDisplay = () => {
    if (displayTarget.current === 'dim') return
    displayTarget.current = 'dim'
    log.info('sleep display dim requested', { machineState: snapshot?.state ?? null })
    queueDisplay(async () => {
      try {
        const state = await client.getDisplayState()
        displayMemory.current = {
          brightness: state.requestedBrightness > 0 ? state.requestedBrightness : 100,
          wakeLockOverride: state.wakeLockOverride,
        }
      } catch (cause: unknown) {
        reportDisplayFailure('read-before-dim', cause)
      }
      try {
        await client.setDisplayBrightness(0)
      } catch (cause: unknown) {
        reportDisplayFailure('dim-brightness', cause)
      }
      try {
        await client.setDisplayWakeLock(false)
      } catch (cause: unknown) {
        reportDisplayFailure('release-wakelock', cause)
      }
      log.info('sleep display dim sequence finished', {
        machineState: snapshot?.state ?? null,
        rememberedBrightness: displayMemory.current?.brightness ?? null,
      })
    })
  }

  const restoreDisplay = () => {
    if (displayTarget.current === 'bright') return
    displayTarget.current = 'bright'
    log.info('sleep display restore requested', {
      machineState: snapshot?.state ?? null,
      brightness: displayMemory.current?.brightness ?? null,
      wakeLockOverride: displayMemory.current?.wakeLockOverride ?? null,
    })
    queueDisplay(async () => {
      const remembered = displayMemory.current ?? { brightness: 100, wakeLockOverride: false }
      try {
        await client.setDisplayBrightness(remembered.brightness)
      } catch (cause: unknown) {
        reportDisplayFailure('restore-brightness', cause)
      }
      if (remembered.wakeLockOverride) {
        try {
          await client.setDisplayWakeLock(true)
        } catch (cause: unknown) {
          reportDisplayFailure('restore-wakelock', cause)
        }
      }
      log.info('sleep display restore sequence finished', { machineState: snapshot?.state ?? null })
    })
  }

  const clearConfirmationTimer = () => {
    if (confirmationTimer.current !== null) clearTimeout(confirmationTimer.current)
    confirmationTimer.current = null
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearConfirmationTimer()
      operation.current = null
      restoreDisplay()
    }
  }, [])

  useEffect(() => {
    if (snapshot === handledSnapshot.current) return
    handledSnapshot.current = snapshot
    if (snapshot?.state === 'sleeping' && phase !== 'pendingWake') {
      clearConfirmationTimer()
      operation.current = null
      setError(null)
      setPhase('sleeping')
      dimDisplay()
      return
    }
    if (snapshot?.state === 'idle' && (phase === 'sleeping' || phase === 'pendingWake')) {
      log.info('machine wake confirmed by snapshot', { state: snapshot.state, substate: snapshot.substate })
      restoreDisplay()
      clearConfirmationTimer()
      operation.current = null
      onBack()
    }
  }, [snapshot, phase, onBack])

  const requestState = (state: 'sleeping' | 'idle') => {
    const kind = state === 'sleeping' ? 'sleep' : 'wake'
    if (operation.current !== null) return
    const currentOperation: { kind: 'sleep' | 'wake'; id: number } = { kind, id: ++nextOperationId.current }
    operation.current = currentOperation
    setError(null)
    if (state === 'idle') restoreDisplay()
    setPhase(kind === 'sleep' ? 'pendingSleep' : 'pendingWake')
    log.info('sleep page requested machine state', { state, currentState: snapshot?.state ?? null })
    clearConfirmationTimer()
    confirmationTimer.current = setTimeout(() => {
      if (!alive.current || operation.current?.id !== currentOperation.id) return
      log.warn('machine state confirmation timed out', { state, currentState: snapshot?.state ?? null })
      operation.current = null
      setPhase(kind === 'sleep' ? 'error' : 'sleeping')
      setError(t(kind === 'sleep' ? 'sleep.timeout' : 'sleep.wakeTimeout'))
    }, CONFIRMATION_GRACE_MS)
    void client.setMachineState(state).catch((cause: unknown) => {
      log.error('sleep page machine state request failed', { state, currentState: snapshot?.state ?? null, error: String(cause) })
      if (!alive.current || operation.current?.id !== currentOperation.id) return
      clearConfirmationTimer()
      operation.current = null
      setPhase(kind === 'sleep' ? 'error' : 'sleeping')
      setError(t(kind === 'sleep' ? 'sleep.requestFailed' : 'sleep.wakeFailed'))
    })
  }

  useEffect(() => {
    if (requestOnMount && snapshot?.state !== 'sleeping') requestState('sleeping')
  }, [])

  if (phase === 'pendingSleep' || phase === 'error') {
    return <main className="sleep-page sleep-page-pending">
      <header className="page-header">
        <BackButton className="back-button" label={t('common.backHome')} onClick={onBack} />
        <h1>{t('sleep.pendingTitle')}</h1>
      </header>
      <div className="sleep-pending-content">
        {phase === 'pendingSleep' && <p role="status">{t('sleep.requesting')}</p>}
        {phase === 'error' && <div role="alert"><p>{error}</p><button type="button" className="text-button wizard-next" onClick={() => requestState('sleeping')}>{t('sleep.retry')}</button></div>}
        {connection.phase !== 'connected' && <p role="status">{t('sleep.snapshotInterrupted')}</p>}
      </div>
    </main>
  }

  return <SleepConfirmedPage
    pendingWake={phase === 'pendingWake'}
    error={error}
    connectionInterrupted={connection.phase !== 'connected'}
    onWake={() => {
      if (phase === 'sleeping') requestState('idle')
    }}
  />
}
