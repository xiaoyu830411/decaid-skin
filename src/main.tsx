import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from './i18n'
import { App } from './App'
import { DecaidClient } from './decaid/client'
import { getStoredLanguage, guessLanguage } from './i18n/languageStore'
import { createLogger } from './logging/logger'
import { ShareDownloadPage } from './ui/ShareDownloadPage'
import { PhoneEntryPage } from './ui/PhoneEntryPage'
import { HistoryShareDownloadPage } from './ui/HistoryShareDownloadPage'
import { resolvePhoneRoute } from './phoneRoute'
import './index.css'

const log = createLogger(import.meta.env.DEV ? 'debug' : 'info')

async function lockLandscape(): Promise<void> {
  try {
    const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined
    await (orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined)?.lock?.('landscape')
  } catch (e) {
    log.info('orientation lock unavailable', { error: String(e) })
  }
}

async function main(): Promise<void> {
  const stored = getStoredLanguage(window.localStorage)
  const initial = stored ?? guessLanguage({ language: navigator.language })
  const i18n = await initI18n(initial)
  const root = document.getElementById('root')
  if (!root) throw new Error('#root not found')

  // 手机扫码入口：竖屏页面，跳过横屏锁定，不挂载平板 App。
  const phoneRoute = resolvePhoneRoute(window.location.search)
  if (phoneRoute) {
    log.info('rendering phone page', { kind: phoneRoute.kind })
    const client = new DecaidClient()
    createRoot(root).render(
      <StrictMode>
        <I18nextProvider i18n={i18n}>
          {phoneRoute.kind === 'share' && <ShareDownloadPage token={phoneRoute.token} client={client} />}
          {phoneRoute.kind === 'entry' && <PhoneEntryPage token={phoneRoute.token} client={client} />}
          {phoneRoute.kind === 'historyShare' && <HistoryShareDownloadPage token={phoneRoute.token} client={client} />}
        </I18nextProvider>
      </StrictMode>,
    )
    return
  }

  await lockLandscape()
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App />
      </I18nextProvider>
    </StrictMode>,
  )
}

void main().catch((e) => log.error('boot failed', { error: String(e) }))
