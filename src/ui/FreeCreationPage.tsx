import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import QRCode from 'qrcode'
import type { DeviceSnapshot, ProfileData, ProfileMetadata, ProfileRecord, SystemInfo, WorkflowPatch } from '../decaid/client'
import { PROFILE_FIELD_LIMITS } from '../decaid/profile'
import { calculateProfileId } from '../decaid/profileHash'
import { parseDrinkStore, type Drink } from '../drinks/model'
import { buildShareDownloadUrl, buildShareSnapshot } from '../drinks/shareSession'
import { createLogger } from '../logging/logger'
import { DEFAULT_PROFILE_FAVORITES, PROFILE_FAVORITES_KEY, PROFILE_FAVORITES_NAMESPACE, parseProfileFavorites, sortWithFavoritesFirst, toggleFavoriteId, type ProfileFavorites } from '../profiles/favorites'
import { buildProfileShareFileName, serializeProfileShare } from '../profiles/share'
import { DEFAULT_DRINK_THEME } from './drinkTheme'
import { CheckCircleIcon, AlertCircleIcon, HeartIcon, PlusIcon, ShareIcon, TrashIcon } from './icons'
import { BackButton } from './BackButton'
import { SearchField } from './SearchField'
import { ProfileDeleteDialog } from './ProfileDeleteDialog'
import { ProfileSparkline } from './ProfileSparkline'
import { coordinate, profileDuration } from './profileChart'
import { displayProfileTitle } from './profileDisplay'
import { filterProfilesBySearch } from './profileSearch'
import { ProfileEditorDialog, ProfileReferenceUpdateError, type ProfileEditorMode, type ProfileRecommendations } from './ProfileEditorDialog'
import { ShareDrinkDialog, type ShareQrState } from './ShareDrinkDialog'
import { WorkflowSyncController, type SyncState } from './workflowSync'
import { TemporaryParameterControls, type TemporaryParameterField } from './TemporaryParameterControls'

export interface FreeCreationClient {
  getProfiles(): Promise<ProfileRecord[]>
  createProfile(profile: ProfileData, options?: { parentId?: string; metadata?: ProfileMetadata }): Promise<ProfileRecord>
  updateProfile(id: string, patch: { profile?: ProfileData; metadata?: ProfileMetadata | null }): Promise<ProfileRecord>
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  deleteStore(namespace: string, key: string): Promise<void>
  deleteProfile(id: string): Promise<void>
  restoreDefaultProfile(filename: string): Promise<ProfileRecord>
  setProfileVisibility(id: string, visibility: 'visible' | 'hidden'): Promise<ProfileRecord>
  putWorkflow(patch: WorkflowPatch): Promise<void>
  subscribeDeviceSnapshots(listener: (snapshot: DeviceSnapshot) => void): () => void
  openExternal(url: string): void
  getSystemInfo(): Promise<SystemInfo>
  getSkinServerStatus(): Promise<{ serving: boolean; port: number | null }>
}

interface FreeCreationPageProps {
  client: FreeCreationClient
  currentDrink: Drink | null
  onBack: () => void
}

const log = createLogger('info')

function rangeText(values: number[], unit: string): string {
  if (values.length === 0) return '--'
  const min = coordinate(Math.min(...values))
  const max = coordinate(Math.max(...values))
  return `${min === max ? min : `${min}–${max}`}${unit}`
}

function peakText(values: Array<number | undefined>, unit: string): string {
  const present = values.filter((value): value is number => typeof value === 'number')
  return present.length ? `${coordinate(Math.max(...present))} ${unit}` : '--'
}

interface TemporaryExtraction {
  profileId: string
  doseWeight: number
  yieldWeight: number
  temperature: number
  temperatureOverridden: boolean
}

function validDefault(value: number | null | undefined, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback
}

function defaultTemporaryExtraction(record: ProfileRecord): TemporaryExtraction {
  return {
    profileId: record.id,
    doseWeight: validDefault(record.metadata?.easyModeDoseWeight, PROFILE_FIELD_LIMITS.doseWeight.min, PROFILE_FIELD_LIMITS.doseWeight.max, 18),
    yieldWeight: validDefault(record.metadata?.easyModeYieldWeight ?? record.profile.target_weight, PROFILE_FIELD_LIMITS.yieldWeight.min, PROFILE_FIELD_LIMITS.yieldWeight.max, 36),
    temperature: record.profile.steps[0]?.temperature ?? 93,
    temperatureOverridden: false,
  }
}

interface TemporaryParameterIssue {
  field: TemporaryParameterField
  value: number
  min: number
  max: number
  unit: 'g' | '°C'
}

function firstTemporaryParameterIssue(temporary: TemporaryExtraction): TemporaryParameterIssue | null {
  const checks: Array<TemporaryParameterIssue & { valid: boolean }> = [
    { field: 'currentDose', value: temporary.doseWeight, min: PROFILE_FIELD_LIMITS.doseWeight.min, max: PROFILE_FIELD_LIMITS.doseWeight.max, unit: 'g', valid: Number.isFinite(temporary.doseWeight) && temporary.doseWeight >= PROFILE_FIELD_LIMITS.doseWeight.min && temporary.doseWeight <= PROFILE_FIELD_LIMITS.doseWeight.max },
    { field: 'currentYield', value: temporary.yieldWeight, min: PROFILE_FIELD_LIMITS.yieldWeight.min, max: PROFILE_FIELD_LIMITS.yieldWeight.max, unit: 'g', valid: Number.isFinite(temporary.yieldWeight) && temporary.yieldWeight >= PROFILE_FIELD_LIMITS.yieldWeight.min && temporary.yieldWeight <= PROFILE_FIELD_LIMITS.yieldWeight.max },
    { field: 'currentTemperature', value: temporary.temperature, min: PROFILE_FIELD_LIMITS.temperature.min, max: PROFILE_FIELD_LIMITS.temperature.max, unit: '°C', valid: Number.isFinite(temporary.temperature) && temporary.temperature >= PROFILE_FIELD_LIMITS.temperature.min && temporary.temperature <= PROFILE_FIELD_LIMITS.temperature.max },
  ]
  const issue = checks.find((check) => !check.valid)
  if (!issue) return null
  const { valid: _valid, ...result } = issue
  return result
}

interface FreeTemporaryParameterControlsProps {
  temporary: TemporaryExtraction
  defaults: TemporaryExtraction
  invalidField?: TemporaryParameterField
  onChange: (patch: Partial<Omit<TemporaryExtraction, 'profileId'>>) => void
}

function FreeTemporaryParameterControls({ temporary, defaults, invalidField, onChange }: FreeTemporaryParameterControlsProps) {
  const { t } = useTranslation()
  const [activeField, setActiveField] = useState<TemporaryParameterField | null>(null)
  const returnFocusField = useRef<TemporaryParameterField>('currentYield')
  const restoreFocusOnClose = useRef(true)
  const interacted = useRef(false)
  const parameters = [
    { field: 'currentDose' as const, label: t('free.currentDose'), value: temporary.doseWeight, ...PROFILE_FIELD_LIMITS.doseWeight, unit: 'g' },
    { field: 'currentYield' as const, label: t('free.currentYield'), value: temporary.yieldWeight, ...PROFILE_FIELD_LIMITS.yieldWeight, unit: 'g' },
    { field: 'currentTemperature' as const, label: t('free.currentTemperature'), value: temporary.temperature, ...PROFILE_FIELD_LIMITS.temperature, unit: '°C' },
  ]
  const active = parameters.find((parameter) => parameter.field === activeField)
  const selectField = (field: TemporaryParameterField) => {
    interacted.current = true
    returnFocusField.current = field
    setActiveField(field)
  }
  const closeField = (restoreFocus: boolean) => {
    restoreFocusOnClose.current = restoreFocus
    setActiveField(null)
  }
  useEffect(() => {
    if (!interacted.current || activeField) return
    if (restoreFocusOnClose.current) document.getElementById(`free-temporary-tab-${returnFocusField.current}`)?.focus({ preventScroll: true })
  }, [activeField])
  if (!active) {
    return (
      <div className="free-temporary-tabs" role="tablist" aria-label={t('free.temporarySettings')}>
        {parameters.map((parameter) => (
          <button
            id={`free-temporary-tab-${parameter.field}`}
            key={parameter.field}
            type="button"
            role="tab"
            aria-label={parameter.label}
            aria-selected={false}
            aria-controls="free-temporary-adjustment"
            onClick={() => selectField(parameter.field)}
            onKeyDown={(event) => {
              const index = parameters.indexOf(parameter)
              const nextIndex = event.key === 'ArrowLeft' ? (index + parameters.length - 1) % parameters.length
                : event.key === 'ArrowRight' ? (index + 1) % parameters.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? parameters.length - 1 : -1
              if (nextIndex < 0) return
              event.preventDefault()
              selectField(parameters[nextIndex].field)
            }}
          >
            <span>{parameter.label}</span>
            <strong>{parameter.value}<small>{parameter.unit}</small></strong>
          </button>
        ))}
      </div>
    )
  }
  const defaultValue = active.field === 'currentDose' ? defaults.doseWeight : defaults.yieldWeight
  const sliderMax = active.field === 'currentTemperature'
    ? undefined
    : Math.min(active.max, Number((defaultValue * 2).toFixed(3)))
  const update = (value: number) => {
    if (active.field === 'currentDose') onChange({ doseWeight: value })
    else if (active.field === 'currentYield') onChange({ yieldWeight: value })
    else onChange({ temperature: value, temperatureOverridden: true })
  }

  return <TemporaryParameterControls
    idPrefix="free-temporary"
    field={active.field}
    label={active.label}
    value={active.value}
    min={active.min}
    max={active.max}
    sliderMax={sliderMax}
    step={active.step}
    unit={active.unit}
    invalid={invalidField === active.field}
    errorId="free-temporary-error"
    backLabel={t('free.backToTemporaryParameters')}
    decreaseLabel={t('free.decreaseParameter', { field: active.label })}
    increaseLabel={t('free.increaseParameter', { field: active.label })}
    variant="recipe"
    onChange={update}
    onClose={closeField}
  />
}

export function FreeCreationPage({ client, currentDrink, onBack }: FreeCreationPageProps) {
  const { t, i18n } = useTranslation()
  const [records, setRecords] = useState<ProfileRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [loadNonce, setLoadNonce] = useState(0)
  const [syncState, setSyncState] = useState<SyncState>('syncing')
  const [syncNonce, setSyncNonce] = useState(0)
  const [editor, setEditor] = useState<{ mode: ProfileEditorMode; record?: ProfileRecord } | null>(null)
  const [deleteRecord, setDeleteRecord] = useState<ProfileRecord | null>(null)
  const [showHidden, setShowHidden] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [restoreError, setRestoreError] = useState(false)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [temporaryDraft, setTemporaryDraft] = useState<TemporaryExtraction | null>(null)
  const [favorites, setFavorites] = useState<ProfileFavorites>(DEFAULT_PROFILE_FAVORITES)
  const [favoriteError, setFavoriteError] = useState<string | null>(null)
  const favoriteBusyRef = useRef(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareError, setShareError] = useState(false)
  const [shareBrowserOpened, setShareBrowserOpened] = useState(false)
  const [shareQr, setShareQr] = useState<ShareQrState | null>(null)
  const newTriggerRef = useRef<HTMLButtonElement>(null)
  const copyTriggerRef = useRef<HTMLButtonElement>(null)
  const editTriggerRef = useRef<HTMLButtonElement>(null)
  const deleteTriggerRef = useRef<HTMLButtonElement>(null)
  const shareTriggerRef = useRef<HTMLButtonElement>(null)
  const mounted = useRef(true)
  const selectedOptionRef = useRef<HTMLButtonElement>(null)
  const syncController = useRef<WorkflowSyncController | null>(null)
  const pendingReferenceUpdate = useRef<{ original: ProfileRecord; record: ProfileRecord; profile: ProfileData; category: string; tags: string[]; recommendations: ProfileRecommendations | null } | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const controller = new WorkflowSyncController({
      putWorkflow: (patch) => client.putWorkflow(patch),
      onState: setSyncState,
      logger: log,
    })
    syncController.current = controller
    return () => {
      controller.dispose()
      syncController.current = null
    }
  }, [client])

  useEffect(() => client.subscribeDeviceSnapshots((snapshot) => {
    if (snapshot.error?.kind === 'profileUploadFailed') {
      log.error('free creation profile upload failed', {
        phase: snapshot.phase,
        message: snapshot.error.message,
      })
      syncController.current?.fail()
    }
  }), [client])

  useEffect(() => {
    let alive = true
    setLoaded(false)
    setLoadError(false)
    log.debug('load free creation profiles', { attempt: loadNonce + 1 })
    // 收藏读取失败不阻塞曲线库：按空收藏处理并记录。
    const loadFavorites = async (): Promise<ProfileFavorites> => {
      try {
        const raw = await client.getStore<unknown>(PROFILE_FAVORITES_NAMESPACE, PROFILE_FAVORITES_KEY)
        if (raw === null || raw === undefined) return DEFAULT_PROFILE_FAVORITES
        const parsed = parseProfileFavorites(raw)
        if (!parsed) {
          log.warn('profile favorites rejected, using empty set', { attempt: loadNonce + 1 })
          return DEFAULT_PROFILE_FAVORITES
        }
        return parsed
      } catch (cause) {
        log.error('load profile favorites failed, using empty set', { error: String(cause) })
        return DEFAULT_PROFILE_FAVORITES
      }
    }
    Promise.all([client.getProfiles(), loadFavorites()])
      .then(([result, favoritesValue]) => {
        if (!alive) return
        setRecords(result)
        setFavorites(favoritesValue)
        const visible = result.filter((record) => record.visibility === 'visible')
        // 已有选中仍有效时保持；否则置空，由渲染层回退到显示排序第一条（收藏优先）。
        setSelectedId((current) => current && visible.some((record) => record.id === current)
          ? current
          : null)
        setLoaded(true)
        log.info('loaded free creation profiles', { count: result.length, visible: visible.length, favorites: favoritesValue.ids.length })
      })
      .catch((cause: unknown) => {
        log.error('load free creation profiles failed', { error: String(cause), attempt: loadNonce + 1 })
        if (alive) {
          setLoadError(true)
          setLoaded(true)
        }
      })
    return () => { alive = false }
  }, [client, loadNonce])

  const favoritesSet = new Set(favorites.ids)
  const visible = sortWithFavoritesFirst(
    records.filter((record) => record.visibility === 'visible'),
    favoritesSet,
    (a, b) => displayProfileTitle(a, i18n.language).trim().localeCompare(
      displayProfileTitle(b, i18n.language).trim(),
      i18n.language,
      { sensitivity: 'base', numeric: true },
    ),
  )
  const hidden = records.filter((record) => record.visibility === 'hidden' && record.isDefault)
  const filtered = filterProfilesBySearch(visible, query, i18n.language, t)
  const selected = visible.find((record) => record.id === selectedId) ?? visible[0]
  const selectedTitle = selected ? displayProfileTitle(selected, i18n.language) : ''
  const temporaryDefaults = selected ? defaultTemporaryExtraction(selected) : null
  const temporary = selected
    ? temporaryDraft?.profileId === selected.id ? temporaryDraft : temporaryDefaults
    : null
  const temporaryIssue = temporary ? firstTemporaryParameterIssue(temporary) : null

  useEffect(() => {
    selectedOptionRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected?.id, query, records])

  useEffect(() => {
    if (!selected || !temporary) return
    if (temporaryIssue) {
      log.warn('refuse invalid temporary extraction parameters', {
        profileId: selected.id,
        field: temporaryIssue.field,
        value: String(temporaryIssue.value),
        min: temporaryIssue.min,
        max: temporaryIssue.max,
      })
      syncController.current?.cancel()
      return
    }
    const profile = temporary.temperatureOverridden ? {
      ...selected.profile,
      steps: selected.profile.steps.map((step) => ({ ...step, temperature: temporary.temperature })),
    } : selected.profile
    const patch: WorkflowPatch = {
      name: selected.profile.title,
      profile,
      context: {
        targetYield: temporary.yieldWeight,
        targetWaterVolume: selected.profile.target_volume ?? 0,
        finalBeverageType: selected.profile.beverage_type,
        extras: {
          'easy-mode': {
            schemaVersion: 1,
            source: 'free',
            profileId: temporary.temperatureOverridden ? calculateProfileId(profile) : selected.id,
          },
        },
      },
    }
    log.info('schedule free creation workflow sync', {
      profileId: selected.id,
      workflowProfileId: patch.context.extras['easy-mode'].profileId,
      targetYield: temporary.yieldWeight,
      targetWaterVolume: patch.context.targetWaterVolume,
      temperatureOverridden: temporary.temperatureOverridden,
      temperature: temporary.temperatureOverridden ? temporary.temperature : undefined,
    })
    syncController.current?.schedule({ patch, drinkId: 'free', profileId: selected.id })
  }, [selected, syncNonce, temporary?.yieldWeight, temporary?.temperature, temporary?.temperatureOverridden, temporaryIssue])

  const updateTemporary = (patch: Partial<Omit<TemporaryExtraction, 'profileId'>>) => {
    if (!temporary) return
    setTemporaryDraft({ ...temporary, ...patch })
  }

  const toggleFavorite = async (record: ProfileRecord) => {
    if (favoriteBusyRef.current) return
    const next: ProfileFavorites = { schemaVersion: 1, ids: toggleFavoriteId(favorites.ids, record.id) }
    favoriteBusyRef.current = true
    setFavoriteError(null)
    try {
      await client.setStore(PROFILE_FAVORITES_NAMESPACE, PROFILE_FAVORITES_KEY, next)
      // 收藏只是排序键：应用新顺序前把当前生效的选中固定下来，避免默认回退项随排序变化。
      setSelectedId((current) => current ?? selected?.id ?? null)
      setFavorites(next)
      log.info('profile favorite toggled', { profileId: record.id, favorite: next.ids.includes(record.id), favorites: next.ids.length })
    } catch (cause) {
      // 写入失败保留旧收藏与旧排序，仅提示。
      log.error('save profile favorites failed', { profileId: record.id, error: String(cause) })
      setFavoriteError(t('free.favoriteSaveFailed'))
    } finally {
      favoriteBusyRef.current = false
    }
  }

  const openShare = () => {
    if (!selected) return
    setShareError(false)
    setShareBrowserOpened(false)
    setShareQr(null)
    setShareOpen(true)
    log.debug('open profile share dialog', { profileId: selected.id, title: selected.profile.title })
  }

  const closeShare = () => {
    if (shareBusy) return
    setShareOpen(false)
    setShareError(false)
    setShareBrowserOpened(false)
    setShareQr(null)
    log.info('profile share dialog closed', { profileId: selected?.id ?? null })
  }

  // 分享内容固定为曲线库中的曲线本身（官方单条 Profile JSON），不含本杯临时参数改动。
  const serializeSelectedProfile = (): { text: string; fileName: string } | null => {
    if (!selected) return null
    const text = serializeProfileShare(selected.profile)
    if (!text) {
      setShareError(true)
      log.error('profile share serialize failed', { profileId: selected.id, title: selected.profile.title })
      return null
    }
    return { text, fileName: buildProfileShareFileName(selected.profile.title) }
  }

  const shareSaveLocal = async () => {
    if (!selected || shareBusy) return
    const share = serializeSelectedProfile()
    if (!share) return
    setShareBusy(true)
    setShareError(false)
    setShareBrowserOpened(false)
    log.info('profile share local browser requested', { profileId: selected.id, fileName: share.fileName, length: share.text.length })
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
        token, fileName: share.fileName, payload: share.text, now: Date.now(), kind: 'profile',
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await client.setStore('easy-mode', 'shareDownload', snapshot)
      if (!mounted.current) return
      client.openExternal(url)
      setShareBrowserOpened(true)
      log.info('profile share local browser opened', { profileId: selected.id, fileName: share.fileName, expiresAt: snapshot.expiresAt })
    } catch (cause) {
      if (!mounted.current) return
      setShareError(true)
      log.error('profile share local browser failed', { fileName: share.fileName, profileId: selected.id, error: String(cause) })
    } finally {
      if (mounted.current) setShareBusy(false)
    }
  }

  const shareQrDownload = async () => {
    if (!selected || shareBusy) return
    const share = serializeSelectedProfile()
    if (!share) return
    setShareBusy(true)
    setShareError(false)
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
        token, fileName: share.fileName, payload: share.text, now: Date.now(), kind: 'profile',
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await client.setStore('easy-mode', 'shareDownload', snapshot)
      if (!mounted.current) return
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 })
      if (!mounted.current) return
      setShareQr({ svg, fileName: share.fileName })
      log.info('profile share qr snapshot published', { profileId: selected.id, fileName: share.fileName, expiresAt: snapshot.expiresAt, length: share.text.length })
    } catch (cause) {
      if (!mounted.current) return
      setShareError(true)
      log.error('profile share qr download failed', { fileName: share.fileName, profileId: selected.id, error: String(cause) })
    } finally {
      if (mounted.current) setShareBusy(false)
    }
  }

  const saveProfile = async (profile: ProfileData, category: string, tags: string[], recommendations: ProfileRecommendations | null) => {
    if (!editor) return
    setSaveNotice(null)
    try {
      let record: ProfileRecord
      if (editor.mode === 'edit') {
        const original = editor.record
        if (!original || original.isDefault) throw new Error('built-in profiles must be saved as copies')
        const pending = pendingReferenceUpdate.current
        const pendingMatches = pending?.original.id === original.id
        const canResume = pendingMatches && pending.category === category
          && JSON.stringify(pending.profile) === JSON.stringify(profile)
          && JSON.stringify(pending.tags) === JSON.stringify(tags)
          && JSON.stringify(pending.recommendations) === JSON.stringify(recommendations)
        const metadata: ProfileMetadata = {
          ...original.metadata,
          easyModeCategory: category,
          ...(recommendations ? {
            easyModeDoseWeight: recommendations.doseWeight,
            easyModeYieldWeight: recommendations.yieldWeight,
          } : {}),
        }
        if (tags.length > 0 || original.metadata?.easyModeTags !== undefined) metadata.easyModeTags = tags
        record = canResume ? pending.record : await client.updateProfile(pendingMatches ? pending.record.id : original.id, {
          profile,
          metadata,
        })
        if (record.id !== original.id) {
          if (!canResume) pendingReferenceUpdate.current = { original, record, profile, category, tags, recommendations }
          try {
            const raw = await client.getStore<unknown>('easy-mode', 'drinks')
            const store = parseDrinkStore(raw)
            if (!store) throw new Error('invalid easy-mode/drinks store during profile reference update')
            const references = (reference: string) => reference === original.id
              || reference === original.metadata?.filename?.replace(/\.json$/, '')
            const next = {
              ...store,
              coverFlow: store.coverFlow.map((drink) => references(drink.profileId) ? { ...drink, profileId: record.id } : drink),
            }
            await client.setStore('easy-mode', 'drinks', next)
            pendingReferenceUpdate.current = null
            log.info('updated drink profile references', { oldProfileId: original.id, newProfileId: record.id })
          } catch (cause) {
            throw new ProfileReferenceUpdateError(`drink reference update failed: ${String(cause)}`)
          }
        } else {
          pendingReferenceUpdate.current = null
        }
      } else {
        record = await client.createProfile(profile, {
          ...(editor.mode === 'copy' && editor.record ? { parentId: editor.record.id } : {}),
          metadata: {
            source: 'easy-mode',
            easyModeCategory: category,
            ...(recommendations ? {
              easyModeDoseWeight: recommendations.doseWeight,
              easyModeYieldWeight: recommendations.yieldWeight,
            } : {}),
            ...(tags.length > 0 ? { easyModeTags: tags } : {}),
          },
        })
        if (record.visibility !== 'visible') {
          log.info('restore visibility for duplicate profile content', {
            profileId: record.id,
            previousVisibility: record.visibility,
          })
          record = await client.setProfileVisibility(record.id, 'visible')
        }
      }
      setRecords((current) => editor.mode === 'edit'
        ? current.map((item) => item.id === editor.record?.id ? record : item)
        : [record, ...current.filter((item) => item.id !== record.id)])
      setSelectedId(record.id)
      setTemporaryDraft(null)
      setQuery('')
      if (editor.mode !== 'edit' && records.some((item) => item.id === record.id)) {
        setSaveNotice(t('free.duplicateContent', { name: displayProfileTitle(record, i18n.language) }))
      }
      setEditor(null)
      log.info('free creation profile saved', { mode: editor.mode, profileId: record.id })
    } catch (cause) {
      log.error('save free creation profile failed', { mode: editor.mode, title: profile.title, error: String(cause) })
      throw cause
    }
  }

  const restoreProfile = async (record: ProfileRecord) => {
    const filename = record.metadata?.filename
    if (!filename || restoringId) return
    setRestoringId(record.id)
    setRestoreError(false)
    try {
      const restored = await client.restoreDefaultProfile(filename)
      setRecords((current) => current.map((item) => item.id === record.id ? restored : item))
      log.info('restored default profile', { profileId: restored.id, filename })
    } catch (cause) {
      log.error('restore default profile failed', { profileId: record.id, filename, error: String(cause) })
      setRestoreError(true)
    } finally {
      setRestoringId(null)
    }
  }

  const profileDeleted = (record: ProfileRecord) => {
    const remaining = records.filter((item) => item.id !== record.id && item.visibility === 'visible')
    setRecords((current) => current.filter((item) => item.id !== record.id))
    setDeleteRecord(null)
    if (selectedId === record.id) setSelectedId(remaining[0]?.id ?? null)
  }

  const temporaryError = temporaryIssue ? t('free.editor.invalidField', {
    field: t(`free.${temporaryIssue.field}`),
    value: Number.isFinite(temporaryIssue.value) ? `${temporaryIssue.value} ${temporaryIssue.unit}` : t('free.editor.valueMissing'),
    range: `${temporaryIssue.min}–${temporaryIssue.max} ${temporaryIssue.unit}`,
  }) : null

  return (
    <main className="wizard-shell free-shell">
      <header className="page-header">
        <BackButton className="back-button" label={t('common.backHome')} onClick={onBack} />
        <div><h1>{t('nav.free')}</h1></div>
        <span className="step-count">{t('free.count', { count: visible.length })}</span>
      </header>
      <div className="free-body">
        <aside className="profile-browser">
          <div className="free-section-title">
            <div><span>{t('free.library')}</span><small>{t('free.libraryHint', { count: visible.length })}</small></div>
          </div>
          <SearchField label={t('free.search')} value={query} maxLength={200} onChange={setQuery} placeholder={t('free.search')} />
          <div className="free-profile-list" role="listbox" aria-label={t('free.selectProfile')}>
            {filtered.map((record) => {
              const title = displayProfileTitle(record, i18n.language)
              const favorite = favoritesSet.has(record.id)
              return (
                <div className={`profile-card-row${selected?.id === record.id ? ' selected' : ''}`} role="presentation" key={record.id}>
                  <button
                    ref={selected?.id === record.id ? selectedOptionRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={selected?.id === record.id}
                    className={`profile-option${selected?.id === record.id ? ' selected' : ''}`}
                    onClick={() => {
                      setTemporaryDraft(null)
                      setSelectedId(record.id)
                      setSyncNonce((value) => value + 1)
                    }}
                  >
                    <span><strong>{title}</strong></span>
                  </button>
                  <button
                    type="button"
                    className={`favorite-toggle${favorite ? ' active' : ''}`}
                    aria-pressed={favorite}
                    aria-label={t(favorite ? 'free.unfavoriteNamed' : 'free.favoriteNamed', { name: title })}
                    onClick={() => { void toggleFavorite(record) }}
                  >
                    <HeartIcon filled={favorite} />
                  </button>
                </div>
              )
            })}
            {filtered.length === 0 && <p className="free-profile-empty">{t('free.noResults')}</p>}
          </div>
          {favoriteError && <p className="form-error" role="alert">{favoriteError}</p>}
          {hidden.length > 0 && <button type="button" className="text-button hidden-profiles-toggle" onClick={() => setShowHidden((value) => !value)}>{t(showHidden ? 'free.hideHidden' : 'free.showHidden')}</button>}
          {showHidden && <section className="hidden-profiles" role="region" aria-label={t('free.hiddenTitle')}>
            {hidden.map((record) => {
              const title = displayProfileTitle(record, i18n.language)
              return <div key={record.id}><span>{title}</span><button type="button" disabled={restoringId !== null} aria-label={t('free.restoreNamed', { name: title })} onClick={() => void restoreProfile(record)}>{t('free.restore')}</button></div>
            })}
          </section>}
          {restoreError && <p className="form-error" role="alert">{t('free.restoreFailed')}</p>}
        </aside>
        <section className="free-detail" aria-label={t('free.detail')}>
          {!loaded && <p>{t('common.loading')}</p>}
          {loaded && loadError && <div role="alert"><p>{t('free.loadFailed')}</p><button type="button" onClick={() => setLoadNonce((value) => value + 1)}>{t('wizard.retry')}</button></div>}
          {loaded && !loadError && !selected && <p>{t('free.empty')}</p>}
          {selected && <>
            <header className="free-detail-heading">
              <div><h2>{selectedTitle}</h2><p>{selected.profile.notes}</p></div>
              <div className="free-detail-actions">
                <span className={`free-sync-status ${temporaryIssue ? 'error' : syncState}`} role="status">
                  {!temporaryIssue && syncState === 'ready' ? <CheckCircleIcon /> : temporaryIssue || syncState === 'error' ? <AlertCircleIcon /> : null}
                  {temporaryIssue ? t('free.sync.invalid') : t(`free.sync.${syncState}`)}
                </span>
                <div className="free-profile-actions">
                  <button type="button" className={`profile-action favorite-toggle${favoritesSet.has(selected.id) ? ' active' : ''}`} aria-pressed={favoritesSet.has(selected.id)} aria-label={t(favoritesSet.has(selected.id) ? 'free.unfavoriteNamed' : 'free.favoriteNamed', { name: selectedTitle })} onClick={() => { void toggleFavorite(selected) }}><HeartIcon filled={favoritesSet.has(selected.id)} /></button>
                  <button ref={editTriggerRef} type="button" className="profile-action" aria-label={t('free.editNamed', { name: selectedTitle })} onClick={() => setEditor({ mode: selected.isDefault ? 'copy' : 'edit', record: selected })}>{t('free.edit')}</button>
                  {!selected.isDefault && <button ref={deleteTriggerRef} type="button" className="profile-action delete" disabled={visible.length <= 1} aria-label={t('free.deleteNamed', { name: selectedTitle })} onClick={() => setDeleteRecord(selected)}><TrashIcon />{t('free.delete')}</button>}
                </div>
              </div>
            </header>
            <div className="free-profile-overview">
              <div className="free-chart"><div className="free-chart-heading"><span>{t('free.chart')}</span><small>{t('free.target')}</small></div><ProfileSparkline profile={selected.profile} color="var(--drink-accent)" /></div>
              <div className="free-profile-specs" role="group" aria-label={t('free.parameters')}>
                <div><span>{t('free.targetTemperature')}</span><strong>{rangeText(selected.profile.steps.map((step) => step.temperature), '°C')}</strong></div>
                <div><span>{t('free.peakPressure')}</span><strong>{peakText(selected.profile.steps.map((step) => step.pressure), 'bar')}</strong></div>
                <div><span>{t('free.targetFlow')}</span><strong>{peakText(selected.profile.steps.map((step) => step.flow), 'ml/s')}</strong></div>
                <div><span>{t('free.referenceDuration')}</span><strong>{profileDuration(selected.profile)} {t('free.secondsUnit')}</strong></div>
              </div>
            </div>
            {temporary && temporaryDefaults && <section className="free-temporary-settings" aria-label={t('free.temporarySettings')}>
              <header><div><h3>{t('free.temporarySettings')}</h3><p>{t('free.temporaryHint')}</p></div><span className="free-brew-ratio">{t('free.brewRatio')} 1:{temporary.doseWeight > 0 && Number.isFinite(temporary.yieldWeight) ? coordinate(temporary.yieldWeight / temporary.doseWeight) : '--'}</span></header>
              <FreeTemporaryParameterControls temporary={temporary} defaults={temporaryDefaults} invalidField={temporaryIssue?.field} onChange={updateTemporary} />
              {temporaryError && <p id="free-temporary-error" className="form-error free-temporary-error" role="alert">{temporaryError}</p>}
            </section>}
          </>}
        </section>
      </div>
      <footer className="wizard-footer free-footer">
        <div className="free-footer-action">
          <button ref={newTriggerRef} type="button" className="text-button wizard-action wizard-next" onClick={() => setEditor({ mode: 'new' })}><PlusIcon />{t('free.new')}</button>
        </div>
        {saveNotice ? <p className="free-save-notice" role="status" aria-label={t('free.saveResult')}>{saveNotice}</p> : <span />}
        <div className="save-actions">
          {selected && <button ref={shareTriggerRef} type="button" className="text-button wizard-action" aria-label={t('free.shareNamed', { name: selectedTitle })} onClick={openShare}><ShareIcon />{t('free.share')}</button>}
          {selected && <button ref={copyTriggerRef} type="button" className="text-button wizard-action" onClick={() => setEditor({ mode: 'copy', record: selected })}>{t('free.saveAs')}</button>}
        </div>
      </footer>
      {editor && <ProfileEditorDialog
        mode={editor.mode}
        initial={editor.record}
        existingRecords={records}
        currentDrink={currentDrink}
        importClient={client}
        triggerRef={editor.mode === 'new' ? newTriggerRef : editor.mode === 'edit' ? editTriggerRef : copyTriggerRef}
        onClose={() => setEditor(null)}
        onSave={saveProfile}
      />}
      {deleteRecord && <ProfileDeleteDialog record={deleteRecord} client={client} triggerRef={deleteTriggerRef} onClose={() => setDeleteRecord(null)} onDeleted={profileDeleted} />}
      {shareOpen && selected && <ShareDrinkDialog
        subjectName={selected.profile.title}
        busy={shareBusy}
        browserOpened={shareBrowserOpened}
        error={shareError}
        invalidDraft=""
        qr={shareQr}
        i18nPrefix="free.share"
        triggerRef={shareTriggerRef}
        onClose={closeShare}
        onOpenLocal={() => { void shareSaveLocal() }}
        onQrDownload={() => { void shareQrDownload() }}
      />}
    </main>
  )
}
