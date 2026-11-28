import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DisplayState } from '../decaid/client'
import { createLogger } from '../logging/logger'
import { ToggleField } from './ToggleField'
import { RecipeSlider } from './RecipeSlider'

export interface DisplaySettingsClient {
  getDisplayState(): Promise<DisplayState>
  setDisplayBrightness(brightness: number): Promise<DisplayState>
  setDisplayWakeLock(enabled: boolean): Promise<DisplayState>
}

const log = createLogger('info')

export function SystemDisplayPanel({ client }: { client: DisplaySettingsClient }) {
  const { t } = useTranslation()
  const [display, setDisplay] = useState<DisplayState | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadNonce, setLoadNonce] = useState(0)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState(false)
  const mounted = useRef(true)
  const operation = useRef(0)

  useEffect(() => {
    mounted.current = true
    let alive = true
    setLoadState('loading')
    void client.getDisplayState().then((state) => {
      if (!alive) return
      setDisplay(state)
      setLoadState('ready')
    }).catch((error: unknown) => {
      log.error('load display settings failed', { error: String(error) })
      if (alive) setLoadState('error')
    })
    return () => {
      alive = false
      mounted.current = false
      operation.current += 1
    }
  }, [client, loadNonce])

  const updateBrightness = (brightness: number) => {
    if (pending) return
    const id = ++operation.current
    setPending(true)
    setActionError(false)
    void client.setDisplayBrightness(brightness).then((state) => {
      if (!mounted.current || operation.current !== id) return
      setDisplay(state)
      log.info('display brightness applied', { requestedBrightness: state.requestedBrightness, actualBrightness: state.brightness })
    }).catch((error: unknown) => {
      log.error('set display brightness failed', { brightness, error: String(error) })
      if (mounted.current && operation.current === id) setActionError(true)
    }).finally(() => {
      if (mounted.current && operation.current === id) setPending(false)
    })
  }

  const updateWakeLock = (enabled: boolean) => {
    if (pending) return
    const id = ++operation.current
    setPending(true)
    setActionError(false)
    void client.setDisplayWakeLock(enabled).then((state) => {
      if (!mounted.current || operation.current !== id) return
      setDisplay(state)
    }).catch((error: unknown) => {
      log.error('set display wake lock failed', { enabled, error: String(error) })
      if (mounted.current && operation.current === id) setActionError(true)
    }).finally(() => {
      if (mounted.current && operation.current === id) setPending(false)
    })
  }

  return <>
    <h2>{t('system.display')}</h2>
    {loadState === 'loading' && <p role="status">{t('common.loading')}</p>}
    {loadState === 'error' && <div role="alert"><p>{t('system.displayLoadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('system.retry')}</button></div>}
    {loadState === 'ready' && display && <div className="system-settings-form">
      <p>{t('system.brightnessHint')}</p>
      <RecipeSlider id="system-brightness" className="system-brightness-slider" label={t('system.screenBrightness')} min={0} max={100} step={1} unit="%" value={display.requestedBrightness} disabled={pending || !display.platformSupported.brightness} onChange={updateBrightness} />
      <p role="status" className="system-display-values"><span>{t('system.actualBrightness', { value: display.brightness })}</span><span>{t('system.requestedBrightness', { value: display.requestedBrightness })}</span></p>
      {display.lowBatteryBrightnessActive && <p>{t('system.lowBatteryBrightnessActive')}</p>}
      <ToggleField label={t('system.keepScreenAwake')} checked={display.wakeLockEnabled} disabled={pending || !display.platformSupported.wakeLock} onChange={updateWakeLock} />
      <p>{t('system.screensaverBoundary')}</p>
      {actionError && <p role="alert">{t('system.displayUpdateFailed')}</p>}
    </div>}
  </>
}
