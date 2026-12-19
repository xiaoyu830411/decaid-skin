import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import QRCode from 'qrcode'
import { BEVERAGE_TYPES, PROFILE_FIELD_LIMITS, parseProfileData, type ProfileData, type ProfileStep } from '../decaid/profile'
import type { ProfileRecord, SystemInfo } from '../decaid/client'
import type { Drink } from '../drinks/model'
import { buildPhoneEntrySession, buildPhoneEntryUrl, parsePhoneEntrySession } from '../drinks/shareSession'
import { createLogger } from '../logging/logger'
import { parseProfileShare } from '../profiles/share'
import { drinkThemeStyle, DEFAULT_DRINK_THEME } from './drinkTheme'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, TrashIcon, UploadIcon } from './icons'
import { useModalFocus } from './useModalFocus'
import { BackButton } from './BackButton'
import { ImportShareDialog } from './ImportShareDialog'
import { isTagListValid, parseTagInput } from './tagInput'
import { PlanChart } from './PlanChart'

const log = createLogger('info')

export type ProfileEditorMode = 'new' | 'copy' | 'edit'
export interface ProfileRecommendations {
  doseWeight: number
  yieldWeight: number
}
type ProfileEditorSection = 'temperature' | 'pump' | 'limiter' | 'maximum' | 'exit'

interface StageSummaryButtonProps {
  index: number
  section: ProfileEditorSection
  label: string
  summary: string
  ariaLabel: string
  disabled: boolean
  onOpen: (index: number, section: ProfileEditorSection) => void
}

function StageSummaryButton({ index, section, label, summary, ariaLabel, disabled, onOpen }: StageSummaryButtonProps) {
  return (
    <button
      type="button"
      data-stage-trigger={`${index}-${section}`}
      aria-label={ariaLabel}
      aria-expanded="false"
      aria-controls={`profile-stage-${index}-${section}`}
      disabled={disabled}
      onClick={() => onOpen(index, section)}
    >
      <span>{label}</span><strong>{summary}</strong>
    </button>
  )
}

export class ProfileReferenceUpdateError extends Error {}

/** 新建表单导入所需的窄接口：扫码会话读写与本机网络信息；FreeCreationClient 结构化满足。 */
export interface ProfileImportClient {
  getSystemInfo(): Promise<SystemInfo>
  getSkinServerStatus(): Promise<{ serving: boolean; port: number | null }>
  getStore<T>(namespace: string, key: string): Promise<T | null>
  setStore(namespace: string, key: string, value: unknown): Promise<void>
  deleteStore(namespace: string, key: string): Promise<void>
}

interface ProfileEditorDialogProps {
  mode: ProfileEditorMode
  initial?: ProfileRecord
  existingRecords: ProfileRecord[]
  currentDrink: Drink | null
  /** 仅 'new' 模式提供导入入口；缺省时不显示导入。 */
  importClient?: ProfileImportClient
  triggerRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onSave: (profile: ProfileData, category: string, tags: string[], recommendations: ProfileRecommendations | null) => Promise<void>
}

function newProfile(): ProfileData {
  return {
    version: '2',
    title: '',
    author: 'EasyMode',
    notes: '',
    beverage_type: 'espresso',
    steps: [{
      name: 'Extraction',
      pump: 'flow',
      transition: 'smooth',
      sensor: 'coffee',
      temperature: 93,
      seconds: 30,
      volume: 0,
      weight: null,
      flow: 2,
    }],
    tank_temperature: 0,
    target_weight: null,
    target_volume: null,
    target_volume_count_start: 0,
  }
}

type ProfileEditorField = 'stageTemperature' | 'stageSeconds' | 'stageVolume' | 'stageWeight'
  | 'stageFlow' | 'stagePressure' | 'stagePressureLimit' | 'stageFlowLimit'
  | 'stageLimiterRange' | 'stageExitValue'
  | 'tankTemperature' | 'targetWeight' | 'targetVolume' | 'volumeCountStart' | 'flowRange' | 'pressureRange'
  | 'defaultDoseWeight' | 'defaultYieldWeight'

interface EditorRangeIssue {
  stepIndex: number
  section: ProfileEditorSection
  field: ProfileEditorField
  value: number | null | undefined
  min: number
  max: number
  unit: '°C' | 'seconds' | 'ml' | 'g' | 'ml/s' | 'bar' | '±' | 'stageUnit'
  positive?: boolean
}

function firstEditorRangeIssue(
  profile: ProfileData,
  recommendations: ProfileRecommendations,
  globalRangePumps: ReadonlySet<ProfileStep['pump']>,
): EditorRangeIssue | null {
  const inRange = (value: number | null | undefined, min: number, max: number) => typeof value === 'number'
    && Number.isFinite(value) && value >= min && value <= max

  const sharedRange = (pump: ProfileStep['pump']): number => {
    const values = profile.steps.filter((step) => step.pump === pump).map((step) => step.limiter?.range ?? 0.6)
    if (values.some((value) => !Number.isFinite(value))) return Number.NaN
    return values.every((value) => value === values[0]) ? values[0] ?? 0.6 : 0.6
  }

  const globalRangeValue = (pump: ProfileStep['pump']): number => {
    const invalid = profile.steps.filter((step) => step.pump === pump)
      .map((step) => step.limiter?.range ?? 0.6)
      .find((value) => !inRange(value, 0, 5))
    return invalid ?? sharedRange(pump)
  }

  const globalChecks: Array<Omit<EditorRangeIssue, 'stepIndex'> & { valid: boolean }> = [
    { section: 'temperature', field: 'tankTemperature', value: profile.tank_temperature, min: 0, max: 45, unit: '°C', valid: inRange(profile.tank_temperature, 0, 45) },
    { section: 'maximum', field: 'targetWeight', value: profile.target_weight, min: 0, max: 2000, unit: 'g', valid: profile.target_weight === null || inRange(profile.target_weight, 0, 2000) },
    { section: 'maximum', field: 'targetVolume', value: profile.target_volume, min: 0, max: 2000, unit: 'ml', valid: profile.target_volume === null || inRange(profile.target_volume, 0, 2000) },
    { section: 'maximum', field: 'volumeCountStart', value: profile.target_volume_count_start, min: 0, max: 20, unit: 'stageUnit', valid: Number.isInteger(profile.target_volume_count_start) && inRange(profile.target_volume_count_start, 0, 20) },
    { section: 'maximum', field: 'defaultDoseWeight', value: recommendations.doseWeight, min: PROFILE_FIELD_LIMITS.doseWeight.min, max: PROFILE_FIELD_LIMITS.doseWeight.max, unit: 'g', valid: inRange(recommendations.doseWeight, PROFILE_FIELD_LIMITS.doseWeight.min, PROFILE_FIELD_LIMITS.doseWeight.max) },
    { section: 'maximum', field: 'defaultYieldWeight', value: recommendations.yieldWeight, min: PROFILE_FIELD_LIMITS.yieldWeight.min, max: PROFILE_FIELD_LIMITS.yieldWeight.max, unit: 'g', valid: inRange(recommendations.yieldWeight, PROFILE_FIELD_LIMITS.yieldWeight.min, PROFILE_FIELD_LIMITS.yieldWeight.max) },
    { section: 'limiter', field: 'flowRange', value: globalRangeValue('pressure'), min: 0, max: 5, unit: 'ml/s', valid: !globalRangePumps.has('pressure') || inRange(globalRangeValue('pressure'), 0, 5) },
    { section: 'limiter', field: 'pressureRange', value: globalRangeValue('flow'), min: 0, max: 5, unit: 'bar', valid: !globalRangePumps.has('flow') || inRange(globalRangeValue('flow'), 0, 5) },
  ]
  const invalidGlobal = globalChecks.find((check) => !check.valid)
  if (invalidGlobal) {
    const { valid: _valid, ...issue } = invalidGlobal
    return { stepIndex: -1, ...issue }
  }

  for (const [stepIndex, step] of profile.steps.entries()) {
    const exitLimit = step.exit?.type === 'flow' ? PROFILE_FIELD_LIMITS.exitFlow : PROFILE_FIELD_LIMITS.exitPressure
    const limiterLimit = step.pump === 'flow' ? PROFILE_FIELD_LIMITS.pressure : PROFILE_FIELD_LIMITS.flow
    const pumpLimit = step.pump === 'flow' ? PROFILE_FIELD_LIMITS.flow : PROFILE_FIELD_LIMITS.pressure
    const checks: Array<Omit<EditorRangeIssue, 'stepIndex'> & { valid: boolean }> = [
      { section: 'temperature', field: 'stageTemperature', value: step.temperature, min: PROFILE_FIELD_LIMITS.temperature.min, max: PROFILE_FIELD_LIMITS.temperature.max, unit: '°C', valid: inRange(step.temperature, PROFILE_FIELD_LIMITS.temperature.min, PROFILE_FIELD_LIMITS.temperature.max) },
      { section: 'maximum', field: 'stageSeconds', value: step.seconds, min: PROFILE_FIELD_LIMITS.seconds.min, max: PROFILE_FIELD_LIMITS.seconds.max, unit: 'seconds', valid: inRange(step.seconds, PROFILE_FIELD_LIMITS.seconds.min, PROFILE_FIELD_LIMITS.seconds.max) },
      { section: 'maximum', field: 'stageVolume', value: step.volume, min: PROFILE_FIELD_LIMITS.volume.min, max: PROFILE_FIELD_LIMITS.volume.max, unit: 'ml', valid: inRange(step.volume, PROFILE_FIELD_LIMITS.volume.min, PROFILE_FIELD_LIMITS.volume.max) },
      { section: 'maximum', field: 'stageWeight', value: step.weight, min: PROFILE_FIELD_LIMITS.weight.min, max: PROFILE_FIELD_LIMITS.weight.max, unit: 'g', valid: step.weight === null || inRange(step.weight, PROFILE_FIELD_LIMITS.weight.min, PROFILE_FIELD_LIMITS.weight.max) },
      {
        section: 'pump',
        field: step.pump === 'flow' ? 'stageFlow' : 'stagePressure',
        value: step.pump === 'flow' ? step.flow : step.pressure,
        min: pumpLimit.min,
        max: pumpLimit.max,
        unit: step.pump === 'flow' ? 'ml/s' : 'bar',
        valid: inRange(step.pump === 'flow' ? step.flow : step.pressure, pumpLimit.min, pumpLimit.max),
      },
      {
        section: 'exit',
        field: 'stageExitValue',
        value: step.exit?.value,
        min: exitLimit.min,
        max: exitLimit.max,
        unit: step.exit?.type === 'flow' ? 'ml/s' : 'bar',
        positive: true,
        valid: !step.exit || (step.exit.value > 0 && inRange(step.exit.value, exitLimit.min, exitLimit.max)),
      },
      {
        section: 'limiter',
        field: step.pump === 'flow' ? 'stagePressureLimit' : 'stageFlowLimit',
        value: step.limiter?.value,
        min: limiterLimit.min,
        max: limiterLimit.max,
        unit: step.pump === 'flow' ? 'bar' : 'ml/s',
        valid: !step.limiter || inRange(step.limiter.value, limiterLimit.min, limiterLimit.max),
      },
      {
        section: 'limiter',
        field: 'stageLimiterRange',
        value: step.limiter?.range,
        min: PROFILE_FIELD_LIMITS.limiterRange.min,
        max: PROFILE_FIELD_LIMITS.limiterRange.max,
        unit: '±',
        valid: !step.limiter || inRange(step.limiter.range, PROFILE_FIELD_LIMITS.limiterRange.min, PROFILE_FIELD_LIMITS.limiterRange.max),
      },
    ]
    const invalid = checks.find((check) => !check.valid)
    if (invalid) {
      const { valid: _valid, ...issue } = invalid
      return { stepIndex, ...issue }
    }
  }
  return null
}

interface ChoiceOption {
  value: string
  label: string
}

interface ChoiceButtonsProps {
  label: string
  value: string
  options: readonly ChoiceOption[]
  disabled: boolean
  onChange: (value: string) => void
}

function ChoiceButtons({ label, value, options, disabled, onChange }: ChoiceButtonsProps) {
  return (
    <fieldset className="profile-choice-field" aria-label={label} disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            className={value === option.value ? 'selected' : ''}
            aria-pressed={value === option.value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
          >
            <span>{option.label}</span>
            {value === option.value && <CheckIcon />}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

interface ProfileNumberFieldProps {
  label: string
  value: number | null
  min: number
  max: number
  step: number
  unit: string
  zeroLabel?: string
  invalid?: boolean
  disabled: boolean
  onChange: (value: number | null) => void
}

function ProfileNumberField({ label, value, min, max, step, unit, zeroLabel, invalid = false, disabled, onChange }: ProfileNumberFieldProps) {
  const inputId = useId()
  const numericValue = value ?? 0
  const sliderValue = Number.isFinite(numericValue) ? Math.min(max, Math.max(min, numericValue)) : min
  const showZeroLabel = zeroLabel !== undefined && (value === null || value === 0)
  return (
    <div className="profile-number-field">
      <div className="profile-number-heading">
        <label htmlFor={inputId}>{label}</label>
        <div className="profile-number-entry">
          <div className="profile-number-value">
            <input
              id={inputId}
              className={showZeroLabel ? 'profile-number-input-off' : undefined}
              aria-label={label}
              aria-valuetext={showZeroLabel ? zeroLabel : undefined}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? 'profile-editor-error' : undefined}
              disabled={disabled}
              type="number"
              inputMode="decimal"
              min={min}
              max={max}
              step={step}
              value={value === null || !Number.isFinite(value) ? '' : value}
              onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
            />
            {showZeroLabel && <output className="profile-number-off" aria-hidden="true">{zeroLabel}</output>}
          </div>
          {!showZeroLabel && <span aria-hidden="true">{unit}</span>}
        </div>
      </div>
      <input
        className="profile-number-slider"
        aria-label={label}
        aria-valuetext={showZeroLabel ? zeroLabel : undefined}
        disabled={disabled}
        type="range"
        min={min}
        max={max}
        step={step}
        value={sliderValue}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)))
        }}
      />
      <div className="profile-number-limits" aria-hidden="true"><span>{min}</span><span>{max} {unit}</span></div>
    </div>
  )
}

export function ProfileEditorDialog({ mode, initial, existingRecords, currentDrink, importClient, triggerRef, onClose, onSave }: ProfileEditorDialogProps) {
  const { t } = useTranslation()
  const editorId = useId()
  const [profile, setProfile] = useState<ProfileData>(() => {
    const source = initial?.profile ?? newProfile()
    return mode === 'copy' ? { ...source, title: t('free.editor.copyName', { name: source.title }) } : source
  })
  const [stageKeys, setStageKeys] = useState(() => profile.steps.map((_, index) => `${editorId}-${index}`))
  const nextStageKey = useRef(profile.steps.length)
  const deletedStageKeys = useRef(new Set<string>())
  const [category, setCategory] = useState(initial?.metadata?.easyModeCategory ?? '')
  const [tags, setTags] = useState(initial?.metadata?.easyModeTags?.join('、') ?? '')
  const [recommendations, setRecommendations] = useState<ProfileRecommendations>(() => {
    const targetWeight = initial?.profile.target_weight
    return {
      doseWeight: initial?.metadata?.easyModeDoseWeight ?? 18,
      yieldWeight: initial?.metadata?.easyModeYieldWeight
        ?? (targetWeight !== null && targetWeight !== undefined && targetWeight >= 0.1 && targetWeight <= 1000 ? targetWeight : 36),
    }
  })
  const [recommendationsChanged, setRecommendationsChanged] = useState(false)
  const [wizardStep, setWizardStep] = useState(1)
  const [maxWizardStep, setMaxWizardStep] = useState(mode === 'new' ? 1 : 3)
  const [activeStep, setActiveStep] = useState(0)
  const [activeSection, setActiveSection] = useState<ProfileEditorSection | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [rangeIssue, setRangeIssue] = useState<EditorRangeIssue | null>(null)
  const [globalRangePumps, setGlobalRangePumps] = useState<ReadonlySet<ProfileStep['pump']>>(() => new Set())
  const [importDialog, setImportDialog] = useState<'choose' | 'qr' | null>(null)
  const [importDialogBusy, setImportDialogBusy] = useState(false)
  const [importDialogError, setImportDialogError] = useState('')
  const [importQr, setImportQr] = useState<{ svg: string; token: string } | null>(null)
  const [importFileBusy, setImportFileBusy] = useState(false)
  const [importNotice, setImportNotice] = useState<string | null>(null)
  const importTriggerRef = useRef<HTMLButtonElement>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  const importQrRef = useRef<{ svg: string; token: string } | null>(null)
  importQrRef.current = importQr
  const importEnabled = mode === 'new' && importClient !== undefined
  const dialogRef = useModalFocus<HTMLElement>({ triggerRef, onClose, closeDisabled: saving })
  const mounted = useRef(true)
  const stageStripRef = useRef<HTMLDivElement>(null)
  const collapseRef = useRef<HTMLButtonElement>(null)
  const expandedTrigger = useRef<{ index: number; section: ProfileEditorSection } | null>(null)
  const restoreSummaryFocus = useRef(false)

  useEffect(() => {
    setRangeIssue(null)
  }, [profile, category, tags, recommendations])

  useEffect(() => {
    if (activeSection) {
      collapseRef.current?.focus({ preventScroll: true })
    } else if (restoreSummaryFocus.current && expandedTrigger.current) {
      const { index, section } = expandedTrigger.current
      dialogRef.current?.querySelector<HTMLButtonElement>(`[data-stage-trigger="${index}-${section}"]`)?.focus({ preventScroll: true })
      restoreSummaryFocus.current = false
    }
  }, [wizardStep, activeStep, activeSection])

  useEffect(() => {
    if (!rangeIssue) return
    const label = t(`free.editor.${rangeIssue.field}`, { index: rangeIssue.stepIndex + 1 })
    const input = [...dialogRef.current?.querySelectorAll<HTMLInputElement>('input[type="number"]') ?? []]
      .find((field) => field.getAttribute('aria-label') === label)
    input?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [rangeIssue, wizardStep, activeStep, activeSection, t])

  useEffect(() => {
    const strip = stageStripRef.current
    const current = strip?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!strip || !current) return
    strip.scrollTo?.({ left: current.offsetLeft - strip.offsetLeft, behavior: 'smooth' })
  }, [activeStep, profile.steps.length])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      // 编辑器整个关闭即失效：未完成的手机导入会话必须清理，避免残留会话被后续录入误用。
      if (importQrRef.current && importClient) {
        log.info('profile import session invalidated by editor close')
        importClient.deleteStore('easy-mode', 'phoneEntry').catch((cause: unknown) => {
          log.error('profile import session cleanup on editor close failed', { error: String(cause) })
        })
      }
    }
  }, [importClient])

  const updateProfile = (patch: Partial<ProfileData>) => {
    setProfile((current) => ({ ...current, ...patch }))
    setError('')
  }

  const updateRecommendations = (patch: Partial<ProfileRecommendations>) => {
    setRecommendations((current) => ({ ...current, ...patch }))
    setRecommendationsChanged(true)
    setError('')
  }

  const updateStep = (index: number, patch: Partial<ProfileStep>) => {
    if (patch.limiter !== undefined) {
      const pump = profile.steps[index]?.pump
      setGlobalRangePumps((current) => {
        if (!pump || !current.has(pump)) return current
        const next = new Set(current)
        next.delete(pump)
        return next
      })
    }
    setProfile((current) => ({
      ...current,
      steps: current.steps.map((step, stepIndex) => stepIndex === index ? { ...step, ...patch } : step),
    }))
    setError('')
  }

  const sharedLimiterRange = (pump: ProfileStep['pump']): number => {
    const values = profile.steps.filter((step) => step.pump === pump).map((step) => step.limiter?.range ?? 0.6)
    if (values.some((value) => !Number.isFinite(value))) return Number.NaN
    return values.every((value) => value === values[0]) ? values[0] ?? 0.6 : 0.6
  }

  const updateLimiterRanges = (pump: ProfileStep['pump'], range: number) => {
    setGlobalRangePumps((current) => new Set(current).add(pump))
    setProfile((current) => ({
      ...current,
      steps: current.steps.map((step) => step.pump === pump
        ? { ...step, limiter: { value: step.limiter?.value ?? 0, range } }
        : step),
    }))
    setError('')
  }

  const openSection = (index: number, section: ProfileEditorSection) => {
    expandedTrigger.current = { index, section }
    setActiveStep(index)
    setWizardStep(2)
    setMaxWizardStep((value) => Math.max(value, 2))
    setActiveSection(section)
    setError('')
  }

  const closeSection = () => {
    restoreSummaryFocus.current = true
    setActiveSection(null)
    setError('')
  }

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= profile.steps.length) return
    setProfile((current) => {
      const steps = [...current.steps]
      ;[steps[index], steps[target]] = [steps[target], steps[index]]
      return { ...current, steps }
    })
    setStageKeys((current) => {
      const keys = [...current]
      ;[keys[index], keys[target]] = [keys[target], keys[index]]
      return keys
    })
    setActiveStep(target)
    setActiveSection(null)
    setError('')
  }

  const addStep = (index: number) => {
    if (profile.steps.length >= 100) return
    const insertedKey = `${editorId}-${nextStageKey.current}`
    nextStageKey.current += 1
    setProfile((current) => {
      const source = current.steps[index]
      const inserted = {
        ...source,
        ...(source.exit ? { exit: { ...source.exit } } : {}),
        ...(source.limiter ? { limiter: { ...source.limiter } } : {}),
      }
      return {
        ...current,
        steps: [...current.steps.slice(0, index + 1), inserted, ...current.steps.slice(index + 1)],
      }
    })
    setStageKeys((current) => [...current.slice(0, index + 1), insertedKey, ...current.slice(index + 1)])
    setActiveStep(index + 1)
    setActiveSection(null)
    setError('')
  }

  const removeStep = (index: number, stageKey: string) => {
    if (profile.steps.length <= 1 || deletedStageKeys.current.has(stageKey)) return
    deletedStageKeys.current.add(stageKey)
    setProfile((current) => ({
      ...current,
      steps: current.steps.filter((_, stepIndex) => stepIndex !== index),
    }))
    setStageKeys((current) => current.filter((_, stepIndex) => stepIndex !== index))
    setActiveStep(Math.min(index, profile.steps.length - 2))
    setActiveSection(null)
    setError('')
  }

  // 导入只替换表单草稿（标题、萃取类型、全部阶段、全局设定），不直接创建曲线；
  // 显示分类/标签/建议粉重液重等 EasyMode metadata 保持新建表单默认值，保存走既有新建路径。
  const applyImportedProfile = (imported: ProfileData) => {
    setProfile(imported)
    setStageKeys(imported.steps.map((_, index) => `${editorId}-import-${index}`))
    nextStageKey.current = imported.steps.length
    deletedStageKeys.current = new Set()
    setMaxWizardStep(3)
    setActiveStep(0)
    setActiveSection(null)
    setError('')
    setRangeIssue(null)
    setGlobalRangePumps(new Set())
    setImportNotice(t('free.editor.importApplied'))
    log.info('profile import filled editor draft', { title: imported.title, steps: imported.steps.length })
  }

  const applyImportedProfileRef = useRef(applyImportedProfile)
  applyImportedProfileRef.current = applyImportedProfile
  // 已消费的扫码会话由本组件删除；此后 null 读回表示等待手机重传，而非外部失效。
  const importConsumedRef = useRef(false)

  const importProfileFile = async (file: File) => {
    if (importFileBusy) return
    setImportFileBusy(true)
    setImportNotice(null)
    setError('')
    log.info('profile import file requested', { name: file.name, size: file.size })
    try {
      const text = await file.text()
      if (!mounted.current) return
      const parsed = parseProfileShare(text)
      if (!parsed.ok) {
        setError(t(`free.importFailed.${parsed.reason}`))
        log.warn('profile import file rejected', { reason: parsed.reason, name: file.name })
        return
      }
      if (parsed.source === 'records') {
        // 批量向导尚未设计：表单层明确拒绝记录数组，解析层保留该能力供未来复用。
        setError(t('free.editor.importBatchUnsupported'))
        log.warn('profile import records array rejected: batch import unsupported', { entries: parsed.entries.length, name: file.name })
        return
      }
      applyImportedProfileRef.current(parsed.entries[0].profile)
    } catch (cause) {
      if (!mounted.current) return
      setError(t('free.importFailed.json'))
      log.error('profile import file failed', { name: file.name, error: String(cause) })
    } finally {
      if (mounted.current) setImportFileBusy(false)
      if (importInputRef.current) importInputRef.current.value = ''
    }
  }

  const openImport = () => {
    if (importFileBusy || importDialogBusy) return
    setImportDialogError('')
    setImportDialog('choose')
    log.debug('open profile import dialog from editor')
  }

  const chooseLocalImport = () => {
    setImportDialog(null)
    importInputRef.current?.click()
    log.info('profile import via local file chosen')
  }

  const chooseQrImport = async () => {
    if (!importClient || importDialogBusy) return
    setImportDialogError('')
    setImportDialogBusy(true)
    log.info('profile phone import requested from editor')
    try {
      const [systemInfo, serverStatus] = await Promise.all([importClient.getSystemInfo(), importClient.getSkinServerStatus()])
      if (!mounted.current) return
      if (!serverStatus.serving || serverStatus.port === null) {
        throw new Error(`skin server unavailable: ${JSON.stringify(serverStatus)}`)
      }
      const token = crypto.randomUUID()
      const url = buildPhoneEntryUrl({ localIp: systemInfo.localIp, port: serverStatus.port, token })
      if (!url) {
        throw new Error(`invalid phone import address: localIp=${systemInfo.localIp} port=${serverStatus.port}`)
      }
      // import 会话不预填数据：手机只负责把曲线文件原文传回平板；importKind 标记按曲线解析。
      const session = buildPhoneEntrySession({
        token, now: Date.now(), mode: 'import', importKind: 'profile',
        pageBackground: currentDrink?.themeColor ?? DEFAULT_DRINK_THEME.themeColor,
      })
      await importClient.setStore('easy-mode', 'phoneEntry', session)
      if (!mounted.current) return
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 })
      if (!mounted.current) return
      setImportQr({ svg, token })
      setImportDialog('qr')
      importConsumedRef.current = false
      log.info('profile phone import session opened', { expiresAt: session.expiresAt })
    } catch (cause) {
      if (!mounted.current) return
      setImportDialogError(t('free.importQrFailed'))
      log.error('profile phone import open failed', { error: String(cause) })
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
    if (token && importClient) {
      log.info('profile phone import cancelled by user')
      importClient.deleteStore('easy-mode', 'phoneEntry').catch((cause: unknown) => {
        log.error('profile phone import session cleanup failed', { error: String(cause) })
      })
    } else {
      log.info('profile import dialog closed')
    }
  }

  useEffect(() => {
    if (!importClient || importDialog !== 'qr' || !importQr) return
    const token = importQr.token
    log.debug('profile phone import polling started')
    const interval = setInterval(() => {
      importClient.getStore<unknown>('easy-mode', 'phoneEntry').then(async (raw) => {
        if (!mounted.current) return
        const session = raw === null ? null : parsePhoneEntrySession(raw)
        if (!session || session.token !== token) {
          if (!session && importConsumedRef.current) return // 自己删除的已消费会话：保持对话框等待手机重传
          // 会话被外部清理或替换：关闭对话框，不再继续等待。
          log.warn('profile phone import session invalidated while waiting')
          setImportDialog(null)
          setImportQr(null)
          return
        }
        if (session.status !== 'submitted' || session.sharePayload === undefined) return
        importConsumedRef.current = true
        const payload = session.sharePayload
        // 与本机导入同一份解析校验；成功填充表单并关闭导入对话框，失败在对话框内报错且保持打开。
        const parsed = parseProfileShare(payload)
        let failure: string | null = null
        if (!parsed.ok) {
          failure = t(`free.importFailed.${parsed.reason}`)
          log.warn('profile phone import payload rejected', { reason: parsed.reason, length: payload.length })
        } else if (parsed.source === 'records') {
          failure = t('free.editor.importBatchUnsupported')
          log.warn('profile phone import records array rejected: batch import unsupported', { entries: parsed.entries.length })
        } else {
          applyImportedProfileRef.current(parsed.entries[0].profile)
          setImportDialog(null)
          setImportQr(null)
          log.info('profile phone import filled editor draft')
        }
        if (!mounted.current) return
        if (failure) setImportDialogError(failure)
        // 已消费的会话立即失效；手机重传会重建同 token 会话，轮询继续生效。
        importClient.deleteStore('easy-mode', 'phoneEntry').catch((cause: unknown) => {
          log.error('profile phone import session cleanup failed', { error: String(cause) })
        })
      }).catch((cause: unknown) => {
        log.error('profile phone import poll failed', { error: String(cause) })
      })
    }, 2000)
    return () => clearInterval(interval)
  }, [importDialog, importQr, importClient, t])

  const goNext = () => {
    if (wizardStep === 1 && !profile.title.trim()) {
      setError(t('free.editor.nameRequired'))
      return
    }
    setError('')
    const target = Math.min(3, wizardStep + 1)
    setWizardStep(target)
    setMaxWizardStep((value) => Math.max(value, target))
  }

  const save = async () => {
    if (saving) return
    const title = profile.title.trim()
    if (!title) {
      setWizardStep(1)
      setActiveSection(null)
      setError(t('free.editor.nameRequired'))
      return
    }
    const normalized = title.normalize('NFKC').toLocaleLowerCase()
    const originalNormalized = initial?.profile.title.trim().normalize('NFKC').toLocaleLowerCase()
    const unchangedOriginalName = mode === 'edit' && normalized === originalNormalized
    if (!unchangedOriginalName && existingRecords.some((record) => record.id !== initial?.id
      && (record.visibility === 'visible' || record.isDefault)
      && record.profile.title.trim().normalize('NFKC').toLocaleLowerCase() === normalized)) {
      setWizardStep(1)
      setActiveSection(null)
      setError(t('free.editor.nameDuplicate'))
      return
    }
    const candidate = { ...profile, title, notes: profile.notes.trim() }
    const issue = firstEditorRangeIssue(candidate, recommendations, globalRangePumps)
    if (issue) {
      const unit = issue.unit === 'seconds'
        ? t('free.editor.secondsShort')
        : issue.unit === 'stageUnit' ? t('free.editor.stageUnit') : issue.unit
      const value = typeof issue.value === 'number' && Number.isFinite(issue.value)
        ? `${issue.value} ${unit}`
        : t('free.editor.valueMissing')
      const range = issue.positive
        ? t('free.editor.positiveRange', { max: issue.max, unit })
        : `${issue.min}–${issue.max} ${unit}`
      if (issue.stepIndex >= 0) {
        expandedTrigger.current = { index: issue.stepIndex, section: issue.section }
        setActiveStep(issue.stepIndex)
        setWizardStep(2)
        setActiveSection(issue.section)
      } else {
        const recommendationIssue = issue.field === 'defaultDoseWeight' || issue.field === 'defaultYieldWeight'
        setWizardStep(recommendationIssue ? 1 : 3)
        setActiveSection(null)
      }
      setRangeIssue(issue)
      setError(t('free.editor.invalidField', {
        field: t(`free.editor.${issue.field}`, { index: issue.stepIndex + 1 }),
        value,
        range,
      }))
      return
    }
    const validated = parseProfileData(candidate)
    if (!validated) {
      setError(t('free.editor.invalid'))
      return
    }
    const parsedTags = parseTagInput(tags)
    if (!isTagListValid(parsedTags)) {
      setWizardStep(1)
      setActiveSection(null)
      setError(t('free.editor.tagsInvalid'))
      return
    }
    setSaving(true)
    setError('')
    setImportNotice(null)
    try {
      await onSave(validated, category.trim(), parsedTags, recommendationsChanged ? recommendations : null)
      if (!mounted.current) return
    } catch (cause) {
      if (mounted.current) setError(t(cause instanceof ProfileReferenceUpdateError ? 'free.editor.referenceSaveFailed' : 'free.editor.saveFailed'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const step = profile.steps[activeStep]
  const beverageOptions: readonly ChoiceOption[] = BEVERAGE_TYPES.map((type) => ({
    value: type,
    label: t(`wizard.beverage.${type}`),
  }))
  const pumpOptions: readonly ChoiceOption[] = [
    { value: 'flow', label: t('free.editor.flowPump') },
    { value: 'pressure', label: t('free.editor.pressurePump') },
  ]
  const sensorOptions: readonly ChoiceOption[] = [
    { value: 'coffee', label: t('free.editor.sensor.coffee') },
    { value: 'water', label: t('free.editor.sensor.water') },
  ]
  const transitionOptions: readonly ChoiceOption[] = [
    { value: 'fast', label: t('free.editor.transition.fast') },
    { value: 'smooth', label: t('free.editor.transition.smooth') },
  ]
  const limiterOptions: readonly ChoiceOption[] = [
    { value: 'off', label: t('free.editor.off') },
    { value: 'on', label: t('free.editor.enable') },
  ]
  const exitOptions: readonly ChoiceOption[] = [
    { value: 'off', label: t('free.editor.off') },
    { value: 'on', label: t('free.editor.enable') },
  ]
  const exitTypeOptions = pumpOptions
  const exitConditionOptions: readonly ChoiceOption[] = [
    { value: 'over', label: t('free.editor.condition.over') },
    { value: 'under', label: t('free.editor.condition.under') },
  ]

  const fieldInvalid = (index: number, field: ProfileEditorField) => rangeIssue?.stepIndex === index
    && rangeIssue.field === field

  const renderInlineCondition = (index: number, section: ProfileEditorSection) => {
    if (!step || activeStep !== index || activeSection !== section) return null
    return (
      <section id={`profile-stage-${index}-${section}`} className="profile-condition-editor" aria-label={t(`free.editor.conditionTitle.${section}`, { index: index + 1 })}>
        <button ref={collapseRef} type="button" className="profile-condition-collapse" aria-label={t('free.editor.collapseCondition', { title: t(`free.editor.conditionTitle.${section}`, { index: index + 1 }) })} aria-expanded="true" disabled={saving} onClick={closeSection}>
          <span>{t(`free.editor.conditionTitle.${section}`, { index: index + 1 })}</span><ChevronLeftIcon />
        </button>
        {section === 'temperature' ? <>
          <ChoiceButtons label={t('free.editor.stageTemperatureSource', { index: index + 1 })} value={step.sensor} options={sensorOptions} disabled={saving} onChange={(value) => updateStep(index, { sensor: value as ProfileStep['sensor'] })} />
          <ProfileNumberField invalid={fieldInvalid(index, 'stageTemperature')} label={t('free.editor.stageTemperature', { index: index + 1 })} value={step.temperature} min={0} max={105} step={0.5} unit="°C" disabled={saving} onChange={(value) => updateStep(index, { temperature: value ?? Number.NaN })} />
        </> : section === 'pump' ? <>
          <ChoiceButtons label={t('free.editor.stagePump', { index: index + 1 })} value={step.pump} options={pumpOptions} disabled={saving} onChange={(value) => updateStep(index, {
            pump: value as ProfileStep['pump'],
            ...(value === 'pressure' ? { pressure: step.pressure ?? 0 } : { flow: step.flow ?? 0 }),
          })} />
          <ChoiceButtons label={t('free.editor.stageTransition', { index: index + 1 })} value={step.transition} options={transitionOptions} disabled={saving} onChange={(value) => updateStep(index, { transition: value as ProfileStep['transition'] })} />
          {step.pump === 'flow'
            ? <ProfileNumberField invalid={fieldInvalid(index, 'stageFlow')} label={t('free.editor.stageFlow', { index: index + 1 })} value={step.flow ?? 0} min={0} max={15} step={0.1} unit="ml/s" disabled={saving} onChange={(value) => updateStep(index, { flow: value ?? Number.NaN })} />
            : <ProfileNumberField invalid={fieldInvalid(index, 'stagePressure')} label={t('free.editor.stagePressure', { index: index + 1 })} value={step.pressure ?? 0} min={0} max={12} step={0.1} unit="bar" disabled={saving} onChange={(value) => updateStep(index, { pressure: value ?? Number.NaN })} />}
        </> : section === 'limiter' ? <>
          <ChoiceButtons label={t('free.editor.stageLimiterSwitch', { index: index + 1 })} value={step.limiter && step.limiter.value > 0 ? 'on' : 'off'} options={limiterOptions} disabled={saving} onChange={(value) => updateStep(index, {
            limiter: {
              value: value === 'on' ? (step.limiter?.value || (step.pump === 'flow' ? 9 : 8)) : 0,
              range: step.limiter?.range ?? 0.6,
            },
          })} />
          {step.limiter && step.limiter.value > 0 && <>
            <ProfileNumberField
              invalid={fieldInvalid(index, step.pump === 'flow' ? 'stagePressureLimit' : 'stageFlowLimit')}
              label={t(step.pump === 'flow' ? 'free.editor.stagePressureLimit' : 'free.editor.stageFlowLimit', { index: index + 1 })}
              value={step.limiter.value}
              min={0}
              max={step.pump === 'flow' ? 12 : 15}
              step={0.1}
              unit={step.pump === 'flow' ? 'bar' : 'ml/s'}
              disabled={saving}
              onChange={(value) => updateStep(index, { limiter: { value: value ?? Number.NaN, range: step.limiter?.range ?? 0.6 } })}
            />
            <ProfileNumberField invalid={fieldInvalid(index, 'stageLimiterRange')} label={t('free.editor.stageLimiterRange', { index: index + 1 })} value={step.limiter.range} min={0} max={5} step={0.1} unit="±" disabled={saving} onChange={(value) => updateStep(index, { limiter: { value: step.limiter?.value ?? 0, range: value ?? Number.NaN } })} />
          </>}
        </> : section === 'maximum' ? <>
          <ProfileNumberField invalid={fieldInvalid(index, 'stageWeight')} label={t('free.editor.stageWeight', { index: index + 1 })} value={step.weight === 0 ? null : step.weight} min={0} max={1000} step={1} unit="g" zeroLabel={t('free.editor.off')} disabled={saving} onChange={(weight) => updateStep(index, { weight: weight === 0 ? null : weight })} />
          <ProfileNumberField invalid={fieldInvalid(index, 'stageSeconds')} label={t('free.editor.stageSeconds', { index: index + 1 })} value={step.seconds} min={0} max={127} step={1} unit={t('free.editor.secondsShort')} zeroLabel={t('free.editor.off')} disabled={saving} onChange={(seconds) => updateStep(index, { seconds: seconds ?? Number.NaN })} />
          <ProfileNumberField invalid={fieldInvalid(index, 'stageVolume')} label={t('free.editor.stageVolume', { index: index + 1 })} value={step.volume} min={0} max={1023} step={1} unit="ml" zeroLabel={t('free.editor.off')} disabled={saving} onChange={(volume) => updateStep(index, { volume: volume ?? Number.NaN })} />
        </> : <>
          <ChoiceButtons label={t('free.editor.stageExitSwitch', { index: index + 1 })} value={step.exit ? 'on' : 'off'} options={exitOptions} disabled={saving} onChange={(value) => updateStep(index, {
            exit: value === 'on' ? {
              type: step.exit?.type ?? 'pressure',
              condition: step.exit?.condition ?? 'over',
              value: step.exit?.value || 6,
            } : null,
          })} />
          {step.exit && <>
            <ChoiceButtons label={t('free.editor.stageExitType', { index: index + 1 })} value={step.exit.type} options={exitTypeOptions} disabled={saving} onChange={(value) => updateStep(index, { exit: { ...step.exit!, type: value as 'pressure' | 'flow' } })} />
            <ChoiceButtons label={t('free.editor.stageExitCondition', { index: index + 1 })} value={step.exit.condition} options={exitConditionOptions} disabled={saving} onChange={(value) => updateStep(index, { exit: { ...step.exit!, condition: value as 'over' | 'under' } })} />
            <ProfileNumberField invalid={fieldInvalid(index, 'stageExitValue')} label={t('free.editor.stageExitValue', { index: index + 1 })} value={step.exit.value} min={0} max={step.exit.type === 'pressure' ? 12 : 8} step={0.1} unit={step.exit.type === 'pressure' ? 'bar' : 'ml/s'} disabled={saving} onChange={(value) => updateStep(index, { exit: { ...step.exit!, value: value ?? Number.NaN } })} />
          </>}
        </>}
      </section>
    )
  }

  return (
    <div className="library-backdrop profile-editor-backdrop" onPointerDown={(event) => { if (!saving && event.target === event.currentTarget) onClose() }}>
      <section
        ref={dialogRef}
        className="library-dialog profile-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-editor-title"
        style={currentDrink ? { ...drinkThemeStyle(currentDrink), backgroundColor: currentDrink.themeColor } : undefined}
      >
        <header className="library-header profile-editor-header">
          <BackButton className="wizard-close profile-editor-back" label={t('free.editor.back')} disabled={saving} onClick={onClose} />
          <div><h2 id="profile-editor-title">{t(`free.editor.${mode}`)}</h2></div>
          <span className="step-count">{wizardStep} / 3</span>
        </header>
        <div className="wizard-body profile-editor-layout">
          <nav className="wizard-steps" aria-label={t('free.editor.steps')}>
            {([
              ['basics', 'profile-basics-panel'],
              ['stages', 'profile-stages-panel'],
              ['globalSettings', 'profile-global-panel'],
            ] as const).map(([key, panelId], index) => {
              const number = index + 1
              return <button
                type="button"
                key={key}
                className={wizardStep === number ? 'active' : ''}
                disabled={number > maxWizardStep || saving}
                aria-current={wizardStep === number ? 'step' : undefined}
                aria-controls={panelId}
                onClick={() => setWizardStep(number)}
              >
                <span>0{number}</span>{t(`free.editor.${key}`)}{maxWizardStep >= number && <CheckIcon />}
              </button>
            })}
            <p>{t('free.editor.workspaceHint')}</p>
          </nav>
          <div className="wizard-content profile-editor-workspace">
          {wizardStep === 1 && <section id="profile-basics-panel" className="profile-editor-basics" aria-label={t('free.editor.basics')}>
            <h3>{t('free.editor.basics')}</h3>
            <label className="field-label">{t('free.editor.name')}<input disabled={saving} maxLength={80} value={profile.title} onChange={(event) => { updateProfile({ title: event.target.value }) }} placeholder={t('free.editor.namePlaceholder')} /></label>
            <ChoiceButtons label={t('free.editor.beverageType')} value={profile.beverage_type} options={beverageOptions} disabled={saving} onChange={(value) => updateProfile({ beverage_type: value as ProfileData['beverage_type'] })} />
            <p className="profile-editor-help">{t('free.editor.beverageTypeHint')}</p>
            <label className="field-label">{t('free.editor.category')}<input disabled={saving} maxLength={80} value={category} onChange={(event) => { setCategory(event.target.value); setError('') }} placeholder={t('free.editor.categoryPlaceholder')} /></label>
            <label className="field-label">{t('free.editor.tags')}<input disabled={saving} maxLength={400} value={tags} onChange={(event) => { setTags(event.target.value); setError('') }} placeholder={t('free.editor.tagsPlaceholder')} /></label>
            <label className="field-label profile-editor-description">{t('free.editor.notes')}<textarea disabled={saving} maxLength={20000} rows={3} value={profile.notes} onChange={(event) => updateProfile({ notes: event.target.value })} placeholder={t('free.editor.notesPlaceholder')} /></label>
            <section className="profile-global-settings profile-recommendation-settings" aria-label={t('free.editor.recommendations')}>
              <h3>{t('free.editor.recommendations')}</h3>
              <p className="profile-editor-help">{t('free.editor.recommendationsHint')}</p>
              <ProfileNumberField invalid={fieldInvalid(-1, 'defaultDoseWeight')} label={t('free.editor.defaultDoseWeight')} value={recommendations.doseWeight} min={PROFILE_FIELD_LIMITS.doseWeight.min} max={PROFILE_FIELD_LIMITS.doseWeight.max} step={PROFILE_FIELD_LIMITS.doseWeight.step} unit="g" disabled={saving} onChange={(value) => updateRecommendations({ doseWeight: value ?? Number.NaN })} />
              <ProfileNumberField invalid={fieldInvalid(-1, 'defaultYieldWeight')} label={t('free.editor.defaultYieldWeight')} value={recommendations.yieldWeight} min={PROFILE_FIELD_LIMITS.yieldWeight.min} max={PROFILE_FIELD_LIMITS.yieldWeight.max} step={PROFILE_FIELD_LIMITS.yieldWeight.step} unit="g" disabled={saving} onChange={(value) => updateRecommendations({ yieldWeight: value ?? Number.NaN })} />
            </section>
          </section>}
          {wizardStep === 3 && <section id="profile-global-panel" className="profile-editor-global profile-global-settings active" aria-label={t('free.editor.globalSettings')}>
              <div className="profile-workspace-heading">
                <div><h3>{t('free.editor.globalSettings')}</h3><p>{t('free.editor.stopTargetHint')}</p></div>
              </div>
              <ProfileNumberField invalid={fieldInvalid(-1, 'tankTemperature')} label={t('free.editor.tankTemperature')} value={profile.tank_temperature} min={0} max={45} step={1} unit="°C" zeroLabel={t('free.editor.off')} disabled={saving} onChange={(value) => updateProfile({ tank_temperature: value ?? Number.NaN })} />
              <ProfileNumberField invalid={fieldInvalid(-1, 'targetWeight')} label={t('free.editor.targetWeight')} value={profile.target_weight} min={0} max={2000} step={0.1} unit="g" zeroLabel={t('free.editor.off')} disabled={saving} onChange={(value) => updateProfile({ target_weight: value || null })} />
              <ProfileNumberField invalid={fieldInvalid(-1, 'targetVolume')} label={t('free.editor.targetVolume')} value={profile.target_volume} min={0} max={2000} step={1} unit="ml" zeroLabel={t('free.editor.off')} disabled={saving} onChange={(value) => updateProfile({ target_volume: value || null })} />
              <p className="profile-editor-help">{t('free.editor.volumeCountHint')}</p>
              <ProfileNumberField invalid={fieldInvalid(-1, 'volumeCountStart')} label={t('free.editor.volumeCountStart')} value={profile.target_volume_count_start} min={0} max={20} step={1} unit={t('free.editor.stageUnit')} zeroLabel={t('free.editor.immediately')} disabled={saving} onChange={(value) => updateProfile({ target_volume_count_start: value ?? Number.NaN })} />
              <p className="profile-editor-help">{t('free.editor.globalRangeHint')}</p>
              <ProfileNumberField invalid={fieldInvalid(-1, 'flowRange')} label={t('free.editor.flowRange')} value={sharedLimiterRange('pressure')} min={0} max={5} step={0.1} unit="ml/s" disabled={saving} onChange={(value) => updateLimiterRanges('pressure', value ?? Number.NaN)} />
              <ProfileNumberField invalid={fieldInvalid(-1, 'pressureRange')} label={t('free.editor.pressureRange')} value={sharedLimiterRange('flow')} min={0} max={5} step={0.1} unit="bar" disabled={saving} onChange={(value) => updateLimiterRanges('flow', value ?? Number.NaN)} />
            </section>}
            {wizardStep === 2 && <section id="profile-stages-panel" className="profile-editor-stages active" aria-label={t('free.editor.stages')}>
            <div className="profile-workspace-heading profile-stage-heading">
              <div><h3>{t('free.editor.stages')}</h3><p>{t('free.editor.stageHint')}</p></div>
              <button type="button" className="text-button wizard-action add-stage-button" disabled={saving || profile.steps.length >= 100} onClick={() => addStep(activeStep)}><PlusIcon />{t('free.editor.addStage')}</button>
            </div>
            <PlanChart
              profile={profile}
              regionLabel={t('extraction.draftPreview')}
              invalidMessage={t('extraction.invalidDraftPreview')}
              className="profile-draft-preview"
            />
            <div ref={stageStripRef} className="profile-stage-strip" role="list" aria-label={t('free.editor.stageCards')}>
              {profile.steps.map((item, index) => {
                const number = index + 1
                const target = item.pump === 'flow'
                  ? `${item.flow ?? 0} ml/s`
                  : `${item.pressure ?? 0} bar`
                return (
                  <article className="profile-stage-card" role="listitem" aria-label={t('free.editor.stage', { index: number })} aria-current={activeStep === index ? 'step' : undefined} key={stageKeys[index]}>
                    <header><span>{t('free.editor.stage', { index: number })}</span><input aria-label={t('free.editor.stageCardName', { index: number })} disabled={saving} maxLength={200} value={item.name} onFocus={() => setActiveStep(index)} onChange={(event) => updateStep(index, { name: event.target.value })} /></header>
                    <div className="profile-stage-summaries">
                      {activeStep === index && activeSection === 'temperature'
                        ? renderInlineCondition(index, 'temperature')
                        : <StageSummaryButton index={index} section="temperature" label={t('free.editor.temperatureRow')} summary={`${t(`free.editor.sensor.${item.sensor}`)} · ${item.temperature}°C`} ariaLabel={t('free.editor.editStageTemperature', { index: number })} disabled={saving} onOpen={openSection} />}
                      {activeStep === index && activeSection === 'pump'
                        ? renderInlineCondition(index, 'pump')
                        : <StageSummaryButton index={index} section="pump" label={t('free.editor.pumpRow')} summary={`${t(`free.editor.${item.pump}Pump`)} · ${t(`free.editor.transition.${item.transition}`)} · ${target}`} ariaLabel={t('free.editor.editStagePump', { index: number })} disabled={saving} onOpen={openSection} />}
                      {activeStep === index && activeSection === 'limiter'
                        ? renderInlineCondition(index, 'limiter')
                        : <StageSummaryButton index={index} section="limiter" label={t('free.editor.limiterRow')} summary={item.limiter && item.limiter.value > 0 ? `${t(`free.editor.${item.pump === 'flow' ? 'pressure' : 'flow'}Pump`)} ≤ ${item.limiter.value} ${item.pump === 'flow' ? 'bar' : 'ml/s'} · ±${item.limiter.range}` : t('free.editor.off')} ariaLabel={t('free.editor.editStageLimiter', { index: number })} disabled={saving} onOpen={openSection} />}
                      {activeStep === index && activeSection === 'maximum'
                        ? renderInlineCondition(index, 'maximum')
                        : <StageSummaryButton index={index} section="maximum" label="Maximum" summary={`${t('free.editor.weightShort')} ${item.weight ? `${item.weight} g` : t('free.editor.off')} · ${t('free.editor.timeShort')} ${item.seconds > 0 ? `${item.seconds} ${t('free.editor.secondsShort')}` : t('free.editor.off')} · ${t('free.editor.volumeShort')} ${item.volume > 0 ? `${item.volume} ml` : t('free.editor.off')}`} ariaLabel={t('free.editor.editStageMaximum', { index: number })} disabled={saving} onOpen={openSection} />}
                      {activeStep === index && activeSection === 'exit'
                        ? renderInlineCondition(index, 'exit')
                        : <StageSummaryButton index={index} section="exit" label={t('free.editor.exitRow')} summary={item.exit && item.exit.value > 0 ? `${t(`free.editor.${item.exit.type}Pump`)} ${t(`free.editor.condition.${item.exit.condition}`)} ${item.exit.value} ${item.exit.type === 'flow' ? 'ml/s' : 'bar'}` : t('free.editor.off')} ariaLabel={t('free.editor.editStageExit', { index: number })} disabled={saving} onOpen={openSection} />}
                    </div>
                    <footer className="profile-stage-card-actions">
                      <button type="button" disabled={saving || index === 0} onClick={() => moveStep(index, -1)} aria-label={t('free.editor.moveStageBack', { index: number })}><ChevronLeftIcon /></button>
                      <button type="button" disabled={saving || index === profile.steps.length - 1} onClick={() => moveStep(index, 1)} aria-label={t('free.editor.moveStageForward', { index: number })}><ChevronRightIcon /></button>
                      <button type="button" disabled={saving || profile.steps.length === 1} onClick={() => removeStep(index, stageKeys[index])} aria-label={t('free.editor.removeStage', { index: number })}><TrashIcon /></button>
                      <button type="button" disabled={saving || profile.steps.length >= 100} onClick={() => addStep(index)} aria-label={t('free.editor.insertStageAfter', { index: number })}><PlusIcon /></button>
                    </footer>
                  </article>
                )
              })}
            </div>
          </section>}
          </div>
        </div>
        {error && <p id="profile-editor-error" className="form-error profile-editor-error" role="alert">{error}</p>}
        {importNotice && <p className="profile-editor-import-notice" role="status">{importNotice}</p>}
        <footer className="library-footer profile-editor-footer">
          <div className="wizard-footer-start">
            {wizardStep === 1 ? <span className="profile-editor-save-hint">{t('free.editor.saveHint')}</span> : (
              <button type="button" className="text-button wizard-action" disabled={saving} onClick={() => setWizardStep((value) => value - 1)}><ChevronLeftIcon />{t('wizard.previous')}</button>
            )}
          </div>
          <div className="save-actions">
            {importEnabled && <button ref={importTriggerRef} type="button" className="text-button profile-editor-import-button" disabled={saving || importFileBusy} onClick={openImport}><UploadIcon />{t('free.importShare')}</button>}
            {wizardStep < 3 ? (
              <button type="button" className="text-button wizard-action wizard-next" disabled={saving} onClick={goNext}>{t('wizard.next')}<ChevronRightIcon /></button>
            ) : (
              <button type="button" className="text-button wizard-action wizard-next" disabled={saving} onClick={() => void save()}><CheckIcon />{saving ? t('free.editor.saving') : t('free.editor.save')}</button>
            )}
          </div>
        </footer>
        {importEnabled && <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          className="wizard-import-input"
          aria-label={t('free.importFilePicker')}
          disabled={saving}
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void importProfileFile(file)
          }}
        />}
        {importDialog && importClient && <ImportShareDialog
          stage={importDialog}
          busy={importDialogBusy}
          error={importDialogError}
          qrSvg={importQr?.svg ?? null}
          i18nPrefix="free.import"
          triggerRef={importTriggerRef}
          onClose={closeImport}
          onChooseLocal={chooseLocalImport}
          onChooseQr={() => { void chooseQrImport() }}
        />}
      </section>
    </div>
  )
}
