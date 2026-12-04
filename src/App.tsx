import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguagePicker } from './ui/LanguagePicker'
import { OnboardingIntro } from './ui/OnboardingIntro'
import { Home, type HomeClient, type HomeNavigationPage } from './ui/Home'
import { PlaceholderPage } from './ui/PlaceholderPage'
import { OrganizeDrinksPage } from './ui/OrganizeDrinksPage'
import { DrinkWizardPage } from './ui/DrinkWizardPage'
import { FreeCreationPage, type FreeCreationClient } from './ui/FreeCreationPage'
import { HistoryPage, type HistoryClient } from './ui/HistoryPage'
import { MachineSettingsPage, type MachineSettingsClient } from './ui/MachineSettingsPage'
import { SystemSettingsPage, type SystemSettingsClient } from './ui/SystemSettingsPage'
import { SleepPage } from './ui/SleepPage'
import {
  getStoredLanguage,
  setStoredLanguage,
  guessLanguage,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
} from './i18n/languageStore'
import { DecaidClient, type MachineSnapshotStatus, type MachineStateSnapshot } from './decaid/client'
import { ExtractionPage, type ExtractionClient } from './ui/ExtractionPage'
import { UtilityActivityPage } from './ui/UtilityActivityPage'
import { createLogger } from './logging/logger'
import { parseOnboardingPreferences } from './onboarding/preferences'
import type { Drink } from './drinks/model'
import { DEFAULT_DRINK_THEME, drinkThemeStyle } from './ui/drinkTheme'
import { useAppViewport } from './viewport/useAppViewport'

export interface AppClient extends HomeClient, ExtractionClient, FreeCreationClient, HistoryClient, MachineSettingsClient, SystemSettingsClient {
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  deleteStore(namespace: string, key: string): Promise<void>
  getSkinServerStatus(): Promise<{ serving: boolean; port: number | null }>
  openExternal(url: string): void
  subscribeMachineSnapshots(
    listener: (snapshot: MachineStateSnapshot) => void,
    onStatus?: (status: MachineSnapshotStatus) => void,
  ): () => void
}

interface AppProps {
  storage?: Storage
  client?: AppClient
}

const log = createLogger('info')

type Stage = 'loading' | 'language' | 'intro' | 'home' | 'editDrink' | 'newDrink' | HomeNavigationPage

const MACHINE_TAKEOVER_STATES = new Set([
  'preheating',
  'espresso',
  'steam',
  'hotWater',
  'flush',
  'needsWater',
  'error',
])

function isUtilityActivitySnapshot(
  snapshot: MachineStateSnapshot,
): snapshot is MachineStateSnapshot & { state: 'hotWater' | 'steam' | 'flush' } {
  return snapshot.state === 'hotWater' || snapshot.state === 'steam' || snapshot.state === 'flush'
}

export function App({ storage = window.localStorage, client: providedClient }: AppProps) {
  const { t, i18n } = useTranslation()
  useAppViewport()
  const [defaultClient] = useState(() => new DecaidClient())
  const client = providedClient ?? defaultClient
  const [stage, setStage] = useState<Stage>('loading')
  const [saveError, setSaveError] = useState(false)
  const [languageSaveWarning, setLanguageSaveWarning] = useState(false)
  const [confirmingLanguage, setConfirmingLanguage] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [languageChangeOnly, setLanguageChangeOnly] = useState(false)
  const [machineSnapshot, setMachineSnapshot] = useState<MachineStateSnapshot | null>(null)
  const [machineConnection, setMachineConnection] = useState<MachineSnapshotStatus>({ phase: 'connected', attempt: 0 })
  const [completionDismissed, setCompletionDismissed] = useState(false)
  const [activityDismissed, setActivityDismissed] = useState(false)
  const [completedSnapshot, setCompletedSnapshot] = useState<MachineStateSnapshot | null>(null)
  const [exceptionDismissed, setExceptionDismissed] = useState<string | null>(null)
  const [activeDrink, setActiveDrink] = useState<Drink | null>(null)
  const [homeFocusDrinkId, setHomeFocusDrinkId] = useState<string | null>(null)
  const [organizeFocusDrinkId, setOrganizeFocusDrinkId] = useState<string | null>(null)
  const [editingDrink, setEditingDrink] = useState<Drink | null>(null)
  const [editingOrigin, setEditingOrigin] = useState<'home' | 'organize'>('home')
  const [editingInitialStep, setEditingInitialStep] = useState<1 | 3>(1)
  const lastMachineState = useRef('')
  const previousMachineSnapshot = useRef<MachineStateSnapshot | null>(null)
  const [wakeNonce, setWakeNonce] = useState(0)
  const [ignoredScaleReminderWake, setIgnoredScaleReminderWake] = useState<number | null>(null)

  useEffect(() => {
    return client.subscribeMachineSnapshots((snapshot) => {
      const previous = previousMachineSnapshot.current
      previousMachineSnapshot.current = snapshot
      if (previous?.state === 'sleeping' && snapshot.state === 'idle') {
        log.info('machine woke from sleep; evaluating scale reminder', { previousState: previous.state, state: snapshot.state })
        setWakeNonce((nonce) => nonce + 1)
      }
      const stateKey = `${snapshot.state}/${snapshot.substate}`
      if (stateKey !== lastMachineState.current) {
        log.info('machine state changed', { state: snapshot.state, substate: snapshot.substate })
        lastMachineState.current = stateKey
      }
      if (snapshot.state === 'idle' || (snapshot.state === 'espresso' && snapshot.substate === 'pouringDone')
        || snapshot.state !== previous?.state
        || (snapshot.substate === 'preparingForShot' && previous?.substate !== 'preparingForShot')) {
        setActivityDismissed(false)
      }
      if (snapshot.state === 'espresso' && snapshot.substate === 'pouringDone') {
        log.info('hold extraction completion for manual return', {
          state: snapshot.state,
          substate: snapshot.substate,
          timestamp: snapshot.timestamp,
        })
        setCompletedSnapshot(snapshot)
      } else if (snapshot.state === 'idle'
        && previous?.state === 'espresso'
        && (previous.substate === 'pouring' || previous.substate === 'preinfusion')) {
        log.info('hold direct-idle extraction completion for manual return', {
          previousState: previous.state,
          previousSubstate: previous.substate,
          state: snapshot.state,
          substate: snapshot.substate,
          timestamp: snapshot.timestamp,
        })
        setCompletedSnapshot({ ...previous, timestamp: snapshot.timestamp, substate: 'pouringDone' })
      } else if (snapshot.state !== 'idle') {
        setCompletedSnapshot(null)
        setCompletionDismissed(false)
      }
      if (snapshot.state !== 'needsWater' && snapshot.state !== 'error') setExceptionDismissed(null)
      setMachineSnapshot(snapshot)
    }, setMachineConnection)
  }, [client])

  useEffect(() => {
    let alive = true
    // 重启清理：分享快照、手机录入会话与历史记录引用都是临时状态，启动时一律删除。
    const cleanupShareSessions = async () => {
      for (const key of ['shareDownload', 'phoneEntry', 'historyShare'] as const) {
        try {
          const raw = await client.getStore<unknown>('easy-mode', key)
          if (!alive) return
          if (raw === null) {
            log.debug('no leftover share session', { key })
            continue
          }
          log.info('removing leftover share session on startup', { key })
          await client.deleteStore('easy-mode', key)
          if (!alive) return
          log.info('leftover share session removed', { key })
        } catch (cause) {
          if (alive) log.error('share session startup cleanup failed', { key, error: String(cause) })
        }
      }
    }
    void cleanupShareSessions()
    return () => { alive = false }
  }, [client])

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const raw = await client.getStore<unknown>('easy-mode', 'onboarding')
        const preferences = parseOnboardingPreferences(raw)
        if (!alive) return
        if (raw !== null && preferences === null) {
          log.warn('invalid onboarding preferences', { payload: JSON.stringify(raw) })
        }
        if (raw === null) {
          const legacyLanguage = getStoredLanguage(storage)
          if (legacyLanguage) {
            await i18n.changeLanguage(legacyLanguage)
            try {
              await client.setStore('easy-mode', 'onboarding', {
                schemaVersion: 1,
                language: legacyLanguage,
                completed: false,
              })
              log.info('migrated legacy language to onboarding store', { language: legacyLanguage })
              if (alive) setStage('intro')
            } catch (error) {
              log.error('migrate legacy language failed', {
                language: legacyLanguage,
                error: String(error),
              })
              if (alive) {
                setSaveError(true)
                setStage('language')
              }
            }
            return
          }
        }
        if (preferences) {
          setStoredLanguage(storage, preferences.language)
          await i18n.changeLanguage(preferences.language)
        }
        if (alive) setStage(preferences?.completed ? 'home' : preferences ? 'intro' : 'language')
      } catch (error) {
        log.error('load onboarding preferences failed', { error: String(error) })
        if (alive) setStage('language')
      }
    }
    void load()
    return () => { alive = false }
  }, [])

  const returnHome = () => {
    setHomeFocusDrinkId(activeDrink?.id ?? null)
    setStage('home')
  }

  const confirmLanguage = async (code: LanguageCode) => {
    if (confirmingLanguage) return
    setConfirmingLanguage(true)
    await i18n.changeLanguage(code)
    setSaveError(false)
    setLanguageSaveWarning(false)
    try {
      await client.setStore('easy-mode', 'onboarding', { schemaVersion: 1, language: code, completed: languageChangeOnly })
      setStoredLanguage(storage, code)
      if (languageChangeOnly) returnHome()
      else setStage('intro')
      setLanguageChangeOnly(false)
    } catch (error) {
      log.error('save onboarding language failed', { language: code, error: String(error) })
      if (languageChangeOnly) {
        setSaveError(true)
      } else {
        setLanguageSaveWarning(true)
        setStage('intro')
      }
    } finally {
      setConfirmingLanguage(false)
    }
  }

  const completeOnboarding = async () => {
    if (completing) return
    const language = guessLanguage({ language: i18n.language })
    setCompleting(true)
    setSaveError(false)
    try {
      await client.setStore('easy-mode', 'onboarding', { schemaVersion: 1, language, completed: true })
      setStage('home')
    } catch (error) {
      setSaveError(true)
      log.error('complete onboarding failed', { language, error: String(error) })
    } finally {
      setCompleting(false)
    }
  }

  const displayedSnapshot = completedSnapshot ?? machineSnapshot
  const extractionVisible = stage !== 'language'
    && stage !== 'machineSettings'
    && displayedSnapshot !== null
    && (completedSnapshot !== null || MACHINE_TAKEOVER_STATES.has(displayedSnapshot.state))
    && (!activityDismissed || (displayedSnapshot.state === 'espresso' && displayedSnapshot.substate === 'pouringDone'))
    && !(displayedSnapshot.substate === 'pouringDone' && completionDismissed)
    && !((displayedSnapshot.state === 'needsWater' || displayedSnapshot.state === 'error') && exceptionDismissed === displayedSnapshot.state)
  const extractionRetained = activityDismissed
    && displayedSnapshot !== null
    && displayedSnapshot.substate !== 'pouringDone'
    && MACHINE_TAKEOVER_STATES.has(displayedSnapshot.state)
  const returnLabel = stage === 'home'
    ? t('common.backHome')
    : stage === 'free'
      ? t('extraction.returnFree')
      : stage === 'loading' || stage === 'language' || stage === 'intro'
        ? t('extraction.return')
        : t('extraction.returnTo', { page: t(`nav.${stage}`) })

  const sourcePage = (() => {
  if (stage === 'loading') return <main aria-busy="true">{t('common.loading')}</main>
  if (stage === 'language') {
    return <LanguagePicker
      languages={SUPPORTED_LANGUAGES}
      onConfirm={confirmLanguage}
      saving={confirmingLanguage}
      error={saveError ? t('onboarding.saveFailed') : undefined}
    />
  }
  if (stage === 'intro') {
    return <OnboardingIntro
      onComplete={completeOnboarding}
      saving={completing}
      error={saveError
        ? t('onboarding.saveFailed')
        : languageSaveWarning
          ? t('onboarding.saveFailedRestart')
          : undefined}
    />
  }

  if (stage === 'sleep' || machineSnapshot?.state === 'sleeping') {
    return <SleepPage
      client={client}
      snapshot={machineSnapshot}
      connection={machineConnection}
      requestOnMount={stage === 'sleep'}
      onBack={returnHome}
    />
  }

  if (stage === 'organize') {
    return <OrganizeDrinksPage client={client} currentDrink={activeDrink} onBack={() => setStage('home')} onNewDrink={() => setStage('newDrink')} focusDrinkId={organizeFocusDrinkId} onFocusDrinkHandled={() => setOrganizeFocusDrinkId(null)} onEditDrink={(drink) => {
      log.info('open drink editor', { drinkId: drink.id, origin: 'organize' })
      setEditingDrink(drink)
      setEditingOrigin('organize')
      setEditingInitialStep(1)
      setStage('editDrink')
    }} />
  }

  if (stage === 'newDrink') {
    return <DrinkWizardPage client={client} currentDrink={activeDrink} onBack={() => setStage('organize')} onSaved={(drinkId) => {
      setHomeFocusDrinkId(drinkId)
      setStage('home')
    }} />
  }

  if (stage === 'editDrink' && editingDrink) {
    return <DrinkWizardPage client={client} currentDrink={activeDrink} editingDrink={editingDrink} initialStep={editingInitialStep} onBack={editingOrigin === 'organize' ? () => setStage('organize') : returnHome} onSaved={(drinkId, options) => {
      if (editingOrigin === 'organize') {
        if (options?.savedAsCopy) setOrganizeFocusDrinkId(drinkId)
        setStage('organize')
        return
      }
      setHomeFocusDrinkId(drinkId)
      setStage('home')
    }} onDeleted={() => {
      if (editingOrigin === 'organize') {
        setEditingDrink(null)
        setStage('organize')
        return
      }
      setHomeFocusDrinkId(null)
      setEditingDrink(null)
      setActiveDrink(null)
      setStage('home')
    }} />
  }

  if (stage === 'free') {
    return <FreeCreationPage client={client} currentDrink={activeDrink} onBack={returnHome} />
  }

  if (stage === 'history') {
    return <HistoryPage client={client} currentDrink={activeDrink} onBack={returnHome} />
  }

  if (stage === 'machineSettings') {
    return <MachineSettingsPage client={client} connection={machineConnection} onBack={returnHome} />
  }

  if (stage === 'systemSettings') {
    return <SystemSettingsPage client={client} onBack={returnHome} shotActive={machineSnapshot?.state === 'espresso' && machineSnapshot.substate !== 'pouringDone'} />
  }

  if (stage !== 'home') {
    return <PlaceholderPage title={t(`nav.${stage}`)} onBack={returnHome} />
  }

  return (
    <>
      <Home client={client} machineSnapshot={machineSnapshot} machineConnection={machineConnection} wakeNonce={wakeNonce} scaleReminderIgnored={ignoredScaleReminderWake !== null && ignoredScaleReminderWake === wakeNonce} onScaleReminderIgnore={() => setIgnoredScaleReminderWake(wakeNonce)} extractionVisible={extractionVisible} onNavigate={(page) => setStage(page)} onEditDrink={(drink, options) => {
        log.info('open drink editor', { drinkId: drink.id, origin: 'home', initialStep: options?.initialStep ?? 1 })
        setEditingDrink(drink)
        setEditingOrigin('home')
        setEditingInitialStep(options?.initialStep ?? 1)
        setStage('editDrink')
      }} onActiveDrinkChange={setActiveDrink} focusDrinkId={homeFocusDrinkId} onFocusDrinkHandled={() => setHomeFocusDrinkId(null)} />
      <button
        type="button"
        className="lang-badge"
        aria-label={guessLanguage({ language: i18n.language }).toUpperCase()}
        onClick={() => {
          setLanguageChangeOnly(true)
          setStage('language')
        }}
      >
        {i18n.language === 'en' ? '中' : 'EN'}
      </button>
    </>
  )
  })()

  return (
    <div
      className="app-view"
      style={activeDrink ? {
        ...drinkThemeStyle(activeDrink),
        backgroundColor: activeDrink.themeColor,
      } : undefined}
    >
      <div hidden={extractionVisible}>{sourcePage}</div>
      {(extractionVisible || extractionRetained) && displayedSnapshot && (
        <div hidden={!extractionVisible} style={{ display: extractionVisible ? 'contents' : 'none' }}>
          {isUtilityActivitySnapshot(displayedSnapshot) ? (
            <UtilityActivityPage
              key={displayedSnapshot.state}
              client={client}
              snapshot={displayedSnapshot}
              connection={machineConnection}
              themeColor={activeDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor}
              accentColor={activeDrink?.accentColor ?? DEFAULT_DRINK_THEME.accentColor}
            />
          ) : (
            <ExtractionPage
              client={client}
              snapshot={displayedSnapshot}
              connection={machineConnection}
              themeColor={activeDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor}
              accentColor={activeDrink?.accentColor ?? DEFAULT_DRINK_THEME.accentColor}
              returnLabel={returnLabel}
              sourceLabel={stage === 'free' ? t('nav.free') : undefined}
              onReturn={() => {
                if (displayedSnapshot.substate === 'pouringDone') setCompletionDismissed(true)
                if (displayedSnapshot.state === 'needsWater' || displayedSnapshot.state === 'error') {
                  setExceptionDismissed(displayedSnapshot.state)
                } else if (displayedSnapshot.substate !== 'pouringDone') {
                  setActivityDismissed(true)
                  log.info('active extraction screen dismissed without stopping machine', {
                    state: displayedSnapshot.state,
                    substate: displayedSnapshot.substate,
                  })
                }
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
