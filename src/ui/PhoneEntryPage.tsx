import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createLogger } from '../logging/logger'
import type { ProfileRecord } from '../decaid/client'
import {
  BUILT_IN_DRINK_ICONS,
  ROAST_LEVELS,
  parseShareableDrink,
  type Basket,
  type BuiltInDrinkIcon,
  type RoastLevel,
} from '../drinks/model'
import { isShareSessionExpired, parsePhoneEntrySession, type PhoneEntryDraft, type PhoneEntrySession } from '../drinks/shareSession'
import { guessLanguage, type LanguageCode } from '../i18n/languageStore'
import { createCustomDrinkIcon, CustomIconError } from './customDrinkIcon'
import { isTagListValid, parseTagInput } from './tagInput'
import { SharePageShell } from './SharePageShell'
import { usePhonePageScroll } from './usePhonePageScroll'

const log = createLogger('info')

const BASKET_OPTIONS: Basket[] = ['standard', 'filter3', 'custom', 'none']

interface PhoneEntryClient {
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  getProfiles(): Promise<ProfileRecord[]>
}

interface PhoneEntryPageProps {
  token: string
  client: PhoneEntryClient
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; session: PhoneEntrySession; profiles: ProfileRecord[] }
  | { status: 'invalid' }
  | { status: 'expired' }
  | { status: 'error' }

export function PhoneEntryPage({ token, client }: PhoneEntryPageProps) {
  const { t } = useTranslation()
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  usePhonePageScroll()
  const [submitted, setSubmitted] = useState(false)
  const [language, setLanguage] = useState<LanguageCode>('zh')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  const [dose, setDose] = useState('18')
  const [yieldValue, setYieldValue] = useState('36')
  const [temperature, setTemperature] = useState('93')
  const [recommendedMin, setRecommendedMin] = useState('')
  const [recommendedMax, setRecommendedMax] = useState('')
  const [notes, setNotes] = useState('')
  const [basket, setBasket] = useState<Basket>('standard')
  const [basketNote, setBasketNote] = useState('')
  const [roastLevel, setRoastLevel] = useState<RoastLevel>('medium')
  const [icon, setIcon] = useState<BuiltInDrinkIcon>('coffee')
  const [profileId, setProfileId] = useState('')
  const [uploadedImage, setUploadedImage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [importFile, setImportFile] = useState<{ name: string; text: string } | null>(null)

  useEffect(() => {
    let alive = true
    const load = async () => {
      setState({ status: 'loading' })
      try {
        const raw = await client.getStore<unknown>('easy-mode', 'phoneEntry')
        if (!alive) return
        const session = parsePhoneEntrySession(raw)
        if (!session || session.token !== token || session.status !== 'open') {
          log.warn('phone entry page rejected', { hasSession: session !== null })
          setState({ status: 'invalid' })
          return
        }
        if (isShareSessionExpired(session, Date.now())) {
          log.info('phone entry page expired', { expiresAt: session.expiresAt })
          setState({ status: 'expired' })
          return
        }
        // 手机导入只回传文件原文，不需要曲线列表。
        const profiles = session.mode === 'import'
          ? []
          : (await client.getProfiles()).filter((record) => record.visibility === 'visible'
            && (record.profile.beverage_type === 'espresso' || record.profile.beverage_type === 'pourover'))
        if (!alive) return
        const initial = session.initial
        const initialLanguage = initial?.drink.defaultLanguage ?? guessLanguage({ language: navigator.language })
        const initialTranslation = initial?.drink.translations[initialLanguage]
        setLanguage(initialLanguage)
        setName(initialTranslation?.name ?? '')
        setDescription(initialTranslation?.description ?? '')
        setTags((initialTranslation?.tags ?? []).join('、'))
        setDose((initial?.drink.doseGrams ?? 18).toString())
        setYieldValue((initial?.drink.yieldGrams ?? 36).toString())
        setTemperature((initial?.drink.temperatureC ?? 93).toString())
        setRecommendedMin(initial?.drink.recommendedExtractionSeconds?.min.toString() ?? '')
        setRecommendedMax(initial?.drink.recommendedExtractionSeconds?.max.toString() ?? '')
        setNotes(initial?.drink.recipeNotes ?? '')
        setBasket(initial?.drink.basket ?? 'standard')
        setBasketNote(initial?.drink.basketNote ?? '')
        setRoastLevel(initial?.drink.roastLevel ?? 'medium')
        setIcon(initial?.drink.icon ?? 'coffee')
        setProfileId(initial?.profileId && profiles.some((record) => record.id === initial.profileId) ? initial.profileId : '')
        setUploadedImage(initial?.image ?? '')
        log.info('phone entry page ready', { mode: session.mode ?? 'entry', expiresAt: session.expiresAt, prefilled: Boolean(initial), profiles: profiles.length })
        setState({ status: 'ready', session, profiles })
      } catch (cause) {
        if (!alive) return
        log.error('phone entry page load failed', { error: String(cause) })
        setState({ status: 'error' })
      }
    }
    void load()
    return () => { alive = false }
  }, [client, token, nonce])

  const uploadImage = async (file: File | undefined) => {
    if (!file || uploading) return
    setUploading(true)
    setFormError('')
    log.debug('phone entry image selected', { type: file.type, size: file.size })
    try {
      const artwork = await createCustomDrinkIcon(file)
      setUploadedImage(artwork.image)
      log.info('phone entry image processed')
    } catch (cause) {
      const code = cause instanceof CustomIconError ? cause.code : 'read'
      setFormError(t(`wizard.iconUploadErrors.${code}`))
      log.warn('phone entry image rejected', { code, type: file.type, size: file.size, error: String(cause) })
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    if (submitting || uploading || state.status !== 'ready') return
    setFormError('')
    const trimmedName = name.trim()
    if (!trimmedName) {
      setFormError(t('phoneEntryPage.nameRequired'))
      return
    }
    const trimmedDescription = description.trim()
    if (!trimmedDescription) {
      setFormError(t('phoneEntryPage.descriptionRequired'))
      return
    }
    const parsedTags = parseTagInput(tags)
    if (!isTagListValid(parsedTags)) {
      setFormError(t('wizard.tagsInvalid'))
      log.warn('phone entry submit rejected', { field: 'tags' })
      return
    }
    const doseNumber = Number(dose)
    const yieldNumber = Number(yieldValue)
    const temperatureNumber = Number(temperature)
    const minText = recommendedMin.trim()
    const maxText = recommendedMax.trim()
    const recommended = minText === '' && maxText === ''
      ? undefined
      : { min: Number(minText), max: Number(maxText) }
    const numbersValid = Number.isFinite(doseNumber) && doseNumber >= 0.1 && doseNumber <= 50
      && Number.isFinite(yieldNumber) && yieldNumber >= 0 && yieldNumber <= 1000
      && Number.isFinite(temperatureNumber) && temperatureNumber >= 20 && temperatureNumber <= 100
      && (!recommended || (Number.isInteger(recommended.min) && Number.isInteger(recommended.max)
        && recommended.min >= 1 && recommended.max <= 600 && recommended.min <= recommended.max))
    if (!numbersValid) {
      setFormError(t('phoneEntryPage.numberInvalid'))
      log.warn('phone entry submit rejected', { field: 'numbers', dose, yieldValue, temperature, recommendedMin, recommendedMax })
      return
    }
    const base = state.session.initial?.drink
    const drink = parseShareableDrink({
      translations: { ...(base?.translations ?? {}), [language]: { name: trimmedName, description: trimmedDescription, tags: parsedTags } },
      defaultLanguage: language,
      doseGrams: doseNumber,
      yieldGrams: yieldNumber,
      temperatureC: temperatureNumber,
      recipeNotes: notes.trim(),
      roastLevel,
      ...(recommended ? { recommendedExtractionSeconds: recommended } : {}),
      basket,
      ...(basket === 'custom' && basketNote.trim() ? { basketNote: basketNote.trim() } : {}),
      icon,
      ...(base?.manualColors ? { manualColors: base.manualColors } : {}),
    })
    if (!drink) {
      setFormError(t('phoneEntryPage.numberInvalid'))
      log.warn('phone entry submit rejected by shareable boundary', { language })
      return
    }
    const draft: PhoneEntryDraft = {
      drink,
      ...(uploadedImage ? { image: uploadedImage } : {}),
      ...(profileId ? { profileId } : {}),
    }
    setSubmitting(true)
    log.info('phone entry submit requested', { name: trimmedName, hasImage: Boolean(uploadedImage), profileId: profileId || null })
    try {
      // 写回前重新读会话：平板可能已取消或会话已过期。
      const raw = await client.getStore<unknown>('easy-mode', 'phoneEntry')
      const session = parsePhoneEntrySession(raw)
      if (!session || session.token !== token || session.status !== 'open' || isShareSessionExpired(session, Date.now())) {
        log.warn('phone entry submit found session closed')
        setState({ status: 'invalid' })
        return
      }
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', draft })
      log.info('phone entry draft submitted', { name: trimmedName })
      setSubmitted(true)
    } catch (cause) {
      setFormError(t('phoneEntryPage.submitFailed'))
      log.error('phone entry submit failed', { name: trimmedName, error: String(cause) })
    } finally {
      setSubmitting(false)
    }
  }

  const MAX_IMPORT_FILE_LENGTH = 600_000

  const selectImportFile = async (file: File | undefined) => {
    if (!file) return
    setFormError('')
    log.debug('phone import file selected', { name: file.name, size: file.size })
    let text: string
    try {
      text = await file.text()
    } catch (cause) {
      setImportFile(null)
      setFormError(t('phoneImportPage.readFailed'))
      log.error('phone import file read failed', { name: file.name, error: String(cause) })
      return
    }
    if (text.length === 0) {
      setImportFile(null)
      setFormError(t('phoneImportPage.empty'))
      log.warn('phone import file rejected as empty', { name: file.name })
      return
    }
    if (text.length > MAX_IMPORT_FILE_LENGTH) {
      setImportFile(null)
      setFormError(t('phoneImportPage.tooLarge'))
      log.warn('phone import file rejected by size', { name: file.name, length: text.length, allowed: MAX_IMPORT_FILE_LENGTH })
      return
    }
    setImportFile({ name: file.name, text })
    log.info('phone import file ready', { name: file.name, length: text.length })
  }

  const submitImport = async () => {
    if (submitting || state.status !== 'ready') return
    setFormError('')
    if (!importFile) {
      setFormError(t('phoneImportPage.needFile'))
      return
    }
    setSubmitting(true)
    log.info('phone import submit requested', { name: importFile.name, length: importFile.text.length })
    try {
      // 写回前重新读会话：平板可能已取消或会话已过期。
      const raw = await client.getStore<unknown>('easy-mode', 'phoneEntry')
      const session = parsePhoneEntrySession(raw)
      if (!session || session.token !== token || session.status !== 'open' || isShareSessionExpired(session, Date.now())) {
        log.warn('phone import submit found session closed')
        setState({ status: 'invalid' })
        return
      }
      // 手机端不解析文件内容，原文回传；平板按本地导入同一路径整份校验。
      await client.setStore('easy-mode', 'phoneEntry', { ...session, status: 'submitted', sharePayload: importFile.text })
      log.info('phone import payload submitted', { name: importFile.name, length: importFile.text.length })
      setSubmitted(true)
    } catch (cause) {
      setFormError(t('phoneEntryPage.submitFailed'))
      log.error('phone import submit failed', { name: importFile.name, error: String(cause) })
    } finally {
      setSubmitting(false)
    }
  }

  const importMode = state.status === 'ready' && state.session.mode === 'import'
  const profileImport = importMode && state.status === 'ready' && state.session.importKind === 'profile'

  return (
    <SharePageShell
      title={t(importMode ? (profileImport ? 'phoneImportPage.profileTitle' : 'phoneImportPage.title') : 'phoneEntryPage.title')}
      pageBackground={state.status === 'ready' ? state.session.pageBackground : undefined}
      className="phone-entry-card"
    >
        {state.status === 'loading' && <p className="share-page-note">{t('phoneEntryPage.loading')}</p>}
        {state.status === 'error' && (
          <>
            <p className="share-page-note" role="alert">{t('phoneEntryPage.loadFailed')}</p>
            <button type="button" className="text-button share-page-button" onClick={() => setNonce((value) => value + 1)}>{t('phoneEntryPage.retry')}</button>
          </>
        )}
        {state.status === 'expired' && <p className="share-page-note">{t('phoneEntryPage.expired')}</p>}
        {state.status === 'invalid' && <p className="share-page-note">{t('phoneEntryPage.invalid')}</p>}
        {submitted && <p className="share-page-note" role="status">{t(importMode ? 'phoneImportPage.success' : 'phoneEntryPage.success')}</p>}
        {state.status === 'ready' && !submitted && importMode && (
          <div className="phone-entry-form">
            <p className="share-page-note">{t(profileImport ? 'phoneImportPage.profileHint' : 'phoneImportPage.hint')}</p>
            <label className="phone-entry-field">
              <span>{t('phoneImportPage.filePicker')}</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={submitting}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  void selectImportFile(file)
                }}
              />
            </label>
            {importFile && <small className="share-page-note" role="status">{importFile.name}</small>}
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <button type="button" className="text-button share-page-button" disabled={submitting} onClick={() => { void submitImport() }}>{t('phoneImportPage.submit')}</button>
          </div>
        )}
        {state.status === 'ready' && !submitted && !importMode && (
          <form className="phone-entry-form" onSubmit={(event) => { event.preventDefault(); void submit() }}>
            <p className="share-page-note">{t('phoneEntryPage.hint')}</p>
            <label className="phone-entry-field">
              <span>{t('phoneEntryPage.name')}</span>
              <input value={name} maxLength={40} onChange={(event) => { setName(event.target.value); setFormError('') }} />
            </label>
            <label className="phone-entry-field">
              <span>{t('phoneEntryPage.description')}</span>
              <textarea value={description} maxLength={240} rows={2} onChange={(event) => { setDescription(event.target.value); setFormError('') }} />
            </label>
            <label className="phone-entry-field">
              <span>{t('phoneEntryPage.tags')}</span>
              <input value={tags} onChange={(event) => setTags(event.target.value)} />
            </label>
            <div className="phone-entry-row">
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.dose')}</span>
                <input type="number" inputMode="decimal" step="0.1" min="0.1" max="50" value={dose} onChange={(event) => setDose(event.target.value)} />
              </label>
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.yield')}</span>
                <input type="number" inputMode="decimal" step="0.1" min="0" max="1000" value={yieldValue} onChange={(event) => setYieldValue(event.target.value)} />
              </label>
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.temperature')}</span>
                <input type="number" inputMode="decimal" step="1" min="20" max="100" value={temperature} onChange={(event) => setTemperature(event.target.value)} />
              </label>
            </div>
            <div className="phone-entry-row">
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.recommendedMin')}</span>
                <input type="number" inputMode="numeric" step="1" min="1" max="600" value={recommendedMin} onChange={(event) => setRecommendedMin(event.target.value)} />
              </label>
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.recommendedMax')}</span>
                <input type="number" inputMode="numeric" step="1" min="1" max="600" value={recommendedMax} onChange={(event) => setRecommendedMax(event.target.value)} />
              </label>
            </div>
            <label className="phone-entry-field">
              <span>{t('phoneEntryPage.notes')}</span>
              <textarea value={notes} maxLength={240} rows={2} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <div className="phone-entry-row">
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.basket')}</span>
                <select value={basket} onChange={(event) => setBasket(event.target.value as Basket)}>
                  {BASKET_OPTIONS.map((option) => <option key={option} value={option}>{t(`wizard.baskets.${option}`)}</option>)}
                </select>
              </label>
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.roastLevel')}</span>
                <select value={roastLevel} onChange={(event) => setRoastLevel(event.target.value as RoastLevel)}>
                  {ROAST_LEVELS.map((level) => <option key={level} value={level}>{t(`wizard.roastLevels.${level}`)}</option>)}
                </select>
              </label>
            </div>
            {basket === 'custom' && (
              <label className="phone-entry-field">
                <span>{t('phoneEntryPage.basketNote')}</span>
                <input value={basketNote} maxLength={80} onChange={(event) => setBasketNote(event.target.value)} />
              </label>
            )}
            <fieldset className="phone-entry-icons">
              <legend>{t('phoneEntryPage.icon')}</legend>
              {BUILT_IN_DRINK_ICONS.map((choice) => (
                <label key={choice} className="phone-entry-icon">
                  <input type="radio" name="phone-entry-icon" checked={icon === choice} onChange={() => setIcon(choice)} />
                  <span>{t(`wizard.icons.${choice}`)}</span>
                </label>
              ))}
            </fieldset>
            <label className="phone-entry-field">
              <span>{t('phoneEntryPage.uploadImage')}</span>
              <input type="file" accept="image/png,image/jpeg" disabled={uploading} onChange={(event) => { void uploadImage(event.target.files?.[0]) }} />
            </label>
            {uploadedImage && <small className="share-page-note" role="status">{t('phoneEntryPage.imageSet')}</small>}
            <label className="phone-entry-field">
              <span>{t('phoneEntryPage.profile')}</span>
              <select value={profileId} onChange={(event) => setProfileId(event.target.value)}>
                <option value="">{t('phoneEntryPage.profileKeep')}</option>
                {state.profiles.map((record) => <option key={record.id} value={record.id}>{record.profile.title}</option>)}
              </select>
            </label>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <button type="submit" className="text-button share-page-button" disabled={submitting || uploading}>{t('phoneEntryPage.submit')}</button>
          </form>
        )}
    </SharePageShell>
  )
}
