import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileData, ProfileRecord } from '../decaid/client'
import { BEVERAGE_TYPES } from '../decaid/profile'
import { createLogger } from '../logging/logger'
import type { Basket, Drink, DrinkTranslation, DrinkTranslations } from '../drinks/model'
import { DEFAULT_DRINK_STORE, DESCRIPTION_LANGUAGES, isValidDrinkProfileId, parseDrinkStore, parseShareableDrink, shareableDrinkFrom } from '../drinks/model'
import { guessLanguage, type LanguageCode } from '../i18n/languageStore'
import { appendDrink, removeDrink, replaceDrink } from '../drinks/operations'
import { DEFAULT_PROFILE_FAVORITES, loadProfileFavorites, type ProfileFavorites } from '../profiles/favorites'
import { displayProfileTitle, sortProfilesForDisplay } from './profileDisplay'
import { drinkThemeStyle, automaticDrinkTheme, DEFAULT_DRINK_THEME } from './drinkTheme'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  CheckIcon,
  HeartIcon,
  PhoneIcon,
  ShareIcon,
  TrashIcon,
  UploadIcon,
} from './icons'
import { createCustomDrinkIcon, CustomIconError } from './customDrinkIcon'
import { ProfileSparkline } from './ProfileSparkline'
import { ConfirmRemoveDialog } from './ConfirmRemoveDialog'
import { MissingProfileDialog } from './MissingProfileDialog'
import { BackButton } from './BackButton'
import { isTagListValid, parseTagInput } from './tagInput'
import { SearchField } from './SearchField'
import { filterProfilesBySearch } from './profileSearch'
import { ProfileTypeShortcuts } from './ProfileTypeShortcuts'
import { ToggleField } from './ToggleField'
import { RecipeSlider } from './RecipeSlider'
import { accentColorForBackground, parseDrinkColor } from './drinkColor'
import { buildCopyName, normalizedDrinkName } from './drinkCopy'
import { buildShareFileName, parseDrinkShare, serializeDrinkShare, type DrinkShare } from '../drinks/share'
import { buildPhoneEntrySession, buildPhoneEntryUrl, buildShareDownloadUrl, buildShareSnapshot, parsePhoneEntrySession, type PhoneEntryDraft } from '../drinks/shareSession'
import { ShareDrinkDialog, type ShareQrState } from './ShareDrinkDialog'
import { PhoneEntryDialog } from './PhoneEntryDialog'
import { ImportShareDialog } from './ImportShareDialog'
import QRCode from 'qrcode'

const log = createLogger('info')

interface DrinkWizardClient {
  getProfiles(): Promise<ProfileRecord[]>
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  openExternal(url: string): void
  getSystemInfo(): Promise<{ localIp: string }>
  getSkinServerStatus(): Promise<{ serving: boolean; port: number | null }>
  createProfile(profile: ProfileData): Promise<ProfileRecord>
  deleteProfile(id: string): Promise<void>
  deleteStore(namespace: string, key: string): Promise<void>
}

interface DrinkWizardPageProps {
  client: DrinkWizardClient
  currentDrink: Drink | null
  editingDrink?: Drink
  initialStep?: 1 | 3
  onBack: () => void
  onSaved: (drinkId: string, options?: { savedAsCopy?: boolean }) => void
  onDeleted?: () => void
}

const icons = [
  { id: 'coffee', image: './images/americano.webp' },
  { id: 'cup', image: './images/cup.webp' },
  { id: 'glass', image: './images/filter.webp' },
  { id: 'leaf', image: './images/leaf.webp' },
  { id: 'tea', image: './images/tea.webp' },
  { id: 'milk', image: './images/milk.webp' },
]
const defaultIcon = icons[0]
const defaultTheme = automaticDrinkTheme(defaultIcon.id)
const recommendedColors = ['#F6E2C1', '#F2CDC4', '#E0BAA3', '#E4BEC7', '#E5E9DC', '#F2E3CD', '#EDD9D2', '#F8FADB'] as const

const baskets: Basket[] = ['standard', 'filter3', 'custom', 'none']
const descriptionLanguageShort: Record<LanguageCode, string> = { zh: '中', 'zh-Hant': '繁', en: 'EN' }

interface TranslationDraft {
  name: string
  description: string
  tags: string
}

interface WizardDraftSnapshot {
  step: number
  maxStep: number
  translations: Record<LanguageCode, TranslationDraft>
  tagArrays: Partial<Record<LanguageCode, string[]>>
  editedTagLanguages: ReadonlySet<LanguageCode>
  multilingual: boolean
  contentLanguage: LanguageCode
  defaultLanguage: LanguageCode
  icon: string
  image: string
  theme: { themeColor: string; accentColor: string }
  automaticTheme: { themeColor: string; accentColor: string }
  colorDraft: string
  dose: number
  yieldValue: number
  temperature: number
  basket: Basket
  recommendedTimeEnabled: boolean
  recommendedMin: string
  recommendedMax: string
  recipeNotes: string
  basketNote: string
  profileId: string
  profileQuery: string
}

function translationDrafts(drink?: Drink): Record<LanguageCode, TranslationDraft> {
  return Object.fromEntries(DESCRIPTION_LANGUAGES.map((language) => [language, {
    name: drink?.translations[language]?.name ?? '',
    description: drink?.translations[language]?.description ?? '',
    tags: drink?.translations[language]?.tags?.join('、') ?? '',
  }])) as Record<LanguageCode, TranslationDraft>
}

function sourceTagArrays(source?: { translations: DrinkTranslations }): Partial<Record<LanguageCode, string[]>> {
  return Object.fromEntries(DESCRIPTION_LANGUAGES.map((language) => [
    language,
    [...(source?.translations[language]?.tags ?? [])],
  ]))
}

function isCompleteTranslation(content: DrinkTranslation | TranslationDraft | undefined): boolean {
  return Boolean(content?.name?.trim() && content.description?.trim())
}

function hasMultipleLanguages(drink: Drink | undefined): boolean {
  if (!drink) return false
  return DESCRIPTION_LANGUAGES.filter((language) => {
    const content = drink.translations[language]
    return Boolean(content?.name || content?.description || content?.tags?.length)
  }).length > 1
}

export function DrinkWizardPage({ client, currentDrink, editingDrink, initialStep = 1, onBack, onSaved, onDeleted }: DrinkWizardPageProps) {
  const { t, i18n } = useTranslation()
  const [step, setStep] = useState<number>(initialStep)
  const [maxStep, setMaxStep] = useState<number>(editingDrink ? 3 : initialStep)
  const [translations, setTranslations] = useState(() => translationDrafts(editingDrink))
  const [tagArrays, setTagArrays] = useState(() => sourceTagArrays(editingDrink))
  const [editedTagLanguages, setEditedTagLanguages] = useState<ReadonlySet<LanguageCode>>(() => new Set())
  const [multilingual, setMultilingual] = useState(() => hasMultipleLanguages(editingDrink))
  const [contentLanguage, setContentLanguage] = useState<LanguageCode>(() =>
    editingDrink?.defaultLanguage ?? guessLanguage({ language: i18n.language })
  )
  const [defaultLanguage, setDefaultLanguage] = useState<LanguageCode>(editingDrink?.defaultLanguage ?? guessLanguage({ language: i18n.language }))
  const content = translations[contentLanguage]
  const [icon, setIcon] = useState(editingDrink?.icon ?? defaultIcon.id)
  const [image, setImage] = useState(() => editingDrink
    ? editingDrink.image || icons.find((choice) => choice.id === editingDrink.icon)?.image || defaultIcon.image
    : defaultIcon.image)
  const [theme, setTheme] = useState(() => editingDrink
    ? { themeColor: editingDrink.themeColor, accentColor: editingDrink.accentColor }
    : defaultTheme)
  const [automaticTheme, setAutomaticTheme] = useState(() => editingDrink
    ? { themeColor: editingDrink.automaticThemeColor, accentColor: editingDrink.automaticAccentColor }
    : defaultTheme)
  const [colorDraft, setColorDraft] = useState(() => (editingDrink?.themeColor ?? defaultTheme.themeColor).toUpperCase())
  const [colorError, setColorError] = useState('')
  const [uploadingIcon, setUploadingIcon] = useState(false)
  const [iconUploadError, setIconUploadError] = useState('')
  const [dose, setDose] = useState(editingDrink?.doseGrams ?? 18)
  const [yieldValue, setYieldValue] = useState(editingDrink?.yieldGrams ?? 36)
  const [temperature, setTemperature] = useState(editingDrink?.temperatureC ?? 93)
  const [basket, setBasket] = useState<Basket>(editingDrink?.basket ?? 'standard')
  const [recommendedTimeEnabled, setRecommendedTimeEnabled] = useState(Boolean(editingDrink?.recommendedExtractionSeconds))
  const [recommendedMin, setRecommendedMin] = useState(editingDrink?.recommendedExtractionSeconds?.min.toString() ?? '')
  const [recommendedMax, setRecommendedMax] = useState(editingDrink?.recommendedExtractionSeconds?.max.toString() ?? '')
  const [recipeNotes, setRecipeNotes] = useState(editingDrink?.recipeNotes ?? '')
  const [basketNote, setBasketNote] = useState(editingDrink?.basketNote ?? '')
  const [profiles, setProfiles] = useState<ProfileRecord[]>([])
  const [favorites, setFavorites] = useState<ProfileFavorites>(DEFAULT_PROFILE_FAVORITES)
  const [profileId, setProfileId] = useState(editingDrink?.profileId ?? '')
  const [profileQuery, setProfileQuery] = useState('')
  const [profileLoadState, setProfileLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [profileLoadNonce, setProfileLoadNonce] = useState(0)
  const profileLoadRequest = useRef<Promise<ProfileRecord[] | null> | null>(null)
  const pendingPhoneProfile = useRef<{ requestedId: string; fallbackId: string } | null>(null)
  const [missingProfileDismissed, setMissingProfileDismissed] = useState(initialStep === 3)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [error, setError] = useState('')
  const [copyMode, setCopyMode] = useState(false)
  const [copyPreparing, setCopyPreparing] = useState(false)
  const [copySaved, setCopySaved] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareError, setShareError] = useState(false)
  const [shareInvalid, setShareInvalid] = useState('')
  const [shareBrowserOpened, setShareBrowserOpened] = useState(false)
  const [shareQr, setShareQr] = useState<ShareQrState | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState('')
  const [importNotice, setImportNotice] = useState('')
  const [importedProfile, setImportedProfile] = useState<{ title: string; profile: ProfileData } | null>(null)
  const [rollbackFailed, setRollbackFailed] = useState(false)
  const [importDialog, setImportDialog] = useState<'choose' | 'qr' | null>(null)
  const [importDialogBusy, setImportDialogBusy] = useState(false)
  const [importDialogError, setImportDialogError] = useState('')
  const [importQr, setImportQr] = useState<{ svg: string; token: string } | null>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  const importTriggerRef = useRef<HTMLButtonElement>(null)
  const shareTriggerRef = useRef<HTMLButtonElement>(null)
  const [phoneOpen, setPhoneOpen] = useState(false)
  const [phoneBusy, setPhoneBusy] = useState(false)
  const [phoneError, setPhoneError] = useState('')
  const [phoneQr, setPhoneQr] = useState<{ svg: string; token: string } | null>(null)
  const phoneTriggerRef = useRef<HTMLButtonElement>(null)
  const copySnapshot = useRef<WizardDraftSnapshot | null>(null)
  const copySavedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [pendingDeletion, setPendingDeletion] = useState(false)
  const deleteTriggerRef = useRef<HTMLButtonElement>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (copySavedTimer.current !== null) clearTimeout(copySavedTimer.current)
    }
  }, [])

  useEffect(() => {
    let alive = true
    setProfileLoadState('loading')
    log.debug('load drink wizard profiles')
    profileLoadRequest.current = Promise.all([client.getProfiles(), loadProfileFavorites(client)]).then(([records, favoritesValue]) => {
      if (!alive) return null
      const visible = records.filter((record) => record.visibility === 'visible'
        && (record.profile.beverage_type === 'espresso' || record.profile.beverage_type === 'pourover'))
      setProfiles(visible)
      setFavorites(favoritesValue)
      setProfileLoadState('ready')
      log.info('drink wizard profiles loaded', { total: records.length, visible: visible.length, favorites: favoritesValue.ids.length })
      return visible
    }).catch((cause: unknown) => {
      if (!alive) return null
      setProfileLoadState('error')
      log.error('load drink wizard profiles failed', { error: String(cause) })
      return null
    })
    return () => { alive = false }
  }, [client, profileLoadNonce])

  const favoritesSet = useMemo(() => new Set(favorites.ids), [favorites])
  const sortedProfiles = useMemo(
    () => sortProfilesForDisplay(profiles, favoritesSet, i18n.language),
    [profiles, favoritesSet, i18n.language],
  )
  const filteredProfiles = useMemo(
    () => filterProfilesBySearch(sortedProfiles, profileQuery, i18n.language, t),
    [sortedProfiles, profileQuery, i18n.language, t],
  )

  useEffect(() => {
    if (profileLoadState !== 'ready') return
    const pending = pendingPhoneProfile.current
    if (pending) {
      pendingPhoneProfile.current = null
      const match = sortedProfiles.find((record) => record.id === pending.requestedId)
      if (match) {
        setImportedProfile(null)
        setProfileId(match.id)
        log.info('phone entry deferred profile matched', { profileId: match.id })
      } else {
        const fallback = sortedProfiles.find((record) => record.id === pending.fallbackId
          || record.metadata?.filename === `${pending.fallbackId}.json`)
        setProfileId(fallback?.id ?? (pending.fallbackId || sortedProfiles[0]?.id || ''))
        log.warn('phone entry deferred profile missing; restoring previous selection', {
          profileId: pending.requestedId,
          fallbackProfileId: (fallback?.id ?? pending.fallbackId) || null,
        })
      }
      return
    }
    // 加载前不得清空原绑定；有效引用仅规范化 id，新建空选择才默认首项。
    setProfileId((current) => {
      const match = sortedProfiles.find((record) => record.id === current)
        ?? sortedProfiles.find((record) => record.metadata?.filename === `${current}.json`)
      if (match) return match.id
      return current || sortedProfiles[0]?.id || ''
    })
  }, [sortedProfiles, profileLoadState])

  const selectedProfileRecord = profiles.find((record) => record.id === profileId)
    ?? profiles.find((record) => record.metadata?.filename === `${profileId}.json`)
  const missingProfile = Boolean(editingDrink && profileLoadState === 'ready' && !importedProfile && !selectedProfileRecord)

  const busy = saving || copyPreparing || copySaved || shareBusy || importBusy || phoneBusy || importDialogBusy

  const uploadIcon = async (file: File | undefined) => {
    if (!file || uploadingIcon) return
    setUploadingIcon(true)
    setIconUploadError('')
    log.debug('process custom drink icon', { type: file.type, size: file.size })
    try {
      const artwork = await createCustomDrinkIcon(file)
      if (!mounted.current) {
        log.info('discard custom drink icon after wizard closed')
        return
      }
      setImage(artwork.image)
      setIcon('custom')
      applyAutomaticTheme({ themeColor: artwork.themeColor, accentColor: artwork.accentColor })
      log.info('custom drink icon processed', { themeColor: artwork.themeColor })
    } catch (cause) {
      if (!mounted.current) return
      const code = cause instanceof CustomIconError ? cause.code : 'read'
      setIconUploadError(t(`wizard.iconUploadErrors.${code}`))
      log.warn('custom drink icon rejected', { code, type: file.type, size: file.size, error: String(cause) })
    } finally {
      if (mounted.current) setUploadingIcon(false)
    }
  }

  const changeContent = (field: keyof TranslationDraft, value: string) => {
    setTranslations((current) => ({ ...current, [contentLanguage]: { ...current[contentLanguage], [field]: value } }))
    if (field === 'tags') {
      setEditedTagLanguages((current) => new Set(current).add(contentLanguage))
    }
    setError('')
  }

  const tagsForLanguage = (language: LanguageCode, input: string): string[] => (
    editedTagLanguages.has(language)
      ? parseTagInput(input)
      : [...(tagArrays[language] ?? parseTagInput(input))]
  )

  const applyAutomaticTheme = (next: { themeColor: string; accentColor: string }) => {
    setTheme(next)
    setAutomaticTheme(next)
    setColorDraft(next.themeColor.toUpperCase())
    setColorError('')
  }

  const changeColor = (input: string, normalize = false) => {
    const themeColor = parseDrinkColor(input)
    setColorDraft(normalize && themeColor ? themeColor : input)
    setColorError(themeColor ? '' : t('wizard.colorInvalid'))
    if (themeColor) setTheme({ themeColor, accentColor: accentColorForBackground(themeColor) })
  }

  const changeRecommendedTimeEnabled = (enabled: boolean) => {
    setRecommendedTimeEnabled(enabled)
    setRecommendedMin(enabled ? '20' : '')
    setRecommendedMax(enabled ? '40' : '')
    setError('')
  }

  const startCopy = async () => {
    if (!editingDrink || saving || uploadingIcon || copyPreparing || copyMode) return
    setCopyPreparing(true)
    log.debug('prepare drink copy draft', { drinkId: editingDrink.id })
    try {
      const raw = await client.getStore<unknown>('easy-mode', 'drinks')
      if (!mounted.current) return
      const store = raw === null ? DEFAULT_DRINK_STORE : parseDrinkStore(raw)
      if (!store) throw new Error('invalid easy-mode/drinks store')
      const taken = new Set(store.coverFlow.flatMap((item) => Object.values(item.translations)
        .map((translation) => translation?.name)
        .filter((value): value is string => Boolean(value))
        .map(normalizedDrinkName)))
      const suffixed = { ...translations }
      for (const language of DESCRIPTION_LANGUAGES) {
        const name = buildCopyName({
          base: translations[language].name,
          suffix: t('wizard.copySuffix', { lng: language }),
          numberedSuffix: (number) => t('wizard.copySuffixNumbered', { lng: language, number }),
          taken,
        })
        if (name) suffixed[language] = { ...suffixed[language], name }
      }
      copySnapshot.current = {
        step, maxStep, translations, tagArrays, editedTagLanguages, multilingual, contentLanguage, defaultLanguage,
        icon, image, theme, automaticTheme, colorDraft, dose, yieldValue, temperature,
        basket, recommendedTimeEnabled, recommendedMin, recommendedMax, recipeNotes,
        basketNote, profileId, profileQuery,
      }
      setTranslations(suffixed)
      setCopyMode(true)
      setError('')
      setSaveError(false)
      setStep(1)
      log.info('drink copy draft started', {
        drinkId: editingDrink.id,
        names: DESCRIPTION_LANGUAGES.map((language) => suffixed[language].name).filter(Boolean),
      })
    } catch (cause) {
      if (mounted.current) setSaveError(true)
      log.error('prepare drink copy draft failed', { drinkId: editingDrink.id, error: String(cause) })
    } finally {
      if (mounted.current) setCopyPreparing(false)
    }
  }

  const cancelCopy = () => {
    const snapshot = copySnapshot.current
    if (!snapshot || saving) return
    setStep(snapshot.step)
    setMaxStep(snapshot.maxStep)
    setTranslations(snapshot.translations)
    setTagArrays(snapshot.tagArrays)
    setEditedTagLanguages(snapshot.editedTagLanguages)
    setMultilingual(snapshot.multilingual)
    setContentLanguage(snapshot.contentLanguage)
    setDefaultLanguage(snapshot.defaultLanguage)
    setIcon(snapshot.icon)
    setImage(snapshot.image)
    setTheme(snapshot.theme)
    setAutomaticTheme(snapshot.automaticTheme)
    setColorDraft(snapshot.colorDraft)
    setDose(snapshot.dose)
    setYieldValue(snapshot.yieldValue)
    setTemperature(snapshot.temperature)
    setBasket(snapshot.basket)
    setRecommendedTimeEnabled(snapshot.recommendedTimeEnabled)
    setRecommendedMin(snapshot.recommendedMin)
    setRecommendedMax(snapshot.recommendedMax)
    setRecipeNotes(snapshot.recipeNotes)
    setBasketNote(snapshot.basketNote)
    setProfileId(snapshot.profileId)
    setProfileQuery(snapshot.profileQuery)
    copySnapshot.current = null
    setCopyMode(false)
    setError('')
    setSaveError(false)
    setColorError('')
    log.info('drink copy draft cancelled', { drinkId: editingDrink?.id })
  }

  const openShare = () => {
    if (busy || uploadingIcon) return
    setShareError(false)
    setShareInvalid('')
    setShareBrowserOpened(false)
    setShareQr(null)
    setShareOpen(true)
    log.debug('open drink share dialog', { name: content.name, profileId })
  }

  const closeShare = () => {
    if (shareBusy) return
    setShareOpen(false)
    setShareError(false)
    setShareInvalid('')
    setShareBrowserOpened(false)
    setShareQr(null)
    log.info('drink share dialog closed', { name: content.name })
  }

  const shareSaveLocal = async () => {
    if (shareBusy) return
    const selectedProfile: { id: string; profile: ProfileData } | undefined = importedProfile
      ? { id: 'imported-pending', profile: importedProfile.profile }
      : profiles.find((record) => record.id === profileId)
    if (!selectedProfile) return
    setShareInvalid('')
    const validated = validateDraft(false)
    if (!validated) {
      // 反馈：校验失败在分享对话框内提示，不静默关窗也不跳步。
      log.warn('share drink validation failed', { profileId })
      return
    }
    setShareBusy(true)
    setShareError(false)
    setShareBrowserOpened(false)
    const drink = buildDraftDrink(validated, `share-${crypto.randomUUID()}`, selectedProfile.id)
    const text = serializeDrinkShare(drink, selectedProfile.profile)
    if (!text) {
      setShareBusy(false)
      setShareError(true)
      log.error('share serialize failed', { profileId: selectedProfile.id, name: validated.trimmedName })
      return
    }
    const fileName = buildShareFileName(validated.trimmedName, new Date())
    log.info('share local browser requested', { fileName, profileId: selectedProfile.id, length: text.length })
    try {
      const serverStatus = await client.getSkinServerStatus()
      if (!mounted.current) return
      if (!serverStatus.serving || serverStatus.port === null) {
        throw new Error(`skin server unavailable: ${JSON.stringify(serverStatus)}`)
      }
      const token = crypto.randomUUID()
      const url = buildShareDownloadUrl({ localIp: '127.0.0.1', port: serverStatus.port, token })
      if (!url) throw new Error(`invalid local share download port: ${serverStatus.port}`)
      const snapshot = buildShareSnapshot({
        token, fileName, payload: text, now: Date.now(),
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await client.setStore('easy-mode', 'shareDownload', snapshot)
      if (!mounted.current) return
      client.openExternal(url)
      setShareBrowserOpened(true)
      log.info('share local browser opened', { fileName, profileId: selectedProfile.id, expiresAt: snapshot.expiresAt })
    } catch (cause) {
      if (!mounted.current) return
      setShareError(true)
      log.error('share local browser failed', { fileName, profileId: selectedProfile.id, error: String(cause) })
    } finally {
      if (mounted.current) setShareBusy(false)
    }
  }

  const shareQrDownload = async () => {
    if (shareBusy) return
    const selectedProfile: { id: string; profile: ProfileData } | undefined = importedProfile
      ? { id: 'imported-pending', profile: importedProfile.profile }
      : profiles.find((record) => record.id === profileId)
    if (!selectedProfile) return
    setShareInvalid('')
    const validated = validateDraft(false)
    if (!validated) {
      // 反馈：校验失败在分享对话框内提示，不静默关窗也不跳步。
      log.warn('share drink validation failed', { profileId })
      return
    }
    setShareBusy(true)
    setShareError(false)
    const drink = buildDraftDrink(validated, `share-${crypto.randomUUID()}`, selectedProfile.id)
    const text = serializeDrinkShare(drink, selectedProfile.profile)
    if (!text) {
      setShareBusy(false)
      setShareError(true)
      log.error('share serialize failed', { profileId: selectedProfile.id, name: validated.trimmedName })
      return
    }
    const fileName = buildShareFileName(validated.trimmedName, new Date())
    try {
      const [systemInfo, serverStatus] = await Promise.all([client.getSystemInfo(), client.getSkinServerStatus()])
      if (!mounted.current) return
      if (!serverStatus.serving || serverStatus.port === null) {
        throw new Error(`skin server unavailable: ${JSON.stringify(serverStatus)}`)
      }
      const token = crypto.randomUUID()
      const url = buildShareDownloadUrl({ localIp: systemInfo.localIp, port: serverStatus.port, token })
      if (!url) {
        throw new Error(`invalid share download address: localIp=${systemInfo.localIp} port=${serverStatus.port}`)
      }
      const snapshot = buildShareSnapshot({
        token, fileName, payload: text, now: Date.now(),
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await client.setStore('easy-mode', 'shareDownload', snapshot)
      if (!mounted.current) return
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 })
      if (!mounted.current) return
      setShareQr({ svg, fileName })
      log.info('share qr snapshot published', { fileName, expiresAt: snapshot.expiresAt, length: text.length })
    } catch (cause) {
      if (!mounted.current) return
      setShareError(true)
      log.error('share qr download failed', { fileName, profileId: selectedProfile.id, error: String(cause) })
    } finally {
      if (mounted.current) setShareBusy(false)
    }
  }

  const applyImportedShare = async (share: DrinkShare) => {
    // 列表未就绪时不能把“尚未读取”误判为“本机无同名曲线”。
    const availableProfiles = profileLoadState === 'ready'
      ? profiles
      : await profileLoadRequest.current
    if (!mounted.current) return
    if (!availableProfiles) {
      setImportError(t('wizard.profileLoadFailed'))
      log.warn('import share file deferred profile match failed; profiles unavailable', { title: share.profileData.title })
      return
    }
    const raw = await client.getStore<unknown>('easy-mode', 'drinks')
    if (!mounted.current) return
    const store = raw === null ? DEFAULT_DRINK_STORE : parseDrinkStore(raw)
    if (!store) throw new Error('invalid easy-mode/drinks store')
    const replacing = Boolean(editingDrink) && !copyMode
    const taken = new Set(store.coverFlow
      .filter((item) => !replacing || item.id !== editingDrink?.id)
      .flatMap((item) => Object.values(item.translations)
        .map((translation) => translation?.name)
        .filter((value): value is string => Boolean(value))
        .map(normalizedDrinkName)))
    let renamed = false
    const nextTranslations = translationDrafts()
    for (const language of DESCRIPTION_LANGUAGES) {
      const imported = share.drink.translations[language]
      if (!imported) continue
      let name = imported.name ?? ''
      if (name && taken.has(normalizedDrinkName(name))) {
        name = buildCopyName({
          base: name,
          suffix: t('wizard.importSuffix', { lng: language }),
          numberedSuffix: (number) => t('wizard.importSuffixNumbered', { lng: language, number }),
          taken,
        })
        renamed = true
      }
      nextTranslations[language] = {
        name,
        description: imported.description ?? '',
        tags: (imported.tags ?? []).join('、'),
      }
    }
    const filledLanguages = DESCRIPTION_LANGUAGES.filter((language) => {
      const draft = nextTranslations[language]
      return Boolean(draft.name || draft.description || draft.tags)
    })
    setTranslations(nextTranslations)
    setTagArrays(sourceTagArrays(share.drink))
    setEditedTagLanguages(new Set())
    setMultilingual(filledLanguages.length > 1)
    setContentLanguage(share.drink.defaultLanguage)
    setDefaultLanguage(share.drink.defaultLanguage)
    setDose(share.drink.doseGrams)
    setYieldValue(share.drink.yieldGrams)
    setTemperature(share.drink.temperatureC)
    setRecipeNotes(share.drink.recipeNotes)
    setBasket(share.drink.basket)
    setBasketNote(share.drink.basketNote ?? '')
    setRecommendedTimeEnabled(Boolean(share.drink.recommendedExtractionSeconds))
    setRecommendedMin(share.drink.recommendedExtractionSeconds?.min.toString() ?? '')
    setRecommendedMax(share.drink.recommendedExtractionSeconds?.max.toString() ?? '')
    // 文件不携带图片：内置图标恢复本地默认图片，自动主题色按默认图片重新计算。
    const choice = icons.find((candidate) => candidate.id === share.drink.icon) ?? defaultIcon
    setIcon(choice.id)
    setImage(choice.image)
    const automatic = automaticDrinkTheme(choice.id)
    setAutomaticTheme(automatic)
    if (share.drink.manualColors) {
      const manual = {
        themeColor: share.drink.manualColors.themeColor.toUpperCase(),
        accentColor: share.drink.manualColors.accentColor.toUpperCase(),
      }
      setTheme(manual)
      setColorDraft(manual.themeColor)
    } else {
      setTheme(automatic)
      setColorDraft(automatic.themeColor.toUpperCase())
    }
    setColorError('')
    setProfileQuery('')
    const noticeParts: string[] = []
    const normalizedTitle = normalizedDrinkName(share.profileData.title)
    const match = availableProfiles.find((record) => normalizedDrinkName(record.profile.title) === normalizedTitle)
    if (match) {
      setImportedProfile(null)
      setProfileId(match.id)
      noticeParts.push(t('wizard.importAppliedExisting', { title: match.profile.title }))
      log.info('import matched existing profile by title', { profileId: match.id, title: match.profile.title })
    } else {
      setImportedProfile({ title: share.profileData.title, profile: share.profileData })
      setProfileId('')
      noticeParts.push(t('wizard.importAppliedPending', { title: share.profileData.title }))
      log.info('import stashed profile for creation on save', { title: share.profileData.title })
    }
    if (renamed) noticeParts.push(t('wizard.importRenamed'))
    setImportNotice(noticeParts.join(' '))
    setError('')
    setSaveError(false)
    setRollbackFailed(false)
    // 反馈：导入即草稿完整，新建向导也解锁步骤直达；不自动跳步，留在当前步骤。
    setMaxStep(3)
    log.info('import share file applied', { name: share.drink.translations[share.drink.defaultLanguage]?.name, renamed })
  }

  const importShareFile = async (file: File) => {
    if (importBusy || busy || uploadingIcon) return
    setImportBusy(true)
    setImportError('')
    setImportNotice('')
    log.info('import share file requested', { name: file.name, size: file.size })
    try {
      const text = await file.text()
      const result = parseDrinkShare(text)
      if (!mounted.current) return
      if (!result.ok) {
        setImportError(t(`wizard.importFailed.${result.reason}`))
        log.warn('import share file rejected', { reason: result.reason, name: file.name })
        return
      }
      await applyImportedShare(result.value)
    } catch (cause) {
      if (!mounted.current) return
      setImportError(t('wizard.importFailed.json'))
      log.error('import share file failed', { name: file.name, error: String(cause) })
    } finally {
      if (mounted.current) setImportBusy(false)
      if (importInputRef.current) importInputRef.current.value = ''
    }
  }

  const openImport = () => {
    if (busy || uploadingIcon) return
    setImportDialogError('')
    setImportDialog('choose')
    log.debug('open drink import dialog', { name: content.name })
  }

  const chooseLocalImport = () => {
    setImportDialog(null)
    importInputRef.current?.click()
    log.info('import via local file chosen')
  }

  const chooseQrImport = async () => {
    if (importDialogBusy) return
    setImportDialogError('')
    setImportDialogBusy(true)
    log.info('phone import requested')
    try {
      const [systemInfo, serverStatus] = await Promise.all([client.getSystemInfo(), client.getSkinServerStatus()])
      if (!mounted.current) return
      if (!serverStatus.serving || serverStatus.port === null) {
        throw new Error(`skin server unavailable: ${JSON.stringify(serverStatus)}`)
      }
      const token = crypto.randomUUID()
      const url = buildPhoneEntryUrl({ localIp: systemInfo.localIp, port: serverStatus.port, token })
      if (!url) {
        throw new Error(`invalid phone import address: localIp=${systemInfo.localIp} port=${serverStatus.port}`)
      }
      // import 会话不预填草稿：手机只负责把分享文件原文传回平板。
      const session = buildPhoneEntrySession({
        token, now: Date.now(), mode: 'import',
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await client.setStore('easy-mode', 'phoneEntry', session)
      if (!mounted.current) return
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 })
      if (!mounted.current) return
      setImportQr({ svg, token })
      setImportDialog('qr')
      log.info('phone import session opened', { expiresAt: session.expiresAt })
    } catch (cause) {
      if (!mounted.current) return
      setImportDialogError(t('wizard.importQrFailed'))
      log.error('phone import open failed', { error: String(cause) })
    } finally {
      if (mounted.current) setImportDialogBusy(false)
    }
  }

  const closeImport = () => {
    if (importDialogBusy) return
    const token = importQr?.token
    setImportDialog(null)
    setImportQr(null)
    setImportDialogError('')
    if (token) {
      log.info('phone import cancelled by user')
      client.deleteStore('easy-mode', 'phoneEntry').catch((cause: unknown) => {
        log.error('phone import session cleanup failed', { error: String(cause) })
      })
    } else {
      log.info('drink import dialog closed')
    }
  }

  const buildPhoneInitial = (): PhoneEntryDraft | undefined => {
    const activeDrafts = (multilingual ? DESCRIPTION_LANGUAGES : [defaultLanguage])
      .map((language) => ({
        language,
        name: translations[language].name.trim(),
        description: translations[language].description.trim(),
        tags: tagsForLanguage(language, translations[language].tags),
      }))
      .filter((draft) => draft.name || draft.description || draft.tags.length > 0)
    if (!activeDrafts.some((draft) => draft.name)) return undefined
    const draftTranslations = Object.fromEntries(activeDrafts.map((draft) => [draft.language, {
      ...(draft.name ? { name: draft.name } : {}),
      ...(draft.description ? { description: draft.description } : {}),
      tags: draft.tags,
    }])) as DrinkTranslations
    const recommendedMinValue = Number(recommendedMin)
    const recommendedMaxValue = Number(recommendedMax)
    const recommended = recommendedTimeEnabled
      && Number.isInteger(recommendedMinValue) && Number.isInteger(recommendedMaxValue)
      && recommendedMinValue >= 1 && recommendedMaxValue <= 600 && recommendedMinValue <= recommendedMaxValue
      ? { min: recommendedMinValue, max: recommendedMaxValue }
      : undefined
    const pseudo: Drink = {
      id: 'phone-initial',
      translations: draftTranslations,
      defaultLanguage,
      doseGrams: dose,
      yieldGrams: yieldValue,
      temperatureC: temperature,
      recipeNotes: recipeNotes.trim(),
      roastLevel: editingDrink?.roastLevel ?? 'medium',
      ...(recommended ? { recommendedExtractionSeconds: recommended } : {}),
      basket,
      ...(basketNote.trim() ? { basketNote: basketNote.trim() } : {}),
      profileId: 'phone-initial',
      image: defaultIcon.image,
      themeColor: theme.themeColor,
      accentColor: theme.accentColor,
      automaticThemeColor: automaticTheme.themeColor,
      automaticAccentColor: automaticTheme.accentColor,
      icon,
    }
    // 经 shareableDrinkFrom + parseShareableDrink 双重校验，非法草稿宁可不预填也不阻塞录入发起。
    const shareable = parseShareableDrink(shareableDrinkFrom(pseudo))
    if (!shareable) return undefined
    return {
      drink: shareable,
      ...(icon === 'custom' && image.startsWith('data:') ? { image } : {}),
      ...(isValidDrinkProfileId(profileId) ? { profileId } : {}),
    }
  }

  const openPhoneEntry = async () => {
    if (busy || uploadingIcon || phoneOpen) return
    setPhoneError('')
    log.info('phone entry requested', { name: content.name.trim(), profileId })
    try {
      const [systemInfo, serverStatus] = await Promise.all([client.getSystemInfo(), client.getSkinServerStatus()])
      if (!mounted.current) return
      if (!serverStatus.serving || serverStatus.port === null) {
        throw new Error(`skin server unavailable: ${JSON.stringify(serverStatus)}`)
      }
      const token = crypto.randomUUID()
      const url = buildPhoneEntryUrl({ localIp: systemInfo.localIp, port: serverStatus.port, token })
      if (!url) {
        throw new Error(`invalid phone entry address: localIp=${systemInfo.localIp} port=${serverStatus.port}`)
      }
      const initial = buildPhoneInitial()
      const session = buildPhoneEntrySession({
        token, now: Date.now(), ...(initial ? { initial } : {}),
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await client.setStore('easy-mode', 'phoneEntry', session)
      if (!mounted.current) return
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 })
      if (!mounted.current) return
      setPhoneQr({ svg, token })
      setPhoneOpen(true)
      log.info('phone entry session opened', { expiresAt: session.expiresAt, prefilled: Boolean(initial) })
    } catch (cause) {
      if (!mounted.current) return
      setPhoneError(t('wizard.phoneEntryFailed'))
      log.error('phone entry open failed', { error: String(cause) })
    }
  }

  const applyPhoneDraft = (draft: PhoneEntryDraft) => {
    const share = draft.drink
    const nextTranslations = translationDrafts()
    for (const language of DESCRIPTION_LANGUAGES) {
      const imported = share.translations[language]
      if (!imported) continue
      nextTranslations[language] = {
        name: imported.name ?? '',
        description: imported.description ?? '',
        tags: (imported.tags ?? []).join('、'),
      }
    }
    const filledLanguages = DESCRIPTION_LANGUAGES.filter((language) => {
      const entry = nextTranslations[language]
      return Boolean(entry.name || entry.description || entry.tags)
    })
    setTranslations(nextTranslations)
    setTagArrays(sourceTagArrays(share))
    setEditedTagLanguages(new Set())
    setMultilingual(filledLanguages.length > 1)
    setContentLanguage(share.defaultLanguage)
    setDefaultLanguage(share.defaultLanguage)
    setDose(share.doseGrams)
    setYieldValue(share.yieldGrams)
    setTemperature(share.temperatureC)
    setRecipeNotes(share.recipeNotes)
    setBasket(share.basket)
    setBasketNote(share.basketNote ?? '')
    setRecommendedTimeEnabled(Boolean(share.recommendedExtractionSeconds))
    setRecommendedMin(share.recommendedExtractionSeconds?.min.toString() ?? '')
    setRecommendedMax(share.recommendedExtractionSeconds?.max.toString() ?? '')
    // 未更换素材时保留当前图片与两组颜色；明确更换后才按新素材重新取色。
    const artworkUnchanged = draft.image
      ? icon === 'custom' && image === draft.image
      : icon !== 'custom' && share.icon === icon
    if (!artworkUnchanged) {
      const automatic = draft.image ? automaticDrinkTheme('custom') : automaticDrinkTheme(share.icon)
      if (draft.image) {
        setIcon('custom')
        setImage(draft.image)
      } else {
        const choice = icons.find((candidate) => candidate.id === share.icon) ?? defaultIcon
        setIcon(choice.id)
        setImage(choice.image)
      }
      setAutomaticTheme(automatic)
      setTheme(automatic)
      setColorDraft(automatic.themeColor.toUpperCase())
    }
    setColorError('')
    pendingPhoneProfile.current = null
    if (draft.profileId && profileLoadState === 'loading') {
      pendingPhoneProfile.current = { requestedId: draft.profileId, fallbackId: profileId }
      log.info('phone entry draft profile match deferred until profiles load', { profileId: draft.profileId })
    } else if (draft.profileId && profiles.some((record) => record.id === draft.profileId)) {
      setImportedProfile(null)
      setProfileId(draft.profileId)
    } else if (draft.profileId) {
      log.warn('phone entry draft profile missing on this tablet; keeping current selection', { profileId: draft.profileId })
    }
    setProfileQuery('')
    setImportError('')
    setImportNotice(t('wizard.phoneEntryApplied'))
    setError('')
    setSaveError(false)
    setRollbackFailed(false)
    // 反馈：手机回传即草稿完整，新建向导也解锁步骤直达；不自动跳步，留在当前步骤。
    setMaxStep(3)
    log.info('phone entry draft applied', { name: share.translations[share.defaultLanguage]?.name, hasImage: Boolean(draft.image) })
  }

  const applyPhoneDraftRef = useRef(applyPhoneDraft)
  applyPhoneDraftRef.current = applyPhoneDraft

  useEffect(() => {
    if (!phoneOpen || !phoneQr) return
    const token = phoneQr.token
    log.debug('phone entry polling started')
    const interval = setInterval(() => {
      client.getStore<unknown>('easy-mode', 'phoneEntry').then((raw) => {
        if (!mounted.current) return
        const session = raw === null ? null : parsePhoneEntrySession(raw)
        if (!session || session.token !== token) {
          // 会话被外部清理或替换：关闭对话框，不再继续等待。
          log.warn('phone entry session invalidated while waiting')
          setPhoneOpen(false)
          setPhoneQr(null)
          return
        }
        if (session.status !== 'submitted' || !session.draft) return
        const draft = session.draft
        setPhoneBusy(true)
        applyPhoneDraftRef.current(draft)
        setPhoneOpen(false)
        setPhoneQr(null)
        setPhoneBusy(false)
        log.info('phone entry session closed after applying draft')
        client.deleteStore('easy-mode', 'phoneEntry').catch((cause: unknown) => {
          log.error('phone entry session cleanup failed', { error: String(cause) })
        })
      }).catch((cause: unknown) => {
        log.error('phone entry poll failed', { error: String(cause) })
      })
    }, 2000)
    return () => clearInterval(interval)
  }, [phoneOpen, phoneQr, client])

  const cancelPhoneEntry = async () => {
    if (phoneBusy) return
    log.info('phone entry cancelled by user')
    setPhoneOpen(false)
    setPhoneQr(null)
    try {
      await client.deleteStore('easy-mode', 'phoneEntry')
    } catch (cause) {
      log.error('phone entry session cleanup failed', { error: String(cause) })
    }
  }

  const applyImportedShareRef = useRef(applyImportedShare)
  applyImportedShareRef.current = applyImportedShare

  useEffect(() => {
    if (importDialog !== 'qr' || !importQr) return
    const token = importQr.token
    log.debug('phone import polling started')
    const interval = setInterval(() => {
      client.getStore<unknown>('easy-mode', 'phoneEntry').then(async (raw) => {
        if (!mounted.current) return
        const session = raw === null ? null : parsePhoneEntrySession(raw)
        if (!session || session.token !== token) {
          // 会话被外部清理或替换：关闭对话框，不再继续等待。
          log.warn('phone import session invalidated while waiting')
          setImportDialog(null)
          setImportQr(null)
          return
        }
        if (session.status !== 'submitted' || session.sharePayload === undefined) return
        const payload = session.sharePayload
        setImportDialogBusy(true)
        // 与本地导入完全相同的路径：整份解析校验，失败如实提示，不部分应用。
        const result = parseDrinkShare(payload)
        if (!result.ok) {
          setImportError(t(`wizard.importFailed.${result.reason}`))
          log.warn('phone import payload rejected', { reason: result.reason, length: payload.length })
        } else {
          try {
            await applyImportedShareRef.current(result.value)
          } catch (cause) {
            setImportError(t('wizard.importFailed.json'))
            log.error('phone import apply failed', { error: String(cause) })
          }
        }
        if (!mounted.current) return
        setImportDialog(null)
        setImportQr(null)
        setImportDialogBusy(false)
        log.info('phone import session closed after payload', { ok: result.ok })
        client.deleteStore('easy-mode', 'phoneEntry').catch((cause: unknown) => {
          log.error('phone import session cleanup failed', { error: String(cause) })
        })
      }).catch((cause: unknown) => {
        log.error('phone import poll failed', { error: String(cause) })
      })
    }, 2000)
    return () => clearInterval(interval)
  }, [importDialog, importQr, client, t])

  interface ValidatedDraft {
    trimmedName: string
    activeTranslations: { language: LanguageCode; name: string; description: string; tags: string[] }[]
    savedDefaultLanguage: LanguageCode
    recommendedExtractionSeconds?: { min: number; max: number }
    normalizedTranslations: DrinkTranslations
    themeColor: string
  }

  const validateDraft = (navigateToError = true): ValidatedDraft | null => {
    // navigateToError=false（分享场景）：不跳步、不写表单错误，改为在分享对话框内提示。
    const fail = (message: string, targetStep: number, field: string, details?: Record<string, unknown>): null => {
      if (navigateToError) {
        setStep(targetStep)
        if (field === 'themeColor') setColorError(message)
        else setError(message)
      } else {
        setShareInvalid(message)
      }
      log.warn('save drink validation failed', { field, ...details })
      return null
    }
    const themeColor = parseDrinkColor(colorDraft)
    if (!themeColor) {
      return fail(t('wizard.colorInvalid'), 1, 'themeColor', { value: colorDraft, allowed: '#RRGGBB or rgb(R, G, B) with integer channels 0–255' })
    }
    const trimmedName = content.name.trim()
    const parsedTranslations = DESCRIPTION_LANGUAGES.map((language) => {
      const draft = translations[language]
      return {
        language,
        name: draft.name.trim(),
        description: draft.description.trim(),
        tags: tagsForLanguage(language, draft.tags),
      }
    })
    const activeTranslations = multilingual
      ? parsedTranslations
      : parsedTranslations.filter((translation) => translation.language === defaultLanguage)
    if (activeTranslations.some((translation) => !isTagListValid(translation.tags))) {
      return fail(t('wizard.tagsInvalid'), 1, 'tags')
    }
    const completeLanguages = activeTranslations.filter(isCompleteTranslation).map((translation) => translation.language)
    const savedDefaultLanguage = completeLanguages.includes(defaultLanguage) ? defaultLanguage : completeLanguages[0] ?? defaultLanguage
    if (!activeTranslations.some((translation) => translation.name)) {
      return fail(t('wizard.nameRequired'), 1, 'name')
    }
    if (completeLanguages.length === 0) {
      return fail(t('wizard.descriptionRequired'), 1, 'translations')
    }
    const recommendedExtractionSeconds = recommendedTimeEnabled
      ? { min: Number(recommendedMin), max: Number(recommendedMax) }
      : undefined
    if (recommendedExtractionSeconds) {
      const { min, max } = recommendedExtractionSeconds
      if (!Number.isInteger(min) || !Number.isInteger(max)
        || min < 1 || max < 1 || min > 600 || max > 600 || min > max) {
        return fail(t('wizard.recommendedTimeInvalid'), 2, 'recommendedExtractionSeconds', { min, max, allowed: 'integers, 1–600, min <= max' })
      }
    }
    const normalizedTranslations = Object.fromEntries(activeTranslations
      .filter((translation) => translation.name || translation.description || translation.tags.length > 0)
      .map((translation) => [translation.language, {
        ...(translation.name ? { name: translation.name } : {}),
        ...(translation.description ? { description: translation.description } : {}),
        tags: translation.tags,
      }])) as DrinkTranslations
    return { trimmedName, activeTranslations, savedDefaultLanguage, recommendedExtractionSeconds, normalizedTranslations, themeColor }
  }

  const buildDraftDrink = (validated: ValidatedDraft, id: string, profileId: string): Drink => ({
    id,
    translations: validated.normalizedTranslations,
    defaultLanguage: validated.savedDefaultLanguage,
    doseGrams: dose,
    yieldGrams: yieldValue,
    temperatureC: temperature,
    recipeNotes: recipeNotes.trim(),
    roastLevel: editingDrink?.roastLevel ?? 'medium',
    ...(validated.recommendedExtractionSeconds ? { recommendedExtractionSeconds: validated.recommendedExtractionSeconds } : {}),
    basket,
    ...(basketNote.trim() ? { basketNote: basketNote.trim() } : {}),
    profileId,
    image,
    themeColor: validated.themeColor,
    accentColor: theme.accentColor.toUpperCase(),
    automaticThemeColor: automaticTheme.themeColor.toUpperCase(),
    automaticAccentColor: automaticTheme.accentColor.toUpperCase(),
    icon,
  })

  const save = async () => {
    const selectedProfile: { id: string; profile: ProfileData } | undefined = importedProfile
      ? { id: 'imported-pending', profile: importedProfile.profile }
      : selectedProfileRecord
    if (saving || uploadingIcon) return
    if (!selectedProfile) {
      if (editingDrink && profileLoadState === 'ready') {
        setStep(3)
        setMissingProfileDismissed(false)
      }
      return
    }
    if (!Number.isFinite(dose) || dose < 0.1 || dose > 40
      || !Number.isFinite(yieldValue) || yieldValue < 0 || yieldValue > 400) {
      setStep(2)
      setError(t('wizard.recipeRangeInvalid'))
      log.warn('save drink rejected recipe outside slider range', { dose, yieldValue, doseRange: '0.1–40', yieldRange: '0–400' })
      return
    }
    const validated = validateDraft()
    if (!validated) return
    const { activeTranslations, trimmedName } = validated
    setSaving(true)
    setSaveError(false)
    setRollbackFailed(false)
    const replacing = Boolean(editingDrink) && !copyMode
    log.debug('save drink', { mode: replacing ? 'edit' : 'create', copy: copyMode, name: trimmedName, profileId: selectedProfile.id })
    let createdProfileId: string | null = null
    try {
      const raw = await client.getStore<unknown>('easy-mode', 'drinks')
      if (!mounted.current) {
        log.info('discard drink save after wizard closed', { name: trimmedName, profileId })
        return
      }
      const store = raw === null ? DEFAULT_DRINK_STORE : parseDrinkStore(raw)
      if (!store) throw new Error('invalid easy-mode/drinks store')
      if (replacing && !store.coverFlow.some((item) => item.id === editingDrink?.id)) {
        throw new Error('editing drink no longer exists in cover flow')
      }
      const oldNames = new Set(Object.values(editingDrink?.translations ?? {})
        .map((translation) => translation?.name)
        .filter((value): value is string => Boolean(value))
        .map(normalizedDrinkName))
      const candidateNames = new Set(activeTranslations
        .map((translation) => translation.name)
        .filter(Boolean)
        .map(normalizedDrinkName)
        .filter((name) => !replacing || !oldNames.has(name)))
      const duplicateName = store.coverFlow.some((item) => (
        item.id !== (replacing ? editingDrink?.id : undefined)
        && Object.values(item.translations).some((translation) => translation?.name && candidateNames.has(normalizedDrinkName(translation.name)))
      ))
      if (duplicateName) {
        setStep(1)
        setError(t('wizard.nameDuplicate'))
        log.warn('save drink rejected duplicate name', { mode: replacing ? 'edit' : 'create', name: trimmedName })
        return
      }
      let targetProfileId = selectedProfile.id
      if (importedProfile) {
        // 导入的曲线在保存时才正式创建；后续写入失败会尝试撤销。
        const created = await client.createProfile(importedProfile.profile)
        if (!mounted.current) {
          log.warn('wizard closed after imported profile creation; rolling back', { profileId: created.id })
          try {
            await client.deleteProfile(created.id)
          } catch (rollbackCause) {
            log.error('failed to roll back imported profile after wizard closed', { profileId: created.id, error: String(rollbackCause) })
          }
          return
        }
        createdProfileId = created.id
        targetProfileId = created.id
        log.info('imported profile created on save', { profileId: created.id, title: importedProfile.title })
      }
      const drink = buildDraftDrink(validated, replacing && editingDrink ? editingDrink.id : `custom-${crypto.randomUUID()}`, targetProfileId)
      const changed = replacing && editingDrink ? replaceDrink(store, editingDrink.id, drink) : appendDrink(store, drink)
      const nextStore = parseDrinkStore(changed)
      if (!nextStore) throw new Error('drink input or store is outside supported limits')
      await client.setStore('easy-mode', 'drinks', nextStore)
      if (!mounted.current) {
        log.info('drink write completed after wizard closed', { drinkId: drink.id, profileId: drink.profileId })
        return
      }
      log.info('drink saved', {
        mode: replacing ? 'edit' : 'create',
        copy: copyMode,
        drinkId: drink.id,
        profileId: drink.profileId,
        position: nextStore.coverFlow.findIndex((item) => item.id === drink.id) + 1,
      })
      if (copyMode) {
        setCopySaved(true)
        copySavedTimer.current = setTimeout(() => {
          copySavedTimer.current = null
          if (!mounted.current) return
          log.info('drink copy success acknowledged, returning to origin', { drinkId: drink.id })
          onSaved(drink.id, { savedAsCopy: true })
        }, 1500)
        return
      }
      onSaved(drink.id)
    } catch (cause) {
      if (createdProfileId) {
        // 不宣称原子成功：如实撤销本轮新建的曲线，撤销失败要明确报告。
        try {
          await client.deleteProfile(createdProfileId)
          log.info('rolled back imported profile after save failure', { profileId: createdProfileId })
        } catch (rollbackCause) {
          if (mounted.current) setRollbackFailed(true)
          log.error('failed to roll back imported profile after save failure', { profileId: createdProfileId, error: String(rollbackCause) })
        }
      }
      if (mounted.current) setSaveError(true)
      log.error('save drink failed', { mode: replacing ? 'edit' : 'create', name: trimmedName, profileId: selectedProfile.id, error: String(cause) })
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const remove = async () => {
    if (!editingDrink || saving || uploadingIcon) return
    setSaving(true)
    setSaveError(false)
    log.info('delete drink from wizard', { drinkId: editingDrink.id })
    try {
      const raw = await client.getStore<unknown>('easy-mode', 'drinks')
      if (!mounted.current) return
      const store = parseDrinkStore(raw)
      if (!store) throw new Error('invalid or missing easy-mode/drinks store')
      const next = removeDrink(store, editingDrink.id)
      if (next === store) throw new Error('drink is missing or is the last remaining drink')
      const nextStore = parseDrinkStore(next)
      if (!nextStore) throw new Error('drink deletion produced an invalid store')
      await client.setStore('easy-mode', 'drinks', nextStore)
      if (!mounted.current) {
        log.info('drink deletion completed after wizard closed', { drinkId: editingDrink.id })
        return
      }
      log.info('drink permanently deleted from wizard', { drinkId: editingDrink.id })
      onDeleted?.()
    } catch (cause) {
      if (mounted.current) setSaveError(true)
      log.error('delete drink from wizard failed', { drinkId: editingDrink.id, error: String(cause) })
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const next = () => {
    if (step === 1 && !Object.values(translations).some((translation) => translation.name.trim())) {
      setError(t('wizard.nameRequired'))
      return
    }
    setError('')
    const target = Math.min(3, step + 1)
    setStep(target)
    setMaxStep((value) => Math.max(value, target))
  }

  const selectedColor = parseDrinkColor(colorDraft)

  return (
    <main
      className="wizard-shell drink-wizard"
      aria-label={t(editingDrink ? 'nav.editDrink' : 'nav.newDrink')}
      style={{ ...drinkThemeStyle(theme), backgroundColor: theme.themeColor }}
    >
      <header className="page-header">
        <BackButton className="wizard-close" label={editingDrink ? t('common.backHome') : t('extraction.returnTo', { page: t('nav.organize') })} disabled={busy} onClick={onBack} />
        <div className="page-heading">
          <h1>{t(editingDrink ? 'nav.editDrink' : 'nav.newDrink')}</h1>
        </div>
        <span className="step-count">{step} / 3</span>
      </header>
      {copyMode && <p className="copy-notice" role="status">{t(copySaved ? 'wizard.copySaved' : 'wizard.copyNotice')}{!copySaved && <button type="button" className="text-button copy-cancel" disabled={busy} onClick={cancelCopy}>{t('wizard.copyCancel')}</button>}</p>}
      <div className="wizard-body">
        <nav className="wizard-steps" aria-label={t('wizard.steps')}>
          {(['intro', 'recipe', 'profile'] as const).map((key, index) => {
            const number = index + 1
            return (
              <button
                type="button"
                key={key}
                className={step === number ? 'active' : ''}
                disabled={number > maxStep || busy}
                aria-current={step === number ? 'step' : undefined}
                onClick={() => setStep(number)}
              >
                <span>0{number}</span>{t(`wizard.${key}`)}{maxStep >= number && <CheckIcon />}
              </button>
            )
          })}
          <p>{t('wizard.hint')}</p>
        </nav>
        <div className="wizard-content">
          {step === 1 && (
            <section className="wizard-panel" aria-labelledby="drink-intro-title">
              <div className="panel-heading"><span>01</span><div><h2 id="drink-intro-title">{t('wizard.introTitle')}</h2><p>{t('wizard.introHint')}</p></div></div>
              <div className={multilingual ? 'localized-fields is-multilingual' : 'localized-fields'}>
                <div
                  className="localized-fields-inputs"
                  role={multilingual ? 'tabpanel' : undefined}
                  id="drink-content-panel"
                  aria-labelledby={multilingual ? `drink-content-tab-${contentLanguage}` : undefined}
                >
                  <label className="field-label">{t('wizard.name')}
                    <input value={content.name} maxLength={40} onChange={(event) => changeContent('name', event.target.value)} placeholder={t('wizard.namePlaceholder')} />
                  </label>
                  <ToggleField label={t('wizard.multilingual')} checked={multilingual} onChange={(enabled) => {
                    setMultilingual(enabled)
                    if (!enabled) setContentLanguage(defaultLanguage)
                    setError('')
                  }} />
                  {error && <p className="form-error" role="alert">{error}</p>}
                  <div className="description-field">
                    <label className="field-label" htmlFor="drink-description">{t('wizard.description')}</label>
                    <textarea
                      id="drink-description"
                      value={content.description}
                      maxLength={240}
                      rows={2}
                      onChange={(event) => changeContent('description', event.target.value)}
                      placeholder={t('wizard.descriptionPlaceholder')}
                    />
                  </div>
                  <label className="field-label">{t('wizard.tags')}
                    <input value={content.tags} maxLength={400} aria-label={t('wizard.tags')} onChange={(event) => changeContent('tags', event.target.value)} placeholder={t('wizard.tagsPlaceholder')} />
                    <small>{t('wizard.tagsHint')}</small>
                  </label>
                </div>
                {multilingual && <div className="content-language-controls">
                  <div className="description-language-panel" role="tablist" aria-label={t('wizard.contentLanguages')}>
                    {DESCRIPTION_LANGUAGES.map((language) => (
                      <button
                        type="button"
                        role="tab"
                        id={`drink-content-tab-${language}`}
                        aria-controls="drink-content-panel"
                        key={language}
                        className={contentLanguage === language ? 'active' : ''}
                        aria-label={t(`wizard.contentLanguage.${language}`)}
                        aria-selected={contentLanguage === language}
                        onClick={() => setContentLanguage(language)}
                      >
                        <span>{descriptionLanguageShort[language]}</span>
                        {isCompleteTranslation(translations[language]) && <CheckIcon className="language-check" />}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="content-default-language"
                    disabled={defaultLanguage === contentLanguage || !isCompleteTranslation(content)}
                    onClick={() => setDefaultLanguage(contentLanguage)}
                  >
                    {defaultLanguage === contentLanguage && <CheckIcon />}
                    {t(defaultLanguage === contentLanguage ? 'wizard.defaultLanguage' : 'wizard.setDefaultLanguage')}
                  </button>
                </div>}
              </div>
              <fieldset className="icon-picker"><legend>{t('wizard.icon')}</legend><div>
                {icons.map(({ id, image: choiceImage }) => {
                  const selected = icon === id
                  return (
                    <button
                      type="button"
                      key={id}
                      disabled={uploadingIcon}
                      className={selected ? 'photo-icon-option selected' : 'photo-icon-option'}
                      onClick={() => { setIcon(id); setImage(choiceImage); setIconUploadError(''); applyAutomaticTheme(automaticDrinkTheme(id)) }}
                      aria-label={t(`wizard.icons.${id}`)}
                      aria-pressed={selected}
                    >
                      <img src={choiceImage} alt="" draggable="false" /><span>{t(`wizard.icons.${id}`)}</span>
                    </button>
                  )
                })}
                {icon === 'custom' && image && <div className="photo-icon-option custom-icon-preview selected">
                  <img src={image} alt={t('wizard.customIconPreview')} draggable="false" />
                  <span>{t('wizard.customIconPreview')}</span>
                  <CheckIcon />
                </div>}
              </div>
              <div className="icon-upload-row">
                <label className="icon-upload">
                  <span>{uploadingIcon ? t('wizard.iconUploading') : t('wizard.uploadIcon')}</span>
                  <input
                    type="file"
                    aria-label={t('wizard.uploadIcon')}
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingIcon}
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      void uploadIcon(file)
                    }}
                  />
                </label>
                <small>{t('wizard.iconUploadHint')}</small>
              </div>
              {iconUploadError && <p className="form-error" role="alert">{iconUploadError}</p>}
            </fieldset>
            <fieldset className="color-field">
              <legend>{t('wizard.backgroundColor')}</legend>
              <div className="recommended-colors" role="group" aria-label={t('wizard.recommendedColors')}>
                <span className="recommended-colors-label">{t('wizard.recommendedColors')}</span>
                <div className="recommended-colors-scroll">
                  <div className="recommended-color-grid">
                    {recommendedColors.map((color) => (
                      <button
                        type="button"
                        key={color}
                        className="recommended-color"
                        aria-label={t('wizard.recommendedColor', { color })}
                        aria-pressed={selectedColor === color}
                        onClick={() => changeColor(color, true)}
                      >
                        <span aria-hidden="true" style={{ backgroundColor: color }} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="color-field-controls">
                <label className="color-wheel">
                  <span className="visually-hidden">{t('wizard.colorWheel')}</span>
                  <input type="color" aria-label={t('wizard.colorWheel')} value={theme.themeColor} onChange={(event) => changeColor(event.target.value, true)} />
                </label>
                <label className="color-value">
                  <span className="visually-hidden">{t('wizard.backgroundColorValue')}</span>
                  <input
                    aria-label={t('wizard.backgroundColorValue')}
                    value={colorDraft}
                    maxLength={24}
                    aria-invalid={colorError ? true : undefined}
                    aria-describedby={colorError ? 'background-color-error' : 'background-color-hint'}
                    onChange={(event) => changeColor(event.target.value)}
                  />
                </label>
                <small id="background-color-hint">{t('wizard.backgroundColorHint')}</small>
              </div>
              {colorError && <p id="background-color-error" className="form-error" role="alert">{colorError}</p>}
            </fieldset>
            </section>
          )}
          {step === 2 && (
            <section className="wizard-panel recipe-panel" aria-labelledby="drink-recipe-title">
              <div className="panel-heading"><span>02</span><div><h2 id="drink-recipe-title">{t('wizard.recipeTitle')}</h2><p>{t('wizard.recipeHint')}</p></div></div>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="recipe-sliders">
                <RecipeSlider id="drink-dose" label={t('wizard.dose')} value={dose} min={0.1} max={40} step={0.1} unit="g" decreaseLabel={t('free.decreaseParameter', { field: t('wizard.dose') })} increaseLabel={t('free.increaseParameter', { field: t('wizard.dose') })} onChange={setDose} />
                <RecipeSlider id="drink-yield" label={t('wizard.yield')} value={yieldValue} min={0} max={400} step={0.1} unit="g" decreaseLabel={t('free.decreaseParameter', { field: t('wizard.yield') })} increaseLabel={t('free.increaseParameter', { field: t('wizard.yield') })} onChange={setYieldValue} />
                <RecipeSlider id="drink-temperature" label={t('wizard.temperature')} value={temperature} min={20} max={100} unit="°C" decreaseLabel={t('free.decreaseParameter', { field: t('wizard.temperature') })} increaseLabel={t('free.increaseParameter', { field: t('wizard.temperature') })} onChange={setTemperature} />
              </div>
              <fieldset className="basket-picker recipe-basket"><legend>{t('wizard.basket')}</legend><div>
                {baskets.map((item) => <button type="button" key={item} className={basket === item ? 'selected' : ''} onClick={() => setBasket(item)} aria-pressed={basket === item}>{t(`wizard.baskets.${item}`)}</button>)}
              </div></fieldset>
              {basket === 'custom' && <label className="field-label basket-note">{t('wizard.basketNote')}
                <input value={basketNote} maxLength={80} onChange={(event) => setBasketNote(event.target.value)} placeholder={t('wizard.basketNotePlaceholder')} />
              </label>}
              <fieldset className="recommended-time-field">
                <legend>{t('wizard.recommendedTime')}</legend>
                <ToggleField label={t('wizard.recommendedTimeEnabled')} checked={recommendedTimeEnabled} onChange={changeRecommendedTimeEnabled} />
                <small>{t('wizard.recommendedTimeHint')}</small>
                {recommendedTimeEnabled && <div className="recipe-sliders recommended-time-sliders">
                  <RecipeSlider id="drink-recommended-min" label={t('wizard.recommendedTimeMin')} value={Number(recommendedMin)} min={1} max={600} unit={t('wizard.secondsUnit')} decreaseLabel={t('free.decreaseParameter', { field: t('wizard.recommendedTimeMin') })} increaseLabel={t('free.increaseParameter', { field: t('wizard.recommendedTimeMin') })} onChange={(value) => setRecommendedMin(String(value))} />
                  <RecipeSlider id="drink-recommended-max" label={t('wizard.recommendedTimeMax')} value={Number(recommendedMax)} min={1} max={600} unit={t('wizard.secondsUnit')} decreaseLabel={t('free.decreaseParameter', { field: t('wizard.recommendedTimeMax') })} increaseLabel={t('free.increaseParameter', { field: t('wizard.recommendedTimeMax') })} onChange={(value) => setRecommendedMax(String(value))} />
                </div>}
              </fieldset>
              <label className="field-label recipe-notes">{t('wizard.recipeNotes')}
                <textarea aria-label={t('wizard.recipeNotes')} value={recipeNotes} maxLength={240} rows={3} onChange={(event) => setRecipeNotes(event.target.value)} placeholder={t('wizard.recipeNotesPlaceholder')} />
                <small>{t('wizard.recipeNotesHint')}</small>
              </label>
            </section>
          )}
          {step === 3 && (
            <section className="wizard-panel profile-panel" aria-labelledby="drink-profile-title">
              <div className="panel-heading"><span>03</span><div><h2 id="drink-profile-title">{t('wizard.profileTitle')}</h2><p>{t('wizard.profileHint')}</p></div></div>
              {saveError && <p className="form-error" role="alert">{t(rollbackFailed ? 'wizard.importRollbackFailed' : 'wizard.saveFailed')}</p>}
              {profileLoadState === 'error' && (
                <div className="load-error" role="alert">
                  <p>{t('wizard.profileLoadFailed')}</p>
                  <button type="button" className="text-button" onClick={() => setProfileLoadNonce((value) => value + 1)}>{t('wizard.retry')}</button>
                </div>
              )}
              <SearchField type="search" label={t('wizard.searchProfiles')} value={profileQuery} onChange={setProfileQuery} />
              <ProfileTypeShortcuts types={BEVERAGE_TYPES} query={profileQuery} onSearch={setProfileQuery} />
              {profileLoadState === 'ready' && filteredProfiles.length === 0 && (
                <div className="profile-empty" role="status">
                  <p>{profileQuery.trim() ? t('wizard.noProfileResults') : t('wizard.noProfiles')}</p>
                  {!profileQuery.trim() && <button type="button" className="text-button" onClick={() => setProfileLoadNonce((value) => value + 1)}>{t('wizard.retry')}</button>}
                </div>
              )}
              <div className="wizard-profile-list">
                {filteredProfiles.map((record) => (
                  <button
                    type="button"
                    key={record.id}
                    className={profileId === record.id ? 'wizard-profile selected' : 'wizard-profile'}
                    aria-pressed={!importedProfile && profileId === record.id}
                    onClick={() => {
                      setProfileId(record.id)
                      setMissingProfileDismissed(false)
                      if (importedProfile) {
                        setImportedProfile(null)
                        setImportNotice('')
                        log.info('imported profile discarded after manual profile selection', { profileId: record.id })
                      }
                    }}
                  >
                    <span className="wizard-profile-info">
                      <strong>{displayProfileTitle(record, i18n.language)}</strong>
                      <span>{t(`wizard.beverage.${record.profile.beverage_type}`)}</span>
                      <small className="wizard-profile-description">{record.profile.notes.trim() || t('wizard.profileNoDescription')}</small>
                    </span>
                    <ProfileSparkline profile={record.profile} color="currentColor" />
                    <span className="wizard-profile-state">
                      {favoritesSet.has(record.id) && <span className="wizard-profile-favorite" role="img" aria-label={t('wizard.profileFavorite')}><HeartIcon filled /></span>}
                      {!importedProfile && profileId === record.id && <CheckCircleIcon />}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
      {(importError || phoneError || importNotice) && (
        <div className="wizard-notices">
          {importError && <p className="form-error" role="alert">{importError}</p>}
          {phoneError && <p className="form-error" role="alert">{phoneError}</p>}
          {importNotice && <p className="wizard-import-notice" role="status">{importNotice}</p>}
        </div>
      )}
      <footer className="wizard-footer">
        <div className="wizard-footer-start">
          {editingDrink && <button
            ref={deleteTriggerRef}
            type="button"
            className="text-button wizard-action wizard-delete"
            disabled={busy || uploadingIcon}
            onClick={() => { setSaveError(false); setPendingDeletion(true) }}
          ><TrashIcon />{t('wizard.delete')}</button>}
          {step === 1 ? <span className="wizard-footer-spacer" aria-hidden="true" /> : (
            <button type="button" className="text-button wizard-action" disabled={busy} onClick={() => setStep((value) => value - 1)}><ArrowLeftIcon />{t('wizard.previous')}</button>
          )}
        </div>
        <div className="save-actions">
          <button ref={importTriggerRef} type="button" className="text-button wizard-action" disabled={busy || uploadingIcon} onClick={openImport}><UploadIcon />{t('wizard.importShare')}</button>
          <button ref={phoneTriggerRef} type="button" className="text-button wizard-action" disabled={busy || uploadingIcon} onClick={() => { void openPhoneEntry() }}><PhoneIcon />{t('wizard.phoneEntry')}</button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="wizard-import-input"
            aria-label={t('wizard.importFilePicker')}
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void importShareFile(file)
            }}
          />
          <button
            ref={shareTriggerRef}
            type="button"
            className="text-button wizard-action"
            disabled={(!selectedProfileRecord && !importedProfile) || busy}
            title={!selectedProfileRecord && !importedProfile ? t('wizard.shareNeedsProfile') : undefined}
            onClick={openShare}
          ><ShareIcon />{t('wizard.share')}</button>
          {step < 3 ? (
            <button type="button" className="text-button wizard-action wizard-next" disabled={uploadingIcon || busy} onClick={next}>{t('wizard.next')}<ArrowRightIcon /></button>
          ) : (
            <>
              {editingDrink && !copyMode && <button type="button" className="text-button wizard-action" disabled={(!selectedProfileRecord && !importedProfile) || busy} onClick={() => void startCopy()}>{t('wizard.saveAs')}</button>}
              <button type="button" className="text-button wizard-action wizard-next" disabled={(!selectedProfileRecord && !importedProfile) || busy} onClick={() => void save()}><CheckIcon />{t(copyMode ? 'wizard.saveCopy' : 'wizard.save')}</button>
            </>
          )}
        </div>
      </footer>
      {editingDrink && missingProfile && !missingProfileDismissed && !pendingDeletion && !shareOpen && !phoneOpen && !importDialog && <MissingProfileDialog
        onBind={() => {
          setStep(3)
          setMaxStep(3)
          setMissingProfileDismissed(true)
        }}
        onDismiss={() => setMissingProfileDismissed(true)}
      />}
      {editingDrink && pendingDeletion && <ConfirmRemoveDialog
        drink={editingDrink}
        saving={saving}
        saveError={saveError}
        errorMessage={t('wizard.deleteFailed')}
        triggerRef={deleteTriggerRef}
        onCancel={() => { setSaveError(false); setPendingDeletion(false) }}
        onConfirm={remove}
      />}
      {shareOpen && <ShareDrinkDialog
        subjectName={content.name.trim() || t('wizard.name')}
        busy={shareBusy}
        browserOpened={shareBrowserOpened}
        error={shareError}
        invalidDraft={shareInvalid}
        qr={shareQr}
        triggerRef={shareTriggerRef}
        onClose={closeShare}
        onOpenLocal={() => { void shareSaveLocal() }}
        onQrDownload={() => { void shareQrDownload() }}
      />}
      {phoneOpen && phoneQr && <PhoneEntryDialog
        qrSvg={phoneQr.svg}
        busy={phoneBusy}
        triggerRef={phoneTriggerRef}
        onCancel={() => { void cancelPhoneEntry() }}
      />}
      {importDialog && <ImportShareDialog
        stage={importDialog}
        busy={importDialogBusy}
        error={importDialogError}
        qrSvg={importQr?.svg ?? null}
        triggerRef={importTriggerRef}
        onClose={closeImport}
        onChooseLocal={chooseLocalImport}
        onChooseQr={() => { void chooseQrImport() }}
      />}
    </main>
  )
}
